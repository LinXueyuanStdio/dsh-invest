/**
 * 行情页 → 标的详情的身份映射。
 *
 * 行情页拿到的是「指数 id / 榜单行」，详情页要的是 `venue:ticker`。这一层只做
 * 映射，不发请求、不判断能不能打开 —— 打开动作由核心的 `instrumentDetail` 决定。
 *
 * @module dsh-invest-market/client/instrument-link
 */

import type { GlobalAssetId, IndexId } from './market-data.ts';

/** 四个 A 股指数的腾讯 ticker（与 `tencent:index-quotes` 的载荷一致）。 */
export const INDEX_TICKERS: Readonly<Record<IndexId, string>> = {
  sse: 'sh000001',
  szse: 'sz399001',
  chinext: 'sz399006',
  star50: 'sh000680',
};

/** 全球资产里唯一能在 A 股详情页打开的（其余市场没有对应 venue）。 */
export const GLOBAL_INDEX_TICKER: Partial<Record<GlobalAssetId, string>> = {
  sse: 'sh000001',
};

/**
 * 全球指数 → 腾讯指数代码（`tencent.index.world` venue）。
 *
 * 腾讯 fqkline 实测有 K 线的六个指数；日经/富时/DAX/CAC 没有，改走东财的
 * `eastmoney.world`（`100.<CODE>`），两组合起来九个都有图。
 */
export const TENCENT_GLOBAL_INDEX: Readonly<Record<string, string>> = {
  hsi: 'hkHSI',
  hscei: 'hkHSCEI',
  hstech: 'hkHSTECH',
  sp500: 'usINX',
  nasdaq: 'usIXIC',
  dji: 'usDJI',
};

/**
 * 全球指数 → 东财 `100.` 代码（腾讯没有的那四个）。
 *
 * 代码是东财自己的写法，不是行情快照里的 id：`dax` 对应 `GDAXI`、`cac` 对应
 * `FCHI`。写错不会报「找不到」——`push2his` 会回 `data: null`，图上是空白。
 */
export const EASTMONEY_WORLD_INDEX: Readonly<Record<string, string>> = {
  nikkei: 'N225',
  ftse: 'FTSE',
  dax: 'GDAXI',
  cac: 'FCHI',
};

/** 腾讯指数代码 → 全球指数 id（TENCENT_GLOBAL_INDEX 的反表）。 */
const GLOBAL_INDEX_OF_TENCENT: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(TENCENT_GLOBAL_INDEX).map(([id, code]) => [code.toUpperCase(), id]),
);

/** 东财全球指数代码 → 全球指数 id（EASTMONEY_WORLD_INDEX 的反表）。 */
const GLOBAL_INDEX_OF_EASTMONEY: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(EASTMONEY_WORLD_INDEX).map(([id, code]) => [code.toUpperCase(), id]),
);

/**
 * 全球指数 → 详情 target。
 *
 * 三个来源：腾讯有图的六个、东财有图的四个、以及只有新浪报价的兜底。
 * @param id - `sina:world-indices` 的资产 id。
 * @returns `{ instrumentId, template }`；六+四之外走 quote-only。
 */
export function worldIndexTargetOf(id: string): { instrumentId: string; template: string } {
  const tencent = TENCENT_GLOBAL_INDEX[id];
  if (tencent !== undefined) return { instrumentId: `tencent.index.world:${tencent}`, template: 'market:index' };
  const eastmoney = EASTMONEY_WORLD_INDEX[id];
  if (eastmoney !== undefined) return { instrumentId: `eastmoney.world:${eastmoney}`, template: 'market:index' };
  return { instrumentId: `sina:world-indices:${id}`, template: 'market:quote' };
}

/**
 * 详情 target → 全球指数 id。
 *
 * 认四种写法：`sina:world-indices:<id>`（quote-only 页）、`tencent.index.world:<CODE>`、
 * 旧写法 `tencent.index:<CODE>` 与 `eastmoney.world:<CODE>`（有 K 线的指数页）。
 * 后三者的代码经反表回到 `hsi` / `nikkei` 这类 id，让报价 tab 继续读
 * `sina:world-indices` 的同一行。
 * @param instrumentId - `venue:ticker`。
 * @returns 全球指数 id；不是全球指数时 undefined。
 */
export function worldIndexIdOf(instrumentId: string): string | undefined {
  const text = instrumentId.trim();
  const direct = /^sina:world-indices:([a-z0-9-]+)$/i.exec(text);
  if (direct?.[1] !== undefined) return direct[1];
  const tencent = /^tencent\.index(?:\.world)?:([A-Za-z0-9.]+)$/.exec(text);
  if (tencent?.[1] !== undefined) return GLOBAL_INDEX_OF_TENCENT[tencent[1].toUpperCase()];
  const eastmoney = /^eastmoney\.world:([A-Za-z0-9.]+)$/.exec(text);
  if (eastmoney?.[1] !== undefined) return GLOBAL_INDEX_OF_EASTMONEY[eastmoney[1].toUpperCase()];
  return undefined;
}

