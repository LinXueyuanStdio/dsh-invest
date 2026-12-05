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

不做 SaaS 白卡。把订单卡做成一张券商的委托回单：ticker 是唯一的标题，
报价块右对齐，状态是一枚方形印章，底部一条 hairline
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

1. 方向色只出现在方向文字、成交进度条；状态色只出现在印章。
2. 一个事实一个视觉信号，不做积分卡式的五格等宽统计。
3. 不画阴影、不画渐变；卡片靠 1px 边框和 10px radius 与 hairline footer 分层。
4. 撤单是唯一动作，安静地放在 footer 右侧；只有 hover/键盘聚焦时变红。
5. 成交进度条只在真的成交过时出现；没有成交就不占空间。
6. 颜色不是唯一语义：买入/卖出、状态、成交数字都有文字。
7. 减少装饰：没有场馆 logo、没有渐变、没有 hover 抬升；只保留方向文字与印章。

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

## 2026-12-05 修订：主题方向色、状态中性、模式徽标与渲染性能

### 原问题

- 方向色用的是 `state-success` / `state-error`（语义成功/失败），不是宿主的
  `--dsh-invest-up` / `--dsh-invest-down`。用户在「红涨绿跌 / 绿涨红跌」之间切换后，
  订单卡的买入/卖出颜色不跟着换。
- 已成交印章是绿色。在 `cn` 下卖出也是绿色，两个\"绿\"抢同一套语义；一串历史里
  绿色印章频繁出现，比方向本身更吵。
- 实盘/测试网只写在 footer 的灰色小字里，3 秒扫读时很容易漏掉。
- 每个卡每次渲染都新建 `Intl.NumberFormat` / `Intl.DateTimeFormat`；历史页 45 行
  一次筛选会重复构造上百个格式化器。
- 筛选菜单开合、复制单号、展开一行都会让 `RecordsView` 重渲染整张表；订单卡虽然
  数据没变也全部重画。

### 决定

1. **方向色跟宿主涨跌配色走**：买 = `--dsh-invest-up`，卖 = `--dsh-invest-down`
   （`cn` 红买绿卖、`intl` 绿买红卖）。方向文字、成交进度条继续共用
   同一个 `--dsh-order-side`。未知方向仍用三级文字色。
2. **状态色保持语义，不参与红绿对调**；已成交（filled）改成中性印章
   （`label-secondary`），把红绿留给方向；拒绝仍红、部分/受理仍琥珀、工作中仍蓝、
   撤销/过期仍灰。一个事实一个色：方向是方向，状态是状态。
3. **模式升为风险徽标**：完整卡的 header 常驻模式签（模拟是纯文字，实盘琥珀描边，
   测试网蓝）；紧凑历史卡只在 `live` / `testnet` 时显示，模拟盘仍留给展开详情。
   footer 不再重复模式，只留场馆与时间。
4. **格式化器缓存**：`formatNumberText` 按 `locale + min/max 小数位` 缓存
   `Intl.NumberFormat`；`formatDateText` 按 `locale + short/full` 缓存
   `Intl.DateTimeFormat`。订单卡、记录页与 `money()` 共用同一组缓存。
5. **卡片与行都按字段 memo**：`OrderCardFrame` 比较真正参与渲染的字段
   （订单、账户、locale、variant、venue、callback），投影每次快照重建对象时
   字段没变就不重画；`RecordRow` 用稳定 detail id + 稳定回调 memo，菜单开合、
   复制、展开只碰受影响的行。

### 验证

- `dsh-invest-executor-ui`：15 项测试全过（含主题变量、模式徽标、紧凑卡、格式化）。
- `dsh-invest-executor-session-ui`：231 项测试全过；新增「菜单开合不重渲染未变化的行，
  展开只重渲染那一行」的渲染计数用例。
- 视觉：组件 fixture 在深色 / 浅色 × `cn` / `intl` 四组组合下截图；买入轨在 `cn`
  为红、`intl` 为绿，卖出相反；已成交印章四组都是中性灰；实盘徽标为琥珀色。
  截图在 `.tmp/order-card-preview/`（gitignore）。
- 性能微基准（Node SSR，45 张卡 × 200 轮，同一台机器）：旧实现 2,499ms → 当前
  731ms（约 3.4×）。这只测展示渲染与格式化器构造，不含浏览器布局；行级 memo
  另由上面的渲染计数用例覆盖。

### 刻意不做

- 不做整卡虚拟滚动：历史页已有 20/页窗口与无限加载，当前规模不需要。
- 不把已成交改回绿色：那会重新引入\"方向绿 / 状态绿\"的同色冲突。
- 不在卡片里直接消费 `applyColorScheme` 的 JS 状态：CSS 变量已经写到根元素，
  卡片只读变量，切主题不需要重渲染 React 树。

## 2026-12-06 修订：去掉左侧方向色条

方向文字（买入/卖出）已经表达了方向，左侧 3px 色条是同一事实的第二次编码。
两张卡（订单 + 持仓）都移除色条，左内边距从 14px 收回 10px；方向色保留在
方向文字、成交进度条与持仓方向签/占仓条上。页面钩子（`data-order-side`、
`data-pos-side`）不变，e2e 与样式选择器不受影响。
