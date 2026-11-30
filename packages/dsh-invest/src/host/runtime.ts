/**
 * 「运行详情」的宿主采样：进程、卷容量、插件代码/数据与注册面。
 *
 * 进程与磁盘信息一次读完就返回；目录体积按「工作区 + 全局」两个根递归求和，
 * 结果按根缓存一小段时间，避免用户反复打开关于页时一遍遍扫盘。
 *
 * @module dsh-invest/host/runtime
 */

import { readdir, stat, statfs } from 'node:fs/promises';
import { cpus, loadavg } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { globalInvestDir, investDir } from './paths.ts';
import { BUILD_STAMP, PLUGIN_VERSION } from '../shared/about.ts';
import type {
  RuntimeCode,
  RuntimeCounts,
  RuntimeData,
  RuntimeDisk,
  RuntimeProcess,
  RuntimeSnapshot,
} from '../shared/runtime.ts';
import type { WorkspaceHints } from './workspace.ts';

/** 采样依赖;除工作区解析外都可在测试里替换。 */
export interface RuntimeSamplerDeps {
  readonly workspaceRoot: (hints: WorkspaceHints) => Promise<string>;
  readonly counts: () => RuntimeCounts;
  readonly codeOf?: () => Promise<RuntimeCode> | RuntimeCode;
  readonly sizeOf?: (root: string) => Promise<number>;
  readonly diskOf?: (path: string) => Promise<RuntimeDisk | null>;
  readonly now?: () => number;
  /** 最近一个采样窗口的 CPU;缺省真采样 200ms。 */
  readonly cpuSample?: () => Promise<{ userMs: number; systemMs: number; totalMs: number; percent: number }>;
  readonly memoryUsage?: () => NodeJS.MemoryUsage;
  readonly uptime?: () => number;
  readonly cores?: () => number;
  readonly load?: () => readonly number[];
  /** 目录体积缓存时长；缺省 10 秒。 */
  readonly cacheTtlMs?: number;
}

/** 采样面。 */
export interface RuntimeSampler {
  read(hints?: WorkspaceHints): Promise<RuntimeSnapshot>;
}

/** 递归求一个目录树的字节数。读不到的文件/目录按 0 计,不抛。 */
async function directorySize(root: string): Promise<number> {
  let total = 0;
  const stack = [root];
  while (stack.length > 0) {
    const dir = stack.pop();
    if (dir === undefined) break;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        stack.push(path);
        continue;
      }
      if (!entry.isFile()) continue;
      try {
        total += (await stat(path)).size;
      } catch {
        /* 文件在扫描期间消失:不计入,不打断整页 */
      }
    }
  }
  return total;
}

/** 读一个路径所在卷的容量。 */
async function diskOf(path: string): Promise<RuntimeDisk | null> {
  try {
    const info = await statfs(path);
    const block = info.bsize;
    if (!Number.isFinite(block) || block <= 0) return null;
    return {
      path,
      totalBytes: info.blocks * block,
      freeBytes: info.bavail * block,
    };
  } catch {
    return null;
  }
}

/** 真采样一个短窗口,回答「现在」而不是生命周期平均。 */
async function recentCpu(windowMs = 200): Promise<{ userMs: number; systemMs: number; totalMs: number; percent: number }> {
  const before = process.cpuUsage();
  const started = performance.now();
  await new Promise((resolve) => { setTimeout(resolve, windowMs); });
  const delta = process.cpuUsage(before);
  const elapsed = Math.max(1, performance.now() - started);
  const totalMs = (delta.user + delta.system) / 1000;
  return {
    userMs: delta.user / 1000,
    systemMs: delta.system / 1000,
    totalMs,
    percent: (totalMs / elapsed) * 100,
  };
}

