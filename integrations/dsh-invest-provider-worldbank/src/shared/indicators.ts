/**
 * World Bank Open Data API v2 的四个 dataset（指标序列 / 指标目录 / 国家 / 数据库）的
 * 身份、参数与载荷契约。
 *
 * 上游只有一个 `indicator` 轴（如 `NY.GDP.MKTP.CD`）与一个 `country` 轴（ISO 3166-1
 * alpha-3，或世界银行自己的聚合码 `WLD`）。指标按 `source`（数据库 id：2 = WDI、
 * 15 = GEM …）归属；本包不硬编码任何指标代码。
 *
 * @module dsh-invest-provider-worldbank/shared/indicators
 */

import type { SeriesPoint } from './datasets.ts';

/** `worldbank:indicator`：一个指标在一组国家上的时间序列。 */
export const INDICATOR_DATASET = 'worldbank:indicator';

/** `worldbank:indicators`：一个数据库下的指标目录（可按关键字过滤）。 */
export const INDICATORS_DATASET = 'worldbank:indicators';

/** `worldbank:countries`：国家与聚合地区的元数据。 */
export const COUNTRIES_DATASET = 'worldbank:countries';

/** `worldbank:sources`：世界银行的数据库（source）清单。 */
export const SOURCES_DATASET = 'worldbank:sources';

/** 上游根地址。 */
export const API_BASE = 'https://api.worldbank.org/v2';

/** 缺省数据库：World Development Indicators。 */
export const SOURCE_DEFAULT = '2';

/** 数据库 id 的形状（上游是自增数字）。 */
export const SOURCE_PATTERN = /^[1-9]\d{0,2}$/;

/** 一次 read 最多几条序列（国家 × 指标），与 `worldbank:commodities` 的 12 条同量级。 */
export const SERIES_MAX = 12;

/** 指标代码的最大长度。 */
export const INDICATOR_CODE_MAX = 64;

/** 国家代码的最大长度。 */
export const COUNTRY_CODE_MAX = 8;

/** 关键字参数的最大长度。 */
export const QUERY_MAX = 64;

/** 指标序列每条至少一个点。 */
export const LIMIT_MIN = 1;

/** 指标序列每条最多保留 500 个观测。 */
export const LIMIT_MAX = 500;

/** 指标序列缺省保留最新 60 个观测。 */
export const LIMIT_DEFAULT = 60;

/** 指标目录每页条数下限。 */
export const CATALOG_LIMIT_MIN = 1;

/** 指标目录每页条数上限。 */
export const CATALOG_LIMIT_MAX = 200;

/** 指标目录缺省每页条数。 */
export const CATALOG_LIMIT_DEFAULT = 50;

/**
 * 指标目录一次 read 最多扫描多少条上游指标。
 *
 * 上游没有服务端关键字过滤，搜索只能拉整份 source 指标表再筛。WDI 1498 条约 1 MB、
 * 一次请求能取完；Education Statistics 8450 条要 5 页、十几秒，会撞上 dataset 的
 * 8 秒读超时 —— 超过这个数就不支持按关键字搜，直接报 `bad-args`。
 */
export const CATALOG_SCAN_MAX = 2000;

/** 指标数据每次请求的上游分页大小（API 接受 25000）。 */
export const INDICATOR_PAGE_SIZE = 25000;

/** 一次 read 最多从上游收多少行观测（超过就要求缩小查询）。 */
export const INDICATOR_ROWS_MAX = 25000;

/** 序列类 dataset 的轮询下限与读缓存：六小时。 */
export const INDICATOR_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** 目录类 dataset 的轮询下限与读缓存：六小时。 */
export const CATALOG_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** 国家 / 数据库清单的轮询下限与读缓存：一天。 */
export const META_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** 数据的时间粒度。 */
export const GRANULARITIES = ['year', 'quarter', 'month'] as const;

/** 数据的时间粒度：`year`（`YYYY`）/ `quarter`（`YYYY-Qn`）/ `month`（`YYYY-MM`）。 */
export type Granularity = (typeof GRANULARITIES)[number];

/** 上游行里出现的一个引用（国家 / 地区 / 收入组 / 数据库）。 */
export interface NamedRef {
  readonly id: string;
  readonly name: string;
}

/** `worldbank:indicator` 的一条序列。 */
export interface IndicatorReading {
  readonly country: NamedRef;
  readonly indicator: NamedRef;
  /** 升序（旧 → 新）。 */
  readonly points: readonly SeriesPoint[];
}

/** `worldbank:indicator` 的载荷。 */
export interface IndicatorPayload {
  readonly readings: readonly IndicatorReading[];
}

/** `worldbank:indicators` 的一条指标。 */
export interface IndicatorInfo {
  readonly id: string;
  readonly name: string;
  readonly unit: string;
  readonly topics: readonly string[];
}

/** `worldbank:indicators` 的载荷。 */
export interface IndicatorCatalogPayload {
  readonly source: NamedRef;
  /** 该数据库的指标总数（不受 query 过滤影响）。 */
  readonly total: number;
  /** 命中 query 的条数。 */
  readonly matched: number;
  readonly offset: number;
  readonly limit: number;
  readonly indicators: readonly IndicatorInfo[];
}

