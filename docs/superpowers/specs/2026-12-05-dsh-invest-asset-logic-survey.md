# dsh-invest-asset 逻辑调研

**日期：** 2026-12-05
**范围：** `packages/dsh-invest-asset` 的浏览器半与 host 半，以及它消费的核心契约
（`PortfolioView`、`ctx.invest.portfolios`、`ctx.invest.quotes`、组合流）。
**方法：** 逐文件读源码；每条结论对照核心的契约、测试与既有 e2e 能覆盖到哪里。
行号以本文写作时的 `main` 为准。

严重度只分三档：**高**＝真实部署里用户看到错的数据/卡死的界面；**中**＝某类数据态或
入口会悄悄退化；**低**＝语义或一致性瑕疵、可读性问题。

> **2026-12-05 更新：本文列出的条目已全部修完，落点与验证见文末 §7。**
> 下面的正文保留的是**改动前**的代码路径与行号，改动后行号会移动。

## 0. 摘要

| # | 问题 | 严重度 |
|---|---|---|
| A-1 | 报价键重复加场所前缀：live 现货/股票的现价永远合不进来 | 高 |
| A-2 | 手动刷新失败时 `refreshing` 永不复位，刷新按钮永久禁用 | 中 |
| A-3 | 现价订阅的错误/降级完全没有出口，marks 冻住也不说 | 中 |
| A-4 | 挂载缓存先画成「已就绪」，会把默认切片锁死；缓存校验不覆盖 positions | 中 |
| A-5 | 「已切到策略」那句话在数据到达后仍然常驻，并且变成假话 | 低 |
| B-1 | `viewsWithMarks` 把 `asOf` 改写成报价观测时刻，与核心的「重算时刻」冲突 | 低 |
| B-2 | 窗口入口只接了 6 个 props，文档却说「区别只有 `win.visible`」 | 中 |
| B-3 | `investOf` 一次要求四样能力，少一样整页都不注册 | 低 |
| B-4 | `windowOwners` 先记账后注册、销毁时不清账，重注入会丢窗口类型 | 低 |
| C-1 | 每张持仓表把 `positionRowsOf` 算两遍 | 低 |
| C-2 | 每秒一帧报价会重建整本账页的对象与整棵子树 | 低 |
| C-3 | 现价订阅覆盖两个切片，虽然只画一个 | 低 |
| C-4 | `focus`/`blur` 监听了却从不参与可见性判定 | 低 |
| C-5 | 工作区头编码在包内复制了一份 | 低 |

下面分节展开。**A-1 是唯一一条会让数字本身变错的缺陷**；A-2/A-3 是失败路径上的静默，
其余是数据态与一致性。

## 1. A-1 报价键重复加场所前缀

### 现象

核心的组合视图里，持仓的 `instrumentId` **已经**补过场所，`venue` 是另一个独立字段。
资产页把两者又拼了一次：

```
id     = `${venue}:${position.instrumentId}`   // binance:binance:BTC/USDT
ticker = position.instrumentId                  // binance:BTC/USDT
```

`binance:BTC/USDT` 这种「id 本身不带冒号」的标的（现货、股票、ETF）全部中招；
`BTC/USDT:USDT` 这类本身带冒号的永续恰好没中招，因为核心的
`qualifyInstrument` 只给不带冒号的 id 补场所。

### 证据

核心侧：

- `packages/dsh-invest/src/shared/trading/portfolio.ts:28-29` ——
  「`venue`：场所 id（执行器给的）；持仓的报价/图表靠它，不要求 id 里带」。
- `packages/dsh-invest/src/host/trading/runtime.ts:369-372` ——
  `qualifyInstrument`：id 不带 `:` 时补 `${venue}:`。
- `packages/dsh-invest/src/host/trading/runtime.ts:1985-1988`、`:2006` ——
  账户切片的持仓先过一次 `qualifyInstrument` 再进 `buildAccountPortfolio`。
- `packages/dsh-invest/src/host/trading/runtime.ts:1937` —— 策略切片同样按
  `qualifyInstrument(fill.instrument, venue)` 落账。
