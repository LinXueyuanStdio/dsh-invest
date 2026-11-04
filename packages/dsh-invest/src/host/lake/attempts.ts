/**
 * 尝试日志：append-only JSONL，`_meta/attempts.jsonl`。
 *
 * 一条 attempt 记「这段区间试过、结果是什么」，一条 retry 记「用户按了重试」。
 * 日志只追加，不修改已写的事实；retry 靠时间戳把计数重新开始，历史保留。
 *
 * 三处刻意的取舍：
 *
 * 1. **只有致命错误才落成 `outcome:'error'`**。限流 / 瞬时故障是退避状态，不是
 *    关于这个窗口的事实 —— 把一次 429 也写进来，{@link blockedWindows} 会把一个
 *    完全正常的窗口永久标记为不可用。调度器必须在 `classifyError` 之后只追加 fatal。
 * 2. **未写完的尾行容错**。`appendFile` 不是原子操作，崩溃可能截出半行；那半条事件
 *    从未发生，跳过它，而不是让整份日志读不出来。已换行的坏行仍然照实抛
 *    {@link AttemptsCorruptError}。下一次 append 会先原子重写掉尾部残片
 *    （见 {@link repairTornTail}），否则后续追加会黏在半行后面，把日志永久弄坏。
 * 3. **`blockedWindows` 只看 `at >= sinceRetry`**。retry 事件本身不带 seriesId，
 *    无法在纯函数里按序列过滤 —— 调用方从该 Intent 最近一次 retry 算出 horizon
 *    传进来。
 *
 * @module dsh-invest/host/lake/attempts
 */

