/**
 * 腾讯行情侧栏 dataset：指数快照与两市成交额。
 *
 * 上游是 GBK 文本（`qt.gtimg.cn`），但本包只读数值与 ASCII 时间；中文名会乱码，
 * 所以载荷不带名字，标签由界面自己写。
 *
 * 成交额不是一次请求能拿到的：当前累计来自快照，上一交易日同期来自 `day/query`
 * 的分钟累计序列。**匹配到「同一分钟」才算比较**，匹配不上就如实说
 * `unavailable: ['comparison']`，而不是拿上一交易日的收盘额当同期。
 *
 * @module dsh-invest-provider-tencent-finance/host/datasets
 */

import type { DatasetProvider, DatasetReadContext, EgressPort, LocalizedText } from 'dsh-invest';
import {
  DAY_QUERY_URL,
  INDEX_CODES,
  INDEX_QUOTES_DATASET,
  INDEX_QUOTES_MIN_INTERVAL_MS,
  QUOTE_URL,
  TURNOVER_CODES,
  TURNOVER_DAYS_MAX,
  TURNOVER_DATASET,
  TURNOVER_MIN_INTERVAL_MS,
  USER_AGENT,
  type IndexId,
  type IndexQuote,
  type IndexQuotesPayload,
  type MarketStatus,
  type TurnoverDay,
  type TurnoverPayload,
} from '../shared/datasets.ts';

/** 失败原因；`code` 会被 `datasetErrorOf` 折成客户端错误码。 */
export class DatasetError extends Error {
  readonly code: 'bad-args' | 'rate-limited' | 'upstream-error';

  constructor(code: 'bad-args' | 'rate-limited' | 'upstream-error', message: string) {
    super(message);
    this.name = 'DatasetError';
    this.code = code;
  }
}

/** 对象但不是数组。 */
function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/** 有限数（腾讯把数值都给成字符串）。 */
function numberOf(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/** 非空字符串。 */
function textOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

/** 上游 `YYYYMMDDHHMMSS` → `YYYY-MM-DD HH:MM:SS`。 */
function formatMarketTime(value: string | undefined): string | undefined {
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(value ?? '');
  if (match === null) return undefined;
  return `${match[1]}-${match[2]}-${match[3]} ${match[4]}:${match[5]}:${match[6]}`;
}

/** 一行 `v_<code>="…";`。 */
const ASSIGNMENT = /(?:^|[\r\n])\s*v_([a-z0-9]+)="([^"]*)";?/g;

/**
 * 拆出 `code → 字段数组`。
 * @param text - 上游文本。
 * @returns code 到 `~` 分隔字段的映射。
 */
export function parseAssignments(text: string): ReadonlyMap<string, readonly string[]> {
  const rows = new Map<string, readonly string[]>();
  for (const match of text.matchAll(ASSIGNMENT)) {
    const code = match[1];
    const raw = match[2];
    if (code === undefined || raw === undefined) continue;
    rows.set(code, raw.split('~'));
  }
  return rows;
}

/** 一份快照的数值面（与指数 id 无关，成交额也用它）。 */
export interface RawQuote {
  readonly price: number;
  readonly previousClose: number;
  readonly open: number;
  readonly high: number;
  readonly low: number;
  readonly change: number;
  readonly changePct: number;
  readonly amount: number;
  readonly marketTime: string;
}

/**
 * 解析一份 `v_` 快照。
 *
 * 列序（腾讯公开报价的固定位置）：`3` 最新价、`4` 昨收、`5` 今开、`30` 行情时间、
 * `31` 涨跌额、`32` 涨跌幅、`33` 最高、`34` 最低；成交额优先取 `35` 的
 * `价格/成交量/成交额` 第三段，没有再退到 `37`（万元）。
 * @param fields - `~` 分隔字段。
 * @returns 快照；关键字段缺失/非数时 undefined。
 */
