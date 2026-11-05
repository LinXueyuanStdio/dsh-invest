/**
 * Binance 盘口 provider：给「标的详情」的 `depth` tab 供现货 / USDⓈ-M 永续五档。
 *
 * Binance 的 `depth` 只有买卖档，没有最新价、昨收或数据点时间；快照统计来自
 * `ticker/24hr`。两个请求都只认 `ports.fetchJson`，端点按 venue 分：
 * `binance` 走现货公共数据镜像，`binancefutures` 走 fapi，`binance-testnet` 走测试网。
 *
 * 这里**只**实现 `depth`。加密没有公司 F10，`profile` 留空态；也不拿 24h 行情
 * 编一份「币种资料」—— 面板的 `not-covered` 才是正确答案。
 *
 * 限速：Binance 按请求权重计费，不是按请求数。`depth(limit=5)` 与单标的
 * `ticker/24hr` 各 2 权重，面板 3s 轮询远低于 6000/min 的额度；这里仍串行并
 * 留出最小间隔，避免切 tab/重试时的并发突发。429/418 之后进入冷却期，冷却期
 * 内不再打上游，也不自动重试——重试由面板的用户动作或退避轮询发起。
 *
 * @module dsh-invest-provider-binance/host/detail
 */

import type {
  DepthLevel,
  DepthSnapshot,
  DetailPorts,
  DetailProvider,
  DetailQuery,
  DetailResult,
} from 'dsh-invest';
import { FUTURES_BASE, SPOT_DATA_BASE, SPOT_TESTNET_BASE } from '../shared/descriptor.ts';

/** 注册表 id（`<plugin>:<local>`）。 */
export const BINANCE_DETAIL_ID = 'binance:depth';

/** 两次上游请求之间的最小间隔。 */
export const DETAIL_MIN_INTERVAL_MS = 250;

/** 被限速后的冷却期。 */
export const DETAIL_COOLDOWN_MS = 30_000;

/** 五档请求的 `limit`。权重最低的一档，覆盖面板默认的 5 档梯子。 */
const DEPTH_LIMIT = 5;

/** 一个 venue 的两个端点。 */
interface Endpoints {
  readonly base: string;
  readonly depth: string;
  readonly ticker: string;
}

/**
 * venue → 端点。
 *
 * 用 Map 而不是对象字面量：`venue` 来自 URL，对象查表会把 `toString` 之类
 * 的原型属性也当成有效 venue。
 */
const ENDPOINTS = new Map<string, Endpoints>([
  [ 'binance', { base: SPOT_DATA_BASE, depth: '/api/v3/depth', ticker: '/api/v3/ticker/24hr' } ],
  [ 'binancefutures', { base: FUTURES_BASE, depth: '/fapi/v1/depth', ticker: '/fapi/v1/ticker/24hr' } ],
  [ 'binance-testnet', { base: SPOT_TESTNET_BASE, depth: '/api/v3/depth', ticker: '/api/v3/ticker/24hr' } ],
]);

/**
 * Binance 的报价资产。
 *
 * `accepts` 只回答「这看起来是不是 Binance 交易对」；它没有网络，查不了
 * `exchangeInfo`，所以不能保证这个交易对**当前挂牌**。未挂牌的符号由上游
 * `-1121 Invalid symbol` 折成 `not-covered`。
 */
const QUOTES = [
  'USDT', 'USDC', 'FDUSD', 'TUSD', 'BUSD', 'DAI',
  'BTC', 'ETH', 'BNB',
  'EUR', 'TRY', 'BRL', 'ARS', 'ZAR', 'GBP', 'AUD', 'JPY', 'RUB', 'UAH', 'NGN',
  'PLN', 'RON', 'MXN', 'CZK', 'IDRT', 'BIDR',
] as const;

/** 长的报价后缀优先（`FDUSD` 先于 `USD`），否则会切错币种。 */
const QUOTES_BY_LENGTH = [...QUOTES].sort((left, right) => right.length - left.length);

