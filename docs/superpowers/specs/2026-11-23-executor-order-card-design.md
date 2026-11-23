# Executor 订单卡设计

Status: implemented (2026-11-23)

## Brief

谁看：在多市场执行台里盯盘、撤单、处理审批的交易者/操作员。
看什么：一笔委托的标的、方向、数量/价格、成交进度、状态、场馆与单号。
要做什么：3 秒内判断“这笔单现在是什么状态、值不值得撤”，并且能直接撤。
它出现在：底部 dock 的挂单列表、订单历史、审批 composer、聊天的审批线程。

## 原先的问题

五个 provider（Binance / CCXT / 东财 / 长桥 / Infoway）各有一张几乎相同的
订单卡：一行“标的 + 方向数量价格 + 状态”，一行“单号 + 撤单”。信息都在，
但没有层级：标的、价格、状态、成交进度看起来一样重；五个场馆只有文字差异；
成交进度、名义金额、方向色都没有成为可扫读的视觉信号。

## 方向：委托回单（order slip）

不做 SaaS 白卡。把订单卡做成一张券商的委托回单：左侧一条 3px 方向轨，
ticker 是唯一的标题，报价块右对齐，状态是一枚方形印章，底部一条 hairline
收住单号/场馆/模式/时间与撤单。场馆 brand 只占 18px 的字母标记，不抢方向色。

```
┃ [B] BTCUSDT                       ● 部分成交
┃ 买入  限价   只减仓   杠杆 10x
┃ 数量                       价格              约合
┃ 0.05                    @ 68420      ≈ 3,421 USDT
┃ ▰▰▰▰▰▱▱▱▱▱▱▱            0.02 / 0.05
┃ bn-7f2a91        Binance · 实盘 · 09/21 22:13   [撤单]
```

### Tokens

- 底：`--dsw-alias-bg-layer-2` / `--dsw-alias-bg-layer-1`；边框
  `--dsw-alias-border-l1`；文字 `--dsw-alias-label-primary/secondary/tertiary`。
- 方向：买 `--dsw-alias-state-success-primary`（fallback `#0f9d63`）；
  卖 `--dsw-alias-state-error-primary`（`#d92d4a`）；未知 `#c8d0db`。
- 状态：working `#2f6fed`；warn `#b47500`；done `#0f9d63`；
  dead `#8794a6`；bad `#d92d4a`。全部取宿主 token。
- 场馆 accent（仅 18px mark）：Binance `#f0b90b`、CCXT `#5b9dff`、
  东财 `#d95c5c`、长桥 `#e08a3c`、Infoway `#5b9dff`。

### Type

宿主 UI sans 负责标签；ticker、数量、价格、单号用
`ui-monospace, "SFMono-Regular", Menlo`。数字 `tabular-nums`。层级：
13px ticker / 14px 报价 / 9–10px 标签与 meta / 9.5px 状态。没有外部字体：
这是嵌在宿主工作台里的 dense UI，引入 display face 会抢走宿主自己的字体。

### Principles

1. 方向色只出现在方向轨、方向文字、成交进度条；状态色只出现在印章。
2. 一个事实一个视觉信号，不做积分卡式的五格等宽统计。
3. 不画阴影、不画渐变；卡片靠 1px 边框和 10px radius 与 hairline footer 分层。
4. 撤单是唯一动作，安静地放在 footer 右侧；只有 hover/键盘聚焦时变红。
5. 成交进度条只在真的成交过时出现；没有成交就不占空间。
6. 颜色不是唯一语义：买入/卖出、状态、成交数字都有文字。
7. 减少装饰：没有场馆 logo、没有渐变、没有 hover 抬升；只保留方向轨与印章。

## 实现

`dsh-invest-executor-ui` 新增 `OrderCardFrame`（纯展示）与按 document 注入一次的
`ensureOrderCardStyles`。五个 provider 的 `OrderCard` 变成一行 wrapper，只传
`venue`；状态、报价、成交进度、名义金额、撤单、空值/市价降级由 frame 统一处理。
样式类以 `.dsh-invest-executor-order-*` 开头，保留 `data-dock-order-row`、
`data-executor-ui`、`data-executor-ui-slot="order"`、`data-order-status` 钩子，
新增 `data-order-side` 与 `data-order-action="cancel"`。

- dock 挂单列表：直接使用 provider OrderCard。
- 订单历史：custom card 外层 `data-record-custom` 去掉通用行的 padding/下边框。
- 审批 composer / 聊天审批线程：同一 provider OrderCard；审批外层不再重复“名义金额”，
  订单信息全部由卡片呈现。
- 响应式：卡片本身用 `@container (max-width: 310px)` 把约合金额换到下一行；
  320px 与 270px 都不截断方向/状态/撤单。

## 刻意不做

- 聊天里的 `order/*` 生命周期行仍是事件叙述（阶段、成交进度），不是订单本体卡；
- 图表页下单面板是表单，不是订单卡；
- 不改 host/projection 的订单模型，只消费既有 `OrderView` / `ApprovalView.orderView`。
