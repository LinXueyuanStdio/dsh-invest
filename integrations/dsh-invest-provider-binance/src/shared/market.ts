/**
 * 合并身份之后的 ticker 语法。
 *
 * 现货与 USDⓈ-M 永续在 Binance 用同一套 symbol（`BTCUSDT`），单看 ticker 分不出来；
 * 而旧 `Venue.bars` 只有 ticker、没有市场轴。行情面因此把**市场键写进 ticker**：
 * 线性永续是 `<marketKey>:<symbol>`（`linear-usdt:BTCUSDT`），调用 Binance futures
 * API 前再摘掉前缀。这样完整的 instrument 就是 `BINANCE:linear-usdt:BTCUSDT`，
 * 现货 `BINANCE:BTCUSDT` 与 COIN-M `BINANCE:BTCUSD_PERP` 各自唯一。
 *
 * 不用后缀（`.P`）：后缀会和真实 symbol 的尾部混在一起，`symbol.endsWith('.P')`
 * 这种判断在大小写与带空格的手写输入上都不稳；市场键放前面是显式的。
 *
 * @module dsh-invest-provider-binance/shared/market
 */

import { marketKey } from 'dsh-invest/identity';
import type { MarketKey } from 'dsh-invest';

/** 现货市场键。 */
export const SPOT_MARKET = marketKey('spot');

/** 线性 USDⓈ-M 永续市场键（`perp` + `linear/USDT`）。 */
export const LINEAR_MARKET = marketKey('perp', { margin: 'linear', settle: 'USDT' });

/** 反向 COIN-M 永续市场键（`perp` + `inverse/BTC`）。 */
export const INVERSE_MARKET = marketKey('perp', { margin: 'inverse', settle: 'BTC' });

/** 线性永续的行情面前缀；上游不认它。 */
export const LINEAR_PREFIX = `${LINEAR_MARKET}:`;

/** Binance 自己的 COIN-M 写法：`BASEUSD_PERP` 或 `BASEUSD_YYMMDD`。 */
const INVERSE_SYMBOL = /^[A-Z0-9]+_(?:PERP|\d{6})$/;

/**
 * 是不是线性的行情面写法。
 *
 * 认三种：新写法带市场键（`linear-usdt:...`）、旧写法带旧前缀、规范标的自带结算段
 * （`BTC/USDT:USDT`）。
 */
export function isPerpTicker(ticker: string): boolean {
  const text = withoutVenue(ticker);
  const { market, symbol } = splitTicker(text);
  if (market !== undefined) return market === LINEAR_MARKET;
  if (text.toUpperCase().startsWith(LINEAR_PREFIX.toUpperCase())) return true;
  const [pair = '', settle = ''] = symbol.toUpperCase().split(':');
  if (!pair.includes('/') || settle === '') return false;
  const quote = (pair.split('/')[1] ?? '').split('-')[0] ?? '';
  return settle.split('-')[0] === quote && quote !== '';
}

/** 行情面 ticker → 上游 symbol。没有前缀时原样返回。 */
export function stripPerpPrefix(ticker: string): string {
  const value = ticker.trim();
  return isPerpTicker(value) ? value.slice(LINEAR_PREFIX.length) : value;
}

/**
 * 是不是反向永续的行情面写法。
 *
 * 认三种：新写法带市场键（`inverse-btc:...`）、DAPI 原生符号（`BTCUSD_PERP`）、
 * 规范标的自带结算段且结算≠计价（`BTC/USD:BTC`）。
 */
export function isInverseTicker(ticker: string): boolean {
  const text = withoutVenue(ticker);
  const { market, symbol } = splitTicker(text);
  if (market !== undefined) return market === INVERSE_MARKET;
  if (INVERSE_SYMBOL.test(symbol.toUpperCase())) return true;
  const [pair = '', settle = ''] = symbol.toUpperCase().split(':');
  if (!pair.includes('/') || settle === '') return false;
  const quote = (pair.split('/')[1] ?? '').split('-')[0] ?? '';
  return settle.split('-')[0] !== quote;
}

/** 现货：带 `spot:` 市场键，或既不是线性也不是反向的旧写法。 */
export function isSpotTicker(ticker: string): boolean {
  const { market } = splitTicker(withoutVenue(ticker));
  if (market !== undefined) return market === SPOT_MARKET;
  return !isPerpTicker(ticker) && !isInverseTicker(ticker);
}