/** 交易对形状：大写字母/数字，长度覆盖 `1INCHUSDT` 与 `1000SHIBUSDT`。 */
const SYMBOL_SHAPE = /^[A-Z0-9]{4,24}$/;

/** 串行队列。 */
let chain: Promise<void> = Promise.resolve();

/** 上一次真正发请求的时刻。 */
let lastAt = 0;

/** 限速冷却截止时刻。 */
let blockedUntil = 0;

/** 测试用：清掉串行队列与冷却状态。 */
export function resetBinanceDetailState(): void {
  chain = Promise.resolve();
  lastAt = 0;
  blockedUntil = 0;
}

/** 对象但不是数组。 */
function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/** 非空数字字符串/数字 → number；空串/缺失 → undefined。 */
function numberOf(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/** 按界面语言选一句。 */
function say(locale: 'zh' | 'en', zh: string, en: string): string {
  return locale === 'en' ? en : zh;
}

/** 交易对归一化；不是 Binance 形状就 undefined。 */
function binanceSymbolOf(raw: string): string | undefined {
  const symbol = raw.trim().toUpperCase();
  if (!SYMBOL_SHAPE.test(symbol)) return undefined;
  // 报价后缀必须比整个符号短：`USDT` 自己不是交易对。
  const quoted = QUOTES_BY_LENGTH.some((quote) => symbol.length > quote.length && symbol.endsWith(quote));
  return quoted ? symbol : undefined;
}

/** 从交易对推计价货币；不认识就省略，不猜。 */
function currencyOf(symbol: string): string | undefined {
  return QUOTES_BY_LENGTH.find((quote) => symbol.length > quote.length && symbol.endsWith(quote));
}

/** 一档。价格/量为非正数时视为坏档，不放进数组（也不补 0）。 */
function levelOf(raw: unknown): DepthLevel | undefined {
  if (!Array.isArray(raw) || raw.length < 2) return undefined;
  const price = numberOf(raw[0]);
  const volume = numberOf(raw[1]);
  if (price === undefined || volume === undefined || price <= 0 || volume <= 0) return undefined;
  return { price, volume };
}

/** 一组档位。坏行丢掉，不让一行毁掉整份盘口。 */
function levelsOf(rows: readonly unknown[]): DepthLevel[] {
  const out: DepthLevel[] = [];
  for (const row of rows) {
    const level = levelOf(row);
    if (level !== undefined) out.push(level);
  }
  return out;
}

/**
 * 解析 `/depth`。Binance 的档位是 `[price, qty]` 字符串数组，买一/卖一在前。
 * @param body - 上游 JSON。
 * @returns 买卖档；缺 `bids`/`asks` 数组时 undefined（调用方折成 upstream-error）。
 */
export function parseBinanceDepth(
  body: unknown,
): { readonly bids: DepthLevel[]; readonly asks: DepthLevel[] } | undefined {
  const record = recordOf(body);
  if (record === undefined) return undefined;
  if (!Array.isArray(record['bids']) || !Array.isArray(record['asks'])) return undefined;
  return {
    bids: levelsOf(record['bids']),
    asks: levelsOf(record['asks']),
  };
}

/** `ticker/24hr` 里本面板用得到的快照字段。 */
export interface BinanceTickerFields {
  readonly last?: number;
  readonly prevClose?: number;
  readonly open?: number;
  readonly high?: number;
  readonly low?: number;
  readonly change?: number;
  readonly changePct?: number;
  readonly volume?: number;
  readonly turnover?: number;
  /** `closeTime`，Binance 自己给的数据点时间。 */
  readonly asOf?: number;
}

/**
 * 解析 `/ticker/24hr`。
 *
 * 字段全是字符串；缺失/坏值只丢那一个字段。连最新价与昨收都没有时返回
 * undefined —— 那说明这不是一份行情响应。
 * @param body - 上游 JSON。
 * @returns 快照字段。
 */
export function parseBinanceTicker(body: unknown): BinanceTickerFields | undefined {
  const record = recordOf(body);
  if (record === undefined) return undefined;
  const closeTime = numberOf(record['closeTime']);
  const fields: BinanceTickerFields = {
    last: numberOf(record['lastPrice']),
    prevClose: numberOf(record['prevClosePrice']),
    open: numberOf(record['openPrice']),
    high: numberOf(record['highPrice']),
    low: numberOf(record['lowPrice']),
    change: numberOf(record['priceChange']),
    changePct: numberOf(record['priceChangePercent']),
    volume: numberOf(record['volume']),
    turnover: numberOf(record['quoteVolume']),
    ...(closeTime === undefined || closeTime <= 0 ? {} : { asOf: closeTime }),
  };
  if (fields.last === undefined && fields.prevClose === undefined) return undefined;
  return fields;
}

/** 上游错误码：`-1121` 未知交易对，`-1003` 限速。 */
function upstreamCode(body: unknown): number | undefined {
  return numberOf(recordOf(body)?.['code']);
}

/** 一个失败结果(成功分支被排除,便于直接读 `code`)。 */
type DetailFailure = Extract<DetailResult<never>, { readonly ok: false }>;

/** 非 2xx 或上游自报错误 → 失败；2xx 正常响应 → undefined。 */
function failureOf(
  status: number,
  body: unknown,
  locale: 'zh' | 'en',
): DetailFailure | undefined {
  const code = upstreamCode(body);
  if (status === 400 || status === 404 || code === -1121) {
    return {
      ok: false,
      code: 'not-covered',
      message: say(locale, 'Binance 没有这个交易对的盘口。', 'Binance has no order book for this pair.'),
    };
  }
  if (status === 429 || status === 418 || code === -1003) {
    return {
      ok: false,
      code: 'rate-limited',
      message: say(locale, 'Binance 限速，请稍后重试。', 'Binance rate-limited the request; try again later.'),
      retryable: true,
    };
  }
  if (status === 451) {
    return {
      ok: false,
      code: 'unavailable',
      message: say(
        locale,
        'Binance 在当前地区不提供公开行情。',
        'Binance public market data is unavailable in this region.',
      ),
    };
  }
  if (status < 200 || status >= 300) {
    return {
      ok: false,
      code: 'upstream-error',
      message: say(locale, `Binance 返回 HTTP ${status}。`, `Binance returned HTTP ${status}.`),
      retryable: true,
    };
  }
  return undefined;
}

/** 等待。 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => { setTimeout(resolve, ms); });
}

/**
 * 串行 + 最小间隔。
 *
 * 队列是模块级的：同一个宿主里给详情面板服务的只有这一份出站面，没必要按
 * provider 实例拆。`now` 由调用方注入，测试可以用假时钟。
 */
async function throttled<T>(now: () => number, task: () => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    const wait = Math.max(0, DETAIL_MIN_INTERVAL_MS - (now() - lastAt));
    if (wait > 0) await sleep(wait);
    lastAt = now();
    return task();
  });
  chain = run.then(() => undefined, () => undefined);
  return run;
}