import { appendFile, mkdir, open, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { mergeSegments, type Segment } from './segments.ts';
import { withSeriesLock } from './serial.ts';

/** 一次尝试的结果。`error` 只用于**致命**错误（见模块注释）。 */
export type AttemptOutcome = 'bars' | 'empty' | 'error';

/** `appendAttempt` 的入参。 */
export interface AttemptInput {
  readonly intentId: string;
  readonly seriesId: string;
  readonly from: number;
  readonly to: number;
  readonly at: number;
  readonly outcome: AttemptOutcome;
  readonly code?: string;
}

/** 一条尝试事实。 */
export interface AttemptRecord {
  readonly type: 'attempt';
  readonly intentId: string;
  readonly seriesId: string;
  readonly from: number;
  readonly to: number;
  readonly at: number;
  readonly outcome: AttemptOutcome;
  readonly code?: string;
}

/** 一条重试事件：不删除历史，只把「当前计数」从 `at` 重新开始。 */
export interface RetryRecord {
  readonly type: 'retry';
  readonly intentId: string;
  readonly at: number;
}

/** 日志里的一行。 */
export type AttemptEvent = AttemptRecord | RetryRecord;

/** 盘上的尝试日志读不懂（已换行的坏行）。 */
export class AttemptsCorruptError extends Error {
  constructor(readonly path: string, readonly reason: string, readonly line?: number) {
    super(
      `lake: 尝试日志损坏（${path}${line === undefined ? '' : ` 第 ${line} 行`}）：${reason}`,
    );
    this.name = 'AttemptsCorruptError';
  }
}

/** 盘上位置；导出是为了让路由/修复代码不必再拼一遍 `_meta`。 */
export function attemptsPath(root: string): string {
  return join(root, '_meta', 'attempts.jsonl');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

function isName(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function isOutcome(value: unknown): value is AttemptOutcome {
  return value === 'bars' || value === 'empty' || value === 'error';
}

const ATTEMPT_KEYS: ReadonlySet<string> = new Set([
  'type', 'intentId', 'seriesId', 'from', 'to', 'at', 'outcome', 'code',
]);
const ATTEMPT_INPUT_KEYS: ReadonlySet<string> = new Set([
  'intentId', 'seriesId', 'from', 'to', 'at', 'outcome', 'code',
]);
const RETRY_KEYS: ReadonlySet<string> = new Set(['type', 'intentId', 'at']);

function extraKey(raw: Record<string, unknown>, allowed: ReadonlySet<string>): string | undefined {
  return Object.keys(raw).find((key) => !allowed.has(key));
}

function attemptFieldsProblem(raw: Record<string, unknown>): string | undefined {
  if (!isName(raw['intentId'])) return 'intentId 不是非空字符串';
  if (!isName(raw['seriesId'])) return 'seriesId 不是非空字符串';
  if (!isTimestamp(raw['from'])) return 'from 不是整数毫秒';
  if (!isTimestamp(raw['to'])) return 'to 不是整数毫秒';
  if (raw['to'] < raw['from']) return 'to 小于 from';
  if (!isTimestamp(raw['at'])) return 'at 不是整数毫秒';
  if (!isOutcome(raw['outcome'])) return `outcome 不认识：${String(raw['outcome'])}`;
  if (raw['code'] !== undefined && !isName(raw['code'])) return 'code 不是非空字符串';
  return undefined;
}

function attemptProblem(raw: unknown): string | undefined {
  if (!isRecord(raw)) return '不是对象';
  const extra = extraKey(raw, ATTEMPT_KEYS);
  if (extra !== undefined) return `有多余字段 ${extra}`;
  if (raw['type'] !== 'attempt') return 'type 不是 attempt';
  return attemptFieldsProblem(raw);
}

/** `appendAttempt` 的入参没有 `type`（由存储补），所以单独一套键集合。 */
function attemptInputProblem(raw: unknown): string | undefined {
  if (!isRecord(raw)) return '不是对象';
  const extra = extraKey(raw, ATTEMPT_INPUT_KEYS);
  if (extra !== undefined) return `有多余字段 ${extra}`;
  return attemptFieldsProblem(raw);
}

function retryProblem(raw: unknown): string | undefined {
  if (!isRecord(raw)) return '不是对象';
  const extra = extraKey(raw, RETRY_KEYS);
  if (extra !== undefined) return `有多余字段 ${extra}`;
  if (raw['type'] !== 'retry') return 'type 不是 retry';
  if (!isName(raw['intentId'])) return 'intentId 不是非空字符串';
  if (!isTimestamp(raw['at'])) return 'at 不是整数毫秒';
  return undefined;
}

function eventProblem(raw: unknown): string | undefined {
  if (!isRecord(raw)) return '不是对象';
  const type = raw['type'];
  if (type === 'attempt') return attemptProblem(raw);
  if (type === 'retry') return retryProblem(raw);
  return `type 不认识：${String(type)}`;
}

function normalizeEvent(event: AttemptEvent): AttemptEvent {
  if (event.type === 'retry') {
    return { type: 'retry', intentId: event.intentId, at: event.at };
  }
  return {
    type: 'attempt',
    intentId: event.intentId,
    seriesId: event.seriesId,
    from: event.from,
    to: event.to,
    at: event.at,
    outcome: event.outcome,
    ...(event.code === undefined ? {} : { code: event.code }),
  };
}

type ParsedLine =
  | { readonly ok: true; readonly event: AttemptEvent }
  | { readonly ok: false; readonly reason: string };

function parseLine(line: string): ParsedLine {
  if (line.trim() === '') return { ok: false, reason: '空行' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch (error) {
    return { ok: false, reason: `JSON 解析失败：${(error as Error).message}` };
  }
  const problem = eventProblem(parsed);
  if (problem !== undefined) return { ok: false, reason: problem };
  return { ok: true, event: normalizeEvent(parsed as AttemptEvent) };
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
 * 读整份尝试日志（按文件顺序）。
 *
 * 文件不存在 → 空数组。末尾未换行的半行（append 被打断）**跳过**：它从未发生。
 * 其余坏行抛 {@link AttemptsCorruptError} 并带行号；文件原样留在盘上。
 */
export async function readAttempts(root: string): Promise<AttemptEvent[]> {
  const path = attemptsPath(root);
  const raw = await readTextIfExists(path);
  if (raw === undefined || raw === '') return [];
  const terminated = raw.endsWith('\n');
  const lines = raw.split('\n');
  if (terminated) lines.pop();

  const events: AttemptEvent[] = [];
  for (const [index, line] of lines.entries()) {
    const parsed = parseLine(line);
    if (!parsed.ok) {
      if (!terminated && index === lines.length - 1) continue;
      throw new AttemptsCorruptError(path, parsed.reason, index + 1);
    }
    events.push(parsed.event);
  }
  return events;
}

/**
 * 若文件尾部有未换行的残片，返回修好后的完整文本；否则返回 `undefined`。
 *
 * 只缺换行的完整事件是真事实，保留；截断的半行从未发生，丢掉。返回值**总是**
 * 以 `\n` 结尾或不含任何内容，调用方直接接上新的一行即可。
 */
async function repairTornTail(path: string): Promise<string | undefined> {
  const raw = await readTextIfExists(path);
  if (raw === undefined || raw === '' || raw.endsWith('\n')) return undefined;
  const cut = raw.lastIndexOf('\n');
  const tail = raw.slice(cut + 1);
  return parseLine(tail).ok ? `${raw}\n` : raw.slice(0, cut + 1);
}

/** 原子替换（tmp → fsync → rename）；只用于修复残片这种罕见路径。 */
async function writeAtomic(path: string, text: string): Promise<void> {
  const tmp = `${path}.tmp`;
  await writeFile(tmp, text, 'utf8');
  const handle = await open(tmp, 'r+');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(tmp, path);
}

/**
 * 追加一行：正常路径用 `appendFile`；若尾部有残片，先原子重写掉残片再一次写入。
 *
 * 进程内按文件路径串行，所以并发的 append 不会把两行拼在一起；文件不存在时
 * `appendFile` 会创建它（目录先建好）。
 */
async function appendEvent(root: string, event: AttemptEvent): Promise<void> {
  const path = attemptsPath(root);
  const line = `${JSON.stringify(event)}\n`;
  await withSeriesLock(path, async () => {
    await mkdir(dirname(path), { recursive: true });
    const repaired = await repairTornTail(path);
    if (repaired === undefined) {
      await appendFile(path, line, 'utf8');
      return;
    }
    await writeAtomic(path, `${repaired}${line}`);
  });
}

/**
 * 追加一条尝试。
 *
 * 入参在任何磁盘动作之前校验（非法抛 `TypeError`，不会留下半份文件）。`error`
 * 只用于致命错误 —— 见模块注释；可重试错误不进来。
 */
export async function appendAttempt(root: string, input: AttemptInput): Promise<void> {
  const problem = attemptInputProblem(input);
  if (problem !== undefined) throw new TypeError(`lake: 尝试事实不合法（${problem}）`);
  const event: AttemptRecord = {
    type: 'attempt',
    intentId: input.intentId,
    seriesId: input.seriesId,
    from: input.from,
    to: input.to,
    at: input.at,
    outcome: input.outcome,
    ...(input.code === undefined ? {} : { code: input.code }),
  };
  await appendEvent(root, event);
}

/** 追加一条重试事件（不改历史；计数从 `at` 重新开始）。 */
export async function appendRetry(root: string, intentId: string, at: number): Promise<void> {
  const event: RetryRecord = { type: 'retry', intentId, at };
  const problem = retryProblem(event);
  if (problem !== undefined) throw new TypeError(`lake: 重试事件不合法（${problem}）`);
  await appendEvent(root, event);
}

/** 同一窗口连续这么多次 `empty` 就认为该窗口没有数据。 */
const EMPTY_LIMIT = 3;

interface WindowAttempts {
  readonly from: number;
  readonly to: number;
  readonly events: AttemptRecord[];
}

/**
 * 序列上「不该再重生 work」的窗口。
 *
 * 只取 `seriesId` 匹配、`at >= sinceRetry` 的尝试，按 `[from, to]` 分组；同一窗口
 * 内按 `at` 升序（同一毫秒保持文件顺序）判断：
 * - `empty` 连续 3 次 → 该窗口不可用；
 * - 任意一次 `error` → 该窗口不可用（只有致命错误才会写进来）；
 * - `bars` 打断连续计数并清掉 `error`：数据已经到了，这个窗口不再需要 blocked。
 *
 * 返回排序、互不相交的段（`segments.ts` 的闭区间）。
 */
export function blockedWindows(
  attempts: readonly AttemptEvent[],
  seriesId: string,
  sinceRetry: number,
): Segment[] {
  const windows = new Map<string, WindowAttempts>();
  for (const event of attempts) {
    if (event.type !== 'attempt' || event.seriesId !== seriesId || event.at < sinceRetry) continue;
    const key = `${event.from}:${event.to}`;
    const window = windows.get(key);
    if (window === undefined) {
      windows.set(key, { from: event.from, to: event.to, events: [event] });
    } else {
      window.events.push(event);
    }
  }

  const blocked: Segment[] = [];
  for (const { from, to, events } of windows.values()) {
    events.sort((a, b) => a.at - b.at);
    let empties = 0;
    let fatal = false;
    for (const event of events) {
      if (event.outcome === 'empty') {
        empties += 1;
      } else if (event.outcome === 'bars') {
        empties = 0;
        fatal = false;
      } else {
        empties = 0;
        fatal = true;
      }
    }
    if (fatal || empties >= EMPTY_LIMIT) blocked.push([from, to]);
  }
  return mergeSegments(blocked);
}
