/**
 * 热榜行 → 标的详情的身份映射。
 *
 * 榜单拿到的是「6 位代码 / 币种符号」，详情要 `venue:ticker`。这一层只做映射，
 * 不发请求、也不判断能不能打开 —— 打开动作由核心的详情面决定。
 *
 * @module dsh-invest-home/client/instrument-link
 */

/**
 * 6 位 A 股代码 → 腾讯 A 股 venue。
 *
 * `market` 来自同花顺行（`sh` / `sz`），比代码前缀更可信；缺省时按代码段推。
 * 用腾讯而不是东财：详情页的 K 线走 `history`，腾讯的 fqkline 比东财 push2his
 * 稳定；详情 tab 的东财 dataset 由核心的 `eastmoneyStockOf` 从同一个 id 归一。
 * @param code - 6 位代码。
 * @param market - 上游给的交易所。
 * @returns `tencent:{sh,sz,bj}<code>`；不是 6 位代码时 undefined。
 */
export function aShareInstrumentOf(code: string, market?: string): string | undefined {
  const text = code.trim();
  if (!/^\d{6}$/.test(text)) return undefined;
  const exchange = market === 'sh' || market === 'sz'
    ? market
    : text.startsWith('92') || /^[48]/.test(text)
      ? 'bj'
      : /^[569]/.test(text)
        ? 'sh'
        : 'sz';
  return `tencent:${exchange}${text}`;
}

/**
 * 这些币没有 `USDT` 交易对（或本身是计价币），拼出来的 id 一定打不开。
 *
 * 其余币种也未必有 `USDT` 对：查不到时详情页画「未覆盖」，但名字与报价仍来自
 * 行数据，不会整页空白。这与行情页的加密货币榜同一口径。
 */
const STABLE_SYMBOLS: ReadonlySet<string> = new Set([
  'USDT', 'USDC', 'DAI', 'BUSD', 'TUSD', 'FDUSD', 'USDP', 'PYUSD', 'USDD', 'USDE',
]);

/**
 * CoinGecko 币种符号 → Binance 现货对。
 *
 * @param symbol - 上游的小写币种代码（如 `btc`）。
 * @returns `binance:BTCUSDT`；符号不合法或是计价币时 undefined。
 */
export function cryptoInstrumentOf(symbol: string): string | undefined {
  const text = symbol.trim().toUpperCase();
  if (!/^[A-Z0-9]{2,15}$/.test(text) || STABLE_SYMBOLS.has(text)) return undefined;
  return `binance:${text}USDT`;
}