/** 一次读取：成功给 body，失败给 provider 结果。 */
type UpstreamRead =
  | { readonly ok: true; readonly body: unknown }
  | { readonly ok: false; readonly failure: DetailFailure };

/** 发一次请求并把状态码折成结果；429 会打开冷却。 */
async function read(
  ports: DetailPorts,
  url: string,
  locale: 'zh' | 'en',
): Promise<UpstreamRead> {
  try {
    const response = await throttled(ports.now, () => ports.fetchJson(url));
    const failure = failureOf(response.status, response.body, locale);
    if (failure !== undefined) {
      if (failure.code === 'rate-limited') {
        blockedUntil = Math.max(blockedUntil, ports.now() + DETAIL_COOLDOWN_MS);
      }
      return { ok: false, failure };
    }
    return { ok: true, body: response.body };
  } catch (error) {
    return {
      ok: false,
      failure: {
        ok: false,
        code: 'upstream-error',
        message: say(
          locale,
          `Binance 请求失败：${error instanceof Error ? error.message : String(error)}`,
          `Binance request failed: ${error instanceof Error ? error.message : String(error)}`,
        ),
        retryable: true,
      },
    };
  }
}

/**
 * 造 Binance 盘口 provider。
 * @returns 只实现 `depth` 的详情 provider。
 */
