/**
 * 交易面标的 → **湖里的 symbol**。
 *
 * 模拟盘只读本地湖，而湖的序列键是上游自己的符号写法（`BTCUSDT`、`BTCUSD_PERP`、
 * `510050`），与交易面的 `BASE/QUOTE[:SETTLE]` 不是一个命名空间。这里只做一件事：
 * 去掉可选的 venue 段、去掉分隔符、转大写。
 *
 * **下划线要留着**：Binance 币本位合约的湖符号就是 `BTCUSD_PERP`，删掉下划线会
 * 变成 `BTCUSDPERP`，在湖里永远查不到 —— 而且没有任何报错，只会表现为「没有已
 * 安装数据」。
 *
 * @module dsh-invest/host/trading/paper-symbol
 */

/** venue 段可以带 `.`（聚合器命名空间），所以不能只认 `[A-Za-z0-9_-]`。 */
const VENUE_PREFIX = /^[A-Za-z0-9_.-]+:/;

/**
 * 交易面 instrumentId → 湖里的 symbol。
 *
 * `BINANCE:BTCUSDT` / `CCXT.COINBASE:BTC/USDT` / `BTC/USD:BTC` / `BTCUSD_PERP`
 * 分别折成 `BTCUSDT`、`BTCUSDT`、`BTCUSDBTC`、`BTCUSD_PERP`。
 *
 * 最后一种（反向永续的 ccxt 写法）折不出上游符号 —— 结算币与计价币不同，光看
 * 字符串无法恢复 `BTCUSD_PERP`。模拟盘执行器必须自己把上游符号传给数据面，
 * 不要指望这一层能反推。
 * @param instrumentId - 交易面标的。
 * @returns 湖的 symbol（大写、无 venue 段）；空串输入返回空串。
 */
export function paperLakeSymbolOf(instrumentId: string): string {
  return instrumentId
    .trim()
    .replace(VENUE_PREFIX, '')
    .replace(/[/-]/g, '')
    .toUpperCase();
}
