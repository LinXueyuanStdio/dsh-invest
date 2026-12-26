/** Massive 源的身份与协议常量。 */

export const PLUGIN_NAME = 'dsh-invest-provider-massive';
export const SOURCE_ID = 'massive';
export const CREDENTIAL_ENV = 'MASSIVE_API_KEY';
export const BASE = 'https://api.massive.com';

export const SOURCE_LABEL = { zh: 'Massive 美股', en: 'Massive US equities' } as const;
export const SOURCE_DESCRIPTION = {
  zh: 'Massive 的美股目录、分钟至月线、报价、简况与资讯（需 API Key；免费档每个资产类别 5 次/分钟）',
  en: 'Massive US directories, minute-to-month candles, quotes, profiles and news (API key; the free tier allows 5 requests per minute per asset class)',
} as const;

export const SOURCE_LINKS = [
  { rel: 'docs', url: 'https://massive.com/docs' },
  { rel: 'api-key', url: 'https://massive.com/dashboard/keys' },
] as const;

/** 除美股外的 venue id（美股用 `SOURCE_ID`）。 */
export const OPTIONS_VENUE = 'massive.options';
export const INDEX_VENUE = 'massive.index';
export const FX_VENUE = 'massive.fx';
export const CRYPTO_VENUE = 'massive.crypto';
export const FUTURES_VENUE = 'massive.futures';

export const INDEX_LABEL = { zh: 'Massive 指数', en: 'Massive indices' } as const;
export const INDEX_DESCRIPTION = {
  zh: 'Massive 的美股指数目录与历史（免费档覆盖一万多个指数，部分知名指数需要付费档）',
  en: 'Massive US index directory and history (the free tier reaches over 10,000 indices; some famous ones need a paid tier)',
} as const;
export const FX_LABEL = { zh: 'Massive 外汇', en: 'Massive FX' } as const;
export const FX_DESCRIPTION = {
  zh: 'Massive 的外汇货币对目录与历史（需 API Key；来源是 C 开头的货币对代码）',
  en: 'Massive FX pair directory and history (API key required; tickers are C-prefixed currency pairs)',
} as const;
export const CRYPTO_LABEL = { zh: 'Massive 加密', en: 'Massive crypto' } as const;
export const CRYPTO_DESCRIPTION = {
  zh: 'Massive 的加密货币对目录与历史（需 API Key；来源是 X 开头的货币对代码）',
  en: 'Massive crypto pair directory and history (API key required; tickers are X-prefixed pairs)',
} as const;
export const FUTURES_LABEL = { zh: 'Massive 期货', en: 'Massive futures' } as const;
export const FUTURES_DESCRIPTION = {
  zh: 'Massive 的美国期货合约目录与历史（CME / CBOT / COMEX / NYMEX；需 API Key）',
  en: 'Massive US futures contract directory and history (CME / CBOT / COMEX / NYMEX; API key required)',
} as const;

/** 契约周期。期货的 `1d` 对应上游的 `1session`。 */
export const TIMEFRAMES = ['1m', '5m', '15m', '30m', '1h', '1d', '1w', '1M'] as const;
export type MassiveTimeframe = (typeof TIMEFRAMES)[number];

/** 周期 → 默认回看窗口（没有任何 `from` 时用）。 */
export const TIMEFRAME_MS: Readonly<Record<MassiveTimeframe, number>> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '30m': 1_800_000,
  '1h': 3_600_000,
  '1d': 86_400_000,
  '1w': 7 * 86_400_000,
  '1M': 30 * 86_400_000,
};

/**
 * 周期 → 上游 `multiplier/timespan`（`adjusted` 类聚合端点共用）。
 */
export const AGG = {
  '1m': { multiplier: 1, timespan: 'minute', base: 1 },
  '5m': { multiplier: 5, timespan: 'minute', base: 5 },
  '15m': { multiplier: 15, timespan: 'minute', base: 15 },
  '30m': { multiplier: 30, timespan: 'minute', base: 30 },
  '1h': { multiplier: 1, timespan: 'hour', base: 60 },
  '1d': { multiplier: 1, timespan: 'day', base: 1 },
  '1w': { multiplier: 1, timespan: 'week', base: 7 },
  '1M': { multiplier: 1, timespan: 'month', base: 31 },
} as const;

/** 期货聚合端点的 `resolution` 写法。 */
export const FUTURES_RESOLUTION: Readonly<Record<MassiveTimeframe, string>> = {
  '1m': '1min',
  '5m': '5min',
  '15m': '15min',
  '30m': '30min',
  '1h': '1hour',
  '1d': '1session',
  '1w': '1week',
  '1M': '1month',
};

/** 期货聚合以这些周期为「基础聚合」来计 `limit`。日/周/月以 session 计。 */
export const FUTURES_BASE: Readonly<Record<MassiveTimeframe, number>> = {
  '1m': 1,
  '5m': 5,
  '15m': 15,
  '30m': 30,
  '1h': 60,
  '1d': 1,
  '1w': 5,
  '1M': 20,
};

/**
 * 单页 bar 数。
 *
 * 上游聚合端点的 `limit` 数的是**基础聚合**（分钟线 / 日线），不是最终 bar 数：
 * 一页 800 根 1 小时线要向上游要 800 × 60 = 48,000 根分钟聚合，正好在 50,000 的
 * 上限里；再大就会在不知道的情况下拿少一截。`pageSize` 因此取 800。
 */
export const PAGE_SIZE = 800;
export const AGG_LIMIT_MAX = 50_000;

/** 聚合端点的 `limit` 默认值（没给 `limit` 时）。 */
export const DEFAULT_BARS = 300;

/** 免费档：每个资产类别每分钟 5 次；付费档不限。 */
export const FREE_LIMIT = 5;
export const PAID_LIMIT = Number.POSITIVE_INFINITY;
export const GATE_WINDOW_MS = 60_000;
export const GATE_WAIT_MS = 5_000;
/** 目录逐页读取时等一个完整窗口（每页最多一分钟）。 */
export const GATE_CATALOG_WAIT_MS = 65_000;

/** 免费档的目录页大小（上游上限 1000）。 */
export const CATALOG_PAGE_LIMIT = 1000;
/** 向上游最多翻多少页，挡失控的游标。 */
export const CATALOG_MAX_PAGES = 100;

/** 新闻一次默认取多少条。 */
export const NEWS_DEFAULT_LIMIT = 20;
export const NEWS_MAX_LIMIT = 100;
