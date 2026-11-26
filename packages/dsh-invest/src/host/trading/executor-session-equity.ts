/**
 * 执行会话的权益采样：按账户把「读到账户快照的时刻」落成一条 JSONL。
 *
 * 曲线是账户的事实，不拿成交重算——入金/出金、资金费率与手续费都会让重算对不上。
 * 采样点带 `agentSessionId`：多 agent 连同一会话时，界面可以按 agent 看各自在线期间的段。
 *
 * @module dsh-invest/host/trading/executor-session-equity
 */

import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/** 一条采样点；`EquityPoint` 的 wire 形状 = 去掉 `accountId`/`agentSessionId`。 */
export interface ExecutorEquityPoint {
  readonly at: number;
  readonly accountId: string;
  readonly agentSessionId?: string;
  readonly equity: number;
  readonly cash: number;
  readonly positionsValue: number;
}

/** 读取过滤。`agent`/`account` 省略 = 全部；同一 `at` 的多账户点由调用方聚合。 */
export interface ExecutorEquityQuery {
  readonly agent?: string;
  readonly account?: string;
  readonly limit?: number;
}

export interface ExecutorSessionEquityStore {
  /** 追加采样点；按账户节流（同一账户在 `minIntervalMs` 内只留一条）。 */
  sample(executorSessionId: string, points: readonly ExecutorEquityPoint[]): Promise<void>;
  /** 按时间升序读回；`limit` 取最后 N 条。 */
  read(executorSessionId: string, query?: ExecutorEquityQuery): Promise<readonly ExecutorEquityPoint[]>;
}

export interface ExecutorSessionEquityOptions {
  /** 会话的采样文件路径。 */
  readonly fileOf: (executorSessionId: string) => string;
  readonly now?: () => number;
  readonly minIntervalMs?: number;
  readonly maxPoints?: number;
}

const DEFAULT_MIN_INTERVAL_MS = 15_000;
const DEFAULT_MAX_POINTS = 20_000;
const DEFAULT_LIMIT = 500;

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** 一行 JSON 收成采样点；坏行/缺字段一律丢掉。 */
function pointOf(raw: unknown): ExecutorEquityPoint | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const record = raw as Record<string, unknown>;
  const at = finiteNumber(record['at']);
  const equity = finiteNumber(record['equity']);
  const cash = finiteNumber(record['cash']);
  const positionsValue = finiteNumber(record['positionsValue']);
  const accountId = record['accountId'];
  if (at === undefined || equity === undefined || cash === undefined || positionsValue === undefined) return undefined;
  if (typeof accountId !== 'string' || accountId === '') return undefined;
  const agentSessionId = record['agentSessionId'];
  return {
    at,
    accountId,
    ...(typeof agentSessionId === 'string' && agentSessionId !== '' ? { agentSessionId } : {}),
    equity,
    cash,
    positionsValue,
  };
}

function clampLimit(value: number | undefined): number {
  if (value === undefined || !Number.isInteger(value) || value <= 0) return DEFAULT_LIMIT;
  return Math.min(value, DEFAULT_MAX_POINTS);
}

/**
 * 建一个采样存储。
 * @param options - 文件路径、时钟与节流/上限。
 * @returns 采样与读取面。
 */
export function createExecutorSessionEquityStore(
  options: ExecutorSessionEquityOptions,
): ExecutorSessionEquityStore {
  const now = options.now ?? Date.now;
  const minIntervalMs = options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS;
  const maxPoints = options.maxPoints ?? DEFAULT_MAX_POINTS;
  /** 每个会话、每个账户最后一次写入的时刻。 */
  const lastAt = new Map<string, Map<string, number>>();
  /** 已写行数（首次采样时从文件数一次）。 */
  const counts = new Map<string, number>();
  /** 同一会话的写入串行，避免两次 append 交错。 */
  const chains = new Map<string, Promise<void>>();

  const fileOf = (executorSessionId: string): string => options.fileOf(executorSessionId);

  const linesOf = async (file: string): Promise<string[]> => {
    try {
      return (await readFile(file, 'utf8')).split('\n').filter((line) => line.trim() !== '');
    } catch {
      return [];
    }
  };

  const countOf = async (executorSessionId: string, file: string): Promise<number> => {
    const cached = counts.get(executorSessionId);
    if (cached !== undefined) return cached;
    const total = (await linesOf(file)).length;
    counts.set(executorSessionId, total);
    return total;
  };

  /** 超过上限时只留最后 `maxPoints` 行；写临时文件再 rename，读方不会看到半份。 */
  const trim = async (executorSessionId: string, file: string): Promise<void> => {
    const lines = await linesOf(file);
    if (lines.length <= maxPoints) {
      counts.set(executorSessionId, lines.length);
      return;
    }
    const kept = lines.slice(-maxPoints);
    const temporary = `${file}.tmp`;
    await writeFile(temporary, `${kept.join('\n')}\n`, 'utf8');
    await rename(temporary, file);
    counts.set(executorSessionId, kept.length);
  };

  const serialized = (executorSessionId: string, work: () => Promise<void>): Promise<void> => {
    const previous = chains.get(executorSessionId) ?? Promise.resolve();
    const next = previous.then(work, work);
    const tail = next.then(() => undefined, () => undefined);
    chains.set(executorSessionId, tail);
    void tail.then(() => {
      if (chains.get(executorSessionId) === tail) chains.delete(executorSessionId);
    });
    return next;
  };

  return {
    async sample(executorSessionId, points) {
      const file = fileOf(executorSessionId);
      const at = now();
      const perAccount = lastAt.get(executorSessionId) ?? new Map<string, number>();
      const fresh = points.filter((point) => {
        if (!Number.isFinite(point.equity) || point.accountId === '') return false;
        const last = perAccount.get(point.accountId);
        return last === undefined || at - last >= minIntervalMs;
      });
      if (fresh.length === 0) return;
      for (const point of fresh) perAccount.set(point.accountId, at);
      lastAt.set(executorSessionId, perAccount);
      await serialized(executorSessionId, async () => {
        await mkdir(dirname(file), { recursive: true }).catch(() => undefined);
        const body = `${fresh.map((point) => JSON.stringify(point)).join('\n')}\n`;
        try {
          await appendFile(file, body, 'utf8');
        } catch {
          return;
        }
        const count = (await countOf(executorSessionId, file)) + fresh.length;
        counts.set(executorSessionId, count);
        if (count > maxPoints) await trim(executorSessionId, file).catch(() => undefined);
      });
    },

    async read(executorSessionId, query = {}) {
      const file = fileOf(executorSessionId);
      const rows = (await linesOf(file)).flatMap((line) => {
        try {
          const point = pointOf(JSON.parse(line));
          return point === undefined ? [] : [point];
        } catch {
          return [];
        }
      });
      const kept = rows.filter((point) =>
        (query.agent === undefined || point.agentSessionId === query.agent)
        && (query.account === undefined || point.accountId === query.account));
      return kept.slice(-clampLimit(query.limit));
    },
  };
}
