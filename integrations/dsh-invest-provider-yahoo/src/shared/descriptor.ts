/**
 * Yahoo Finance 源的身份与协议常量。
 *
 * 上游是 Yahoo 的**非官方**图表端点：没有鉴权、没有文档承诺，按 IP 限流，
 * 请求使用运行时默认的客户端标识。
 *
 * @module dsh-invest-provider-yahoo/shared/descriptor
 */

/** 插件名（宿主 loader 诊断用，必须与包名一致）。 */
export const PLUGIN_NAME = 'dsh-invest-provider-yahoo';

/** 数据源 id；各行情入口共用。 */
export const SOURCE_ID = 'yahoo';

/** 图表端点。 */
export const CHART_BASE = 'https://query1.finance.yahoo.com';

/** 图表端点路径前缀（符号直接拼在后面）。 */
export const CHART_PATH = '/v8/finance/chart/';

/** 能兑现的周期。`2m`/`90m` 上游有，但 Vela 与自选不用，不声明。 */
export const TIMEFRAMES = ['1m', '5m', '15m', '30m', '1h', '1d', '1w', '1M'] as const;

/** 单页上限。上游一次给的点数随区间与周期变化，5000 是核心的传输上限。 */
export const PAGE_SIZE = 5000;

/** 展示名与说明（双语，两条都必填）。 */
export const SOURCE_LABEL = { zh: 'Yahoo Finance', en: 'Yahoo Finance' } as const;

export const SOURCE_DESCRIPTION = {
  zh: 'Yahoo 图表接口（免 Key）：美股 / 港股 / A 股 / 日股 / 韩股 / 台股 / 印度股的分钟至月线与批量报价',
  en: 'Yahoo chart endpoint (no key): US / HK / China / Japan / Korea / Taiwan / India intraday to monthly candles and quotes',
} as const;

/** venue id。 */
export const VENUE_IDS = [
  'yahoo.us', 'yahoo.hk', 'yahoo.cn', 'yahoo.jp', 'yahoo.kr', 'yahoo.tw', 'yahoo.in',
  'yahoo.index', 'yahoo.index.world', 'yahoo.eu',
  'yahoo.ca', 'yahoo.au', 'yahoo.uk', 'yahoo.sg', 'yahoo.br', 'yahoo.ch', 'yahoo.fx', 'yahoo.crypto',
] as const;

/** 一个股票市场。 */
export type YahooMarket = 'us' | 'hk' | 'cn' | 'jp' | 'kr' | 'tw' | 'in';