- `packages/dsh-invest/tests/host/trading/portfolios.spec.ts:96` 与 `:46-62`：
  组合视图给的是 `{ instrumentId: 'binance:BTC/USDT', venue: 'binance' }`，而且
  专门有一条「已经带场所的成交 id 原样保留，不被再拼一次」的用例。

资产页：

- `packages/dsh-invest-asset/src/client/model.ts:276-278`（`quoteRowId`）、
  `:288-306`（`quoteRowsOf`）—— 无条件 `${venue}:${instrumentId}`。
- `packages/dsh-invest-asset/src/client/model.ts:348` —— `viewsWithMarks` 用同一个
  键去 `marks.get(...)`，所以**两处必须一起改**；只改订阅那一处，mark 仍然合不进来。
- 宿主报价按请求里的 `row.id` 回填（`packages/dsh-invest/src/host/quotes/service.ts:322-330`
  的 `apply`），provider 没有这个标的就落进 `missing`；整批都缺时才回一条
  `quote-failed`，不会把「键拼错了」纠回来。而那条错误也没有出口（见 A-3）。

旁证：自选插件的「持仓」页签已经修过同一件事——
`packages/dsh-invest-watchlist/src/client/positions.ts:137-152` 先判
`qualified`（id 已带同一场所就保持原写法，不重复加前缀），并在注释里写明
永续裸 id 会被拆错。提交 `13341945` 的标题就是这件事。

本机复核（`node --experimental-strip-types` 直接跑 `model.ts`，输入是核心会产出的形状
`{ instrumentId: 'binance:BTC/USDT', venue: 'binance' }`）：

```
quoteRowsOf(...)          => [{ id: 'binance:binance:BTC/USDT', ticker: 'binance:BTC/USDT' }]
marks = { 'binance:BTC/USDT': 120 }  => viewsWithMarks 后 markPrice 仍是 110（没合进来）
marks = { 'binance:binance:BTC/USDT': 120 } => 120（只有拼错的那个键才命中）
```

### 影响

- live 现货/股票/ETF 账户（以及这些标的上的策略切片）的**标记价永远是账本快照价**：
  未实现盈亏、权益、权重、多空构成带都不动；页头「更新于」只在组合帧到达时前进。
- 每秒一次（`MARKS_REFRESH_SEC`）向宿主发一条查不到东西的报价请求，宿主再把这条
  垃圾 ticker 发给 provider / 回落聚合器，纯浪费出站，还可能触发上游错误日志。

### 测试为什么没发现

三层测试夹具用的都是**未补场所**的 id：

- `packages/dsh-invest-asset/tests/client/model.spec.ts` 的 `quoteRowsOf` /
  `viewsWithMarks` 用例：`instrumentId: 'BTC/USDT'` + `venue: 'binance'`。
- `e2e/packages/asset/04-provider-positions.spec.ts:34-47`：永续 id（自带冒号），
  恰好是能工作的那一类。
- `e2e/packages/asset/06-asset-push.spec.ts` 的帧里没有持仓。

### 建议

抽一个共用函数（两处都用它），照抄自选插件的判据：

```ts
/** 报价键：id 已经带同一场所时保持原写法（核心的组合视图会自己 qualify）。 */
function quoteKeyOf(venue: string, instrumentId: string): string {
  const prefix = `${venue.toLowerCase()}:`;
  return instrumentId.toLowerCase().startsWith(prefix) ? instrumentId : `${venue}:${instrumentId}`;
}
```

`ticker` 相应取「键去掉场所前缀」的值，否则永续 `BTC/USDT:USDT` 会被截成 `USDT`。

**可加的断言：** 在 `model.spec.ts` 加一条
`quoteRowsOf([{ ...account, positions: [{ instrumentId: 'binance:BTC/USDT', venue: 'binance', ... }] }])`
必须得到 `{ id: 'binance:BTC/USDT', ticker: 'BTC/USDT' }`；再加一条同样输入的
`viewsWithMarks` 命中并改价。e2e 的 mock 帧里至少放一条带场所前缀的持仓。

## 2. 数据态与生命周期

### A-2 刷新失败后 `refreshing` 卡死