export function binanceDetailProvider(): DetailProvider {
  return {
    id: BINANCE_DETAIL_ID,
    label: { zh: 'Binance 盘口', en: 'Binance order book' },
    priority: 100,
    accepts: ({ venue, ticker }) => ENDPOINTS.has(venue) && binanceSymbolOf(ticker) !== undefined,
    async depth(query: DetailQuery, ports: DetailPorts): Promise<DetailResult<DepthSnapshot>> {
      const endpoints = ENDPOINTS.get(query.venue);
      const symbol = binanceSymbolOf(query.ticker);
      if (endpoints === undefined || symbol === undefined) {
        return {
          ok: false,
          code: 'not-covered',
          message: say(query.locale, 'Binance 不认这个交易对。', 'Binance does not know this pair.'),
        };
      }
      if (ports.now() < blockedUntil) {
        return {
          ok: false,
          code: 'rate-limited',
          message: say(query.locale, 'Binance 限速冷却中，请稍后重试。', 'Binance rate-limit cooldown; try again later.'),
          retryable: true,
        };
      }

      // 先读盘口：它是这个 section 的主体。盘口失败就不再打第二个请求。
      const depthRead = await read(
        ports,
        `${endpoints.base}${endpoints.depth}?symbol=${symbol}&limit=${DEPTH_LIMIT}`,
        query.locale,
      );
      if (!depthRead.ok) return depthRead.failure;
      const book = parseBinanceDepth(depthRead.body);
      if (book === undefined) {
        return {
          ok: false,
          code: 'upstream-error',
          message: say(query.locale, 'Binance 盘口响应不认识。', 'Binance returned an unrecognized order book.'),
          retryable: true,
        };
      }

      // 统计是加分项：读不到就只给五档，不把已经拿到的盘口一起丢掉。
      const tickerRead = await read(
        ports,
        `${endpoints.base}${endpoints.ticker}?symbol=${symbol}`,
        query.locale,
      );
      const ticker = tickerRead.ok ? parseBinanceTicker(tickerRead.body) : undefined;

      // 两侧都空且没有任何快照 = 没有可展示的东西；这是空态，不是一份假盘口。
      if (book.bids.length === 0 && book.asks.length === 0 && ticker?.last === undefined) {
        return {
          ok: false,
          code: 'not-covered',
          message: say(query.locale, 'Binance 没有返回这个交易对的盘口。', 'Binance returned no order book for this pair.'),
        };
      }

      const currency = currencyOf(symbol);
      const data: DepthSnapshot = {
        ...(ticker?.last === undefined ? {} : { last: ticker.last }),
        ...(ticker?.prevClose === undefined ? {} : { prevClose: ticker.prevClose }),
        ...(ticker?.open === undefined ? {} : { open: ticker.open }),
        ...(ticker?.high === undefined ? {} : { high: ticker.high }),
        ...(ticker?.low === undefined ? {} : { low: ticker.low }),
        ...(ticker?.change === undefined ? {} : { change: ticker.change }),
        ...(ticker?.changePct === undefined ? {} : { changePct: ticker.changePct }),
        ...(ticker?.volume === undefined ? {} : { volume: ticker.volume }),
        ...(ticker?.turnover === undefined ? {} : { turnover: ticker.turnover }),
        ...(currency === undefined ? {} : { currency }),
        // 加密 7×24 交易，交易所时间用 UTC；面板按它格式化「行情时间」。
        timezone: 'UTC',
        bids: book.bids,
        asks: book.asks,
      };
      return { ok: true, data, asOf: ticker?.asOf ?? ports.now() };
    },
  };
}
