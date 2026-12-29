/** 沪深京通用挂牌代码。只读显式交易所，不从裸码区分同号的指数和股票。 */
export function ashareTickerOf(raw: string): { code: string; exchange?: 'sh' | 'sz' | 'bj' } | undefined {
  const text = raw.trim().toLowerCase();
  const match = /^(?:(sh|sz|bj)(\d{6})|(\d{6})(?:\.(sh|ss|sz|bj))?)$/.exec(text);
  if (!match) return undefined;
  const code = match[2] ?? match[3]!;
  const exchange = match[1] ?? match[4];
  if (exchange === 'ss') return { code, exchange: 'sh' };
  return exchange === 'sh' || exchange === 'sz' || exchange === 'bj' ? { code, exchange } : { code };
}

/** 仅用于已知是股票的裸码，交易所与证券种类均缺失时不能据此解释指数。 */
export function ashareExchangeOf(code: string): 'SH' | 'SZ' | 'BJ' | undefined {
  if (/^(?:60[0135]|68[89])\d{3}$/.test(code)) return 'SH';
  if (/^(?:00[0-3]|30[01])\d{3}$/.test(code)) return 'SZ';
  if (/^(?:[48]\d{5}|92\d{4})$/.test(code)) return 'BJ';
  return undefined;
}

/** 场内基金和转债的代码段不同，尤其不能将所有 1 开头的代码归入深市基金。 */
export function fundExchangeOf(code: string): 'sh' | 'sz' | undefined {
  if (/^5\d{5}$/.test(code)) return 'sh';
  return /^(?:15|16|18)\d{4}$/.test(code) ? 'sz' : undefined;
}

export function convertibleExchangeOf(code: string): 'sh' | 'sz' | undefined {
  if (/^11\d{4}$/.test(code)) return 'sh';
  return /^12\d{4}$/.test(code) ? 'sz' : undefined;
}

const FUND_T0_NAME = /(?:跨境|QDII|海外|全球|国际|亚太|东南亚|沙特|印度|越南|美国|日本|韩国|德国|法国|中概|港股|恒生|纳指|标普|日经|黄金|白银|豆粕|有色|能源|原油|商品|国债|地方债|信用债|短融|政金债|债|货币|日利|添益|保证金|现金)/;

/** 沪市跨境、债券、黄金基金按代码段，深市 159 段还须有名称依据。沿用模拟盘的保守判据。 */
export function fundIsT0(code: string, name: string | undefined): boolean {
  if (/^(?:511|513|518)\d{3}$/.test(code)) return true;
  return /^159\d{3}$/.test(code) && FUND_T0_NAME.test((name ?? '').replace(/\s/g, ''));
}