/** 行情面 ticker 的市场键前缀：`spot:BTC/USDT`、`inverse-btc:BTC/USD:BTC`。 */
export function tickerOf(market: MarketKey, symbol: string): string {
  return `${market}:${symbol}`;
}

/**
 * 拆出行情面 ticker 的市场键与标的。
 *
 * 只认**已声明**的三个市场键；`BTC/USDT:USDT` 的冒号后是结算币，不是市场键。
 * @param ticker - 行情面 ticker（可能带市场键前缀，也可能是旧写法）。
 * @returns 市场键（没有时 undefined）与去掉前缀的标的。
 */
export function splitTicker(ticker: string): { readonly market?: MarketKey; readonly symbol: string } {
  const text = ticker.trim();
  const colon = text.indexOf(':');
  if (colon <= 0) return { symbol: text };
  const head = text.slice(0, colon).toLowerCase();
  if (head !== SPOT_MARKET && head !== LINEAR_MARKET && head !== INVERSE_MARKET) return { symbol: text };
  return { market: head, symbol: text.slice(colon + 1).trim() };
}

/**
 * 拆掉 venue 段（`BINANCE:`），保留市场键。
 *
 * 市场键与 venue 段长得一样（`linear-usdt:` / `spot:`），先按已知市场键放行，
 * 否则 `linear-usdt:BTCUSDT` 会被当成「venue=linear-usdt」剥掉。
 */
function withoutVenue(ticker: string): string {
  const text = ticker.trim();
  const colon = text.indexOf(':');
  if (colon <= 0) return text;
  const head = text.slice(0, colon).toLowerCase();
  if (head === SPOT_MARKET || head === LINEAR_MARKET || head === INVERSE_MARKET) return text;
  return /^[A-Za-z0-9_.-]+$/.test(text.slice(0, colon)) ? text.slice(colon + 1).trim() : text;
}

/** 报价资产。长的在前：`FDUSD` 必须先于 `USD`，否则会切错币种。 */
const QUOTE_ASSETS = [
  'FDUSD', 'USDT', 'USDC', 'TUSD', 'BUSD', 'DAI',
  'BTC', 'ETH', 'BNB',
  'EUR', 'TRY', 'BRL', 'ARS', 'ZAR', 'GBP', 'AUD', 'JPY', 'RUB', 'UAH', 'NGN',
  'PLN', 'RON', 'MXN', 'CZK', 'IDRT', 'BIDR', 'USD',
] as const;

const QUOTES_BY_LENGTH = [...QUOTE_ASSETS].sort((left, right) => right.length - left.length);

/** `BTCUSDT` → `{ base: 'BTC', quote: 'USDT' }`；拆不出时 undefined，不猜。 */
function pairOfSymbol(symbol: string): { readonly base: string; readonly quote: string } | undefined {
  const upper = symbol.trim().toUpperCase();
  const quote = QUOTES_BY_LENGTH.find((one) => upper.length > one.length && upper.endsWith(one));
  if (quote === undefined) return undefined;
  return { base: upper.slice(0, upper.length - quote.length), quote };
}

/**
 * 上游 ticker → 行情面/交易面共用的**规范标的**。
 *
 * 三个市场各一种形状：
 *  · 现货：`BASE/QUOTE`（`BTC/USDT`）
 *  · USDⓈ-M：`BASE/QUOTE:QUOTE`（`BTC/USDT:USDT`，结算币自证）
 *  · 反向永续：`BASE/USD:BASE`（`BTC/USD:BTC`，结算币是基础币）
 * 已经是规范形状时原样返回（大小写归一）；认不出返回 undefined。
 * @param market - 这个标的属于哪个市场。
 * @param ticker - 上游写法、旧写法或已规范写法。
 * @returns 规范标的。
 */
