/**
 * Binance 盘口 provider：给「标的详情」的 `depth` tab 供现货 / USDⓈ-M 永续五档。
 *
 * Binance 的 `depth` 只有买卖档，没有最新价、昨收或数据点时间；快照统计来自
 * `ticker/24hr`。两个请求都只认 `ports.fetchJson`，端点按 venue + ticker 分：
 * `binance` 的现货 ticker 走现货公共数据镜像，带 `linear-usdt:` 市场键前缀的走 fapi；
 * `binance-testnet` 走测试网。
 *
 * 这里**只**实现 `depth`。加密没有公司 F10，`profile` 留空态；也不拿 24h 行情
 * 编一份「币种资料」—— 面板的 `not-covered` 才是正确答案。
 *
 * 限速：Binance 按请求权重计费，不是按请求数。`depth(limit=5)` 与单标的
 * `ticker/24hr` 各 2 权重，面板 3s 轮询远低于 6000/min 的额度；并发/限速由核心
 * 出站层（代理 + 并发闸 + 退避）统一负责，本 provider 不排队、不等待、不冷却。
 * 429/418 原样折成 `rate-limited` 交给面板退避——在 provider 里替上游数着时间
 * 只会让跨工作区共用一个看不见的串行队列。
 *
 * @module dsh-invest-provider-binance/host/detail
 */

import type {
  DepthLevel,
  DepthSnapshot,
  DetailLive,
  DetailLivePorts,
  DetailPorts,
  DetailProvider,
  DetailQuery,
  DetailResult,
  NewsFeed,
  NewsItem,
  ProfileDocument,
  ProfileFact,
  ProfileSection,
} from 'dsh-invest';
import { COINM_BASE, FUTURES_BASE, SPOT_DATA_BASE, SPOT_TESTNET_BASE } from '../shared/descriptor.ts';
import { binanceCoinmInstrument, INVERSE_MARKET, marketOfTicker, upstreamSymbolOf } from '../shared/market.ts';

/** 注册表 id（`<plugin>:<local>`）。 */
export const BINANCE_DETAIL_ID = 'binance:market';

/** Binance 网页公开接口：币种目录与公告。 */
const ASSETS_URL = 'https://www.binance.com/bapi/asset/v2/public/asset/asset/get-all-asset';
const NEWS_URL = 'https://www.binance.com/bapi/composite/v1/public/cms/article/list/query';

/** 五档请求的 `limit`。权重最低的一档，覆盖面板默认的 5 档梯子。 */
const DEPTH_LIMIT = 5;

/** 一个 venue 的两个端点。 */
interface Endpoints {
  readonly base: string;
  readonly depth: string;
  readonly ticker: string;
  /** 上游 WS origin；Binance 的 order book 流走这里。 */
  readonly ws: string;
}

/**
 * venue → 端点。
 *
 * 用 Map 而不是对象字面量：`venue` 来自 URL，对象查表会把 `toString` 之类
 * 的原型属性也当成有效 venue。
 */
const ENDPOINTS = new Map<string, Endpoints>([
  [ 'binance', { base: SPOT_DATA_BASE, depth: '/api/v3/depth', ticker: '/api/v3/ticker/24hr', ws: 'wss://stream.binance.com:9443' } ],
  [ 'binance-testnet', { base: SPOT_TESTNET_BASE, depth: '/api/v3/depth', ticker: '/api/v3/ticker/24hr', ws: 'wss://stream.testnet.binance.vision' } ],
]);

/** USDⓈ-M 端点：合并身份后仍由 `binance` 名下经市场键前缀指认。 */
const FUTURES_ENDPOINTS: Endpoints = {
  base: FUTURES_BASE,
  depth: '/fapi/v1/depth',
  ticker: '/fapi/v1/ticker/24hr',
  ws: 'wss://fstream.binance.com',
};

/** COIN-M 端点：ticker 自带 `_PERP`，不需要市场键前缀。 */
const COINM_ENDPOINTS: Endpoints = {
  base: COINM_BASE,
  depth: '/dapi/v1/depth',
  ticker: '/dapi/v1/ticker/24hr',
  ws: 'wss://dstream.binance.com',
};

/**
 * 这次详情请求打哪一侧的端点。
 *
 * 详情只有 `venue + ticker`，没有市场轴；合并身份后市场键前缀是 USDⓈ-M 的唯一信号，
 * 与 `Venue.bars` 的唯一市场判定同一套写法。摘掉前缀后再交给上游。
 * @param venue - manifest id（`binance` / `binance-testnet`）。
 * @param rawTicker - 行情面 ticker。
 * @returns 端点与上游 symbol；认不出时 undefined。
 */
