# A 股模拟盘撮合保真度 · 设计

- 状态：accepted（2026-12-09 用户要求把散户使用中会遇到的问题都处理）
- 日期：2026-12-09
- 落点：`packages/core/dsh-invest-executor-paper`、
  `integrations/dsh-invest-provider-{tencent-finance,eastmoney,sse,szse,infoway}`、
  `packages/client/dsh-invest-executor-ticket`、`packages/dsh-invest`
- 关联：
  - [`2026-12-09-ashare-paper-session-design.md`](./2026-12-09-ashare-paper-session-design.md)
  - [`2026-12-06-paper-data-parity.md`](../plans/2026-12-06-paper-data-parity.md)

## 1 · 问题

散户把模拟盘当真实账户用时，下面这些偏差会直接改变盈亏或成交结果：

1. 分钟撮合把上一分钟收盘当昨收，涨跌停、一字板、价格笼子都按错的基准算。
2. 停牌股或当天还没成交的票，仍按旧 bar 或委托参考价成交。
3. 限价单穿价时按委托价成交，不按更优的开盘价。
4. 科创板 200 股起、1 股递增没实现。
5. 跨境/债券/黄金/货币 ETF 是 T+0，模拟盘一律 T+1。
6. 费用漏了经手费、证管费。
7. 退市整理期、新股前 5 日无涨跌幅没有建模。
8. 科创/创业的 ±2% 价格笼子没有。
9. 集合竞价被当成连续竞价，市价单在 14:57–15:00 还能成交。

## 2 · 已落地

### 2.1 昨收

分钟撮合另外读一次日线，取**严格早于当前 bar 所属交易日**的最后一根日线收盘价作为
`prevClose`；读不到日线时删掉分钟级 `prevClose`，涨跌停退回参考价/开盘价，不拿错的
基准判。

### 2.2 停牌与新鲜度

`PaperMarketSession` 增加 `start`（本交易日第一段开盘）。分钟执行器的 bar 必须落在
当日开盘后 5 分钟内；否则市价单回 `no-recent-trade`，限价单继续挂着。日线执行器
（上交所/深交所 ETF、Infoway A 股）不启用这条。

### 2.3 成交价

限价单穿价时：买入取 `min(委托价, bar.open)`，卖出取 `max(委托价, bar.open)`，
并夹在 bar 的 low/high 内。市价单仍按当时 bar 的收盘价。

### 2.4 科创板申报数量

`starQuantityRuleOf`：688/689 为 200 股起、1 股递增；其他 A 股仍 100 股整手。
host 侧由 `CashPaperRules.quantityRuleOf` 注入，票据侧由
`ashareQuantityRuleOf` 用同一套代码段判断，票据不再把 250 股判非法。

### 2.5 ETF T+0

`ashareEtfIsT0`：沪市 513（跨境）、511（债券/货币）、518（黄金）按代码段；深市
159 段按基金名称里的品种词（跨境/QDII/黄金/债券/货币/商品等）。命中时该标的持仓
不锁 T+1；执行器的 `settlementDays` 不再写死 1（混合交收不显示单一 T+1 标签）。

### 2.6 费用

现金账户费用增加 `handlingBps`（经手费 0.341bp）与 `regulatoryBps`（证管费 0.2bp），
双边计入；票据的预估费用与动作能力里的费率同步带上这两项。

### 2.7 涨跌停档位

- 退市整理期（名称含「退」）回到板块幅度，不再套主板 ST 的 5%。
- 科创板/创业板的标的在 `listedAt` 起 5 个交易日内不设涨跌幅；`listedAt` 来自湖的
  `instrument.json`，没有数据时不改变现有档位。
- 主板新股首日的 44%/36% 是非对称限制，现有 `priceLimitBps` 只能表达对称区间，
  未单独建模；数据层有 `listedAt` 后先保证科创/创业不误拒。

### 2.8 价格笼子

科创/创业的限价单在连续竞价按最新价 ±2% 校验（半个 tick 宽容），超出回
`price-cage-exceeded`。基准价用最新收盘近似，因为 paper 数据面没有最优买卖价。

### 2.9 集合竞价

`VenueClock.auctions` 增加集合竞价时段（A 股 09:15–09:25、14:57–15:00）。时段内
按闭市处理：市价单拒绝，限价单挂到 09:30 / 下一交易日；`nextOpenAt` 指向连续竞价
开盘，不指向竞价结束。

### 2.10 实时报价回退

`paperBarOf` 先读线上 bar；bar 缺失或比报价旧一分钟时，改读 `quote` 切面：
- 腾讯 / 东财用本 venue 的 quote；
- SSE / SZSE / Infoway 自己没有 quote 切面，改问东财、腾讯的同代码报价；
- 报价合成 bar 时保留已有日线的 open/high/low，收盘价与时刻换成现价，`prevClose`
  用报价的昨收。

SZSE、Infoway（CN）的 `missingBar` 改为 `reject`：连报价也读不到时不再按委托参考价
编成交。东财/腾讯的实时 quote 是最后兜底，不是历史日线。

ETF 的订阅面：腾讯 `ticker` / `orderbook` / `trades`，东财 `ticker` / `orderbook`，
Infoway `orderbook`；上交所/深交所 provider 只声明 `bars`。当前 paper 成交用 quote
的最新价，盘口最优买卖价是下一层。

## 3 · 数据/模型未覆盖

下面三项需要新的数据面或撮合模型，本次只把接口留在这里，不假装实现：

- **分红送转、配股、除权除息**：需要逐标的的公司行为数据，并在除权日调整持仓数量、
  成本与现金。现有 provider 的 paper 数据面没有这个查询。
- **涨跌停排队与部分成交**：需要逐笔/盘口或成交量约束，`PaperBar` 只有 OHLC；
  现在是「穿过就全量成交」。
- **集合竞价成交价与盘后固定价格**：需要竞价单一价，现有 bar 数据给不出。

## 4 · 验收

- 分钟 bar 的 `prevClose` 取上一交易日收盘，不取上一分钟；日线读不到时不冒充。
- 停在上一交易日的 bar：市价单 `no-recent-trade`，限价单挂着；当日有新 bar 才成交。
- 买入限价 9.5、bar 开盘 9.0：成交价 9.0。
- 科创板 250 股成交、100 股拒单；票据 250 股可提交。
- 513100 当天买当天卖成交；510300 当天卖回 `t1-not-sellable`。
- 1000 元 ETF 买入费用 = 佣金 5 + 经手费 0.0341 + 证管费 0.02。
- 688/300 限价单超出最新价 ±2% 回 `price-cage-exceeded`。
- 09:20 与 14:58 的市价单回 `market-closed`，下一次开盘分别指向 09:30 与下一交易日 09:30。
