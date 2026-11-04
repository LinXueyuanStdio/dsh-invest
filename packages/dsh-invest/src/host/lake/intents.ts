/**
 * 下载 Intent 存储：不可变命令，机器级 CAS + 进程内互斥链。
 *
 * Intent 只**创建/删除**，永不原地改 —— 暂停、完成、重试各是独立事实
 * （`suppressions.ts` / `completions.ts` / `attempts.ts`），所以这里没有
 * `state` / `paused` / `finishedAt` 字段。`revision` 只用于 compare-and-swap。
 *
 * 三处刻意的取舍：
 *
 * 1. **坏文件不回落成空**。`scope.ts` 缺失与损坏都回落默认值，对订阅可以接受
 *    （最坏是少采），对 Intent 不行：回空之后再写一次，用户的 Intent 就没了。
 *    所以这里只把 ENOENT 当空文件；JSON 解析失败、形状不合法、以及 EACCES 这类
 *    读错误都**照实抛出**，由调用方决定是修文件还是报警。
 * 2. **单写者**。跨进程由湖的 `.writer.lock` 保证（见 `lock.ts`），本模块只做
 *    进程内串行：`createIntent` 的读-改-写整段在互斥链里，`writeIntents` 本身
 *    只靠 CAS，直接调用时没有串行保证。
 * 3. **互斥键是文件路径**：不同湖（不同 root）互不阻塞。
 *
 * @module dsh-invest/host/lake/intents
 */

import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { withSeriesLock } from './serial.ts';
import { DATA_KINDS, TIMEFRAMES, type DataKind, type Timeframe } from './types.ts';

/**
 * 目标区间。
 *
 * 三个分支就是三种业务动作，没有 `to?` 的隐式语义，也不存在「同时 follow 又给 to」
 * 这种非法态。
 */
export type Target =
  | { readonly kind: 'range'; readonly from: number; readonly to: number }
  | { readonly kind: 'latest'; readonly from: number }
  | { readonly kind: 'follow'; readonly from: number };

/**
 * 标的集合。
 *
 * `frozen` = 一次性动作（range/latest）在创建时就把 `all`/`rank` 解析成
 * `symbols` 快照；follow 每轮重新解析。`resolvedAt` 记快照时刻。
 */
export interface Selector {
  readonly kind: 'list' | 'all' | 'rank';
  readonly symbols: readonly string[];
  readonly rank?: number;
  readonly frozen: boolean;
  readonly resolvedAt?: number;
}

/** 一条下载意图。 */
export interface Intent {
  readonly id: string;
  readonly requestId?: string;
  readonly target: Target;
  readonly selector: Selector;
  readonly kinds: readonly DataKind[];
  readonly tfs: readonly Timeframe[];
  readonly createdAt: number;
}

/** Intent 文件。 */
export interface IntentsFile {
  readonly version: 1;
  readonly revision: number;
  readonly intents: readonly Intent[];
}

/** revision 冲突（CAS 失败）。 */
export class IntentConflictError extends Error {
  constructor(readonly expected: number, readonly actual: number) {
    super(`lake: Intent revision 冲突（期望 ${expected}，实际 ${actual}）`);
    this.name = 'IntentConflictError';
  }
}

/**
 * 盘上的 Intent 文件读不懂。
 *
 * 独立成一个错误类而不是返回空文件，是为了让上层（路由 / 调度器）能把「没有
 * Intent」和「Intent 读不出来」分开说 —— 两者都可能表现为「什么都没在下载」，
 * 但修法完全不同。文件**原样留在盘上**，不会被下一次写入覆盖。
 */
export class IntentsCorruptError extends Error {
  constructor(readonly path: string, readonly reason: string) {
    super(`lake: Intent 文件损坏（${path}）：${reason}`);
    this.name = 'IntentsCorruptError';
  }
}

/** 盘上位置；导出是为了让迁移/修复代码不必再拼一遍 `_meta`。 */
export function intentsPath(root: string): string {
  return join(root, '_meta', 'intents.json');
}