function endpointsOf(
  venue: string,
  rawTicker: string,
): { endpoints: Endpoints; symbol: string; market: 'spot' | 'coinm' } | undefined {
  if (venue !== 'binance' && venue !== 'binance-testnet') return undefined;
  const ticker = rawTicker.trim();
  if (ticker === '') return undefined;
  const market = marketOfTicker(ticker);
  const symbol = upstreamSymbolOf(ticker);
  if (symbol === '') return undefined;
  if (market === INVERSE_MARKET) {
    if (venue !== 'binance') return undefined;
    if (!COINM_SYMBOL_SHAPE.test(symbol)) return undefined;
    return { endpoints: COINM_ENDPOINTS, symbol, market: 'coinm' };
  }
  if (!SPOT_SYMBOL_SHAPE.test(symbol) || !hasQuoteSuffix(symbol)) return undefined;
  const linear = isLinearShape(ticker);
  // 测试网只有现货；线性永续的前缀/结算段不能落到测试网端点。
  if (linear && venue !== 'binance') return undefined;
  const endpoints = linear ? FUTURES_ENDPOINTS : ENDPOINTS.get(venue);
  return endpoints === undefined ? undefined : { endpoints, symbol, market: 'spot' };
}

/** USDⓈ-M 的写法：旧市场键前缀，或规范标的的 `:SETTLE` 段（`BTC/USDT:USDT`）。 */
function isLinearShape(ticker: string): boolean {
  return /^linear-usdt:/i.test(ticker) || /^[^/:]+\/[^/:]+:[^/:]+$/u.test(ticker);
}

/** 必须以一个已知报价资产结尾：`AAPL`、`600519` 不是交易对。 */
function hasQuoteSuffix(symbol: string): boolean {
  return QUOTES_BY_LENGTH.some((quote) => symbol.length > quote.length && symbol.endsWith(quote));
}

/** 上游交易对形状（`BTCUSDT` / `1000SHIBUSDT`）。 */
const SPOT_SYMBOL_SHAPE = /^[A-Z0-9]{4,24}$/;