export function canonicalSymbolOf(market: MarketKey, ticker: string): string | undefined {
  const raw = splitTicker(withoutVenue(ticker)).symbol.trim();
  if (raw === '') return undefined;
  if (market === INVERSE_MARKET) {
    if (isInverseTicker(raw)) return binanceCoinmInstrument(raw.toUpperCase());
    const [pair = '', settle = ''] = raw.toUpperCase().split(':');
    const [base = '', quote = ''] = pair.split('/');
    if (base === '' || quote === '') return undefined;
    const expiry = settle.split('-')[1];
    return expiry === undefined || expiry === '' ? `${base}/${quote}:${base}` : `${base}/${quote}:${base}-${expiry}`;
  }
  const [pair = '', settle = ''] = raw.toUpperCase().split(':');
  if (pair.includes('/')) {
    const [base = '', quote = ''] = pair.split('/');
    if (base === '' || quote === '') return undefined;
    if (market === SPOT_MARKET) return `${base}/${quote}`;
    const spec = settle.split('-')[0] ?? '';
    return `${base}/${quote}:${spec === '' ? quote : spec}`;
  }
  const parsed = pairOfSymbol(pair);
  if (parsed === undefined) return undefined;
  const spec = settle.split('-')[0] ?? '';
  if (market === SPOT_MARKET) return `${parsed.base}/${parsed.quote}`;
  return `${parsed.base}/${parsed.quote}:${spec === '' ? parsed.quote : spec}`;
}

/**
 * 行情面 ticker（可带市场键）→ **上游**认的 symbol。
 *
 * 三个上游的写法互不相同：现货/USDⓈ-M 是连写（`BTCUSDT`），反向永续是 DAPI 的
 * `BTCUSD_PERP`。`request` / 推送频道 / 详情端点都从这里取。
 * @param ticker - 行情面 ticker（可带 venue 段、市场键、规范标的）。
 * @returns 上游 symbol；认不出时原样返回（让上游报 400，而不是在本机编一个）。
 */
export function upstreamSymbolOf(ticker: string): string {
  const text = withoutVenue(ticker);
  const { market, symbol } = splitTicker(text);
  if (market === INVERSE_MARKET || (market === undefined && isInverseTicker(symbol))) {
    return binanceCoinmSymbol(symbol);
  }
  // 规范标的的 `:SETTLE` 段不属上游 symbol；只有 DAPI 的 `_` 要保留（上面已处理）。
  return (symbol.split(':')[0] ?? '').replace(/[/-]/g, '').toUpperCase();
}

/**
 * 行情面 ticker → 市场键。
 *
 * 市场键前缀优先（`inverse-btc:...`）；没有前缀时按**旧写法**兜底（线性前缀、
 * `_PERP` 后缀、规范标的的结算段）—— 旧图表文档与自选在迁移前还能读。
 * @param ticker - 行情面 ticker。
 * @returns 规范市场键。
 */
export function marketOfTicker(ticker: string): MarketKey {
  const text = withoutVenue(ticker);
  const byKey = splitTicker(text).market;
  if (byKey !== undefined) return byKey;
  if (isPerpTicker(text)) return LINEAR_MARKET;
  if (isInverseTicker(text)) return INVERSE_MARKET;
  // 新形状但没有市场键：`BASE/QUOTE:SETTLE`，结算≠计价即反向。
  const [pair = '', settle = ''] = text.split(':');
  if (pair.includes('/') && settle !== '') {
    const quote = pair.slice(pair.indexOf('/') + 1).split('-')[0] ?? '';
    return settle.split('-')[0]?.toUpperCase() === quote.toUpperCase() ? LINEAR_MARKET : INVERSE_MARKET;
  }
  return SPOT_MARKET;
}

/**
 * 一次读的市场。优先级：ticker 里显式声明的市场键 > 结构化 `family`/`contract` >
 * 旧符号形状。
 *
 * 形状兜底放在最后：结构化字段是调用方对「这次要读哪个市场」的声明，一个手写的
 * 符号不该把它顶掉。旧写法（`BTCUSDT_PERP`、`BTC/USD:BTC`，没有市场键、family
 * 只是缺省的 spot）仍能靠形状读出来，那是迁移期唯一的例外。
 */
export function marketOfSeries(series: {
  readonly family: string;
  readonly contract?: { readonly margin?: string; readonly settle?: string };
  readonly symbol: string;
}): MarketKey {
  const text = withoutVenue(series.symbol);
  const byKey = splitTicker(text).market;
  if (byKey !== undefined) return byKey;
  if (series.family === 'perp') {
    return series.contract?.margin === 'inverse' ? INVERSE_MARKET : LINEAR_MARKET;
  }
  if (series.family !== 'spot' && series.family !== '') return SPOT_MARKET;
  if (isInverseTicker(text)) return INVERSE_MARKET;
  if (isPerpTicker(text)) return LINEAR_MARKET;
  return SPOT_MARKET;
}