/** 产物目录里的 host/client 两份 JS;源码测试环境读不到时都为 0。 */
async function codeSizes(): Promise<RuntimeCode> {
  const dir = dirname(fileURLToPath(import.meta.url));
  const sizes = await Promise.all([
    stat(join(dir, 'index.js')).then((info) => info.size).catch(() => 0),
    stat(join(dir, 'client.js')).then((info) => info.size).catch(() => 0),
  ]);
  return {
    hostBytes: sizes[0] ?? 0,
    clientBytes: sizes[1] ?? 0,
    totalBytes: (sizes[0] ?? 0) + (sizes[1] ?? 0),
  };
}

/**
 * 造一个运行详情采样器。
 * @param deps - 见 {@link RuntimeSamplerDeps}。
 * @returns 每次调用读一次采样(目录体积有短缓存)。
 */
export function createRuntimeSampler(deps: RuntimeSamplerDeps): RuntimeSampler {
  const ttl = deps.cacheTtlMs ?? 10_000;
  let codeCache: Promise<RuntimeCode> | undefined;
  let sizeCache: { key: string; at: number; value: RuntimeData } | undefined;

  const sizeOf = deps.sizeOf ?? directorySize;
  const readDisk = deps.diskOf ?? diskOf;
  const nowOf = deps.now ?? (() => Date.now());

  const dataOf = async (workspaceRoot: string | undefined, now: number): Promise<RuntimeData> => {
    const globalRoot = globalInvestDir();
    const key = `${workspaceRoot ?? ''}|${globalRoot}`;
    if (sizeCache !== undefined && sizeCache.key === key && now - sizeCache.at < ttl) {
      return sizeCache.value;
    }
    const [workspaceBytes, globalBytes] = await Promise.all([
      workspaceRoot === undefined
        ? Promise.resolve(0)
        : sizeOf(investDir(workspaceRoot)).catch(() => 0),
      sizeOf(globalRoot).catch(() => 0),
    ]);
    const value: RuntimeData = {
      workspaceBytes,
      globalBytes,
      totalBytes: workspaceBytes + globalBytes,
    };
    sizeCache = { key, at: now, value };
    return value;
  };

  return {
    async read(hints = {}) {
      const now = nowOf();
      const uptimeMs = (deps.uptime ?? (() => process.uptime()))() * 1000;
      const cpu = await (deps.cpuSample ?? recentCpu)();
      const memory = (deps.memoryUsage ?? (() => process.memoryUsage()))();
      const processInfo: RuntimeProcess = {
        pid: process.pid,
        cpu: {
          ...cpu,
          cores: Math.max(1, (deps.cores ?? (() => cpus().length))()),
          load: [...(deps.load ?? (() => loadavg()))()],
        },
        memory: {
          rss: memory.rss,
          heapUsed: memory.heapUsed,
          heapTotal: memory.heapTotal,
          external: memory.external,
          arrayBuffers: memory.arrayBuffers,
        },
        uptimeMs,
        startedAt: new Date(now - uptimeMs).toISOString(),
        node: process.version,
        platform: process.platform,
        arch: process.arch,
      };

      let workspaceRoot: string | undefined;
      try {
        workspaceRoot = await deps.workspaceRoot(hints);
      } catch {
        workspaceRoot = undefined;
      }

      codeCache ??= Promise.resolve()
        .then(() => deps.codeOf?.() ?? codeSizes())
        .catch(() => ({ hostBytes: 0, clientBytes: 0, totalBytes: 0 }));
      const [code, data, disk] = await Promise.all([
        codeCache,
        dataOf(workspaceRoot, now),
        Promise.resolve()
          .then(() => readDisk(workspaceRoot ?? globalInvestDir()))
          .catch(() => null),
      ]);

      return {
        ok: true,
        sampledAt: new Date(now).toISOString(),
        process: processInfo,
        disk,
        plugin: {
          version: PLUGIN_VERSION,
          build: BUILD_STAMP,
          code,
          data,
          counts: deps.counts(),
        },
      };
    },
  };
}