export function parseQuoteFields(fields: readonly string[]): RawQuote | undefined {
  const price = numberOf(fields[3]);
  const previousClose = numberOf(fields[4]);
  const open = numberOf(fields[5]);
  const change = numberOf(fields[31]);
  const changePct = numberOf(fields[32]);
  const high = numberOf(fields[33]);
  const low = numberOf(fields[34]);
  const preciseAmount = numberOf(fields[35]?.split('/')[2]);
  const amountInTenThousands = numberOf(fields[37]);
  const amount = preciseAmount ?? (amountInTenThousands === undefined ? undefined : amountInTenThousands * 10_000);
  const marketTime = formatMarketTime(fields[30]);
  if (
    price === undefined || price <= 0
    || previousClose === undefined || previousClose <= 0
    || open === undefined
    || change === undefined
    || changePct === undefined
    || high === undefined
    || low === undefined
    || amount === undefined || amount < 0
    || marketTime === undefined
  ) return undefined;
  return { price, previousClose, open, high, low, change, changePct, amount, marketTime };
}

/** 把一份 `v_` 快照映射成指数行。 */
function indexQuoteOf(id: IndexId, ticker: string, quote: RawQuote): IndexQuote {
  return {
    id,
    ticker,
    price: quote.price,
    previousClose: quote.previousClose,
    open: quote.open,
    high: quote.high,
    low: quote.low,
    change: quote.change,
    changePct: quote.changePct,
    amount: quote.amount,
    marketTime: quote.marketTime,
  };
}

/**
 * 解析四个指数。
 * @param text - 上游文本。
 * @returns 指数行 + 缺失的 id。
 * @throws DatasetError 没有一行能解析。
 */
export function parseIndexQuotes(text: string): Omit<IndexQuotesPayload, 'marketStatus'> {
  const rows = parseAssignments(text);
  if (rows.size === 0) {
    throw new DatasetError('upstream-error', '腾讯指数行情响应里没有 v_ 行。');
  }
  const quotes: IndexQuote[] = [];
  const unavailable: IndexId[] = [];
  for (const { id, code } of INDEX_CODES) {
    const fields = rows.get(code);
    const raw = fields === undefined ? undefined : parseQuoteFields(fields);
    if (raw === undefined) {
      unavailable.push(id);
    } else {
      quotes.push(indexQuoteOf(id, code, raw));
    }
  }
  if (quotes.length === 0) {
    throw new DatasetError('upstream-error', '腾讯指数行情没有一行能解析，接口可能已变。');
  }
  return { quotes, unavailable };
}

/**
 * 交易状态：以**行情时间里的交易日**与上海墙钟为准。
 *
 * 只用工作日与 09:15/09:30/11:30/13:00/15:00 五条边界；节假日由
 * 「最新交易日期 != 今天」折成 `closed`，不在这里维护一份日历。
 * @param now - 当前 epoch ms。
 * @param quotes - 至少一行指数行情。
 * @returns 交易状态。
 */
export function resolveMarketStatus(now: number, quotes: readonly IndexQuote[]): MarketStatus {
  const clock = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  }).formatToParts(new Date(now));
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    clock.find((one) => one.type === type)?.value ?? '';
  const today = `${part('year')}-${part('month')}-${part('day')}`;
  const latestTradeDate = quotes.map((one) => one.marketTime.slice(0, 10)).sort().at(-1);
  const weekday = part('weekday');
  if (latestTradeDate !== today || weekday === 'Sat' || weekday === 'Sun') return 'closed';
  const minutes = Number(part('hour')) * 60 + Number(part('minute'));
  if (minutes < 9 * 60 + 15) return 'preopen';
  if (minutes < 9 * 60 + 30) return 'auction';
  if (minutes < 11 * 60 + 30) return 'trading';
  if (minutes < 13 * 60) return 'break';
  if (minutes < 15 * 60) return 'trading';
  return 'closed';
}

/** 一个交易日的分钟累计成交额。 */
interface TurnoverDayHistory {
  readonly tradeDate: string;
  readonly amountsByMinute: ReadonlyMap<string, number>;
}

/**
 * 解析 `day/query` 的分钟累计序列。
 * @param body - 响应 JSON。
 * @param code - `sh000001` / `sz399106`。
 * @returns 有效交易日；结构不符时空数组（由调用方折成 comparison 不可用）。
 */