/** `worldbank:countries` 的一个国家或聚合地区。 */
export interface CountryInfo {
  /** ISO 3166-1 alpha-3 或世界银行聚合码（如 WLD）。 */
  readonly id: string;
  readonly iso2: string;
  readonly name: string;
  readonly region: NamedRef | null;
  readonly incomeLevel: NamedRef | null;
  readonly lendingType: NamedRef | null;
  readonly capitalCity: string | null;
  readonly latitude: number | null;
  readonly longitude: number | null;
  /** 世界银行的聚合地区（`region.id === 'NA'`）而不是一个国家。 */
  readonly aggregate: boolean;
}

/** `worldbank:countries` 的载荷。 */
export interface CountriesPayload {
  /** 上游的国家 / 地区总数（不受过滤影响）。 */
  readonly total: number;
  /** 过滤后的条数。 */
  readonly matched: number;
  readonly countries: readonly CountryInfo[];
}

/** `worldbank:sources` 的一个数据库。 */
export interface SourceInfo {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly lastUpdated: string | null;
}

/** `worldbank:sources` 的载荷。 */
export interface SourcesPayload {
  readonly sources: readonly SourceInfo[];
}

/**
 * 把上游写法（`1960M01` / `2024Q1`）或本包的规范写法（`1960-01` / `2024-Q1`）
 * 统一成规范写法；年度 `YYYY` 原样。
 * @param value - 待归一化的时间标签。
 * @returns `YYYY` / `YYYY-MM` / `YYYY-Qn`；不是合法时间标签时 undefined。
 */
export function normalizePeriod(value: string): string | undefined {
  const text = value.trim();
  if (/^\d{4}$/.test(text)) return text;
  const month = /^(\d{4})-?[Mm](\d{1,2})$/.exec(text) ?? /^(\d{4})-(\d{2})$/.exec(text);
  if (month !== null) {
    const number = Number(month[2]);
    return number >= 1 && number <= 12 ? `${month[1]}-${String(number).padStart(2, '0')}` : undefined;
  }
  const quarter = /^(\d{4})-?[Qq]([1-4])$/.exec(text);
  return quarter === null ? undefined : `${quarter[1]}-Q${quarter[2]}`;
}

/**
 * 规范时间的粒度。
 * @param period - 已规范化的时间标签。
 * @returns `year` / `quarter` / `month`。
 */
export function granularityOf(period: string): Granularity {
  if (/^\d{4}$/.test(period)) return 'year';
  return period.includes('-Q') ? 'quarter' : 'month';
}

/**
 * 规范时间 → 上游 `date=` 用的写法（`2024-06` → `2024M06`、`2024-Q1` → `2024Q1`）。
 * @param period - 已规范化的时间标签。
 * @returns 上游接受的写法。
 */
export function apiPeriod(period: string): string {
  if (/^\d{4}-\d{2}$/.test(period)) return `${period.slice(0, 4)}M${period.slice(5)}`;
  if (/^\d{4}-Q[1-4]$/.test(period)) return period.replace('-', '');
  return period;
}

/**
 * 时间轴上平移若干个周期。
 * @param period - 已规范化的时间标签。
 * @param delta - 平移的周期数（负数往过去）。
 * @returns 平移后的规范时间。
 */
export function shiftPeriod(period: string, delta: number): string {
  if (/^\d{4}$/.test(period)) return String(Number(period) + delta).padStart(4, '0');
  if (/-Q[1-4]$/.test(period)) {
    const total = Number(period.slice(0, 4)) * 4 + (Number(period.slice(6)) - 1) + delta;
    const year = Math.floor(total / 4);
    return `${String(year).padStart(4, '0')}-Q${(total - year * 4) + 1}`;
  }
  const total = Number(period.slice(0, 4)) * 12 + (Number(period.slice(5)) - 1) + delta;
  const year = Math.floor(total / 12);
  return `${String(year).padStart(4, '0')}-${String(total - year * 12 + 1).padStart(2, '0')}`;
}

/**
 * 上游数据的最早年份：World Bank 的宏观序列基本从 1960 起。
 * @param granularity - 粒度。
 * @returns 该粒度下 1960 的规范写法。
 */
export function earliestPeriod(granularity: Granularity): string {
  if (granularity === 'year') return '1960';
  if (granularity === 'quarter') return '1960-Q1';
  return '1960-01';
}

/**
 * 现在所处的时间周期（UTC）。
 * @param now - 当前时间。
 * @param granularity - 粒度。
 * @returns 该粒度的当前周期。
 */
export function currentPeriod(now: Date, granularity: Granularity): string {
  const year = String(now.getUTCFullYear()).padStart(4, '0');
  if (granularity === 'year') return year;
  const month = now.getUTCMonth();
  if (granularity === 'quarter') return `${year}-Q${Math.floor(month / 3) + 1}`;
  return `${year}-${String(month + 1).padStart(2, '0')}`;
}
