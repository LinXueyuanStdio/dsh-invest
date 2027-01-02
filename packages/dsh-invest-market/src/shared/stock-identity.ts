import { ashareExchangeOf, ashareTickerOf, fundExchangeOf } from 'dsh-invest/identity';

/** 详情 target 里与身份有关的最小形状。 */
export interface InstrumentTargetLike {
  readonly venue?: string;
  readonly ticker?: string;
  readonly market?: string;
}

/** 结构化 venue/ticker；缺一个就 undefined。 */
export function venueTickerOf(target: InstrumentTargetLike): { readonly venue: string; readonly ticker: string } | undefined {
  const venue = target.venue?.trim().toLowerCase() ?? '';
  const ticker = target.ticker?.trim() ?? '';
  return venue === '' || ticker === '' ? undefined : { venue, ticker };
}

/**
 * 指数 ticker → 6 位指数代码。
 *
 * 只认显式市场前缀：`sh000001` 与 `sz399001` 的前缀是身份的一部分，裸 6 位里
 * `000001` 既可能是上证指数也可能是平安银行 —— 猜错会把指数页画成个股。
 * @param target - 结构化目标。
 * @returns 6 位代码；不是沪深指数时 undefined。
 */
export function indexCodeOfInstrument(target: InstrumentTargetLike): string | undefined {
  const parts = venueTickerOf(target);
  if (parts === undefined) return undefined;
  const { venue, ticker } = parts;
  if (venue === 'ths.cn.index' && /^\d{6}\.(?:SH|SZ|BJ|TI)$/i.test(ticker)) return ticker.toUpperCase();
  if (venue === 'eastmoney.index' && /^\d{6}$/.test(ticker)) return ticker;
  if (/^sh0\d{5}$/.test(ticker)) return ticker.slice(2);
  if (/^sz399\d{3}$/.test(ticker)) return ticker.slice(2);
  return undefined;
}

/**
 * 详情 target → A 股数据集的参数。
 *
 * 只透传 target 自己的 venue/ticker，**不**拼另一个 venue 的 id：交易所轴（沪/深/北）
 * 是数据提供方的代码规则，由它在数据集里认（`secidOfStock` 用 `venueOfCode`）。
 * 这里只回答「这只标的看起来是不是 A 股」，用于决定 tab 的提示文案。
 * @param target - 详情标的（venue + 源侧 ticker）。
 * @returns 数据集参数；不是 A 股代码时 undefined。
 */
export function aShareParamsOf(target: { readonly venue?: string; readonly ticker?: string }): { venue: string; ticker: string } | undefined {
  const ticker = target.ticker?.trim() ?? '';
  if (!ashareTickerOf(ticker)) return undefined;
  const venue = target.venue?.trim() ?? '';
  // 指数/板块的代码也是 6 位：venue 不像个股/ETF 时不认。
  if (!isAShareEquityVenue(venue)) return undefined;
  return { venue, ticker };
}

/** 个股/ETF 的 venue（A 股行情源）；指数、板块、全球指数不在这里。 */
export function isAShareEquityVenue(venue: string): boolean {
  return venue === '' || venue === 'sse' || venue === 'szse' || venue === 'eastmoney' || venue === 'tencent'
    || /^eastmoney\.(?:sh|sz|bj)\.(?:stock|etf)$/.test(venue) || /^ths\.(?:sh|sz|bj)\.stock$/.test(venue) || /^baostock\.(?:sh|sz)\.stock$/.test(venue);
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
 * @param target - 结构化目标。
 * @returns 市场与代码；不是 A 股/港股/美股个股时 undefined。
 */
export function lixingerCompanyOf(target: InstrumentTargetLike): LixingerCompanyRef | undefined {
  const parts = venueTickerOf(target);
  if (parts === undefined) return undefined;
  const { venue, ticker } = parts;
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
  /*
   * A 股只取 6 位代码（理杏仁的参数就是它），不做 venue 映射。venue 仍要过一遍：
   * 指数/板块的 6 位代码不是个股，给出去会让基本面 tab 拉一个不存在的公司。
   */
  if (!isAShareEquityVenue(venue)) return undefined;
  const bare = ashareTickerOf(ticker)?.code;
  return bare === undefined ? undefined : { market: 'cn', ticker: bare };
}

// 场景没有界面模板帮忙区分股票、转债、ETF 和指数。显式交易所与代码不符时不能跨市场猜测。
function listingCode(target: InstrumentTargetLike, kind: 'stock' | 'etf') {
  const parsed = ashareTickerOf(target.ticker ?? '');
  if (!parsed || !target.venue) return undefined;
  const exchange = kind === 'stock' ? ashareExchangeOf(parsed.code)?.toLowerCase() : fundExchangeOf(parsed.code);
  if (!exchange || (parsed.exchange && exchange !== parsed.exchange)) return undefined;
  const venue = target.venue;
  const listed = venue === 'sse' ? 'sh' : venue === 'szse' ? 'sz' : /\.(sh|sz|bj)\./.exec(venue)?.[1];
  if (listed && listed !== exchange) return undefined;
  if (kind === 'stock' && venue.endsWith('.etf')) return undefined;
  return parsed.code;
}

export function companyParamsOf(target: InstrumentTargetLike) {
  if (target.market !== 'stock') return undefined;
  const company = lixingerCompanyOf(target);
  if (!company) return undefined;
  if (company.market === 'cn' && !listingCode(target, 'stock')) return undefined;
  return { ...company };
}

export function sectorParamsOf(target: InstrumentTargetLike) {
  if (target.market !== 'stock' && target.market !== 'etf') return undefined;
  const ref = aShareParamsOf(target);
  const ticker = ref && listingCode(ref, target.market);
  return ref && ticker ? { venue: ref.venue, ticker } : undefined;
}