export function parseDayHistory(body: unknown, code: string): TurnoverDayHistory[] {
  const root = recordOf(body);
  if (root === undefined || (root['code'] !== 0 && root['code'] !== '0')) return [];
  const data = recordOf(root['data']);
  const market = recordOf(data?.[code]);
  const days = market?.['data'];
  if (!Array.isArray(days)) return [];

  const history: TurnoverDayHistory[] = [];
  for (const item of days) {
    const record = recordOf(item);
    if (record === undefined) continue;
    const rawDate = textOf(record['date']);
    if (rawDate === undefined || !/^\d{8}$/.test(rawDate)) continue;
    const tradeDate = `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`;
    const rows = record['data'];
    if (!Array.isArray(rows)) continue;
    const amountsByMinute = new Map<string, number>();
    for (const row of rows) {
      if (typeof row !== 'string') continue;
      const fields = row.trim().split(/\s+/);
      const minute = fields[0];
      const amount = numberOf(fields[3]);
      if (minute === undefined || !/^\d{4}$/.test(minute)) continue;
      if (amount === undefined || amount < 0) continue;
      amountsByMinute.set(minute, amount);
    }
    if (amountsByMinute.size > 0) history.push({ tradeDate, amountsByMinute });
  }
  return history;
}

/** 一份 JSON 对象；HTTP/结构失败折成 `DatasetError`。 */
async function getJson(port: EgressPort, url: string, what: string): Promise<Record<string, unknown>> {
  let response: { readonly status: number; readonly body: unknown };
  try {
    response = await port.fetchJson(url, { headers: { 'user-agent': USER_AGENT } });
  } catch (error) {
    throw new DatasetError('upstream-error', `${what}请求失败：${error instanceof Error ? error.message : String(error)}`);
  }
  if (response.status === 429) throw new DatasetError('rate-limited', `${what}被上游限速（HTTP 429）。`);
  if (response.status < 200 || response.status >= 300) {
    throw new DatasetError('upstream-error', `${what}返回 HTTP ${response.status}。`);
  }
  const record = recordOf(response.body);
  if (record === undefined) throw new DatasetError('upstream-error', `${what}返回的不是 JSON 对象。`);
  return record;
}

/** 一份文本；HTTP 失败折成 `DatasetError`。 */
async function getText(port: EgressPort, url: string, what: string): Promise<string> {
  let response: { readonly status: number; readonly body: unknown };
  try {
    response = await port.fetchJson(url, { headers: { 'user-agent': USER_AGENT } });
  } catch (error) {
    throw new DatasetError('upstream-error', `${what}请求失败：${error instanceof Error ? error.message : String(error)}`);
  }
  if (response.status === 429) throw new DatasetError('rate-limited', `${what}被上游限速（HTTP 429）。`);
  if (response.status < 200 || response.status >= 300) {
    throw new DatasetError('upstream-error', `${what}返回 HTTP ${response.status}。`);
  }
  if (typeof response.body !== 'string') throw new DatasetError('upstream-error', `${what}返回的不是文本。`);
  return response.body;
}

/** 腾讯报价 URL。 */
export function quoteUrl(codes: readonly string[]): string {
  return `${QUOTE_URL}${codes.join(',')}`;
}

/** 腾讯成交额历史 URL。 */
export function dayQueryUrl(code: string): string {
  return `${DAY_QUERY_URL}${code}`;
}

/** 没有参数：`tencent:index-quotes` 的资产表是固定的。 */
function noParams(ctx: DatasetReadContext): void {
  const keys = Object.keys(ctx.params);
  if (keys.length > 0) {
    throw new DatasetError('bad-args', `tencent:index-quotes 不接受参数（收到 ${keys.join(', ')}）。`);
  }
}

/** 成交额的 `limit`：1–5，缺省 5。 */
function turnoverLimit(ctx: DatasetReadContext): number {
  const raw = ctx.params['limit'];
  if (raw === undefined) return TURNOVER_DAYS_MAX;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || !Number.isInteger(raw)) {
    throw new DatasetError('bad-args', 'limit 必须是 1–5 的整数。');
  }
  return Math.min(TURNOVER_DAYS_MAX, Math.max(1, raw));
}

