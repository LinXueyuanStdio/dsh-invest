# Executor 持仓卡设计（附订单卡补充信息）

Status: implemented (2026-12-06)

## Brief

谁看：在 Executor Session 底部 dock 里盯持仓、准备平仓或挂保护单的交易者/操作员。
看什么：一只持仓的方向、数量、成本、当前标记、未实现盈亏与其幅度、市值、占仓。
要做什么：3 秒内回答「离成本多远、现在赚亏多少、占账户多少」，并直接平仓/保护。
它出现在：dock 的持仓页签、资产页的「持仓账目」（只读）、动态页签的持仓快照（只读）。

订单卡沿用 2026-11-23 的「委托回单」方向；这次只补它没画出来的事实：
外部/对账单、剩余未成交量、成交百分比、完整委托类型、交易所委托号。

## 原先的问题

- 五个 provider（Binance / CCXT / 东财 / 长桥 / Infoway）各有一张几乎相同的持仓卡：
  五行等宽小字（均价/标记/市值/盈亏/占仓），没有方向、没有盈亏幅度、没有成本基准。
- 空头以负数量出现（`-1.5`），要读的人自己做符号运算；现货/港股又没有方向提示。
- 浮点残渣（`49673.615000000004`）会挤爆五列，Binance 自己加了一个 `priceText` 兜底，
  其他四张没有。
- 订单卡画了「成交 0.02 / 0.05」但不给百分比与剩余；外部单与对账补记的单和本会话委托
  长得一样；`venueOrderId` 只在展开详情里能看到。

## 方向：持仓回单（position slip）

与订单卡同一套印刷语言，因为它们在同一个 dock 里相邻出现：左侧 3px 方向轨、
18px 场馆字母块、等宽 ticker 与数字、方形方向签、发丝分隔、底部 mono 单号行。
但主角不同：订单卡回答「还会成交多少」，持仓卡回答「离成本多远、现在赚亏多少」。

```
┃ [B] BTCUSDT  [多头]                0.05
┃ +0.13  +0.004%                3,421.03 USDT
┃ 未实现盈亏                          市值
┃ ────────────────────────────────────────────
┃ 均价          标记            占仓
┃ 68,418       68,420.5         31.6%
┃              +0.004%         ▰▰▰▰▱▱▱▱▱▱
┃ ────────────────────────────────────────────
┃ 成本 3,420.90 USDT              [平仓] [保护单]
```

### 信息层级

1. **身份**（一行）：场馆字母块、ticker、方向签、风险模式签、数量。
2. **主角**（一行）：未实现盈亏 + 相对成本的百分比；右侧市值 + 币种。
   卡片上只有这一个数字用涨跌色。
3. **参照**（一行）：均价 / 标记（下方是相对均价的百分比）/ 占仓（下方是仓位条）。
4. **底部**：成本基准（均价 × |数量|，卡面上唯一不在别处出现的量）与两个动作。

### Tokens

- 底/边框/文字：`--dsw-alias-bg-layer-2`、`--dsw-alias-border-l1`、
  `--dsw-alias-label-primary/secondary/tertiary`。
- 方向：多头 = `--dsh-invest-up`，空头 = `--dsh-invest-down`，持有 = `border-l3`。
  与订单卡的买/卖同一条语义，跟随宿主的「红涨绿跌 / 绿涨红跌」。
- 盈亏：`pnlColorOf` 的 `--dsh-invest-up|down`；0 与缺失不出色。
- 风险模式：实盘琥珀描边、测试网蓝色；模拟盘是默认语境，不占卡面。

### Type

宿主 UI sans 负责标签；ticker、数量、价格、金额、百分比用
`ui-monospace, "SFMono-Regular", Menlo`，`tabular-nums`。层级：13px ticker /
18px 盈亏 / 12.5px 市值 / 11.5px 参照值 / 9px 标签 / 8.5px 辅助。没有外部字体。

### Principles

1. 一张卡只有一个彩色主角：盈亏。方向色只出现在左轨、方向签与占仓条。
2. 缺字段画 `—`，不用 0 或均价推算「看起来像真的」的数；空头数量取绝对值，方向由签表达。
3. 百分比在 |值| < 1% 时留三位小数（`+0.004%`），否则两位，避免「0.00%」被读成没动。
4. 动作只在调用方真的能提交时出现（`onAction` 且非 `readOnly`）；
   `canProtect === false` 仍画平仓、不画保护单。
5. 不做阴影、渐变、logo；卡片靠 1px 边框、10px radius 与发丝分层。
6. 窄容器（≤300px）：参照带折成两列，占仓独占一行；动作换行后仍右对齐。

## 订单卡的补充信息

| 事实 | 原来 | 现在 |
|---|---|---|
| 成交进度 | `0.02 / 0.05` | `0.02 / 0.05 · 40%`，右侧 `剩余 0.03` |
| 来路 | 只有展开详情 | 外部单/对账补记在 sub 行与历史卡 head 用签标出 |
| 委托类型 | 只认限价/市价 | 止损限价/止损市价/止盈限价/止盈市价/追踪止损都有标签 |
| 交易所委托号 | 只在展开详情 | footer 以 `#<id>` 显示，title 为「交易所委托号」 |

历史紧凑卡只补「成交百分比 + 来路签」，不放大；撤单仍只在 dock/审批面出现。

## 实现

- `dsh-invest-executor-ui` 新增 `PositionCardFrame`（纯展示）与按 document 注入一次的
  `ensurePositionCardStyles`，与 `OrderCardFrame` 并列导出。
- 五个 provider 的 `PositionCard` 变成一行 wrapper，只传 `venue`；`ccxt` 的展示名
  仍由 `exchangeOf(pluginId)` 决定。
- 通用回退（provider 未注册）与 `views.tsx` 的旧五格卡都被替换成同一张 frame；
  账户缺失时用 position 的账户 id 合成一个 `equity: null` 的只读账户。
- 样式类以 `.dsh-invest-executor-pos-*` 开头；保留 `data-pos-row`、
  `data-pos-side`、`data-pos-action`、`data-executor-ui`、
  `data-executor-ui-slot="position"` 钩子。
- 卡片按字段 memo（订单、账户、locale、venue、callback），投影每次快照重建对象时
  字段没变不重画。

## 验证

- `dsh-invest-executor-ui`：`tests/position-card-frame.spec.tsx` 6 项（方向/绝对值、
  盈亏幅度、颜色 token、动作与只读、空值、样式表方向色）；
  `tests/order-card-frame.spec.tsx` 8 项（新增成交百分比/剩余/交易所单号/外部签/完整类型）。
- `dsh-invest-executor-session-ui`：`positions.spec.tsx`、`position-actions.spec.tsx`、
  `records.spec.tsx`、`plugin-ui.spec.tsx`。
- 五个 provider 的 client UI 测试；`j12` paper 交易 journey 的文字断言不变
  （`均价/Avg price`、`标记`、`市值`、`盈亏`、`[data-pos-action="close"]`）。
- 渲染检查：真实组件（含 provider 注册）在 420px / 292px、浅色/深色/英文下的静态图；
  真实 DSH 页面（`e2e/journey/12-paper-trading.spec.ts`）未在本次改动中重跑。

## 刻意不做

- 不改 host/projection 的 `PositionView`：没有保证金、杠杆、爆仓价这类字段就不画。
- 不加持仓时长、开仓时间：投影里没有，推算会给出假事实。
- 改动账本头部与权益曲线（ribbon / KPI）不在本次范围。
