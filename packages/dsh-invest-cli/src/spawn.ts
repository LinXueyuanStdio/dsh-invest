import { spawn, type ChildProcess } from 'node:child_process';
import { join } from 'node:path';

import { dshHome, readEndpoint } from './endpoint.ts';

/**
 * 没有宿主时自己起一个。
 *
 * 只做三件事：按宿主的约定拉起进程、等它写出端点记录、用完收掉。**只杀自己起的**
 * —— 连上的宿主可能是用户正开着的 GUI，那一条属于 `main` 的生命周期，不属于这里。
 *
 * @module dsh-invest-cli/spawn
 */

/** 轮询端点记录的间隔。宿主 listen 之后才写记录，50ms 的粒度足够。 */
const POLL_INTERVAL_MS = 50;
/** SIGTERM 之后等这么久再 SIGKILL。 */
const STOP_GRACE_MS = 5000;
/**
 * SIGKILL 之后仍等不到 exit 的兜底。
 *
 * 一个收不掉的子进程不能把 CLI 挂在这里：它的退出码对用户已经不重要了，
 * 而一个永远不退的命令会让人以为整个工具坏了。
 */
const KILL_GRACE_MS = 2000;
/** 失败时交代的 stderr 行数。多写会把真正的错误埋掉。 */
const STDERR_TAIL_LINES = 20;

export type SpawnFailure = 'unsupported-profile' | 'spawn-failed' | 'exited' | 'timeout';

/** spawn 说得出原因的四种失败。`discover` 靠它区分「用法错」与「起不来」。 */
export class SpawnError extends Error {
  readonly kind: SpawnFailure;

  constructor(kind: SpawnFailure, message: string) {
    super(message);
    this.name = 'SpawnError';
    this.kind = kind;
  }
}

export interface SpawnHostOptions {
  /** DSH 的 profile 名。`web` 是默认值；`desktop` 由 Electron 应用独占。 */
  profile: string;
  /** 写进子进程的 `DSH_INVEST_WORKSPACE`；湖跟着它走。 */
  workspace: string;
  startTimeoutMs: number;
  env?: NodeJS.ProcessEnv;
  /** 覆盖 `dsh` 可执行文件。测试用假脚本；生产从 PATH 找。 */
  bin?: string;
}

export interface SpawnedHost {
  pid: number;
  origin: string;
  token: string;
  /** SIGTERM → 等 5s → SIGKILL。已退出时立即返回。 */
  stop(): Promise<void>;
}

/**
 * 起一个宿主并等它写出 `hosts/<pid>.json`。
 *
 * 子进程的 pid 就是宿主 pid，所以不需要去猜哪个记录是新的 —— 路径直接算得出来。
 * 失败时尽量把宿主的 stderr 带出来：`dsh` 找不到、profile 里没装插件这两种最常见
 * 的失败，用户只能靠那几行自己判断。
 */
export async function spawnHost(options: SpawnHostOptions): Promise<SpawnedHost> {
  if (options.profile === 'desktop') {
    // 桌面的 profile 由 Electron 应用独占管理，CLI 起出来的那份没有窗口、也没有
    // 那套生命周期；让用户以为它等价于桌面应用，比直接拒绝更糟。
    throw new SpawnError(
      'unsupported-profile',
      'desktop profile 由 Electron 应用独占管理，CLI 不能启动它：用 --profile web，或打开桌面应用。',
    );
  }

  const env = { ...(options.env ?? process.env), DSH_INVEST_WORKSPACE: options.workspace };
  const bin = options.bin ?? 'dsh';
  const child = spawn(bin, [options.profile, '--no-open', '--port', '0'], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const tail = new StderrTail(STDERR_TAIL_LINES);
  child.stderr?.setEncoding('utf8');
  child.stderr?.on('data', (chunk: string) => tail.push(chunk));
  // stdout 必须读掉：管道缓冲区满了之后，宿主的下一次 `console.log` 会卡在 write 上。
  child.stdout?.resume();

  let spawnError: Error | undefined;
  let closed: { code: number | null; signal: NodeJS.Signals | null } | undefined;
  child.once('error', (error) => {
    spawnError = error;
  });
  // 用 close 而不是 exit：exit 可能早于 stderr 读完，那会让错误信息少最后几行。
  child.once('close', (code, signal) => {
    closed = { code, signal };
  });

  const pid = await waitForPid(child, bin, options.startTimeoutMs);
  const endpointFile = join(dshHome(env), 'invest', 'hosts', `${pid}.json`);
  const startedAt = Date.now();

  for (;;) {
    const record = await readEndpoint(endpointFile);
    if (record !== undefined) {
      detach(child);
      return {
        pid,
        origin: record.origin,
        token: record.token,
        stop: () => stop(child),
      };
    }

    if (spawnError !== undefined) {
      throw new SpawnError(
        'spawn-failed',
        `起不了宿主 ${bin}：${spawnError.message}（PATH 里有 dsh 吗？）${stderrBlock(tail)}`,
      );
    }

    if (closed !== undefined) {
      throw new SpawnError(
        'exited',
        `宿主进程在写出端点记录之前退出了（${describeExit(closed)}）${stderrBlock(tail)}`,
      );
    }

    if (Date.now() - startedAt >= options.startTimeoutMs) {
      // 起不来就收掉：一个半启动的宿主会握着湖写锁，下一条命令就会撞上它。
      await stop(child);
      throw new SpawnError(
        'timeout',
        `宿主（pid ${pid}）在 ${options.startTimeoutMs}ms 内没有写出端点记录：${endpointFile}${stderrBlock(tail)}`,
      );
    }

    await delay(POLL_INTERVAL_MS);
  }
}

/**
 * 等 `spawn` 或 `error` 事件给出 pid。
 *
 * `spawn()` 同步返回时 pid 可能还是 undefined（ENOENT 的报错在下一个 tick），
 * 而生产路径恰好最常在这条路上失败 —— 没有 dsh 的机器。
 */
function waitForPid(child: ChildProcess, bin: string, timeoutMs: number): Promise<number> {
  if (child.pid !== undefined) return Promise.resolve(child.pid);

  return new Promise<number>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = (error?: Error): void => {
      if (timer !== undefined) clearTimeout(timer);
      child.removeListener('spawn', onSpawn);
      child.removeListener('error', onError);
      if (error !== undefined) {
        reject(error);
        return;
      }
      if (child.pid === undefined) {
        reject(new SpawnError('spawn-failed', `起不了宿主 ${bin}：没有拿到 pid`));
        return;
      }
      resolve(child.pid);
    };
    const onSpawn = (): void => {
      done();
    };
    const onError = (error: Error): void => {
      done(new SpawnError('spawn-failed', `起不了宿主 ${bin}：${error.message}（PATH 里有 dsh 吗？）`));
    };

    child.once('spawn', onSpawn);
    child.once('error', onError);
    timer = setTimeout(() => {
      done(new SpawnError('spawn-failed', `起不了宿主 ${bin}：${timeoutMs}ms 内没有返回 pid`));
    }, timeoutMs);
  });
}