/** 从 `YYYY-MM-DD HH:MM:SS` 取 `HHMM`。 */
function minuteOf(marketTime: string): string {
  return marketTime.slice(11, 16).replace(':', '');
}

/** 两个代码共有的、早于 `tradeDate` 的最近交易日。 */
function previousTradeDateOf(
  series: readonly (readonly TurnoverDayHistory[])[],
  tradeDate: string,
): string | undefined {
  const byCode = series.map((days) => new Set(days.map((one) => one.tradeDate)));
  return [...(byCode[0] ?? new Set<string>())]
    .filter((date) => date < tradeDate && byCode.every((set) => set.has(date)))
    .sort()
    .at(-1);
}

/** 两个代码共有的、不晚于 `targetMinute` 的最近分钟。 */
function latestCommonMinute(
  series: readonly (readonly TurnoverDayHistory[])[],
  previousTradeDate: string,
  targetMinute: string,
): string | undefined {
  const maps = series.map((days) => days.find((one) => one.tradeDate === previousTradeDate)?.amountsByMinute);
  if (maps.some((one) => one === undefined)) return undefined;
  const [first, ...rest] = maps as readonly ReadonlyMap<string, number>[];
  if (first === undefined) return undefined;
  return [...first.keys()]
    .filter((minute) => minute <= targetMinute && rest.every((map) => map.has(minute)))
    .sort()
    .at(-1);
}

/** 造 `tencent:index-quotes`。 */
function indexQuotesProvider(now: () => number): DatasetProvider {
  return {
    id: INDEX_QUOTES_DATASET,
    title: { zh: '指数快照', en: 'Index quotes' },
    description: { zh: '上证/深成/创业板/科创综指的最新价与交易状态', en: 'Latest SSE, SZSE, ChiNext and STAR index quotes with market status' },
    minIntervalMs: INDEX_QUOTES_MIN_INTERVAL_MS,
    cacheTtlMs: INDEX_QUOTES_MIN_INTERVAL_MS,
    classifyError: classifyDatasetError,
    async read(ctx) {
      noParams(ctx);
      const text = await getText(ctx.port, quoteUrl(INDEX_CODES.map((one) => one.code)), '腾讯指数行情');
      const parsed = parseIndexQuotes(text);
      return { marketStatus: resolveMarketStatus(now(), parsed.quotes), ...parsed } satisfies IndexQuotesPayload;
    },
  };
}

