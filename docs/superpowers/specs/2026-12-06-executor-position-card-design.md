# Executor 持仓卡设计（附订单卡补充信息）

Status: implemented (2026-12-06)

## Brief

谁看：在 Executor Session 底部 dock 里盯持仓、准备平仓或挂保护单的交易者/操作员。
看什么：一只持仓的方向、数量、成本、当前标记、未实现盈亏与其幅度、市值、占仓；
  衍生品还要保证金、强平价、杠杆与保证金模式。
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

与订单卡同一套印刷语言，因为它们在同一个 dock 里相邻出现：
18px 场馆字母块、等宽 ticker 与数字、方形方向签、发丝分隔、底部 mono 成本行。
但主角不同：订单卡回答「还会成交多少」，持仓卡回答「离成本多远、现在赚亏多少」。

```
[B] BTCUSDT  [多头] [全仓 20x]
+0.13  +0.076%                 3,421.03
未实现盈亏 (USDT)              名义价值 (USDT)
──────────────────────────────────────────────
持仓数量      保证金 (USDT)     持仓占比
0.05          171.05           31.6%
开仓价格 (USDT) 标记价格 (USDT) 强平价格 (USDT)
68,418        68,420.5         61,200
──────────────────────────────────────────────
成本 3,420.90 USDT             [平仓] [保护单]
``````

### 信息层级

1. **身份**（一行）：场馆字母块、ticker、方向签、`全仓/逐仓 + 杠杆`签、
   风险模式签。数量不再挤在标题行，它和保证金属于同一组尺寸事实。
2. **主角**（一行）：未实现盈亏 + 回报率；右侧名义价值（现货/股票仍叫市值）。
   卡片上只有这一个数字用涨跌色。回报率在衍生品上按保证金、现货/股票按成本。
3. **尺寸**（一行）：持仓数量 / 保证金 / 持仓占比。最后一列右对齐。
4. **价格**（一行）：开仓价格 / 标记价格 / 强平价格。最后一列右对齐；
   三只价格同一个轴、同一行，扫读时不用在两组网格之间跳。
5. **底部**：成本基准（开仓价 × |数量|）与两个动作；反向合约不画成本
   （价格 × 张数不是同一量纲）。
6. **单位进标签**：`未实现盈亏 (USDT)`、`开仓价格 (USD)`、`保证金 (BTC)`。
   单位不是「账户币种」一个答案：线性永续价格/名义是 USDT，反向合约价格/名义是
   USD、盈亏与保证金是结算币 BTC。市场键（`linear-usdt` / `inverse-btc`）是来源。
7. **网格轴**：衍生品固定 3 列（第一二列左对齐、第三列右对齐）；现货/股票固定
   2 列（第二列右对齐）。强平价永远在衍生品第三列，不会因为缺数据换位置。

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

1. 一张卡只有一个彩色主角：盈亏。方向色只出现在方向签；不再画左侧色条——
   方向标签已经说了同一件事。
   反向合约的占仓不画（名义 USD ÷ 权益 BTC 是错的口径），显示占位符。
2. 缺字段画 `—`，不用 0 或开仓价推算「看起来像真的」的数；空头数量取绝对值，方向由签表达。
3. 百分比在 |值| < 1% 时留三位小数（`+0.004%`），否则两位，避免「0.00%」被读成没动。
4. 动作只在调用方真的能提交时出现（`onAction` 且非 `readOnly`）；
   `canProtect === false` 仍画平仓、不画保护单。
5. 不做阴影、渐变、logo；卡片靠 1px 边框、10px radius 与发丝分层。
6. 窄容器（≤300px）：3 列网格保留，列间距收窄；标签允许换行，值不换行；
   动作换行后仍右对齐。
7. 保证金/强平价缺失时画 `—` 而不是抽掉单元格：列轴保持不动。

## 数据链路：缺字段还是丢字段（2026-12-06 核实）

结论：杠杆、强平价、保证金模式**不是交易所不给**，而是我们自己在中途的白名单里丢的；
保证金比率、ADL、止盈止损属于链路里还没有的事实。

| 事实 | 交易所原始数据 | 宿主 `HoldingView` | 日志/投影 | 旧卡片视图 | 处理 |
|---|---|---|---|---|---|
| 杠杆 | Binance / CCXT / 纸面永续都有 | 有 `leverage?` | 不透明 JSON，原样 | 被丢 | 补上 |
| 强平价 | Binance / CCXT 有 | 有 `liquidationPrice?` | 原样 | 被丢 | 补上 |
| 保证金模式 | Binance / CCXT 有 | 有 `marginMode?` | 原样 | 被丢 | 补上 |
| 保证金 | Binance `positionInitialMargin`/`isolatedMargin`，CCXT `initialMargin`/`collateral` | 没读 | — | — | 按名义 ÷ 杠杆算 |
| 保证金比率 | 交易所风险档位 | 没读 | — | — | 不算（需要维持保证金） |
| 止盈止损 | 条件单在 `openOrders`，带 `triggerPrice` | 订单侧有 `OpenOrderView.triggerPrice` | `Order` / `OrderView` 没带它，持仓卡也拿不到兄弟订单 | 没有 | 另立链路 |
| ADL 档位 | 部分交易所有 | 没读 | — | — | 不做 |

丢点按链路顺序：

1. `packages/dsh-invest/src/host/trading/executor-adapter.ts` 的 `bookSnapshotOf()`
   只写 `instrument/qty/avg/mark/notional`，杠杆/强平/模式在写日志前就没了。
2. `packages/api/dsh-invest-executor-api/src/view.ts` 的 `bookOf()` 又从 JSON 里只读
   5 个字段，并把 `mode` 硬编码成 `paper`；live 仓位会被标成模拟盘。
3. `PositionView` 本身没有这三个字段（公开契约的缺失）。
4. `runtime.accountPositions()` 把投影映射回 `HoldingView` 时又只映射 5 个字段
   （资产页用这条）。

本轮把 1–4 补齐，`mode` 改为从 header 的账户取；保证金在卡片里算，并带估算说明。
保证金比率、ADL、止盈止损仍然不画，理由见「刻意不做」。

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
- `PositionView` 增加可选的 `leverage` / `liquidationPrice` / `marginMode`；
  adapter、视图、`runtime.accountPositions()` 三层都放行。
- 卡片按字段 memo（仓位、账户、locale、venue、杠杆/模式、callback），投影每次快照
  重建对象时字段没变不重画。

## 验证

- `dsh-invest-executor-ui`：`tests/position-card-frame.spec.tsx` 11 项（方向/绝对值、
  盈亏幅度、颜色 token、动作与只读、空值、样式表方向色、单位、杠杆/保证金/强平价格、
  账户级杠杆兜底、反向合约单位与不画成本）；开仓/标记/强平同轴的标记文案由
  `positions.spec.tsx` 与 `j12` 覆盖。
  `tests/order-card-frame.spec.tsx` 8 项（成交百分比/剩余/交易所单号/外部签/完整类型）。
- `dsh-invest-executor-api`：book 快照把 `leverage/liquidationPrice/marginMode`
  投影进 `PositionView`，且 live 仓位的 `mode` 不再被写成 `paper`。
- `dsh-invest`：`executor-adapter.spec.ts` 钉住 `bookSnapshotOf` 不再丢这三项。
- `dsh-invest-executor-session-ui`：`positions.spec.tsx`、`position-actions.spec.tsx`、
  `records.spec.tsx`、`plugin-ui.spec.tsx`。
- 五个 provider 的 client UI 测试；`j12` paper 交易 journey 的文字断言不变
  （`开仓价格/Entry price`、`标记价格`、`市值`、`盈亏`、`[data-pos-action="close"]`）。
- 渲染检查：真实组件（含 provider 注册）在 420px / 292px、浅色/深色/英文下的静态图；
  真实 DSH 页面（`e2e/journey/12-paper-trading.spec.ts`）未在本次改动中重跑。

## 刻意不做

- **保证金比率**：那是交易所的风险档位（维持保证金口径），需要 `maintMargin` /
  risk tier；用名义 ÷ 权益冒充会给出假信号。
- **ADL 档位**：只有部分交易所有，且当前没有 provider 读它。
- **止盈止损**：条件单本身有 `triggerPrice`，但 `Order` / `OrderView` 没带，
  持仓卡也拿不到同标的的兄弟订单；要补「订单投影 + 卡片入参」两条链路，
  本轮只确认了位置，不假装画出来。
- **持仓时长、开仓时间**：投影里没有。
- **账本头部与权益曲线（ribbon / KPI）**：不在本次范围；反向账户的「持仓占比」
  在账本头部也改为占位符，避免 USD/BTC 直接相除。
