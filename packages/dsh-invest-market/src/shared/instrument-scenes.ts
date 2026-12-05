/**
 * 标的详情页的场景声明（应用拥有语义，provider 只自荐）。
 *
 * 这一组场景解决的是**同义源的选源问题**：同一个「某指数的成分股」有 5 家源，
 * 选谁、失败换谁、空态怎么算，全部由核心的场景运行时记账（打分、粘滞、熔断、
 * `unconfigured` 隐藏）。**客户端不再自己排来源顺序** —— 那件事以前写在
 * `use-detail-sources.ts` 里，现在删了。
 *
 * @module dsh-invest-market/shared/instrument-scenes
 */

import type { SceneDeclaration } from 'dsh-invest';
import { scenePath } from './scene-title.ts';

/** 指数成分股。 */
export const SCENE_INDEX_CONSTITUENTS = 'instrument:index-constituents';

/** 场景版本；载荷形状变化时 +1。 */
export const INSTRUMENT_SCENE_VERSION = 1;

/** 个股财务（年报口径的营收/净利/ROE）。 */
export const SCENE_FINANCIALS = 'instrument:financials';

/** 个股分红。 */
export const SCENE_DIVIDEND = 'instrument:dividend';

/**
 * 成分股的一行。
 *
 * 故意写成**超集**：东财/新浪给 `market`（东财 `f13`：1=沪、0=深北），
 * 中证/国证给 `exchange`（交易所原文），理杏仁只给代码与名称。三家都能通过同一条
 * 校验，消费方按「有 `exchange` 用它、没有就用 `market`」渲染。
 */
export interface ConstituentRow {
  readonly code: string;
  readonly name: string;
  /** 东财/新浪的 `market`：1 = 沪，0 = 深/北。 */
  readonly market?: number;
  /** 官方来源的交易所原文（`上海证券交易所` / `深圳证券交易所` / `北京证券交易所`）。 */
  readonly exchange?: string;
  /** 权重百分数（`0.498` 表示 0.498%）。 */
  readonly weightPercent?: number;
  /** 纳入日期 `YYYY-MM-DD`。 */
  readonly includedAt?: string;
}

/** `instrument:index-constituents` 的载荷。 */
export interface IndexConstituentsPayload {
  /** 6 位指数代码。 */
  readonly index: string;
  readonly rows: readonly ConstituentRow[];
}

/** 校验：`index` 非空；`rows` 每行有 code/name，可选字段有值时类型正确。 */
export function validateIndexConstituents(data: unknown): true | string {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return '载荷不是对象';
  const payload = data as Record<string, unknown>;
  if (typeof payload['index'] !== 'string' || payload['index'].trim() === '') return 'index 不是字符串';
  if (!Array.isArray(payload['rows'])) return 'rows 不是数组';
  for (const row of payload['rows']) {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) return 'rows 的元素不是对象';
    const one = row as Record<string, unknown>;
    if (typeof one['code'] !== 'string' || one['code'].trim() === '') return 'row.code 不是字符串';
    if (typeof one['name'] !== 'string' || one['name'].trim() === '') return 'row.name 不是字符串';
    if (one['market'] !== undefined && (typeof one['market'] !== 'number' || !Number.isFinite(one['market']))) {
      return 'row.market 不是有限数';
    }
    if (one['exchange'] !== undefined && typeof one['exchange'] !== 'string') return 'row.exchange 不是字符串';
    if (one['weightPercent'] !== undefined
      && (typeof one['weightPercent'] !== 'number' || !Number.isFinite(one['weightPercent']))) {
      return 'row.weightPercent 不是有限数';
    }
    if (one['includedAt'] !== undefined && typeof one['includedAt'] !== 'string') return 'row.includedAt 不是字符串';
  }
  return true;
}

/**
 * 详情页的场景声明。
 *
 * `order` 是先验顺序（原主源在前）：东财覆盖面最广，中证/国证是官方文件但只认自己的
 * 指数号段，新浪做兜底，理杏仁需要 Token。
 */
