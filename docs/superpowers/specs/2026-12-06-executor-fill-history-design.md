# Executor 成交历史页优化

Status: implemented (2026-12-06)

## Brief

谁看：在多市场执行台里盯盘、核对成交、复盘手续费的交易者/操作员。

看什么：每一笔成交的标的、方向、成交价量、手续费、名义金额、成交来源
（本会话 / 外部 / 对账补记）、账户与时间。

要做什么：3 秒内扫完一屏「刚才成交了什么、花了多少」，并能展开看成交号、
关联委托与精确时间。

它出现在：执行会话顶部页签「成交历史」。同一套窗口/过滤/日期分组与
「订单历史」共用 `RecordsView`。

## 原先的问题

- 订单历史在 provider 注册了 `OrderCard` 时画场馆品牌的紧凑委托回单；
  成交没有 provider 卡，全部落到通用紧凑行：一行标题 + 一行灰色 meta +
  单号 + 一个「本会话/外部成交」小胶囊。两条历史放在一起，成交页明显更弱。
- 通用行把「数量 @ 价格 · 账户 · 模式 · 时间」压成一串 meta，成交价量、
  手续费、名义金额没有层级；扣除手续费后的实际回报要展开才看得到。
- 成交来源是成交页最重要的可信度信号，却和订单状态共用同一种胶囊；
  外部成交与对账补记在看板上不够显眼。
- 成交没有「进度」和「剩余」，但通用行与订单行长得一样，用户要读文字
  才知道哪一行是成交。

## 方向：成交回单（trade confirmation）

不做新的 SaaS 卡。成交页与订单历史是同一个交易账簿的两页，应该像同一台
券商终端里的两种回单：订单是「委托回单」，成交是「成交回单」。共用一套
版式、密度、颜色语义，只画成交真正拥有的事实。

```
┌ [B] BTC/USDT   买入   实盘   [外部成交]        ● 成交 ┐
│ 0.05 @ 68,418   ≈ 3,420.90 USDT   手续费 1.71 USDT    │
│ 09/21, 22:13 · Binance                          f-842-1 │
└────────────────────────────────────────────────────────┘
```

### Tokens（全部取宿主 token）

- 底：`--dsw-alias-bg-layer-2`；边框 `--dsw-alias-border-l1`；
  文字 `--dsw-alias-label-primary/secondary/tertiary`。
- 方向：买 `--dsh-invest-up`、卖 `--dsh-invest-down`（跟随宿主的红涨绿跌 /
  绿涨红跌），只出现在方向文字。
- 完成印章：`label-secondary` 中性灰；每条成交都是「已完成」，
  不让红绿再抢一套语义。
- 来源小签：外部 `state-warn`（琥珀）、对账补记 `state-business`（蓝）、
  本会话不占卡面。
- 场馆 accent 只占 18px 字母标记：Binance `#f0b90b`、Longbridge `#e08a3c`、
  东财 `#d95c5c`、CCXT / 未知 `#5b9dff`。

### Type

宿主 UI sans 负责标签；ticker、成交价量、手续费、成交号用
`ui-monospace, "SFMono-Regular", Menlo`，数字 `tabular-nums`。
层级：13px ticker / 11.5px 成交价量 / 9–9.5px 标签、meta 与印章。
不引入 display face：这是嵌在宿主工作台里的 dense UI。

### Principles

1. 一个事实一个视觉信号：方向只染方向文字；完成只给中性印章；
   来源只给来源小签。
2. 成交页不画成交进度条、不画剩余量、不画撤单：那些是订单的事实。
3. 来源不是本会话时才占卡面；本会话是默认语境。
4. 时间放在右侧 meta 最前：被裁掉时先保住「什么时候成交」。
5. 宽窄两档都先保住「数量 @ 价格」与手续费；名义金额在窄栏让位，
   展开详情仍有完整值。
6. 颜色不是唯一语义：买入/卖出、成交、外部成交/对账补记都有文字。

## 实现

- `dsh-invest-executor-ui` 新增 `FillCardFrame` 与按 document 注入一次的
  `ensureFillCardStyles`，与 `OrderCardFrame` / `PositionCardFrame` 并列导出。
- 成交没有 provider 注册切面：成交字段与场馆无关，也不产出动作意图。
  `RecordsView` 从 view 里取 executor/account，用 session-ui 的 `venue.ts`
  （新提取的场馆字母标记与品牌色）直接渲染 `FillCardFrame`。
