/**
 * 端点记录:宿主进程写下「我在哪、拿什么 token 敲门」,CLI 进程读它。
 *
 * 宿主与 CLI 是**两个进程**,除了一份二进制之外没有别的通道,所以发现只能靠磁盘:
 * `$DSH_HOME/invest/hosts/<pid>.json`。文件名取 pid 只是为了人眼好认,**存活判据
 * 是用记录里的 pid 去探**;残留记录按「pid 已死」清掉,读不成 JSON 的也一并清掉
 * (留着只会让下一个 CLI 再解析失败一次)。
 *
 * 目录放在**全局** home 而不是工作区:同一台机器上可能同时跑着好几个宿主(不同
 * 工作区),CLI 要先看得到全部候选,再按记录里的 `workspace` 挑一个。
 *
 * @module dsh-invest/host/cli-endpoint
 */

import { chmod, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** 一份宿主端点记录。CLI 只认这几个字段,加字段等于改契约。 */
export interface EndpointRecord {
  apiVersion: number;
  origin: string;
  pid: number;
  token: string;
  workspace: string;
  startedAt: number;
  version: string;
  build: string;
}

/**
 * 端点目录:与 `host/lake/paths.ts` 的 `lakeRoot` 同一条 home 解析规则。
 *
 * 这里不复用 `lakeRoot`(它带「工作区优先」与 `lake` 尾段),但 `DSH_HOME ?? ~/.dsh`
 * 这一条必须只有一份理解 —— 两个 home 概念会让 CLI 和宿主各看各的目录。
 */
export function hostsDir(env: NodeJS.ProcessEnv = process.env): string {
  const home = env.DSH_HOME ?? join(homedir(), '.dsh');
  return join(home, 'invest', 'hosts');
}

/**
 * pid 还活着吗。
 *
 * `kill(pid, 0)` 不投递信号,只做存在性与权限检查;`EPERM` 说明进程在、只是不归
 * 当前用户 —— 那也是活着(宿主可能由另一个用户启动),不该被当成陈旧记录删掉。
 */
function isAlive(pid: number): boolean {
  // 0/负数会被解释成「进程组」或「所有进程」,探测结果毫无意义。
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as { code?: unknown }).code === 'EPERM';
  }
}

/** 删一份记录;删不掉(权限/竞态)不该让「清理」这一步反过来把写入弄失败。 */
async function discard(file: string): Promise<void> {
  try {
    await rm(file, { force: true });
  } catch {
    /* 留着它,下一次写入会再试一次 */
  }
}

/**
 * 清掉目录里已经不指向活着的宿主进程的记录。
 *
 * 目录不存在是常态(第一次运行),不是错误。坏 JSON 也算陈旧:它的 pid 已经读不出来,
 * 无法判断死活,而唯一能用到它的地方就是「解析后连上去」。
 */
export async function pruneEndpoints(dir: string, alive: (pid: number) => boolean = isAlive): Promise<void> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return;
  }
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const file = join(dir, name);
    let pid: unknown;
    try {
      pid = (JSON.parse(await readFile(file, 'utf8')) as { pid?: unknown }).pid;
    } catch {
      await discard(file);
      continue;
    }
    if (typeof pid !== 'number' || !alive(pid)) await discard(file);
  }
}

/**
 * 写下本进程的端点记录,返回文件路径。
 *
 * 先清后写:同目录里的死记录必须在这份新记录可见之前消失,否则 CLI 可能先读到一份
 * 指向死进程的 `origin` 并连失败 —— 那看起来会像「宿主挂了」而不是「记录陈旧」。
 *
 * 权限 0600 是硬要求:记录里有 token,而 `$DSH_HOME` 下的目录默认可能是
 * 0755。写后 `chmod` 覆盖同名旧文件的情况(同名旧文件曾是 0644 时,`mode`
 * 只在创建那一刻生效,不改它)。
 */
export async function writeEndpoint(
  record: EndpointRecord,
  env: NodeJS.ProcessEnv = process.env,
  alive: (pid: number) => boolean = isAlive,
): Promise<string> {
  const dir = hostsDir(env);
  await mkdir(dir, { recursive: true });
  await pruneEndpoints(dir, alive);
  const file = join(dir, `${record.pid}.json`);
  await writeFile(file, `${JSON.stringify(record)}\n`, { mode: 0o600 });
  await chmod(file, 0o600);
  return file;
}

/** 删掉自己写的记录(宿主退出时)。已经不在了也不算错。 */
export async function removeEndpoint(file: string): Promise<void> {
  await rm(file, { force: true });
}

/**
 * 等到 `getOrigin()` 给出一个 origin。
 *
 * getOrigin 抛错与返回空串都是同一个意思(「宿主还没打印出来」),一律重试;
 * 超时返回 `undefined` 而不是抛错 —— 调用方要决定的是「降级还是报错」,不该由
 * 一个轮询原语替它决定。
 */
export async function waitForOrigin(
  getOrigin: () => string,
  timeoutMs = 10_000,
  pollMs = 50,
): Promise<string | undefined> {
  // 轮询间隔为 0 会把一个核心跑满;夹到 1ms 比相信调用方便宜。
  const interval = Math.max(1, pollMs);
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const origin = getOrigin();
      if (origin !== '') return origin;
    } catch {
      /* 还没出现,继续等 */
    }
    const left = deadline - Date.now();
    if (left <= 0) return undefined;
    await new Promise<void>((resolve) => { setTimeout(resolve, Math.min(interval, left)); });
  }
}