export const INSTRUMENT_SCENES: readonly SceneDeclaration[] = [
  {
    id: SCENE_INDEX_CONSTITUENTS,
    version: INSTRUMENT_SCENE_VERSION,
    title: scenePath('index', { zh: '指数成分股', en: 'Index constituents' }),
    validate: validateIndexConstituents,
    order: [
      'eastmoney:index-constituents',
      'cnindex:csi-constituents',
      'cnindex:cni-constituents',
      'sina:index-constituents',
      'lixinger:index-constituents',
    ],
  },
  {
    id: SCENE_FINANCIALS,
    version: INSTRUMENT_SCENE_VERSION,
    title: scenePath('index', { zh: '个股财务', en: 'Company financials' }),
    validate: validateFinancials,
    // 理杏仁的字段最全（ROE/扣非），TuShare 是免费兜底；两家都只覆盖 A 股。
    order: ['lixinger:company-financials', 'tushare:financials'],
  },
  {
    id: SCENE_DIVIDEND,
    version: INSTRUMENT_SCENE_VERSION,
    title: scenePath('index', { zh: '个股分红', en: 'Company dividends' }),
    validate: validateDividend,
    order: ['lixinger:company-dividend', 'tushare:dividend'],
  },
];

/** 一个报告期。 */
export interface FinancialPeriod {
  /** 报告期（`2026-09-30`）。 */
  readonly period: string;
  readonly revenue?: number;
  readonly netProfit?: number;
  readonly roePercent?: number;
  readonly eps?: number;
}

/** `instrument:financials` 的载荷。 */
export interface FinancialsPayload {
  /** 6 位代码。 */
  readonly ticker: string;
  readonly rows: readonly FinancialPeriod[];
}

/** 一次分红。 */
export interface DividendRow {
  /** 除权除息日；没有时退回报告期。 */
  readonly date: string;
  readonly exDate?: string;
  /** 每股股息（元）。 */
  readonly dividendPerShare?: number;
  /** 分红总额（元）。 */
  readonly dividendAmount?: number;
  /** 港股/部分 A 股的原始说明。 */
  readonly content?: string;
}

/** `instrument:dividend` 的载荷。 */
export interface DividendPayload {
  readonly ticker: string;
  readonly rows: readonly DividendRow[];
}

/** 校验财务：`ticker` 非空、`rows` 每行有 period，可选数值有值必须是有限数。 */
export function validateFinancials(data: unknown): true | string {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return '载荷不是对象';
  const payload = data as Record<string, unknown>;
  if (typeof payload['ticker'] !== 'string' || payload['ticker'].trim() === '') return 'ticker 不是字符串';
  if (!Array.isArray(payload['rows'])) return 'rows 不是数组';
  for (const row of payload['rows']) {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) return 'rows 的元素不是对象';
    const one = row as Record<string, unknown>;
    if (typeof one['period'] !== 'string' || one['period'].trim() === '') return 'row.period 不是字符串';
    for (const field of ['revenue', 'netProfit', 'roePercent', 'eps'] as const) {
      const value = one[field];
      if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value))) {
        return `row.${field} 不是有限数`;
      }
    }
  }
  return true;
}

/** 校验分红：`ticker` 非空、`rows` 每行有 date，可选数值有值必须是有限数。 */
export function validateDividend(data: unknown): true | string {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return '载荷不是对象';
  const payload = data as Record<string, unknown>;
  if (typeof payload['ticker'] !== 'string' || payload['ticker'].trim() === '') return 'ticker 不是字符串';
  if (!Array.isArray(payload['rows'])) return 'rows 不是数组';
  for (const row of payload['rows']) {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) return 'rows 的元素不是对象';
    const one = row as Record<string, unknown>;
    if (typeof one['date'] !== 'string' || one['date'].trim() === '') return 'row.date 不是字符串';
    if (one['exDate'] !== undefined && typeof one['exDate'] !== 'string') return 'row.exDate 不是字符串';
    if (one['content'] !== undefined && typeof one['content'] !== 'string') return 'row.content 不是字符串';
    for (const field of ['dividendPerShare', 'dividendAmount'] as const) {
      const value = one[field];
      if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value))) {
        return `row.${field} 不是有限数`;
      }
    }
  }
  return true;
}
