/**
 * A 股标的目录:腾讯的「排行榜」端点。
 *
 * K 线端点只按代码取数,不提供「有哪些标的」。腾讯网页端的选股/排行列表来自
 * `getBoardRankList`(按页给 `code` / `name` / `stock_type`),本包用它补上
 * `Venue.symbols` 与行情湖的 `listInstruments()` —— 两者共用同一份分页读取,
 * 免得「图表能搜到、湖里没有」。
 *
 * 端点是未公开文档的公开接口:一页最多 200 条,`total` 说明总条数。单页形状坏掉
 * 时整份目录作废(调用方会把它折成可读失败),单行坏掉只丢那一行 —— 一只新代码
 * 的字段缺失不该让 A 股全市场都搜不到。
 *
 * @module dsh-invest-provider-tencent-finance/host/catalog
 */

import type { VenueSymbol } from 'dsh-invest';
import { tencentSymbolOf } from './symbol.ts';

/** 目录端点的 origin。与 K 线的 `ifzq.gtimg.cn` 是两个主机,别合并。 */
export const CATALOG_BASE = 'https://proxy.finance.qq.com';

/** 目录端点路径。 */
export const CATALOG_PATH = '/cgi/cgi-bin/rank/hs/getBoardRankList';

/** 上游一页最多 200 条(实测 500 会回 `count` 参数错误)。 */
export const CATALOG_PAGE_SIZE = 200;

/** 分页上限(200 × 100 = 2 万只);用于防止 `total` 恒缺失时的死循环。 */
export const CATALOG_MAX_PAGES = 100;

/** 目录里的一条 A 股。 */
export interface TencentInstrument {
  /** 腾讯写法(`sh600519`)。 */
  readonly symbol: string;
  /** 图表 / 自选 / 湖里的写法:股票用裸 6 位,其它保留前缀。 */
  readonly ticker: string;
  /** 中文名(上游缺省时退回 ticker)。 */
  readonly name: string;
  /** `stock`(A 股)或上游自己的 `stock_type`。 */
  readonly type: string;
  /** 上游的 `stock_type`(诊断/分类用;可能缺席)。 */
  readonly stockType?: string;
}

/** 一页目录的解析结果。 */
export interface CatalogPage {
  readonly instruments: readonly TencentInstrument[];
  /** 上游给的总条数;没给就是 undefined。 */
  readonly total?: number;
  /** 这一页的原始行数(分页游标按它推进,不是按有效行数)。 */
  readonly rows: number;
}

/** 带 HTTP 状态码的错误;分类器靠它区分限速与坏响应。 */
export interface StatusError extends Error {
  readonly status: number;
}

/**
 * 把 HTTP 状态折成一个可分类的错误。
 * @param status - 上游状态码。
 * @param what - 出错的动作(诊断用)。
 * @returns 带 `status` 的 Error。
 */
export function httpStatusError(status: number, what: string): StatusError {
  const error = new Error(`${what}返回 HTTP ${status}。`) as StatusError & { status: number };
  error.status = status;
  return error;
}

/**
 * 读错误对象上的 HTTP 状态(没有就是 undefined)。
 * @param error - 任意异常。
 * @returns 状态码。
 */
export function statusOf(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const status = (error as { status?: unknown }).status;
  return typeof status === 'number' && Number.isFinite(status) ? status : undefined;
}

/** 对象但不是数组。 */
function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/** 非 0 的 `code` 是上游自己报的错。 */
function checkCode(payload: Record<string, unknown>): void {
  const code = payload['code'];
  if (code === undefined || code === 0 || code === '0') return;
  const msg = typeof payload['msg'] === 'string' && payload['msg'].trim() !== ''
    ? `:${payload['msg']}`
    : '';
  throw new Error(`腾讯排行榜返回 code=${String(code)}${msg}`);
}

/** 裸 6 位 A 股代码;`GP-A` 一类才是股票。 */
function tickerOf(symbol: string, stockType: string): string {
  // 指数也必须能进目录:`sh000001` 的裸写法和平安银行 `000001` 是两只标的,
  // 所以只有确认是股票时才去掉前缀。
  if (stockType.startsWith('GP-A')) return symbol.slice(2);
  return symbol;
}

/**
 * 解析一页排行榜。
 *
 * 分页游标要用**原始行数**推进:这里会丢掉形状不对的行,用有效行数会漏页。
 * @param payload - `getBoardRankList` 的响应。
 * @returns 有效标的、总数与原始行数。
 */