- executor 或 account 不在视图里时回退原有通用紧凑行，不整行消失。
- 行仍然是 `RecordsView` 的 `RecordRow`：展开详情、复制成交号、日分组、
  搜索、筛选候选值、20 笔窗口与预加载都不变。
- `data-record-custom`、`data-record-row`、`data-record-id`、展开/复制钩子
  保持不变；新增 `data-executor-ui-slot="fill"`、`data-fill-source`、
  `data-order-side` 供 e2e 与样式定位。
- `AccountStrip.tsx` / `ExecutorPicker.tsx` 的场馆色表收进 `venue.ts`；
  `views.tsx` 同一文件里有另一项未提交的挂单改动，本次不动它，保留其本地副本。

## 2026-12-06 补充：窄屏的搜索与筛选控件

### 问题

340px 侧栏里沿用桌面控件：搜索框 26px 高、10px 字；五个筛选下拉 26px 高、
10px 字，在触屏上既难点，iOS Safari 聚焦小于 16px 的输入框还会放大整页。
筛选菜单是 portal 到 body 的，容器查询管不到它，菜单项也只有 27px。

### 决定

1. **窄栏（容器 ≤560px，非触屏）把控件提到 32px**：搜索框、筛选按钮、
   清除按钮同高；字号 11–11.5px，图标 11–13px，圆角 9px。筛选仍换行，
   不改成横向滚动 —— 五个下拉里藏到屏幕外的那个不会被发现。
2. **触屏按输入能力放大，不按宽度**：`@media (pointer: coarse)` 下搜索框
   40px、输入字号 16px（iOS 聚焦不缩放），筛选与清除 40px，筛选菜单项
   `min-height: 44px`，菜单宽 220px（上限 `100vw - 32px`）。手机横屏时容器
   可能仍然很宽，宽度查询覆盖不到。
3. **搜索框保留在标题下方独占一行**，不缩成图标：它承担「单号/标的」的
   主查询，收起后用户要先点一次才知道有搜索。输入框加 `enterKeyHint="search"`。
4. **不改 DOM、不按宽度分支渲染**：桌面/窄栏/触屏共用同一份标记，只靠
   `@container` 与 `(pointer: coarse)` 分档。

### 验证

- `tests/responsive.spec.tsx` 新增样式守卫：窄栏 32px、触屏搜索 40px/16px、
  筛选 40px、菜单项 `min-height: 44px`，且仍不得出现宽度 media query。
- 生产组件 fixture 在 340px 非触屏与 340px `hasTouch` 两档截图，
  确认控件尺寸、换行与卡片首屏仍可见；截图在 `.tmp/fill-preview/`（gitignore）。

## 刻意不做

- 不给成交加 provider 注册切面：没有动作意图，字段也统一；
  真出现场馆独有成交字段时再立项。
- 不做成交汇总条（总额/总手续费）：订单历史没有同级信息，先把单条回单做好。
- 不改 host/projection 的 `FillView`，只消费既有字段。
- 不改窗口、分页、过滤与日期分组的契约。

## 验证

- `dsh-invest-executor-ui`：`fill-card-frame.spec.tsx` 4 项（中英、来源小签、
  中性印章、方向色、窄栏）；`order-card-frame` / `registry` 回归。
- `dsh-invest-executor-session-ui`：`records.spec.tsx` 新增「成交画共享回单卡」
  与「执行器缺席回退通用行」；`plugin-ui`、`composer`、`dock-accounts`、
  `header-tabs` 回归。
- 两道静态 i18n 门禁：新代码不含中文 UI 字面量；`t()` key 未新增。
  当前工作区里另一项未提交的 `chat-row-view.tsx` 改动先撞了这条门禁，报错文件
  与本改动无关（`RecordsView` / `venue.ts` / `FillCardFrame` 均无违规项）。
- 视觉：真实 `RecordsView` + 真实 `SESSION_UI_CSS` / `FILL_CARD_CSS` 的生产组件
  fixture，在 light / dark × 620 / 340 四组组合下截图，确认成交价量、手续费、
  来源小签、完成印章与窄栏换行；截图在 `.tmp/fill-preview/`（gitignore）。
- 真实页面：`e2e/packages/executor-session/17-executor-session-records.spec.ts`
  在隔离 DSH 里跑到「执行会话页」这一步被**并行的未提交会话状态改动**挡住
  （页面停在 Started，找不到 `[data-session-status="running"]`），不是成交页
  的选择器或渲染失败；这条故事待那项改动落地后重跑，本稿不把它算作通过证据。