资产页的刷新按钮在 `state.refreshing` 时禁用
（`packages/dsh-invest-asset/src/client/components/asset-surface.tsx:607-616`）。
`refreshing` 只有三个出口（`asset-surface.tsx:238-243`、`:254-264`、`:265-267`）：

- 收到 `onPortfolios`；
- `onStatus('down')`；
- `onError`。

而核心的组合流对**连续失败做了去重**：第一次失败发一条 `error`，之后到成功之前不再发
（`packages/dsh-invest/src/host/trading/portfolio-stream.ts:60`、`:69`、`:73-74`）。

于是这条路径是死的：

1. 首次读取失败 → 横幅 + 「重试」；
2. 用户点「重试」→ `refresh()` 置 `refreshing: true` 并 `sub.refresh()`
   （`asset-surface.tsx:280-291`）；
3. 这次读又失败 → 流认为「已经报过了」，**什么都不发**；
4. 没有帧、没有 error、没有 down → `refreshing` 永远是 `true`，刷新按钮永久禁用，
   横幅还是那条旧错误，再点「重试」也只是重复 2–4。

只有等下一次成交触发一次成功重算，或组件重挂载，界面才恢复。

### 建议

页内加一个看门狗（例如 10–15s）把 `refreshing` 放下来，并给一句可断言的状态；
更彻底的做法是让核心的 `refresh()` 返回一个「这次刷新落定」的 promise（或让流把
每一次刷新尝试的错误都发出来），由调用方决定怎么表达。

**可加的断言：** 用「第一次 `onError`、之后 `refresh` 不再回调」的替身，点重试，等
超过看门狗时长后按钮必须可点。

### A-3 现价订阅的错误/降级没有出口

`usePortfolioMarks`（`asset-surface.tsx:170-188`）的 handler 只有 `onQuotes`。
而报价面本身带 `onError` / `onStatus`
（`packages/dsh-invest/src/client/quotes-api.ts:41-47`、`:74`）。所以：

- 上游挂了、订阅被宿主拒了（行数超过 `quoteBatch: 500`）、端口不支持
  `subscribeRows`——页面一律**静默**：现价停在组合帧带来的 `markPrice`，而界面上
  没有任何「现价已停」的说明。这正是仓库「没有数据和不支持要分开说」那条的反例。
- `api.subscribeRows` 返回 `undefined` 是契约里明确的「这个部署不支持」信号
  （`quotes-api.ts:73`），但代码只在**方法不存在**时回退到 `api.subscribe`
  （`asset-surface.tsx:179-186`）。「方法在、端口没有」的旧核心会得到空订阅。

### 建议

把 `onStatus` 接进来，给一个「现价已停」的状态文本（沿用展示面的
`data` / `可重试失败说明` 二分法）；`subscribeRows` 返回 `undefined` 时回退到 `subscribe`。

**可加的断言：** `subscribeRows` 返回 `undefined` 时应当调用过一次
`subscribe`；`onStatus('down')` 时页面出现可断言的文本。

### A-4 挂载缓存会把默认切片锁死；缓存校验不覆盖 positions

两件事，同一个入口：

**(a) 切片锁定。** `initialStateFor` 把上次的缓存帧当作 `ready`
（`asset-surface.tsx:117-126`），于是 `loaded` 在第一次渲染就是 `true`；而
「只决定一次」的 effect（`:402-413`）靠 `sliceSettled` 挡住后续重算。缓存里只有
策略、而真实第一帧里账户有数据时，页面会停在策略侧并显示「这一侧没有组合」，
直到用户自己点页签。切工作区同样不会重新决定（缓存让 `loaded` 一直是 `true`）。

**(b) 校验不完整。** `portfolio-cache.ts:90-112` 只检查组合对象的
`id/label/asOf/positions(是数组)/realizedPnl/unrealizedPnl/scope/exposure`，
**不检查 positions 的元素**，也不检查 `cash/equity/reconciliation`。文件头却写着
「坏一条整份作废，不画半份组合」。一条 `positions: [null]` 或缺少 `notional` 的
缓存能通过解析，然后在 `positionRowsOf` 里抛 TypeError（落到边界）或让
`Math.abs(undefined)` 变成 NaN、排序失去稳定序。