function emptyFile(): IntentsFile {
  return { version: 1, revision: 0, intents: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

function isKind(value: unknown): value is DataKind {
  return typeof value === 'string' && (DATA_KINDS as readonly string[]).includes(value);
}

function isTimeframe(value: unknown): value is Timeframe {
  return typeof value === 'string' && (TIMEFRAMES as readonly string[]).includes(value);
}

function targetProblem(raw: unknown): string | undefined {
  if (!isRecord(raw)) return 'target 不是对象';
  const kind = raw['kind'];
  if (kind === 'range') {
    if (!isTimestamp(raw['from'])) return 'target.from 不是整数毫秒';
    if (!isTimestamp(raw['to'])) return 'target.to 不是整数毫秒';
    if (raw['to'] < raw['from']) return 'target.to 小于 from';
    return undefined;
  }
  if (kind === 'latest' || kind === 'follow') {
    if (!isTimestamp(raw['from'])) return 'target.from 不是整数毫秒';
    return undefined;
  }
  return `target.kind 不认识：${String(kind)}`;
}

function selectorProblem(raw: unknown): string | undefined {
  if (!isRecord(raw)) return 'selector 不是对象';
  const kind = raw['kind'];
  if (kind !== 'list' && kind !== 'all' && kind !== 'rank') return `selector.kind 不认识：${String(kind)}`;
  const symbols = raw['symbols'];
  if (!Array.isArray(symbols) || symbols.some((symbol) => typeof symbol !== 'string' || symbol === '')) {
    return 'selector.symbols 必须是字符串数组，且元素非空';
  }
  if (kind === 'list' && symbols.length === 0) return 'selector.kind=list 时 symbols 不能为空';
  if (kind === 'rank') {
    const rank = raw['rank'];
    if (typeof rank !== 'number' || !Number.isInteger(rank) || rank <= 0) return 'selector.rank 必须是正整数';
  }
  if (typeof raw['frozen'] !== 'boolean') return 'selector.frozen 不是布尔';
  if (raw['resolvedAt'] !== undefined && !isTimestamp(raw['resolvedAt'])) return 'selector.resolvedAt 不是整数毫秒';
  return undefined;
}

function kindsProblem(raw: unknown): string | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return 'kinds 必须是非空数组';
  if (!raw.every(isKind)) return 'kinds 含未知行情族';
  return undefined;
}

function tfsProblem(raw: unknown): string | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return 'tfs 必须是非空数组';
  if (!raw.every(isTimeframe)) return 'tfs 含未知周期';
  return undefined;
}

function requestIdProblem(raw: unknown): string | undefined {
  if (raw !== undefined && (typeof raw !== 'string' || raw === '')) return 'requestId 不是非空字符串';
  return undefined;
}

function intentProblem(raw: unknown): string | undefined {
  if (!isRecord(raw)) return 'intent 不是对象';
  if (typeof raw['id'] !== 'string' || raw['id'] === '') return 'intent.id 不是非空字符串';
  const requestId = requestIdProblem(raw['requestId']);
  if (requestId !== undefined) return `intent.${requestId}`;
  const target = targetProblem(raw['target']);
  if (target !== undefined) return `intent.${target}`;
  const selector = selectorProblem(raw['selector']);
  if (selector !== undefined) return `intent.${selector}`;
  const kinds = kindsProblem(raw['kinds']);
  if (kinds !== undefined) return `intent.${kinds}`;
  const tfs = tfsProblem(raw['tfs']);
  if (tfs !== undefined) return `intent.${tfs}`;
  if (!isTimestamp(raw['createdAt'])) return 'intent.createdAt 不是整数毫秒';
  return undefined;
}

function fileProblem(value: unknown): string | undefined {
  if (!isRecord(value)) return '文件不是对象';
  if (value['version'] !== 1) return `version 不是 1（${String(value['version'])}）`;
  const revision = value['revision'];
  if (typeof revision !== 'number' || !Number.isInteger(revision) || revision < 0) return 'revision 不是非负整数';
  const intents = value['intents'];
  if (!Array.isArray(intents)) return 'intents 不是数组';
  const ids = new Set<string>();
  const requestIds = new Set<string>();
  for (const [index, raw] of intents.entries()) {
    const problem = intentProblem(raw);
    if (problem !== undefined) return `intents[${index}]：${problem}`;
    const intent = raw as Intent;
    // 重复 id 让「按 id 找」失去意义，重复 requestId 让创建幂等失效；
    // 两者都只能来自手改或并发写，按损坏处理而不是替它挑一条。
    if (ids.has(intent.id)) return `intents[${index}]：id ${intent.id} 重复`;
    ids.add(intent.id);
    if (intent.requestId !== undefined) {
      if (requestIds.has(intent.requestId)) return `intents[${index}]：requestId ${intent.requestId} 重复`;
      requestIds.add(intent.requestId);
    }
  }
  return undefined;
}

function normalizeTarget(target: Target): Target {
  return target.kind === 'range'
    ? { kind: 'range', from: target.from, to: target.to }
    : { kind: target.kind, from: target.from };
}

function normalizeSelector(selector: Selector): Selector {
  return {
    kind: selector.kind,
    symbols: [...selector.symbols],
    ...(selector.rank === undefined ? {} : { rank: selector.rank }),
    frozen: selector.frozen,
    ...(selector.resolvedAt === undefined ? {} : { resolvedAt: selector.resolvedAt }),
  };
}

function normalizeIntent(intent: Intent): Intent {
  return {
    id: intent.id,
    ...(intent.requestId === undefined ? {} : { requestId: intent.requestId }),
    target: normalizeTarget(intent.target),
    selector: normalizeSelector(intent.selector),
    kinds: [...intent.kinds],
    tfs: [...intent.tfs],
    createdAt: intent.createdAt,
  };
}