export function parseCatalogPage(payload: unknown): CatalogPage {
  const record = recordOf(payload);
  if (record === undefined) throw new Error('腾讯排行榜响应不是对象。');
  checkCode(record);
  const data = recordOf(record['data']);
  if (data === undefined) throw new Error('腾讯排行榜没有 data。');
  const rankList = data['rank_list'];
  if (!Array.isArray(rankList)) throw new Error('腾讯排行榜缺 data.rank_list 数组。');

  const total = typeof data['total'] === 'number' && Number.isFinite(data['total'])
    ? data['total']
    : undefined;

  const instruments: TencentInstrument[] = [];
  for (const raw of rankList) {
    const item = recordOf(raw);
    if (item === undefined) continue;
    const code = item['code'];
    if (typeof code !== 'string') continue;
    const symbol = tencentSymbolOf(code);
    if (symbol === undefined) continue;
    const rawType = typeof item['stock_type'] === 'string' ? item['stock_type'].trim() : '';
    const stockType = rawType === '' ? 'GP-A' : rawType;
    const ticker = tickerOf(symbol, stockType);
    if (ticker === '') continue;
    const name = typeof item['name'] === 'string' && item['name'].trim() !== ''
      ? item['name'].trim()
      : ticker;
    instruments.push({
      symbol,
      ticker,
      name,
      type: stockType.startsWith('GP-A') ? 'stock' : stockType,
      stockType,
    });
  }
  return { instruments, rows: rankList.length, ...(total === undefined ? {} : { total }) };
}

/**
 * 一页目录的 URL。
 * @param offset - 从第几条开始(按原始行数)。
 * @param count - 一页条数;大于 200 上游会拒绝。
 * @param base - 端点 origin(测试可换)。
 * @returns 完整 URL。
 */
export function catalogUrl(offset: number, count = CATALOG_PAGE_SIZE, base = CATALOG_BASE): string {
  const params = new URLSearchParams({
    _appver: '11.17.0',
    board_code: 'aStock',
    sort_type: 'price',
    direct: 'down',
    offset: String(Math.max(0, Math.floor(offset))),
    count: String(Math.max(1, Math.floor(count))),
  });
  return `${base}${CATALOG_PATH}?${params.toString()}`;
}

/**
 * 逐页读完整个 A 股目录。
 *
 * 串行而不是并发:这是借用的公开端点,一次打开图表搜索就并发 28 枪更容易被
 * 限速;宿主还会把结果缓存一小时。
 * @param http - 核心的出站面。
 * @param options - 分页/端点覆盖(测试用)。
 * @returns 去重后的目录(顺序与上游一致)。
 */
export async function fetchCatalog(
  http: (url: string) => Promise<{ status: number; body: unknown }>,
  options: {
    readonly pageSize?: number;
    readonly maxPages?: number;
    readonly base?: string;
  } = {},
): Promise<TencentInstrument[]> {
  const pageSize = Math.max(1, Math.floor(options.pageSize ?? CATALOG_PAGE_SIZE));
  const maxPages = Math.max(1, Math.floor(options.maxPages ?? CATALOG_MAX_PAGES));
  const base = options.base ?? CATALOG_BASE;
  const seen = new Set<string>();
  const out: TencentInstrument[] = [];
  let offset = 0;

  for (let page = 0; page < maxPages; page += 1) {
    const response = await http(catalogUrl(offset, pageSize, base));
    if (response.status < 200 || response.status >= 300) {
      throw httpStatusError(response.status, '腾讯排行榜');
    }
    const parsed = parseCatalogPage(response.body);
    for (const instrument of parsed.instruments) {
      if (seen.has(instrument.ticker)) continue;
      seen.add(instrument.ticker);
      out.push(instrument);
    }
    offset += parsed.rows;
    if (parsed.rows === 0) break;
    if (parsed.rows < pageSize) break;
    if (parsed.total !== undefined && offset >= parsed.total) break;
  }
  return out;
}

/**
 * 把目录的一条折成核心的标的描述。
 * @param instrument - 目录行。
 * @returns `VenueSymbol`。
 */
export function venueSymbolOf(instrument: TencentInstrument): VenueSymbol {
  return {
    ticker: instrument.ticker,
    description: instrument.name,
    type: instrument.type,
    // A 股最小价格变动是 0.01 元。目录只装 A 股,指数走手动输入,不在这里猜。
    ...(instrument.type === 'stock' ? { mintick: 0.01 } : {}),
  };
}

/**
 * 把任意错误折成腾讯的分类。
 *
 * 只用于 `Venue` 的 SDK 面:`429` 是限速,其余都留给宿主的 upstream-error。
 * @param error - 任意异常。
 * @returns 核心认识的错误码,或 undefined(按 upstream-error)。
 */
export function classifyTencentError(error: unknown): 'rate-limited' | 'upstream-error' | undefined {
  const status = statusOf(error);
  if (status === 429) return 'rate-limited';
  if (status !== undefined && status >= 500) return 'upstream-error';
  if (error instanceof Error && /超时|timeout|ECONN|ENOTFOUND|EAI_AGAIN|fetch failed/i.test(error.message)) {
    return 'upstream-error';
  }
  return undefined;
}