### 建议

- 缓存只作为「先画」，不参与切片决定：单独记一个 `settled`，优先由第一帧真实数据
  决定；或者在真实帧覆盖缓存时，若当前切片为空而另一侧非空，重新决定一次。
- 把 positions 的形状校验补齐（至少 `instrumentId` 字符串、`qty/avgPrice/markPrice/
  notional/weight/unrealizedPnl` 是有限数），坏一行整份作废。

**可加的断言：** 缓存里放一条坏 position（`null` / 缺 `notional`）→
`readPortfolioCache` 返回 `undefined`；以及缓存只有策略、真实帧只有账户时，页面落在账户侧。

### A-5 「已切到策略」的说明会过时

`autoSlice` 在 settle 时置上（`asset-surface.tsx:410-412`），除了用户点页签
（`:450-454`）之外永远不清。文案是「账户还没数据，已切到策略。」
（`i18nZh.ts:38`）。账户后来有数据了，页面按设计不挪走是对的，但这句话仍然是
现在时，说了一件不再成立的事。

建议：真实帧里偏好那一侧出现数据时清掉 `autoSlice`；或把文案改成过去时
（「打开时账户还没有数据」）。

## 3. 语义与契约

### B-1 `asOf` 被改写成报价时刻

核心的 `PortfolioView.asOf` 是**重算时刻**（`portfolio.ts:63`，`runtime.ts:2006`
与 `:2023` 都传 `at`）。`viewsWithMarks` 却把整份视图的 `asOf` 改成报价观测时刻
（`model.ts:374`；`model.spec.ts` 里 1.8e12 那条用例把这一行为钉住了）。
`book.tsx:93-94` 把 `asOf` 画成「计算于 {time}」，页头的 `updatedAt` 也因此变成
「组合时间与报价时间的最大值」（`asset-surface.tsx:371`）。

大多数时候看不出来（一帧报价对所有视图是同一个时刻，`book.tsx:115` 的
`showAsOf` 不会成立）；但只要两个视图里只有一个能合进报价（另一个的持仓没有
场所），逐行「计算于」就会冒出来，而那个时间根本不是重算时间。

建议：`asOf` 保持核心给的语义，另带一个 `marksAsOf`（或 `stale` 标记）给页头/账页；
文案区分「重算于」与「行情截至」。

### B-2 窗口入口丢能力

`window.tsx:44-53` 只给 `AssetSurface` 传了
`localeSource / settings / visible(=win.visible) / portfolios / quotes / onNotify`。
同一文件头却写着「窗口与资产页是同一个 `AssetSurface`，区别只有 `win.visible`」。
实际少了：

| 缺的 prop | 丢的能力 |
|---|---|
| `workspace` | 订阅按宿主默认解析（同一页里通常仍是本会话的工作区）；缓存键落到空串 `''`（`portfolio-cache.ts:25-27`），换工作区再打开窗口会把上一个工作区的帧先画出来 |
| `liveSession` / `sessionId` / `onOpenExecutorSession` | 窗口里没有「实盘」按钮 |
| `onOpenInstrument` | 窗口里的标的不可点开详情 |
| `onRestartGuide` | 窗口的空态没有「跑一个 paper」的出口 |

`WindowComponentProps.scope`（`packages/dsh-invest/src/client/invest/types.ts:140-151`）
只有 `workspaceId`（id，不是路径），拿不到工作区路径；所以 `workspace` 这一项要
宿主把作用域路径带下来，其余三项是 `index.tsx:418-424` 的接线遗漏。

### B-3 `investOf` 过严的能力探测

`services.ts:90-97` 要求 `registerWindowType`、`openWindow`、`setActiveInstrument`
三个方法都在，外加 `features` 是数组，否则 `invest` 整体视为缺席——窗口、导航页、
命令全都不会注册。但页面真正用到的是 `features` 与 `nav`/`windowType` 两个能力位。
按仓库的「缺了只降级」判据，这里应该逐能力探测，而不是一次性 fail closed。
今天 `^0.5.0` 的核心四样都有，所以这只是替身/未来核心的风险；真发生时的表现是
「插件装了，资产页没了」，日志只有一句「形状不符」。

