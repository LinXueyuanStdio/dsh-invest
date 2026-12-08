# A 股模拟交易执行会话 · 设计

- 状态：accepted（2026-12-09 用户确认三块一起做）
- 日期：2026-12-09
- 落点：`packages/dsh-invest`（风控默认值、交易时段、技能正文）、
  `packages/core/dsh-invest-executor-paper`（现金账户撮合）、
  `integrations/dsh-invest-provider-{tencent-finance,eastmoney,sse,szse,infoway}`（行情时钟接线）
- 关联：
  - [`2026-12-06-paper-data-parity.md`](../plans/2026-12-06-paper-data-parity.md)
  - [`19-risk-rules.md`](../../architecture/19-risk-rules.md)

## 1 · 现状

A 股模拟盘已经有板块涨跌停、100 股整手、T+1、佣金/过户费/印花税与一字板判断，
但按真实路径走一遍会卡在三处：

1. **默认风控上限按币圈尺度写死。** `DEFAULT_RISK_LIMITS` 是
   `maxOrderNotional 100`、`maxPositionNotional 300`、`maxDailyNotional 1000`、
   `maxDailyLoss 100`（[types.ts](../../../packages/dsh-invest/src/shared/trading/types.ts)）。
   A 股一手 100 股，股价超过 3 元就撞持仓上限；策略向导只收单笔与每日，其余上限
   不可见，用户把单笔调到 10 万，持仓上限仍是 300。
2. **撮合没有交易时段。** 会话 7×24 推进，收盘后读到的「现价」是上一交易日
   15:00 的收盘价；市价单会按这个价成交，限价单也会拿旧 bar 立即撮合。
3. **agent 的 playbook 只写币安。** 没有 A 股执行器、代码写法、整手/T+1/涨跌停、
   市价单参考价、上限该给多少的说明。

## 2 · 目标

- 一条 A 股模拟会话从创建到下第一手单，不需要用户先修隐藏的上限。
- 收盘后不下单、不成交：市价单明确拒绝，限价单挂到下一交易时段。
- agent 只看技能正文就能选对 A 股执行器、写对代码、给对上限、读懂拒单码。

非目标：集合竞价、逐笔撮合、盘口队列、自定义节假日、跨市场混合会话的时段协商。

## 3 · 设计

### 3.1 风控上限一致性

`normalizeRiskLimits` 增加一条结构约束：**持仓上限与每日上限不得低于单笔上限**。
两者都只会在用户没有显式给出时按单笔抬高，不会调低。

- `maxPositionNotional = max(配置值, maxOrderNotional)`
- `maxDailyNotional = max(配置值, maxOrderNotional)`

这条约束落在策略的创建/更新/读取规整上，也落在 `paperRiskLimitsOf` 的推导上；
**已冻结的会话策略不在读时放宽** —— 冻结就是冻结，要改上限就新建会话。它修掉的是
「单笔 10 万、持仓 300」这种自相矛盾的配置，不改变上限的方向。

### 3.2 模拟会话的默认上限

没有策略、也没有显式风险策略的 **paper** 会话，按起始现金推导一组上限：

| 字段 | 取值 |
| --- | --- |
| `maxOrderNotional` | `max(100, 起始现金 × 20%)` |
| `maxPositionNotional` | `max(单笔上限, 起始现金)` |
| `maxDailyNotional` | `max(单笔上限, 起始现金)` |
| `maxDailyLoss` | `max(100, 起始现金 × 5%)` |
| 其余 | 沿用 `DEFAULT_RISK_LIMITS` |

多账户取最大起始现金；缺省起始现金用 10 000。testnet/live 不套用这组推导，
仍走保守默认值。策略与调用方显式给的策略优先。

### 3.3 交易时段

`PaperMarketData` 增加可选读数面：

```ts
session?(query: PaperMarketRef, at: number): Promise<PaperMarketSession | undefined>;

interface PaperMarketSession {
  readonly open: boolean;
  /** 下一次开盘（epoch 毫秒）；盘中缺省。 */
  readonly nextOpenAt?: number;
}
```

宿主用 venue 声明的 `clock`（时区、时段、节假日）计算，`undefined` 表示连续市场。
现金账户引擎在 `place` 与 `refresh` 里读它：

- 市价单在闭市时报 `rejected: market-closed`，消息带下一次开盘时刻。
- 限价单照常冻结资金/持仓并挂起；闭市时**不**用旧 bar 立即撮合。
- `refresh` 在闭市时跳过撮合；下一交易时段第一根新 bar 到达后才可能成交。
- 风控的涨跌停校验在闭市改用最后一根已收盘 bar 的 `close` 作分母（下一场
  的昨收），不再用它的 `prevClose`。

`executor.market` 的只读结果增加同一个 `session` 字段，agent 下单前可以直接问
「现在开没开、下一次几点开」。

### 3.4 向导里的上限

风险向导增加「最大持仓」与「单日亏损」两个输入，并把 `position ≥ order`、
`daily ≥ order` 作为可提交条件。确认页与提示文案展示四个值，不再写「其余上限
跟着账户走」这种与实际不符的说明。

### 3.5 技能正文

`src/host/skill.ts` 增加 A 股 / ETF 模拟盘一节：执行器 id、代码写法、100 股整手、
T+1 可卖、板块涨跌停、市价单参考价、闭市语义、费用口径、上限怎么给，以及
`order-lot-size` / `t1-not-sellable` / `price-limit-exceeded` / `market-closed` 等
拒单码。错误码表补同样几行。

## 4 · 验收

- 起始现金 10 000、无策略的 A 股模拟会话，能买一手 12 元股票（1 219 元）。
- 单笔上限 10 000、未填持仓上限时，持仓上限被抬到 10 000。
- 周六 01:42 下市价单：`market-closed`，带下一开盘时刻；限价单挂起，周一开盘
  第一根 bar 才成交。
- 午休 12:00 同样拒绝市价单；开盘时段行为不变。
- 连续市场（币安）不受影响：`session` 为 undefined，撮合与原来一致。
- 向导里改单笔上限后，持仓/每日高于单笔才能提交；确认页能看到四个值。