/** 造 `tencent:turnover`。 */
function turnoverProvider(): DatasetProvider {
  return {
    id: TURNOVER_DATASET,
    title: { zh: '两市成交额', en: 'Market turnover' },
    description: { zh: '沪深两市累计成交额、上一交易日同期与近 5 日趋势', en: 'Shanghai + Shenzhen turnover, prior-day same-minute comparison and 5-day trend' },
    minIntervalMs: TURNOVER_MIN_INTERVAL_MS,
    cacheTtlMs: TURNOVER_MIN_INTERVAL_MS,
    params: { limit: { type: 'number', description: `1–${TURNOVER_DAYS_MAX}，缺省 ${TURNOVER_DAYS_MAX}` } },
    classifyError: classifyDatasetError,
    async read(ctx) {
      const limit = turnoverLimit(ctx);
      const text = await getText(ctx.port, quoteUrl(TURNOVER_CODES), '腾讯两市成交额');
      const rows = parseAssignments(text);
      const current = TURNOVER_CODES.map((code) => {
        const fields = rows.get(code);
        const quote = fields === undefined ? undefined : parseQuoteFields(fields);
        return { code, quote };
      });
      if (current.some((one) => one.quote === undefined)) {
        throw new DatasetError('upstream-error', '腾讯两市成交额缺少行情行，接口可能已变。');
      }
      const available = current as readonly { readonly code: string; readonly quote: RawQuote }[];
      const dates = new Set(available.map((one) => one.quote.marketTime.slice(0, 10)));
      if (dates.size !== 1) {
        throw new DatasetError('upstream-error', '沪深成交额的行情日期不一致，暂时无法比较。');
      }
      const tradeDate = [...dates][0]!;
      const marketMinute = available
        .map((one) => minuteOf(one.quote.marketTime))
        .sort()[0]!;
      const todayAmount = available.reduce((total, one) => total + one.quote.amount, 0);

      const payload = (fields: Pick<TurnoverPayload, 'previousTradeDate' | 'previousAmount' | 'changePct' | 'series' | 'unavailable'>): TurnoverPayload => ({
        tradeDate,
        marketMinute,
        todayAmount,
        ...fields,
      });

      let history: readonly (readonly TurnoverDayHistory[])[];
      try {
        const settled = await Promise.all(TURNOVER_CODES.map(async (code) => (
          parseDayHistory(await getJson(ctx.port, dayQueryUrl(code), '腾讯成交额历史'), code)
        )));
        history = settled;
        if (history.some((days) => days.length === 0)) {
          return payload({ previousTradeDate: null, previousAmount: null, changePct: null, series: [], unavailable: ['comparison', 'series'] });
        }
      } catch {
        return payload({ previousTradeDate: null, previousAmount: null, changePct: null, series: [], unavailable: ['comparison', 'series'] });
      }

      const previousTradeDate = previousTradeDateOf(history, tradeDate);
      const comparisonMinute = previousTradeDate === undefined
        ? undefined
        : latestCommonMinute(history, previousTradeDate, marketMinute);
      const previousAmounts = previousTradeDate === undefined || comparisonMinute === undefined
        ? undefined
        : history.map((days) => days.find((one) => one.tradeDate === previousTradeDate)?.amountsByMinute.get(comparisonMinute));
      const previousAmount = previousAmounts !== undefined && previousAmounts.every((one) => one !== undefined)
        ? (previousAmounts as number[]).reduce((total, one) => total + one, 0)
        : null;

      const commonDates = [...new Set(history[0]?.map((one) => one.tradeDate) ?? [])]
        .filter((date) => history.every((days) => days.some((one) => one.tradeDate === date)))
        .sort();
      const series: TurnoverDay[] = [];
      for (const date of commonDates) {
        const amounts = history.map((days) => {
          const day = days.find((one) => one.tradeDate === date);
          if (day === undefined) return undefined;
          const lastMinute = [...day.amountsByMinute.keys()].sort().at(-1);
          return lastMinute === undefined ? undefined : day.amountsByMinute.get(lastMinute);
        });
        if (amounts.every((one) => one !== undefined)) {
          series.push({ date, amount: (amounts as number[]).reduce((total, one) => total + one, 0) });
        }
      }
      const boundedSeries = series.slice(-limit);
      const unavailable: ('comparison' | 'series')[] = [];
      if (previousAmount === null) unavailable.push('comparison');
      if (boundedSeries.length === 0) unavailable.push('series');
      return payload({
        previousTradeDate: previousTradeDate ?? null,
        previousAmount,
        changePct: previousAmount !== null && previousAmount > 0
          ? (todayAmount - previousAmount) / previousAmount * 100
          : null,
        series: boundedSeries,
        unavailable,
      });
    },
  };
}

/** classifyError 只交核心认识的三分类；`bad-args` 交给结构化分类。 */
function classifyDatasetError(error: unknown): 'rate-limited' | 'upstream-error' | undefined {
  if (!(error instanceof DatasetError)) return undefined;
  return error.code === 'bad-args' ? undefined : error.code;
}

/** 造 dataset 的可注入面（测试用；生产用缺省值）。 */
export interface DatasetOptions {
  /** 当前毫秒；交易状态用它。 */
  readonly now?: () => number;
}

/**
 * 腾讯的两个行情侧栏 dataset。
 * @param options - 时钟（测试注入）。
 * @returns 两个 read-only provider。
 */
export function tencentDatasets(options: DatasetOptions = {}): readonly DatasetProvider[] {
  const now = options.now ?? Date.now;
  return [indexQuotesProvider(now), turnoverProvider()];
}

/** 本地化标题（导出给测试/未来卡片用）。 */
export const DATASET_TITLES: Readonly<Record<string, LocalizedText>> = {
  [INDEX_QUOTES_DATASET]: { zh: '指数快照', en: 'Index quotes' },
  [TURNOVER_DATASET]: { zh: '两市成交额', en: 'Market turnover' },
};