### B-4 `windowOwners` 记账与清理不一致

`index.tsx:102-103` 的 `windowOwners` 在**注册尝试之前**就 `add`
（`:409-410`），卸载的善后（`:446-455`）只 dispose，不 `delete`。而
`ctx.inject` 的语义是「依赖变化时卸载回调并重跑」（cordis `Context.inject` 的
JSDoc：*the callback is unloaded and re-run whenever a required service changes*）。
只要重跑时拿到的是同一个 `invest` 对象，窗口类型就会「因为记过账而不再注册」，
而旧的注册已经在上一轮被 dispose 了；跳过这一步本身没有任何日志（`:427` 那句只
覆盖抛错），所以是静默的。
`mountedHosts`（`:180`）反而是对的（cleanup 里 delete），两处的纪律应该统一。

## 4. 可选优化

- **C-1 同一张表算两遍排序。** `positions.tsx:306-307`
  `positionRowsOf(view)` 算一次拿 `total`，`visiblePositionRows` 内部又算一次；
  每次渲染多一次排序 + 两次 map。让 `visiblePositionRows` 接受预算好的行，或返回
  `{ total, rows }`。
- **C-2 报价帧重建整本账。** `model.ts:369-372` 对**有变化的视图**给每个 position
  都造了新对象（只为写 `weight`），而账页/持仓表没有任何 memo，所以每秒一次报价
  都会重渲染所有行。价量不大时无所谓；持仓上百时值得只重建命中报价的行、并给
  `PositionTable` 加 memo（行对象不变就不重画）。
- **C-3 订阅了两个切片。** `quoteRowsOf(rawViews)` 覆盖账户 + 策略两侧，但只画
  当前切片。切页签会重订（`signature` 变），是拿「少发一半行情请求」换
  「切页签的一次重读」的取舍，值得按实际持仓量决定。
- **C-4 死监听。** `visibility.ts:74-79` 监听 `focus`/`blur`，但
  `environmentVisible()`（`:29-33`）只看 `document.visibilityState` 与
  `navigator.onLine`，失焦不会改变任何判定。要么补上「失焦即暂停」，要么删掉监听。
- **C-5 复制的工作区头编码。** `live-session-api.ts:41-51` 复制了核心
  `shared/session.ts` 的 `encodeWorkspaceHeader`（子插件不能值导入，可以理解）。
  建议补一条测试钉住 `enc:` 前缀与百分号编码，避免两边各自漂移。

## 5. 已核对、判定不是问题的点

- **paper 账户不进账户切片**：`runtime.ts:1963` 明确跳过 `mode === 'paper'`，
  所以资产页注释里「账户切片只收非 paper 账户」是对的。策略切片来自执行会话投影；
  同一个 live 账户的成交会同时出现在两个切片里，那是两种读法，不是重复计数。
- **空帧 / 空页不是错误**：`usePortfolios` 对空 `portfolios` 走空态，不报错；符合
  「空页是合法页」。
- **缺权益/现金不补 0**：`totalsOf` 只在有值时累加，`AssetHero` 缺失画 `—`。
- **`-0`**：`formatMoney` 归一成 `$0.00`。
- **无默认快捷键**：`index.tsx:377-398` 的 `defaults: {}` 符合仓库硬规则。
- **重复挂载守卫**：`mountedHosts` 在 `ctx.effect` cleanup 里自清（`:180`）。
- **同帧去重**：`sameMarks`（`:135-141`）避免价格没变也重渲染。
- **缓存版本前缀**：`portfolio-cache.ts:23` 带 `v1`，形状变了换前缀。
- **provider 卡回退**：策略切片或 provider 没注册卡时回落到四列表
  （`positions.tsx:308-340`）。
- **i18n 奇偶性**：两份字典由 `satisfies Record<DictKey, string>` 与
  `tests/client/i18n.spec.ts` 守住。

## 6. 建议的动手顺序

1. **A-1**（高）：一个 `quoteKeyOf` 同时替换 `quoteRowsOf` 与 `viewsWithMarks`，
   补两条单测 + 一条带场所前缀的 e2e 帧。这是唯一会产生错误数字的一条。
