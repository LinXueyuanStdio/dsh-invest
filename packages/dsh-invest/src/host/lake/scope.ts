/**
 * 旧订阅文件（`subscriptions.json`）：机器级、带 revision、原子替换。
 *
 * **这里只剩迁移与一次性清理的读者**：路由的 PUT 已下线（410），旧文件在启动时由
 * `migrate.ts` 折成 follow Intent 并改名归档。保留这份形状是为了读懂已有用户的盘上数据。
 * `revision` 仍是 compare-and-swap 的语义，但写侧现在只剩一次性清理（`init.ts` 对旧默认
 * 订阅的清空）。读即订阅的自动写入口已随旧同步路径一起删除。
 *
 * @module dsh-invest/host/lake/scope
 */

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { DATA_KINDS, TIMEFRAMES, type DataKind, type Timeframe } from './types.ts';

/** 一条订阅。 */
export interface ScopeEntry {
  readonly venue: string;
  readonly marketType: string;
  readonly symbols: readonly string[] | '*';
  readonly kinds: readonly DataKind[];
  readonly tf: readonly Timeframe[];
  readonly since: string;
  readonly order?: 'quoteVolume';
  /**
   * `true` = 旧「读即订阅」时代自动加的派生条目，不是用户在界面上写的。
   * 迁移时这类条目不落成永久 follow Intent（它们十分钟不读就该退）。
   */
  readonly auto?: true;
}

/** 订阅文件。 */
export interface ScopeFile {
  readonly version: 1;
  readonly revision: number;
  readonly subscriptions: readonly ScopeEntry[];
}

/** revision 冲突。 */
export class ScopeConflictError extends Error {
  constructor(readonly expected: number, readonly actual: number) {
    super(`lake: 订阅 revision 冲突（期望 ${expected}，实际 ${actual}）`);
    this.name = 'ScopeConflictError';
  }
}

/**
 * 缺省订阅:**空**。
 *
 * 原先是「binance/usdm 全市场 × 5m + 1h × 最近 90 天」—— 那是 ≈1000 条序列的常驻
 * 采集,而实际被读的只有个位数。订阅文件退役后默认就是空：要采什么由 Intent 决定。
 */
export const DEFAULT_SCOPE: ScopeFile = {
  version: 1,
  revision: 1,
  subscriptions: [],
};

const RELATIVE = /^-(\d+)([dwy])$/;
const DAY = 86_400_000;

/** `-90d` / `-2y` / ISO 日期 → 毫秒；非法返回 `undefined`。 */
export function sinceToMs(since: string, now: number): number | undefined {
  const relative = RELATIVE.exec(since.trim());
  if (relative !== null) {
    const amount = Number(relative[1]);
    const unit = relative[2] === 'd' ? DAY : relative[2] === 'w' ? 7 * DAY : 365 * DAY;
    return now - amount * unit;
  }
  const parsed = Date.parse(since);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function isKind(value: unknown): value is DataKind {
  return typeof value === 'string' && (DATA_KINDS as readonly string[]).includes(value);
}

function isTimeframe(value: unknown): value is Timeframe {
  return typeof value === 'string' && (TIMEFRAMES as readonly string[]).includes(value);
}

/** 结构校验；不抛，失败返回 `undefined`。 */
export function validateScope(value: unknown): ScopeFile | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const file = value as Record<string, unknown>;
  if (file['version'] !== 1) return undefined;
  if (typeof file['revision'] !== 'number' || !Number.isInteger(file['revision'])) return undefined;
  if (!Array.isArray(file['subscriptions'])) return undefined;
  const subscriptions: ScopeEntry[] = [];
  for (const raw of file['subscriptions']) {
    if (typeof raw !== 'object' || raw === null) return undefined;
    const entry = raw as Record<string, unknown>;
    if (typeof entry['venue'] !== 'string' || entry['venue'] === '') return undefined;
    if (typeof entry['marketType'] !== 'string' || entry['marketType'] === '') return undefined;
    if (typeof entry['since'] !== 'string' || entry['since'] === '') return undefined;
    const symbols = entry['symbols'];
    if (symbols !== '*' && (!Array.isArray(symbols) || symbols.some((s) => typeof s !== 'string' || s === ''))) {
      return undefined;
    }
    const kinds = entry['kinds'];
    if (!Array.isArray(kinds) || kinds.length === 0 || !kinds.every(isKind)) return undefined;
    const tf = entry['tf'];
    if (!Array.isArray(tf) || tf.length === 0 || !tf.every(isTimeframe)) return undefined;
    const order = entry['order'];
    if (order !== undefined && order !== 'quoteVolume') return undefined;
    subscriptions.push({
      venue: entry['venue'],
      marketType: entry['marketType'],
      symbols: symbols as readonly string[] | '*',
      kinds: kinds as readonly DataKind[],
      tf: tf as readonly Timeframe[],
      since: entry['since'],
      ...(order === undefined ? {} : { order }),
      ...(entry['auto'] === true ? { auto: true as const } : {}),
    });
  }
  return { version: 1, revision: file['revision'], subscriptions };
}

function scopePath(root: string): string {
  return join(root, '_meta', 'subscriptions.json');
}

/** 读订阅；缺失/坏文件回落默认。 */
export async function readScope(root: string): Promise<ScopeFile> {
  const raw = await readFile(scopePath(root), 'utf8').catch(() => undefined);
  if (raw === undefined) return DEFAULT_SCOPE;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return DEFAULT_SCOPE;
  }
  return validateScope(parsed) ?? DEFAULT_SCOPE;
}

/**
 * 写订阅：`expectedRevision` 不匹配抛 {@link ScopeConflictError}；成功后 `revision + 1`。
 * 原子替换（tmp + fsync + rename）。
 */
export async function writeScope(
  root: string,
  scope: ScopeFile,
  expectedRevision?: number,
): Promise<ScopeFile> {
  const current = await readScope(root);
  if (expectedRevision !== undefined && expectedRevision !== current.revision) {
    throw new ScopeConflictError(expectedRevision, current.revision);
  }
  const next: ScopeFile = { ...scope, version: 1, revision: current.revision + 1 };
  const dir = join(root, '_meta');
  await mkdir(dir, { recursive: true });
  const target = scopePath(root);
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
