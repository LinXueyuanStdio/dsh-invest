/**
 * 上次成功读到的组合视图:挂载时先画它,第一帧到了再覆盖。
 *
 * 它不是数据源:缓存命中只让页面先有东西可画,订阅照常建立。读不到缓存就回到
 * 「正在读取」—— 慢的交易所不该让整页空着。
 *
 * 按工作区存:策略是工作区文件,两个工作区的切片不能互相冒充。
 *
 * @module dsh-invest-asset/client/portfolio-cache
 */

import type { AssetFailure, AssetPortfolio } from './types.ts';

/** 一份可回填的帧。 */
export interface CachedPortfolios {
  readonly portfolios: readonly AssetPortfolio[];
  readonly failures: readonly AssetFailure[];
  /** 那一帧的对时时刻(与页头「更新于」同源)。 */
  readonly updatedAt: number;
}

/** 键里带版本:形状变了就换前缀,不让旧值当成新格式读。 */
const KEY_PREFIX = 'dsh-invest-asset:portfolios:v1:';

function keyOf(workspace: string | undefined): string {
  return `${KEY_PREFIX}${workspace ?? ''}`;
}

/** localStorage 可能被禁用;取不到就当没有缓存。 */
function storageOf(): Storage | null {
  try {
    return (globalThis as { localStorage?: Storage | null }).localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * 读缓存。
 * @param workspace - 工作区绝对路径;缺席时用空键。
 * @returns 上次的帧;没有或形状不认时 undefined。
 */
export function readPortfolioCache(workspace: string | undefined): CachedPortfolios | undefined {
  const storage = storageOf();
  if (storage === null) return undefined;
  let raw: string | null;
  try {
    raw = storage.getItem(keyOf(workspace));
  } catch {
    return undefined;
  }
  if (raw === null) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  return cachedOf(parsed);
}

/**
 * 写缓存。写不进去(配额/禁用)只丢这一次加速。
 * @param workspace - 工作区绝对路径。
 * @param frame - 刚收到的帧。
 */
export function writePortfolioCache(workspace: string | undefined, frame: CachedPortfolios): void {
  const storage = storageOf();
  if (storage === null) return;
  try {
    storage.setItem(keyOf(workspace), JSON.stringify(frame));
  } catch {
    /* 缓存是加速层,不是正确性的一部分 */
  }
}

/** 只收拢展示层会用到的字段;坏一条整份作废,不画半份组合。 */
function cachedOf(value: unknown): CachedPortfolios | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as Record<string, unknown>;
  const updatedAt = record['updatedAt'];
  if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)) return undefined;
  const portfolios = portfoliosOf(record['portfolios']);
  if (portfolios === undefined) return undefined;
  const failures = failuresOf(record['failures']);
  if (failures === undefined) return undefined;
  return { portfolios, failures, updatedAt };
}

function portfoliosOf(value: unknown): readonly AssetPortfolio[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const rows: AssetPortfolio[] = [];
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) return undefined;
    const row = entry as Record<string, unknown>;
    if (typeof row['id'] !== 'string' || typeof row['label'] !== 'string') return undefined;
    if (typeof row['asOf'] !== 'number' || !Number.isFinite(row['asOf'])) return undefined;
    if (!Array.isArray(row['positions'])) return undefined;
    if (typeof row['realizedPnl'] !== 'number' || typeof row['unrealizedPnl'] !== 'number') return undefined;
    const scope = row['scope'];
    if (typeof scope !== 'object' || scope === null) return undefined;
    const kind = (scope as Record<string, unknown>)['kind'];
    if (kind !== 'account' && kind !== 'strategy') return undefined;
    const exposure = row['exposure'];
    if (typeof exposure !== 'object' || exposure === null) return undefined;
    const net = (exposure as Record<string, unknown>)['net'];
    const gross = (exposure as Record<string, unknown>)['gross'];
    if (typeof net !== 'number' || typeof gross !== 'number') return undefined;
    rows.push(row as unknown as AssetPortfolio);
  }
  return rows;
}

function failuresOf(value: unknown): readonly AssetFailure[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const rows: AssetFailure[] = [];
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) return undefined;
    const row = entry as Record<string, unknown>;
    if (typeof row['id'] !== 'string' || typeof row['message'] !== 'string') return undefined;
    rows.push({ id: row['id'], message: row['message'] });
  }
  return rows;
}