/**
 * A 股 ETF 代码 → 腾讯 venue 的标的 id（`tencent:sh510300`）。
 *
 * 明明有东财 ETF venue，为什么用腾讯：ETF 页的图表走的是 `history` 切面，
 * 东财 push2his 在部分网络下会 socket hang up（详情页只剩「Loading candles」），
 * 腾讯的 fqkline 对场内基金稳定可用。ETF 持仓/期权/资金流 tab 仍按代码走
 * 东财/理杏仁的 dataset，不依赖这个 venue。
 * @param code - 6 位场内代码。
 * @returns `tencent:sh510300` 一类；不是 6 位代码时 undefined。
 */
export function etfInstrumentOf(code: string): string | undefined {
  if (!/^\d{6}$/.test(code)) return undefined;
  return code.startsWith('5') ? `tencent:sh${code}` : `tencent:sz${code}`;
}

/**
 * 指数 ticker → 6 位指数代码。
 *
 * 只认显式市场前缀：`sh000001` 与 `sz399001` 的前缀是身份的一部分，裸 6 位里
 * `000001` 既可能是上证指数也可能是平安银行 —— 猜错会把指数页画成个股。
 * @param instrumentId - `venue:ticker` 或裸 ticker。
 * @returns 6 位代码；不是沪深指数时 undefined。
 */
export function indexCodeOfInstrument(instrumentId: string): string | undefined {
  const text = instrumentId.trim().toLowerCase();
  const at = text.indexOf(':');
  const venue = at >= 0 ? text.slice(0, at) : '';
  const ticker = at >= 0 ? text.slice(at + 1) : text;
  if (venue === 'eastmoney.index' && /^\d{6}$/.test(ticker)) return ticker;
  if (/^sh0\d{5}$/.test(ticker)) return ticker.slice(2);
  if (/^sz399\d{3}$/.test(ticker)) return ticker.slice(2);
  return undefined;
}

/**
 * 板块详情 target → `BK` 代码。
 * @param instrumentId - `venue:ticker` 或裸 ticker。
 * @returns `BK` 开头 4 位数字；不是板块时 undefined。
 */
export function boardCodeOfInstrument(instrumentId: string): string | undefined {
  const text = instrumentId.trim().toLowerCase();
  const at = text.indexOf(':');
  const venue = at >= 0 ? text.slice(0, at) : '';
  const ticker = (at >= 0 ? text.slice(at + 1) : text).toUpperCase();
  if (venue === 'eastmoney.board' && /^BK\d{4}$/.test(ticker)) return ticker;
  return undefined;
}

/**
 * 成分股代码 → 腾讯 ticker。
 * @param code - 6 位证券代码。
 * @param market - 东财的 `f13`（1 沪 / 0 深）。
 * @returns `sh600519` / `sz000001` 一类。
 */
export function tencentTickerOfConstituent(code: string, market: number | undefined): string {
  if (market === 1) return `sh${code}`;
  if (market === 0) return `sz${code}`;
  return code.startsWith('6') ? `sh${code}` : `sz${code}`;
}

/**
 * 成分股/持仓行 → 腾讯 ticker（沪深京）。
 *
 * 比 {@link tencentTickerOfConstituent} 多认两件事：官方来源给的交易所原名
 * （`上海证券交易所`），以及 4/8 开头的北交所代码。ETF 持仓行没有 market 字段，
 * 只能靠代码前缀推 —— 用旧函数会把北交所写成深市。
 * @param row - 至少要 code；有 market/exchange 时优先用它们。
 * @returns `sh600519` 一类；不是 6 位 A 股代码时 undefined。
 */
export function tickerOfConstituent(row: {
  readonly code: string;
  readonly market?: number;
  readonly exchange?: string;
}): string | undefined {
  if (!/^\d{6}$/.test(row.code)) return undefined;
  const exchange = row.exchange ?? '';
  if (exchange.includes('上海')) return `sh${row.code}`;
  if (exchange.includes('深圳')) return `sz${row.code}`;
  if (exchange.includes('北京')) return `bj${row.code}`;
  if (row.market === 1) return `sh${row.code}`;
  if (row.market === 0) return `sz${row.code}`;
  if (/^[48]/.test(row.code)) return `bj${row.code}`;
  if (/^[69]/.test(row.code)) return `sh${row.code}`;
  if (/^[023]/.test(row.code)) return `sz${row.code}`;
  return undefined;
}