/**
 * 让子进程不再保活父进程。
 *
 * `stop()` 仍然有效（句柄还在，只是不再让事件循环等它）。stdin 已经是 `ignore`，
 * 所以把 child 与两条管道都 unref 掉之后，`--keep` 的 CLI 才能自己退出。
 */
function detach(child: ChildProcess): void {
  unref(child.stdout);
  unref(child.stderr);
  child.unref();
}

function unref(stream: unknown): void {
  const handle = stream as { unref?: () => void } | null;
  if (handle !== null && typeof handle.unref === 'function') handle.unref();
}

/** SIGTERM → 等 5s → SIGKILL。只用于自己起的宿主。 */
function stop(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();

  return new Promise<void>((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = (): void => {
      if (timer !== undefined) clearTimeout(timer);
      child.removeListener('exit', done);
      resolve();
    };

    child.once('exit', done);
    // 检查与挂监听之间可能已经退出了；这一眼把那个窗口缩到一次同步读取。
    if (child.exitCode !== null || child.signalCode !== null) {
      done();
      return;
    }

    timer = setTimeout(() => {
      const killed = child.kill('SIGKILL');
      if (!killed) {
        done();
        return;
      }
      timer = setTimeout(done, KILL_GRACE_MS);
    }, STOP_GRACE_MS);

    let signaled = false;
    try {
      signaled = child.kill('SIGTERM');
    } catch {
      signaled = false;
    }
    if (!signaled) done();
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function describeExit(info: { code: number | null; signal: NodeJS.Signals | null }): string {
  if (info.signal !== null) return `signal ${info.signal}`;
  return info.code === null ? '退出状态未知' : `code ${info.code}`;
}

function stderrBlock(tail: StderrTail): string {
  const lines = tail.snapshot();
  if (lines.length === 0) return '\n（宿主没有输出 stderr）';
  return `\n宿主 stderr 最后 ${lines.length} 行：\n${lines.map((line) => `  ${line}`).join('\n')}`;
}

/**
 * 只保留最后 N 行 stderr。
 *
 * 按块追加、按行切分：CRLF 与最后一行没有换行的情况都要照顾到，否则错误信息
 * 会少掉最关键的那一行。
 */
class StderrTail {
  private buffer = '';
  private readonly lines: string[] = [];
  private readonly limit: number;

  constructor(limit: number) {
    this.limit = limit;
  }

  push(chunk: string): void {
    this.buffer += chunk;
    const parts = this.buffer.split('\n');
    this.buffer = parts.pop() ?? '';
    for (const part of parts) this.add(part);
  }

  snapshot(): readonly string[] {
    const lines = [...this.lines];
    const partial = this.buffer.replace(/\r$/, '');
    if (partial !== '') lines.push(partial);
    return lines.slice(-this.limit);
  }

  private add(line: string): void {
    const text = line.replace(/\r$/, '');
    if (text === '') return;
    this.lines.push(text);
    if (this.lines.length > this.limit) this.lines.shift();
  }
}
