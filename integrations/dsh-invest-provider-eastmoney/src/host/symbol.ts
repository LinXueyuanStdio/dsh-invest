/**
 * 场内 ETF 代码归一化。
 *
 * 东财的行情标识是 `secid = <market>.<code>`,其中 `1` = 沪市、`0` = 深市。
 * 用户更常写裸 6 位(`510050`)或带前缀(`sh510050`),所以这里只做一件事:
 * 把三种写法折成 `{ market, code }`。
 *
 * 只认**场内基金代码段**,不猜股票:`5` 开头是沪市基金,`15/16/18` 开头是深市
 * 基金。把 `600519` 也收进来的话,这个「ETF 源」会静默变成第二个 A 股源,
 * 而它的目录里并没有那只票 —— 手写代码能出图、列表里搜不到,是最难排查的一种
 * 不一致。
 *
 * @module dsh-invest-provider-eastmoney/host/symbol
 */

/** 东财的市场号:1 = 沪市,0 = 深市。 */
export type EastmoneyMarket = 0 | 1;

/** 归一化结果。 */
export interface EastmoneySymbol {
  /** 裸 6 位代码。 */
  readonly code: string;
  /** 市场号。 */
  readonly market: EastmoneyMarket;
}

/** 显式前缀(大小写不敏感)。 */
const EXPLICIT = /^(sh|sz)(\d{6})$/;

/** 裸 6 位代码。 */
const BARE = /^\d{6}$/;

/**
 * 按代码段判市场;不认识就返回 undefined。
 * @param code - 裸 6 位代码。
 * @returns 市场号,或 undefined。
 */
function marketOf(code: string): EastmoneyMarket | undefined {
  if (code.startsWith('5')) return 1;
  if (code.startsWith('15') || code.startsWith('16') || code.startsWith('18')) return 0;
  return undefined;
}

/**
 * 把用户写法折成东财的 `(market, code)`。
 *
 * 前缀**不能**绕过代码段:它只用来核对写法,市场永远由代码段决定。
 * `sh600519` 若按前缀放行,这个「ETF 源」就会去拉贵州茅台的 K 线(实测上游
 * 认 `1.600519`);`sh159915` 则会打一个不存在的 secid `1.159915`。两种都是
 * 「手写能出图、目录里搜不到」的不一致,正是这个文件要挡的。
 * @param raw - `510050` / `SH510050` / `sh510050` / `sz159915`。
 * @returns 归一化结果;不是场内基金代码、或前缀与代码段冲突时为 undefined。
 */
export function eastmoneySymbolOf(raw: string): EastmoneySymbol | undefined {
  const text = raw.trim().toLowerCase();
  const explicit = EXPLICIT.exec(text);
  if (explicit !== null) {
    const prefix = explicit[1]!;
    const code = explicit[2]!;
    const market = marketOf(code);
    if (market === undefined) return undefined;
    if ((prefix === 'sh' ? 1 : 0) !== market) return undefined;
    return { code, market };
  }
  if (!BARE.test(text)) return undefined;
  const market = marketOf(text);
  return market === undefined ? undefined : { code: text, market };
}

/**
 * 目录里的 `f13`(市场号)→ 是否我们能用的那一半。
 *
 * `f13` 是数字,但上游偶尔给字符串;两者都认,其它值一律当不认识。
 * @param raw - 上游字段。
 * @returns 市场号,或 undefined。
 */
export function marketOfField(raw: unknown): EastmoneyMarket | undefined {
  if (raw === 1 || raw === '1') return 1;
  if (raw === 0 || raw === '0') return 0;
  return undefined;
}