/** 个股/ETF 的东财 venue + 6 位代码。 */
export interface EastmoneyStockRef {
  readonly venue: string;
  readonly ticker: string;
}

/**
 * 把详情 target 归一到东财股票 secid 需要的 venue/ticker。
 *
 * `tencent:sh600519` 与 `tencent:600519` 都要能推；`eastmoney.sh.etf` 复用沪市
 * secid（`1.<code>`），所以统一折成 `eastmoney.sh.stock` / `eastmoney.sz.stock`。
 * @param instrumentId - `venue:ticker`。
 * @returns venue + 6 位代码；不是沪深京股票/ETF 时 undefined。
 */
export function eastmoneyStockOf(instrumentId: string): EastmoneyStockRef | undefined {
  const text = instrumentId.trim().toLowerCase();
  const at = text.indexOf(':');
  const venue = at >= 0 ? text.slice(0, at) : '';
  let ticker = at >= 0 ? text.slice(at + 1) : text;
  if (venue === 'tencent') {
    if (/^\d{6}$/.test(ticker)) {
      const market = ticker.startsWith('92') ? 'bj' : /^[569]/.test(ticker) ? 'sh' : /^[48]/.test(ticker) ? 'bj' : 'sz';
      return { venue: `eastmoney.${market}.stock`, ticker };
    }
    if (/^(sh|sz|bj)\d{6}$/.test(ticker)) {
      const prefix = ticker.slice(0, 2);
      ticker = ticker.slice(2);
      if (prefix === 'sh') return { venue: 'eastmoney.sh.stock', ticker };
      if (prefix === 'sz') return { venue: 'eastmoney.sz.stock', ticker };
      return { venue: 'eastmoney.bj.stock', ticker };
    }
  }
  if (/^eastmoney\.(sh|sz|bj)\.(stock|etf)$/.test(venue) && /^\d{6}$/.test(ticker)) {
    const market = /^eastmoney\.(sh|sz|bj)\./.exec(venue)?.[1] ?? 'sh';
    return { venue: `eastmoney.${market}.stock`, ticker };
  }
  if (venue === 'eastmoney' && /^\d{6}$/.test(ticker)) {
    return { venue: ticker.startsWith('6') ? 'eastmoney.sh.stock' : 'eastmoney.sz.stock', ticker };
  }
  return undefined;
}

/**
 * 理杏仁的个股口径：市场 + 代码。
 *
 * 三个来源三种写法，归一后才交给 dataset：
 *  · A 股（东财/腾讯）→ `cn` + 6 位；
 *  · 长桥 `700.HK` / `AAPL.US` → `hk` / `us`（港股补零交给 provider，它认得 `700`）；
 *  · FMP `fmp:stock:AAPL` → `us`。
 */
export interface LixingerCompanyRef {
  readonly market: 'cn' | 'hk' | 'us';
  readonly ticker: string;
}

/**
 * 详情 target → 理杏仁能查的个股。
 * @param instrumentId - `venue:ticker`。
 * @returns 市场与代码；不是 A 股/港股/美股个股时 undefined。
 */
export function lixingerCompanyOf(instrumentId: string): LixingerCompanyRef | undefined {
  const text = instrumentId.trim();
  const at = text.indexOf(':');
  const venue = (at >= 0 ? text.slice(0, at) : '').toLowerCase();
  const ticker = (at >= 0 ? text.slice(at + 1) : text).trim();
  if (venue === 'longbridge') {
    const match = /^([A-Za-z0-9.-]{1,20})\.(HK|US)$/i.exec(ticker);
    if (match === null) return undefined;
    const code = (match[1] ?? '').toUpperCase();
    return match[2]?.toUpperCase() === 'HK'
      ? { market: 'hk', ticker: code }
      : { market: 'us', ticker: code };
  }
  if (venue === 'fmp') {
    const symbol = ticker.replace(/^stock:/i, '').toUpperCase();
    return /^[A-Z][A-Z0-9.-]{0,9}$/.test(symbol) ? { market: 'us', ticker: symbol } : undefined;
  }
  const cn = eastmoneyStockOf(instrumentId);
  return cn === undefined ? undefined : { market: 'cn', ticker: cn.ticker };
}

/** ETF 持仓来源。 */
export interface EtfHoldingsRef {
  readonly id: 'eastmoney:etf-holdings' | 'fmp:etf-holdings';
  readonly ticker: string;
  readonly venue?: string;
}