/** DAPI 合约形状（`BTCUSD_PERP` / `BTCUSD_250328`）。 */
const COINM_SYMBOL_SHAPE = /^[A-Z0-9]+_(?:PERP|\d{6})$/;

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
export function parseBinanceTicker(
  body: unknown,
  market: 'spot' | 'coinm' = 'spot',
): BinanceTickerFields | undefined {
  const record = recordOf(body);
  if (record === undefined) return undefined;
  const closeTime = numberOf(record['closeTime']);
  /*
   * 币本位的字段是另一套：没有 `quoteVolume`，`volume` 是**张数**，币量在
   * `baseVolume`，USD 名义额要 `baseVolume × weightedAvgPrice`。把张数当成交量
   * 会让面板显示一个差不多大、却完全不是一个东西的数。
   */
  const baseVolume = market === 'coinm' ? numberOf(record['baseVolume']) : undefined;
  const avgPrice = market === 'coinm' ? numberOf(record['weightedAvgPrice']) : undefined;
  const fields: BinanceTickerFields = {
    last: numberOf(record['lastPrice']),
    prevClose: numberOf(record['prevClosePrice']),
    open: numberOf(record['openPrice']),
    high: numberOf(record['highPrice']),
    low: numberOf(record['lowPrice']),
    change: numberOf(record['priceChange']),
    changePct: numberOf(record['priceChangePercent']),
    volume: market === 'coinm' ? baseVolume : numberOf(record['volume']),
    turnover: market === 'coinm'
      ? (baseVolume !== undefined && avgPrice !== undefined ? baseVolume * avgPrice : undefined)
      : numberOf(record['quoteVolume']),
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
      message: say(locale, 'Binance 没有这个交易对的数据。', 'Binance has no data for this pair.'),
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

/** 一次读取：成功给 body，失败给 provider 结果。 */
type UpstreamRead =
  | { readonly ok: true; readonly body: unknown }
  | { readonly ok: false; readonly failure: DetailFailure };

/** 发一次请求并把状态码折成结果；不排队、不冷却，429 直接交给调用方退避。 */
async function read(
  ports: DetailPorts,
  url: string,
  locale: 'zh' | 'en',
): Promise<UpstreamRead> {
  try {
    const response = await ports.fetchJson(url);
    const failure = failureOf(response.status, response.body, locale);
    if (failure !== undefined) return { ok: false, failure };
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


/** 交易对的 base 资产：`BTCUSDT` → `BTC`。 */
function baseAssetOf(symbol: string): string {
  const quote = currencyOf(symbol);
  return quote === undefined ? symbol : symbol.slice(0, symbol.length - quote.length);
}

/** 文本；空串/缺失 → undefined。 */
function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/** 文本或数字 → 文本。 */
function scalarText(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return textOf(value);
}

/** 币种目录的 `data` 数组。 */
function assetRowsOf(body: unknown): readonly Record<string, unknown>[] | undefined {
  const data = recordOf(body)?.['data'];
  if (!Array.isArray(data)) return undefined;
  return data.map((one) => recordOf(one)).filter((one): one is Record<string, unknown> => one !== undefined);
}

/** 交易对 → 资产行；`1000SHIB` 这类合约代码回退到去掉前缀的资产。 */
function assetOf(rows: readonly Record<string, unknown>[], base: string): Record<string, unknown> | undefined {
  const exact = rows.find((one) => textOf(one['assetCode'])?.toUpperCase() === base);
  if (exact !== undefined) return exact;
  const stripped = base.replace(/^(1000|1M|1000000)/, '');
  return stripped === base
    ? undefined
    : rows.find((one) => textOf(one['assetCode'])?.toUpperCase() === stripped);
}

/** 数字 → 两位小数文本；缺失/坏值给破折号。 */
function numberText(value: unknown): string {
  const number = numberOf(value);
  return number === undefined ? '—' : number.toFixed(2);
}

/** 百分数文本。 */
function percentText(value: unknown): string {
  const number = numberOf(value);
  return number === undefined ? '—' : `${number.toFixed(2)}%`;
}

/** 毫秒时间戳 → UTC 日期；缺失给破折号。 */
function dayText(value: unknown): string {
  const number = numberOf(value);
  return number === undefined || number <= 0 ? '—' : new Date(number).toISOString().slice(0, 10);
}

/**
 * 读币种目录。
 *
 * 这份 1 MB 级响应不在 provider 里缓存：核心详情服务对 `profile` 有 10 分钟
 * TTL 缓存（`host/detail/service.ts`），跨请求复用那一层就够；provider 再存一份
 * 只会变成跨工作区共享的模块级大对象。
 */
type AssetsRead =
  | { readonly ok: true; readonly rows: readonly Record<string, unknown>[] }
  | { readonly ok: false; readonly failure: DetailFailure };

async function readAssets(ports: DetailPorts, locale: 'zh' | 'en'): Promise<AssetsRead> {
  const response = await read(ports, ASSETS_URL, locale);
  if (!response.ok) return { ok: false, failure: response.failure };
  const rows = assetRowsOf(response.body);
  return rows === undefined
    ? {
      ok: false,
      failure: {
        ok: false,
        code: 'upstream-error',
        message: say(locale, 'Binance 币种目录响应不认识。', 'Binance returned an unrecognized asset catalog.'),
        retryable: true,
      },
    }
    : { ok: true, rows };
}

/** 币种简况的 3–4 段；资产行缺失时仍然给交易对/行情。 */
function profileSectionsOf(
  asset: Record<string, unknown> | undefined,
  symbol: string,
  ticker: BinanceTickerFields | undefined,
  locale: 'zh' | 'en',
): ProfileSection[] {
  const base = baseAssetOf(symbol);
  const name = textOf(asset?.['assetName']);
  const chinese = textOf(asset?.['chineseName']);
  const tags = Array.isArray(asset?.['tags'])
    ? (asset?.['tags'] as readonly unknown[]).map(textOf).filter((one): one is string => one !== undefined)
    : [];
  const enLink = textOf(asset?.['enLink']);
  const cnLink = textOf(asset?.['cnLink']);
  const link = locale === 'en' ? enLink ?? cnLink : cnLink ?? enLink;

  const overview: ProfileFact[] = [
    ...(name === undefined ? [] : [{ label: say(locale, '币种名称', 'Asset name'), value: name }]),
    ...(chinese === undefined ? [] : [{ label: say(locale, '中文名', 'Chinese name'), value: chinese }]),
    { label: say(locale, '资产代码', 'Asset code'), value: base },
    { label: say(locale, '交易对', 'Pair'), value: symbol },
    ...(asset === undefined ? [] : [{
      label: say(locale, '交易状态', 'Status'),
      value: asset['delisted'] === true || asset['trading'] === false
        ? say(locale, '已下架', 'Delisted')
        : say(locale, '交易中', 'Trading'),
    }]),
    ...(asset === undefined ? [] : [{ label: say(locale, '上线时间', 'Listed'), value: dayText(asset['createTime']) }]),
    ...(asset === undefined ? [] : [{ label: say(locale, '资产精度', 'Asset precision'), value: scalarText(asset['assetDigit']) ?? '—' }]),
  ];
  const sections: ProfileSection[] = [{ id: 'asset-overview', title: say(locale, '币种概况', 'Asset overview'), kind: 'facts', facts: overview }];

  if (tags.length > 0) {
    sections.push({
      id: 'asset-tags',
      title: say(locale, '标签', 'Tags'),
      kind: 'facts',
      facts: [{ label: say(locale, '板块标签', 'Tags'), value: tags.join('、') }],
    });
  }
  if (ticker !== undefined) {
    const market: ProfileFact[] = [
      ...(ticker.last === undefined ? [] : [{ label: say(locale, '最新价', 'Last'), value: numberText(ticker.last) }]),
      ...(ticker.changePct === undefined ? [] : [{ label: say(locale, '24h涨跌', '24h change'), value: percentText(ticker.changePct) }]),
      ...(ticker.high === undefined ? [] : [{ label: say(locale, '24h最高', '24h high'), value: numberText(ticker.high) }]),
      ...(ticker.low === undefined ? [] : [{ label: say(locale, '24h最低', '24h low'), value: numberText(ticker.low) }]),
      ...(ticker.volume === undefined ? [] : [{ label: say(locale, '24h量', '24h volume'), value: numberText(ticker.volume) }]),
      ...(ticker.turnover === undefined ? [] : [{ label: say(locale, '24h额', '24h turnover'), value: numberText(ticker.turnover) }]),
    ];
    if (market.length > 0) {
      sections.push({ id: 'asset-market', title: say(locale, '24h 行情', '24h market'), kind: 'facts', facts: market });
    }
  }
  if (link !== undefined) {
    sections.push({
      id: 'asset-links',
      title: say(locale, '币安资料', 'Binance reference'),
      kind: 'facts',
      facts: [{ label: say(locale, '介绍链接', 'Reference'), value: link }],
    });
  }
  return sections;
}

/** 公告解析结果。 */
interface ParsedNews {
  readonly items: NewsItem[];
  readonly nextCursor?: string;
  readonly latest: number;
}

/** 解析 Binance CMS 公告；标题按 base 资产过滤。 */
export function parseBinanceNews(
  body: unknown,
  terms: readonly string[],
  page: number,
  pageSize: number,
  locale: 'zh' | 'en',
  now: number,
): ParsedNews | undefined {
  const catalogs = recordOf(recordOf(body)?.['data'])?.['catalogs'];
  if (!Array.isArray(catalogs)) return undefined;
  const raw: Array<{ readonly id: string; readonly title: string; readonly publishedAt: number; readonly code?: string; readonly catalog?: string }> = [];
  for (const catalogRaw of catalogs) {
    const catalog = recordOf(catalogRaw);
    if (catalog === undefined) continue;
    const articles = catalog['articles'];
    if (!Array.isArray(articles)) continue;
    const catalogName = textOf(catalog['catalogName']);
    for (const articleRaw of articles) {
      const article = recordOf(articleRaw);
      if (article === undefined) continue;
      const title = textOf(article['title']);
      if (title === undefined || !terms.some((term) => term !== '' && title.toUpperCase().includes(term.toUpperCase()))) continue;
      const id = numberOf(article['id']) !== undefined
        ? String(numberOf(article['id']))
        : textOf(article['code']);
      if (id === undefined) continue;
      raw.push({
        id,
        title,
        publishedAt: numberOf(article['releaseDate']) ?? now,
        ...(textOf(article['code']) === undefined ? {} : { code: textOf(article['code'])! }),
        ...(catalogName === undefined ? {} : { catalog: catalogName }),
      });
    }
  }
  raw.sort((left, right) => right.publishedAt - left.publishedAt);
  const items = raw.slice(0, pageSize).map((one): NewsItem => ({
    id: one.id,
    title: one.title,
    ...(one.catalog === undefined ? {} : { summary: one.catalog }),
    source: say(locale, 'Binance 公告', 'Binance announcements'),
    publishedAt: one.publishedAt,
    ...(one.code === undefined ? {} : { url: `https://www.binance.com/en/support/announcement/detail/${encodeURIComponent(one.code)}` }),
    kind: 'news',
  }));
  const nextCursor = raw.length >= pageSize ? String(page + 1) : undefined;
  return {
    items,
    ...(nextCursor === undefined ? {} : { nextCursor }),
    latest: items.reduce((latest, one) => Math.max(latest, one.publishedAt), now),
  };
}

/** 标的的基础资产：现货看报价后缀，币本位看 ccxt 形式的 base。 */
function assetBaseOf(symbol: string, market: 'spot' | 'coinm'): string {
  if (market === 'coinm') return binanceCoinmInstrument(symbol).split('/')[0] ?? symbol;
  return baseAssetOf(symbol);
}

/** 币本位档位要 `contractSize` 才能把「张」折成「币」；按 origin 缓存 10 分钟。 */
const COINM_CONTRACTS_TTL_MS = 10 * 60_000;
const coinmContracts = new Map<string, { readonly at: number; readonly sizes: ReadonlyMap<string, number> }>();

/** 清掉面值缓存（只给测试用；生产路径按 TTL 失效）。 */
export function clearCoinmContractSizeCache(): void {
  coinmContracts.clear();
}

/**
 * 读一个币本位合约的每张 USD 面值。
 *
 * 面值只在 `dapi/exchangeInfo` 里；档位本身不带它。读不到就抛 —— 调用方据此
 * 给出可重试的失败，而不是把「张」当「币」画出来。
 * @param ports - 详情出站面。
 * @param base - dapi origin。
 * @param symbol - DAPI 合约符号。
 * @returns 每张面值（USD）。
 */
async function coinmContractSizeOf(ports: DetailPorts, base: string, symbol: string): Promise<number> {
  const now = ports.now();
  const cached = coinmContracts.get(base);
  if (cached !== undefined && now - cached.at < COINM_CONTRACTS_TTL_MS) {
    const hit = cached.sizes.get(symbol.toUpperCase());
    if (hit !== undefined) return hit;
  }
  const response = await ports.fetchJson(`${base}/dapi/v1/exchangeInfo`);
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`Binance COIN-M exchangeInfo HTTP ${response.status}`);
  }
  const sizes = new Map<string, number>();
  const body = recordOf(response.body);
  const rows = body !== undefined && Array.isArray(body['symbols']) ? body['symbols'] : [];
  for (const raw of rows) {
    const row = recordOf(raw);
    if (row === undefined || typeof row['symbol'] !== 'string') continue;
    const size = numberOf(row['contractSize']);
    if (size !== undefined && size > 0) sizes.set(row['symbol'].toUpperCase(), size);
  }
  coinmContracts.set(base, { at: now, sizes });
  const found = sizes.get(symbol.toUpperCase());
  if (found === undefined) throw new Error(`Binance COIN-M 没有 ${symbol} 的合约面值。`);
  return found;
}

/** 张 → 币：`张数 × 每张 USD / 价格`。价格非正时丢掉这一档（坏档不补 0）。 */
function coinmDepthOf(
  book: { readonly bids: DepthLevel[]; readonly asks: DepthLevel[] },
  contractSize: number,
): { readonly bids: DepthLevel[]; readonly asks: DepthLevel[] } {
  const convert = (levels: readonly DepthLevel[]): DepthLevel[] => levels.flatMap((level) => {
    const volume = (level.volume * contractSize) / level.price;
    return Number.isFinite(volume) && volume > 0 ? [{ price: level.price, volume }] : [];
  });
  return { bids: convert(book.bids), asks: convert(book.asks) };
}

/** 把五档 + 可选快照折成面板契约。 */
function depthDataOf(
  book: { readonly bids: DepthLevel[]; readonly asks: DepthLevel[] },
  ticker: BinanceTickerFields | undefined,
  symbol: string,
  currencyOverride?: string,
): DepthSnapshot {
  const currency = currencyOverride ?? currencyOf(symbol);
  return {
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
    timezone: 'UTC',
    bids: book.bids,
    asks: book.asks,
  };
}

/** 把 Binance WS 的 `b`/`a` 数组读成五档。 */
function depthMessageOf(message: unknown): { readonly bids: DepthLevel[]; readonly asks: DepthLevel[] } | undefined {
  let value = message;
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return undefined; }
  } else if (value instanceof Uint8Array) {
    try { value = JSON.parse(new TextDecoder().decode(value)); } catch { return undefined; }
  }
  const record = recordOf(value);
  if (record === undefined) return undefined;
  return parseBinanceDepth({
    bids: record['b'] ?? record['bids'],
    asks: record['a'] ?? record['asks'],
  });
}