/** DAPI 的原生合约符号（已经带 `_PERP` / `_YYMMDD` 时原样保留）。 */
const DAPI_SYMBOL = /^[A-Z0-9]+_(?:PERP|\d{6})$/;

/**
 * 交易面的标的 → DAPI 合约符号。
 *
 * ccxt 的 binancecoinm 用 `BTC/USD:BTC`（永续）与 `BTC/USD:BTC-250328`（交割）；
 * DAPI 用 `BTCUSD_PERP` / `BTCUSD_250328`。已经写好的 DAPI 符号原样返回，
 * 调用方不必判断当前是哪一种。
 * @param instrumentId - 交易面标的（ccxt 形式）或 DAPI 符号；可带 venue/市场键前缀。
 * @returns 上游 `dapi` 认的符号；认不出时尽力拼一个（可能是空串）。
 */
export function binanceCoinmSymbol(instrumentId: string): string {
  const stripped = splitTicker(withoutVenue(instrumentId)).symbol.trim().toUpperCase();
  if (stripped === '') return '';
  if (DAPI_SYMBOL.test(stripped)) return stripped;
  const [pair = '', settle = ''] = stripped.split(':');
  const compact = pair.replace(/[/_-]/g, '');
  if (compact === '') return stripped;
  const [, expiry] = settle.split('-');
  return expiry === undefined || expiry === '' ? `${compact}_PERP` : `${compact}_${expiry}`;
}

/**
 * DAPI 合约符号 → 交易面的标的。
 *
 * 与 ccxt 的 binancecoinm 约定一致（结算币是基础币）：`BTCUSD_PERP` → `BTC/USD:BTC`。
 * 认不出的符号原样返回，不编一个看似合理的 base/quote。
 * @param symbol - `dapi` 的合约符号。
 * @returns 交易面标的。
 */
export function binanceCoinmInstrument(symbol: string): string {
  const match = /^(.*)USD(?:_(PERP|\d{6}))?$/.exec(symbol.toUpperCase());
  const base = match?.[1] ?? '';
  if (base === '') return symbol;
  const expiry = match?.[2];
  return `${base}/USD:${base}${expiry === undefined || expiry === 'PERP' ? '' : `-${expiry}`}`;
}

/**
 * 行情面 ticker → **交易面**的 instrumentId。
 *
 * 迁到「市场键 + 规范标的」之后，两者是同一个字符串去掉市场键：行情面
 * `inverse-btc:BTC/USD:BTC` → 交易面 `BTC/USD:BTC`。旧写法（`BTCUSD_PERP`、
 * `linear-usdt:BTCUSDT`）也能折，供迁移期与手写输入使用。
 * @param ticker - 行情面 ticker（可带 venue 段）。
 * @returns 交易面 instrumentId；认不出时 undefined。
 */
export function tradingInstrumentOf(ticker: string): string | undefined {
  const text = withoutVenue(ticker);
  if (text === '') return undefined;
  const byKey = splitTicker(text).market;
  if (byKey !== undefined) return canonicalSymbolOf(byKey, text);
  const market = marketOfTicker(text);
  // 旧写法里 `BTCUSDT` 不带任何结构，按市场补出规范形状。
  return canonicalSymbolOf(market, text);
}


/**
 * 交易面标的 → base/quote。
 *
 * 三种写法都认：`BTC/USDT`、`BTC/USDT:USDT`（结算段不参与）、`BTCUSDT`（连写）、
 * `BTC/USD:BTC`（反向）。手续费折算只要 base/quote，不该各自 `split('/')` ——
 * 带结算段时那样会得到 `quote='USDT:USDT'`。
 * @param instrumentId - 交易面标的（可带 venue/市场键）。
 * @returns base/quote；认不出时 undefined。
 */
export function baseQuoteOf(instrumentId: string): { readonly base: string; readonly quote: string } | undefined {
  const canonical = canonicalSymbolOf(SPOT_MARKET, instrumentId);
  if (canonical === undefined) return undefined;
  const [base = '', quote = ''] = canonical.split('/');
  if (base === '' || quote === '') return undefined;
  return { base, quote };
}
