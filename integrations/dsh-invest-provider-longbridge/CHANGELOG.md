# Changelog

## Unreleased

- 按市场后缀声明交易时钟（HK / US / SG）与 2026 年各市场休市日；声明 `requiresApiKey`。


## 0.1.0

- 首个版本:把长桥(Longbridge)接进 dsh-invest 的微内核。
  - `investSources`:`longbridge` 港股/美股 K 线 venue(HTTP history-candlesticks)。
  - `investExecutors`:`longbridge` 交易执行器(下单/查单/撤单/账户快照/挂单/对账/探测),
    实盘与模拟盘(`testnet` 档)共用一套 REST。
  - `investExchanges`:`longbridge` 交易所适配器(Key → 账户卡)。
  - 浏览器半:登记 `LONGBRIDGE.HOST` 的图表周期表。
- 零运行期依赖:HMAC-SHA256 签名走 `node:crypto`,不引入 `longbridge` 原生 SDK。