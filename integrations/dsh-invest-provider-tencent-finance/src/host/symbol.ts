/**
 * A 股代码归一化。
 *
 * 腾讯的 symbol 是 `sh600519` / `sz000001` / `bj430047`;用户更常写 `600519`。
 * 规则只有一条:**显式前缀优先**,没有前缀才按首位数字猜交易所。
 *
 * `000001` 因此是平安银行(`sz000001`),不是上证指数 —— 指数必须写全
 * `sh000001`。把 `000001` 猜成指数会让自选里一只股票显示成一条指数曲线。
 *
 * @module dsh-invest-provider-tencent-finance/host/symbol
 */

/** 已经是腾讯写法(大小写不敏感)。港股是 5 位（`hk00700`），A 股是 6 位。 */
const EXPLICIT = /^(?:(?:sh|sz|bj)\d{6}|hk\d{5})$/;

/** 裸 6 位代码。 */
const BARE = /^\d{6}$/;

/**
 * 把用户写法折成腾讯 symbol。
 * @param raw - `600519` / `SH600519` / `sh600519` / `hk00700`。
 * @returns 小写的腾讯 symbol;不是可识别的代码时 undefined。
 */
export function tencentSymbolOf(raw: string): string | undefined {
  const text = raw.trim().toLowerCase();
  if (EXPLICIT.test(text)) return text;
  if (!BARE.test(text)) return undefined;

  // 北交所 2024-10 起启用的 92xxxx 号段必须先判：裸 `9` 是沪市 B 股（900xxx），
  // 把 920982 打成 `sh920982` 不会报错，只会静默拿到空行情。
  if (text.startsWith('92')) return `bj${text}`;
  const first = text[0];
  if (first === '6' || first === '9') return `sh${text}`;
  if (first === '0' || first === '3') return `sz${text}`;
  if (first === '4' || first === '8') return `bj${text}`;
  // `1`/`2`/`5`/`7` 开头的 6 位数字不是 A 股代码。
  return undefined;
}