/**
 * 造 Binance 详情 provider。
 * @returns depth / news / profile.
 */
export function binanceDetailProvider(): DetailProvider {
  return {
    id: BINANCE_DETAIL_ID,
    label: { zh: 'Binance', en: 'Binance' },
    priority: 100,
    accepts: ({ venue, ticker }) => endpointsOf(venue, ticker) !== undefined,
    async profile(query: DetailQuery, ports: DetailPorts): Promise<DetailResult<ProfileDocument>> {
      const resolved = endpointsOf(query.venue, query.ticker);
      if (resolved === undefined) {
        return { ok: false, code: 'not-covered', message: say(query.locale, 'Binance 不认这个交易对。', 'Binance does not know this pair.') };
      }
      const { endpoints, symbol, market } = resolved;
      const assets = await readAssets(ports, query.locale);
      if (!assets.ok) return assets.failure;
      if (assets.rows.length === 0) {
        return { ok: false, code: 'upstream-error', message: say(query.locale, 'Binance 币种目录为空，可能被风控。', 'Binance returned an empty asset catalog.'), retryable: true };
      }
      const tickerRead = await read(ports, `${endpoints.base}${endpoints.ticker}?symbol=${symbol}`, query.locale);
      const ticker = tickerRead.ok ? parseBinanceTicker(tickerRead.body, market) : undefined;
      const base = assetBaseOf(symbol, market);
      const asset = assetOf(assets.rows, base);
      if (asset === undefined && ticker === undefined) {
        return { ok: false, code: 'not-covered', message: say(query.locale, 'Binance 没有这个币种的资料。', 'Binance has no profile for this asset.') };
      }
      const warnings = tickerRead.ok ? [] : [say(query.locale, '24h 行情暂时读取失败。', 'The 24h market snapshot is temporarily unavailable.')];
      const title = textOf(asset?.['assetName']) ?? base;
      return {
        ok: true,
        asOf: ticker?.asOf ?? ports.now(),
        data: {
          title,
          subtitle: `${symbol} · Binance`,
          sections: profileSectionsOf(asset, symbol, ticker, query.locale),
          ...(warnings.length === 0 ? {} : { warnings }),
        },
      };
    },
    async news(query: DetailQuery, ports: DetailPorts): Promise<DetailResult<NewsFeed>> {
      const resolved = endpointsOf(query.venue, query.ticker);
      if (resolved === undefined) {
        return { ok: false, code: 'not-covered', message: say(query.locale, 'Binance 不认这个交易对。', 'Binance does not know this pair.') };
      }
      const page = Math.max(1, Number(query.cursor ?? '1') || 1);
      const pageSize = Math.max(1, Math.min(20, Math.floor(query.limit ?? 20)));
      const base = assetBaseOf(resolved.symbol, resolved.market);
      // 公告标题常写全名（Bitcoin）而不是代码（BTC）；有目录时带上全名，
      // 目录失败也不影响只按代码过滤。
      const assets = await readAssets(ports, query.locale);
      const assetName = assets.ok ? textOf(assetOf(assets.rows, base)?.['assetName']) : undefined;
      const response = await read(ports, `${NEWS_URL}?type=1&pageNo=${page}&pageSize=${pageSize}`, query.locale);
      if (!response.ok) return response.failure;
      const parsed = parseBinanceNews(
        response.body,
        assetName === undefined ? [base] : [base, assetName],
        page,
        pageSize,
        query.locale,
        ports.now(),
      );
      if (parsed === undefined) {
        return { ok: false, code: 'upstream-error', message: say(query.locale, 'Binance 公告响应不认识。', 'Binance returned an unrecognized announcement list.'), retryable: true };
      }
      return {
        ok: true,
        asOf: parsed.latest,
        data: { items: parsed.items, ...(parsed.nextCursor === undefined ? {} : { nextCursor: parsed.nextCursor }) },
      };
    },
    async live(
      section: 'news' | 'profile' | 'depth',
      query: DetailQuery,
      ports: DetailLivePorts,
      onResult: (result: DetailResult<unknown>) => void,
    ): Promise<DetailLive | undefined> {
      if (section !== 'depth') return undefined;
      const resolved = endpointsOf(query.venue, query.ticker);
      if (resolved === undefined) return undefined;
      const { endpoints, symbol, market } = resolved;
      // 币本位的档位是「张」：先拿面值，拿不到就交给 REST（那边会给可重试的失败）。
      let contractSize: number | undefined;
      if (market === 'coinm') {
        contractSize = await coinmContractSizeOf(ports, endpoints.base, symbol).catch(() => undefined);
        if (contractSize === undefined) return undefined;
      }
      let ticker: BinanceTickerFields | undefined;
      // 先补一次 24h 快照：WS 只给档位，没有最新价/涨跌。读失败不阻断推送。
      void read(ports, `${endpoints.base}${endpoints.ticker}?symbol=${symbol}`, query.locale).then((snapshotRead) => {
        if (snapshotRead.ok) ticker = parseBinanceTicker(snapshotRead.body, market);
      }).catch(() => { /* 推送不依赖它 */ });

      // dapi 的档位更新速度与 fapi 不同：只认 250ms/500ms，不拼 1000ms。
      const speed = market === 'coinm' ? '' : '@1000ms';
      const socket = await ports.connect(`${endpoints.ws}/ws/${symbol.toLowerCase()}@depth5${speed}`);
      let closed = false;
      const fail = (message: string): void => {
        if (closed) return;
        onResult({ ok: false, code: 'upstream-error', message, retryable: true });
      };
      socket.onMessage((message) => {
        if (closed) return;
        const book = depthMessageOf(message);
        if (book === undefined) return;
        const eventTime = numberOf(recordOf(message)?.['E']);
        const shaped = contractSize === undefined ? book : coinmDepthOf(book, contractSize);
        onResult({
          ok: true,
          data: depthDataOf(
            shaped,
            ticker,
            symbol,
            market === 'coinm' ? 'USD' : undefined,
          ),
          asOf: eventTime !== undefined && eventTime > 0 ? eventTime : ports.now(),
        });
      });
      socket.onClose(() => { if (!closed) fail('Binance 盘口推送连接已断开。'); });
      socket.onError((error) => { fail(`Binance 盘口推送失败：${error instanceof Error ? error.message : String(error)}`); });
      return {
        close() {
          closed = true;
          socket.close();
        },
      };
    },
    async depth(query: DetailQuery, ports: DetailPorts): Promise<DetailResult<DepthSnapshot>> {
      const resolved = endpointsOf(query.venue, query.ticker);
      if (resolved === undefined) {
        return {
          ok: false,
          code: 'not-covered',
          message: say(query.locale, 'Binance 不认这个交易对。', 'Binance does not know this pair.'),
        };
      }
      const { endpoints, symbol, market } = resolved;
      // 币本位的档位是「张」，换成「币」需要 per-symbol 面值；读不到就不画半份。
      const contractSize = market === 'coinm'
        ? await coinmContractSizeOf(ports, endpoints.base, symbol).catch(() => undefined)
        : undefined;
      if (market === 'coinm' && contractSize === undefined) {
        return {
          ok: false,
          code: 'upstream-error',
          message: say(
            query.locale,
            '读不到这个合约的每张面值，暂时无法换算盘口数量。',
            'Could not read this contract’s size, so the book quantities cannot be converted.',
          ),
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
      const ticker = tickerRead.ok ? parseBinanceTicker(tickerRead.body, market) : undefined;

      // 两侧都空且没有任何快照 = 没有可展示的东西；这是空态，不是一份假盘口。
      if (book.bids.length === 0 && book.asks.length === 0 && ticker?.last === undefined) {
        return {
          ok: false,
          code: 'not-covered',
          message: say(query.locale, 'Binance 没有返回这个交易对的盘口。', 'Binance returned no order book for this pair.'),
        };
      }

      const shaped = contractSize === undefined ? book : coinmDepthOf(book, contractSize);
      return {
        ok: true,
        data: depthDataOf(
          shaped,
          ticker,
          symbol,
          market === 'coinm' ? 'USD' : undefined,
        ),
        asOf: ticker?.asOf ?? ports.now(),
      };
    },
  };
}