2. **A-2 / A-3**（中）：刷新看门狗、`onStatus`/`onError` 出口、`subscribeRows`
   返回 `undefined` 时回退。三条都在同一个 hook 群，适合一起改。
3. **A-4**（中）：缓存校验 + 切片决定与缓存解耦。
4. **B-2 / B-3**（中/低）：窗口接线与能力探测，顺手把 `window.tsx` 的文件头注释
   改成与代码一致。
5. **B-1 / A-5 / B-4 / C-***：语义与整理，按排期做。

改完 A-1/A-2/A-3 后，`packages/dsh-invest-asset` 的 `check:all` 与
`e2e/packages/asset` 应各跑一遍；A-1 的复现必须用「核心会产出的帧形状」
（`instrumentId` 带场所 + `venue` 同值），否则测试和现场仍然是两套数据。

## 7. 处理结果（2026-12-05）

| 条目 | 落点 | 验证 |
|---|---|---|
| A-1 | `model.ts` 的 `quoteRowId` 认「已带同一场所」并原样使用，`quoteRowsOf` 的 ticker 取「键去掉场所前缀」 | `model.spec.ts` 新增带场所 id 与永续冒号两条；订阅与 `viewsWithMarks` 共用同一个键 |
| A-2 | `asset-surface.tsx` 的组合订阅与手动刷新共用 12s 看门狗，到点 `fail('timeout', …)`；`retrying` 保留旧数据、交给看门狗兜底 | `surface.spec.tsx` 两条假时钟用例：首帧超时、报错后刷新无回应 |
| A-3 | 报价订阅接 `onStatus`/`onError`，`degraded` 时画「现价已停」；`subscribeRows` 返回 `undefined` 回退 `subscribe` | `surface.spec.tsx` 两条：判死文案、回退调用 |
| A-4 | `portfolio-cache.ts` 校验下到持仓数值字段、执行器身份与对账行；`asset-surface.tsx` 让真实第一帧（`origin === 'live'`）纠正一次切片，换工作区重新决定 | `portfolio-cache.spec.ts` 坏持仓四条；`surface.spec.tsx` 缓存只有策略/真实帧只有账户 |
| A-5 | 偏好侧出现数据后清 `autoSlice` | `surface.spec.tsx` 一条 |
| B-1 | `viewsWithMarks` 去掉 `asOf` 形参，不再改写重算时刻 | `model.spec.ts` 断言 `asOf` 保持核心值 |
| B-2 | `window.tsx` 接上实盘、标的详情、空态引导与作用域会话 | 新增 `window.spec.tsx` 四条 |
| B-3 | `services.ts` 的 `investOf` 按 `features` 逐能力探测 | `apply.spec.tsx` 两条（只宣告 nav / 宣告了却缺方法） |
| B-4 | 删掉 `windowOwners`，窗口类型随 disposer 一起撤、重挂再注册 | `apply.spec.tsx` 的「卸载后可以重新挂载」补了窗口断言 |
| C-1 | `model.ts` 新增 `visibleRowsOf`，表格只算一次 `positionRowsOf` | 既有排序/筛选用例 |
| C-2 | `viewsWithMarks` 权重没变时复用持仓对象；`AssetBook`/`AssetHero` memo；派生数组 `useMemo` | 既有用例（无新断言；属于渲染成本，不改变输出） |
| C-3 | 现价只订当前切片 | `surface.spec.tsx` 的报价用例仍按当前切片断言行 |
| C-4 | 删掉 `focus`/`blur` 监听 | — |
| C-5 | 工作区头编码补测试 | 新增 `live-session-api.spec.ts` 三条 |

修复后 `packages/dsh-invest-asset` 的 `check:all`（build / typecheck / verify / verify:plugin /
test）通过。`e2e/packages/asset` 也在真实 DSH 上跑过一遍（9 条）：6 条直接通过；
`04-provider-positions` 的断言停在 provider 卡改千分位之前（已顺手对齐，复跑通过）；
`08-live-global` 在整包里因前一个用例留下的账户快照失败、单跑两条全过 —— 都与本轮改动无关。
