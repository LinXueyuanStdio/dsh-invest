/**
 * A 股「限售解禁日历」场景：未来窗口内按解禁日升序的限售解禁批次。
 *
 * 载荷与 `eastmoney:lockup` 同形；同花顺、新浪的行先经各自 adapt 摊平到这一份形状。
 * 解禁股数统一成**股**、市值统一成**元**、占比统一成**占总股本百分数** —— 上游三家的
 * 单位各不相同（万股 / 亿元 / 百分数小数），归一放在 provider 侧。
 *
 * @module dsh-invest-market/shared/lockup-scene
 */

import type { SceneDeclaration } from 'dsh-invest';
import { scenePath } from './scene-title.ts';

/** A 股限售解禁日历。 */
export const SCENE_LOCKUP = 'market:a-share-lockup';

/** 场景版本；载荷形状变化时 +1。 */
export const LOCKUP_SCENE_VERSION = 1;

/** 一批解禁。 */
export interface LockupRow {
  /** 6 位代码。 */
  readonly ticker: string;
  readonly name: string;
  /** 解禁日 `YYYY-MM-DD`。 */
  readonly date: string;
  /** 限售类型（首发原股东限售股份 / 定向增发机构配售股份 …）。 */
  readonly type?: string;
  /** 本次解禁股数（股）。 */
  readonly shares?: number;
  /** 实际可流通股数（股）；比 `shares` 更贴近真实抛压。 */
  readonly ableShares?: number;
  /** 本次解禁股数对应的市值（元）。 */
  readonly marketCap?: number;
  /** 实际可流通股数对应的市值（元）。 */
  readonly ableMarketCap?: number;
  /** 占总股本比例（百分数，`15.92` 即 15.92%）。 */
  readonly ratioPct?: number;
  /** 涉及股东数。 */
  readonly holders?: number;
  /** 上游标注「是否为实际值」；三家只有同花顺给。 */
  readonly confirmed?: boolean;
  /** 上市批次（新浪给）。 */
  readonly batch?: number;
  /** 公告日期 `YYYY-MM-DD`（新浪给）。 */
  readonly annDate?: string;
}

/** `market:a-share-lockup` 的载荷。 */
export interface LockupPayload {
  /** 窗口起点 `YYYY-MM-DD`。 */
  readonly from: string;
  /** 窗口终点 `YYYY-MM-DD`。 */
  readonly to: string;
  /** 窗口内的批次数（可能大于 `rows`）。 */
  readonly count: number;
  readonly rows: readonly LockupRow[];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** 校验：窗口是日期、票是 6 位代码、可选数值都是有限数。 */
export function validateLockup(data: unknown): true | string {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return '载荷不是对象';
  const payload = data as Record<string, unknown>;
  if (typeof payload['from'] !== 'string' || !DAY.test(payload['from'])) return 'from 不是日期';
  if (typeof payload['to'] !== 'string' || !DAY.test(payload['to'])) return 'to 不是日期';
  if (typeof payload['count'] !== 'number' || !Number.isFinite(payload['count'])) return 'count 不是有限数';
  if (!Array.isArray(payload['rows'])) return 'rows 不是数组';
  for (const raw of payload['rows']) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return 'rows 的元素不是对象';
    const row = raw as Record<string, unknown>;
    if (typeof row['ticker'] !== 'string' || !/^\d{6}$/.test(row['ticker'])) return 'row.ticker 不是 6 位代码';
    if (typeof row['name'] !== 'string' || row['name'].trim() === '') return 'row.name 不是字符串';
    if (typeof row['date'] !== 'string' || !DAY.test(row['date'])) return 'row.date 不是日期';
    for (const field of ['shares', 'ableShares', 'marketCap', 'ableMarketCap', 'ratioPct', 'holders', 'batch'] as const) {
      const value = row[field];
      if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value))) {
        return `row.${field} 不是有限数`;
      }
    }
    if (row['type'] !== undefined && typeof row['type'] !== 'string') return 'row.type 不是字符串';
    if (row['annDate'] !== undefined && (typeof row['annDate'] !== 'string' || !DAY.test(row['annDate']))) {
      return 'row.annDate 不是日期';
    }
    if (row['confirmed'] !== undefined && typeof row['confirmed'] !== 'boolean') return 'row.confirmed 不是布尔值';
  }
  return true;
}

/** 东财口径覆盖最全（类型、可流通股数、股东数）；新浪、同花顺依次兜底。 */
export const LOCKUP_SCENES: readonly SceneDeclaration[] = [
  {
    id: SCENE_LOCKUP,
    version: LOCKUP_SCENE_VERSION,
    title: scenePath('a-share', { zh: '限售解禁日历', en: 'Lock-up expiry calendar' }),
    validate: validateLockup,
    budgetMs: 12_000,
    order: ['eastmoney:lockup', 'sina:lockup', 'ths:lockup'],
  },
];