function normalizeFile(file: IntentsFile): IntentsFile {
  return { version: 1, revision: file.revision, intents: file.intents.map(normalizeIntent) };
}

function isErrno(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === code;
}

/** 读文本；只有 ENOENT 当「没有」，其余错误照实抛。 */
async function readTextIfExists(path: string): Promise<string | undefined> {
  return readFile(path, 'utf8').catch((error: unknown) => {
    if (isErrno(error, 'ENOENT')) return undefined;
    throw error;
  });
}

/**
 * 读 Intent 文件。
 *
 * 文件不存在 → `{ version: 1, revision: 0, intents: [] }`（不落盘、不建目录）。
 * 存在但读不懂 → 抛 {@link IntentsCorruptError}，**不**回落成空文件。
 * 形状合法但带未知字段时照读，未知字段被丢弃（读回的是规范形状）。
 */
export async function readIntents(root: string): Promise<IntentsFile> {
  const path = intentsPath(root);
  const raw = await readTextIfExists(path);
  if (raw === undefined) return emptyFile();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new IntentsCorruptError(path, `JSON 解析失败：${(error as Error).message}`);
  }
  const problem = fileProblem(parsed);
  if (problem !== undefined) throw new IntentsCorruptError(path, problem);
  return normalizeFile(parsed as IntentsFile);
}

/**
 * 写 Intent 文件：`expectedRevision` 不匹配抛 {@link IntentConflictError}；
 * 成功后 `revision + 1`。
 *
 * 入参的 `revision` **被忽略**（由 CAS 结果决定），形状不合法抛 `TypeError`，
 * 且在任何磁盘动作之前就抛 —— 不能把一份坏数据写进去、再让下一次读不出来。
 * 原子替换：tmp → fsync → rename。
 */
export async function writeIntents(
  root: string,
  file: IntentsFile,
  expectedRevision?: number,
): Promise<IntentsFile> {
  const current = await readIntents(root);
  if (expectedRevision !== undefined && expectedRevision !== current.revision) {
    throw new IntentConflictError(expectedRevision, current.revision);
  }
  const problem = fileProblem(file);
  if (problem !== undefined) throw new TypeError(`lake: Intent 文件形状不合法（${problem}）`);
  const next: IntentsFile = {
    version: 1,
    revision: current.revision + 1,
    intents: normalizeFile(file).intents,
  };
  const target = intentsPath(root);
  await mkdir(dirname(target), { recursive: true });
  const tmp = `${target}.tmp`;
  await writeFile(tmp, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  const handle = await open(tmp, 'r+');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(tmp, target);
  return next;
}

/**
 * 建一条 Intent，返回它和**写后**的 revision。
 *
 * `requestId` 命中已有 Intent 时直接返回那一条（不写盘、revision 不变）—— 这是
 * HTTP 重试的幂等保证，不是「输入校验后去重」：相同 requestId 的不同输入也返回旧的。
 * 读-改-写整段在进程内互斥链里，所以并发创建不会互相把 CAS 撞掉。
 */
export async function createIntent(
  root: string,
  input: Omit<Intent, 'id' | 'createdAt'>,
  now: number,
): Promise<{ intent: Intent; revision: number }> {
  const requestId = requestIdProblem(input.requestId);
  if (requestId !== undefined) throw new TypeError(`lake: Intent 输入不合法（${requestId}）`);
  const target = targetProblem(input.target);
  if (target !== undefined) throw new TypeError(`lake: Intent 输入不合法（${target}）`);
  const selector = selectorProblem(input.selector);
  if (selector !== undefined) throw new TypeError(`lake: Intent 输入不合法（${selector}）`);
  const kinds = kindsProblem(input.kinds);
  if (kinds !== undefined) throw new TypeError(`lake: Intent 输入不合法（${kinds}）`);
  const tfs = tfsProblem(input.tfs);
  if (tfs !== undefined) throw new TypeError(`lake: Intent 输入不合法（${tfs}）`);
  if (!isTimestamp(now)) throw new TypeError('lake: Intent 输入不合法（createdAt 不是整数毫秒）');

  return withSeriesLock(intentsPath(root), async () => {
    const current = await readIntents(root);
    if (input.requestId !== undefined) {
      const existing = current.intents.find((intent) => intent.requestId === input.requestId);
      if (existing !== undefined) return { intent: existing, revision: current.revision };
    }
    const intent = normalizeIntent({
      id: `in_${randomUUID()}`,
      ...(input.requestId === undefined ? {} : { requestId: input.requestId }),
      target: input.target,
      selector: input.selector,
      kinds: input.kinds,
      tfs: input.tfs,
      createdAt: now,
    });
    const next = await writeIntents(
      root,
      { version: 1, revision: current.revision, intents: [...current.intents, intent] },
      current.revision,
    );
    return { intent, revision: next.revision };
  });
}