/**
 * 详情 target → ETF 持仓来源。
 *
 * A 股 ETF 走天天基金 F10（`eastmoney.sh.etf` / `sse` 等），美股 ETF 走 FMP。
 * @param instrumentId - `venue:ticker`。
 * @returns 来源 + ticker；不是 ETF 时 undefined。
 */
export function etfHoldingsOf(instrumentId: string): EtfHoldingsRef | undefined {
  const text = instrumentId.trim();
  const at = text.indexOf(':');
  const venue = (at >= 0 ? text.slice(0, at) : '').toLowerCase();
  const ticker = (at >= 0 ? text.slice(at + 1) : text).toUpperCase();
  if (/^eastmoney\.(sh|sz)\.etf$/.test(venue) && /^\d{6}$/.test(ticker)) {
    return { id: 'eastmoney:etf-holdings', ticker, venue };
  }
  if ((venue === 'sse' || venue === 'szse') && /^\d{6}$/.test(ticker)) {
    return { id: 'eastmoney:etf-holdings', ticker, venue: `eastmoney.${venue === 'sse' ? 'sh' : 'sz'}.etf` };
  }
  /*
   * 场内基金的详情页用腾讯 venue 画 K 线；持仓仍按东财 ETF 的代码取。
   * 腾讯的 ETF 标的可以写成 `tencent:510300`，也可以是带市场前缀的
   * `tencent:sh510300`（`etfInstrumentOf` 给的就是后者）——两种都要认，
   * 否则详情页的「持仓」tab 永远不出现。
   */
  if (venue === 'tencent') {
    const prefixed = /^(sh|sz)(\d{6})$/i.exec(ticker);
    const code = prefixed?.[2] ?? ticker;
    if (/^\d{6}$/.test(code) && /^[15]/.test(code)) {
      const exchange = prefixed?.[1]?.toLowerCase() ?? (code.startsWith('5') ? 'sh' : 'sz');
      return { id: 'eastmoney:etf-holdings', ticker: code, venue: `eastmoney.${exchange}.etf` };
    }
  }
  if (venue === 'fmp' && /^[A-Z0-9.^-]{1,16}$/.test(ticker)) {
    return { id: 'fmp:etf-holdings', ticker };
  }
  return undefined;
}

/** 全球资产 target → `sina:global` 的 id。 */
export function globalIdOf(instrumentId: string): string | undefined {
  const text = instrumentId.trim();
  const match = /^sina-global:([a-z0-9-]+)$/i.exec(text);
  return match?.[1];
}

/** 新浪期权支持的 ETF 标的。 */
const OPTION_UNDERLYINGS = new Set(['510050', '510300', '588000', '510500']);

/** ETF target → 期权标的代码。 */
export function optionUnderlyingOf(instrumentId: string): string | undefined {
  const text = instrumentId.trim();
  const at = text.indexOf(':');
  const ticker = (at >= 0 ? text.slice(at + 1) : text).toUpperCase();
  return /^\d{6}$/.test(ticker) && OPTION_UNDERLYINGS.has(ticker) ? ticker : undefined;
}

/** 期货 / 贵金属 → `sina.futures` 的标的 id。 */
export function futuresInstrumentOf(id: string): string {
  return `sina.futures:${id}`;
}

/**
 * 可转债代码 → 东财股票 venue 的标的 id。
 *
 * 转债在交易所里就是「股票」那一栏的证券：沪市 `11xxxx`、深市 `12xxxx`。用它
 * 而不是新造一个 `eastmoney.cb` venue，是因为东财的 stock venue 本来就认这两段
 * 代码（`segmentsOf('eastmoney.sh.stock')` 含 `11`、深市含 `12`），K 线的 secid
 * 也正是 `1.<code>` / `0.<code>`。
 * @param code - 6 位转债代码。
 * @returns `eastmoney.sh.stock:113050` 一类；不是转债代码时 undefined。
 */
export function convertibleInstrumentOf(code: string): string | undefined {
  if (!/^\d{6}$/.test(code)) return undefined;
  if (code.startsWith('11')) return `eastmoney.sh.stock:${code}`;
  if (code.startsWith('12')) return `eastmoney.sz.stock:${code}`;
  return undefined;
}


/** 港股 5 位代码 → `eastmoney.hk.stock` 的标的 id。 */
export function hkStockInstrumentOf(id: string): string | undefined {
  return /^\d{5}$/.test(id) ? `eastmoney.hk.stock:${id}` : undefined;
}

/** 美股代码 → `eastmoney.us.stock` 的标的 id（统一大写）。 */
export function usStockInstrumentOf(id: string): string | undefined {
  const text = id.trim();
  return /^[A-Za-z][A-Za-z0-9.-]{0,9}$/.test(text)
    ? `eastmoney.us.stock:${text.toUpperCase()}`
    : undefined;
}
