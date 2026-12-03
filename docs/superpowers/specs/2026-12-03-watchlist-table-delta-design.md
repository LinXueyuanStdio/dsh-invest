# 自选表矩阵增量更新与单元格缓存

**Status:** implemented（2026-12-03）
**日期:** 2026-12-03
**前置:** `2026-12-01-watchlist-load-perf-design.md`（本文取代它的「行情帧只放内存」「不做首屏骨架」两处）

## 目标

自选表按 `(标的列表, 表头列表, 单元格)` 的矩阵组织。订阅建立后，行、列、单元格任意一部分都可以单独到达并立即更新表格，不等待其余部分。

- 首帧之后，文档、行情、组合三种帧都可以走增量；首帧本身仍是完整快照。
- 表格先有表头，再有行，再有单元格；没有缓存时也不整页空白。
- 单元格缓存落到 `localStorage`：刷新页面后先画出上次的整张表（名称、价格、涨跌幅等），再由真实帧覆盖。
- 资产页继续用现有完整帧，不感知增量协议。

## 矩阵

| 维度 | 来源 | 身份 |
|---|---|---|
| 行 | 自选文档 `items`；持仓页签用组合 `positions` | `WatchlistItem.id` / `positions:<portfolio>:<index>` |
| 列 | 内建列 + 注册列 + 字段目录 + 文档 `view.columns` | 贡献 id（`dsh-invest-watchlist:price` 等） |
| 单元格 | 行情字段、labels、持仓字段 | `(rowId, columnId)` |

持仓行的 `instrumentId` 是图表/详情身份（可能是 `ANT/USDT:USDT`）；行情订阅键是
`quoteId`（`venue:instrumentId`，同场所已带前缀时不重复加）。两者分开，报价行才能既
对上源、又回填到同一行。

单元格存原始值，格式化仍由 Grid 列的 formatter 做。缓存不存渲染后的 HTML/字符串，避免列配置、语言、主题变化后读出旧格式。

## 约束

- 排序权威仍是文档 `view.sort`；行号等于视图下标。Grid 不排序。
- 10,000 行不映射成 React 行；增量走 Grid 数据表的 `setCell / setRow / setColumns / deleteRows`。
- 行序变化（排序、分组、搜索、聚合）允许整表替换；只有行序稳定时才做逐格/逐行增量。
- 增量是订阅时可选项：客户端在 key 里带 `delta: true` 才收到增量帧。资产页、旧客户端继续收到完整帧。
- 旧核心不认识 `delta` key（`watchlist` / `portfolios` 的归一器会报 `bad-args`）。客户端必须先探测核心能力：`INVEST_FEATURES` 增加 `tableDelta`，没有它就不带 `delta`，只启用客户端增量、渐进首屏与单元格缓存。
- 增量状态按订阅者隔离。同一条上游的多个订阅者各自维护上一帧；一个订阅者的增量不能复用给另一个。
- 基准对不上时，客户端必须回到完整帧：文档按 `baseRevision` 回整份读取，行情与组合按 `seq/base` 重新订阅。不能把增量套到没收到的那份状态上。
- 缓存写失败不影响功能；读不到或形状不认时退回无缓存。
- 缓存单元格的行情可能过期。状态列按 `quote.asOf` 判定 delayed/stale，状态行显示缓存帧的时间。

## 协议

### 自选文档

key 增加可选 `delta: true`；身份不包含它，同一份文档仍只有一条上游。

```ts
interface WatchlistDocumentDelta {
  baseRevision: number;
  items?: { upsert?: WatchlistItem[]; remove?: string[] };
  groups?: { upsert?: WatchlistGroup[]; remove?: string[] };
  labels?: { set?: Record<string, WatchlistLabel>; remove?: string[] };
  view?: WatchlistDocument['view'];
}

interface WatchlistDocumentFrame {
  revision: number;
  source: 'file' | 'backup' | 'default';
  document?: WatchlistDocument;
  delta?: WatchlistDocumentDelta;
  fields?: readonly WatchlistFieldDecl[];
}
```

- `document` 与 `delta` 互斥；`revision`、`source` 每帧都有。
- `fields` 是全局字段目录，随首帧下发，变化时再带一次。字段目录仍保留 `/watchlist/fields` 读取面，供旧核心与加标的弹窗使用。
- 宿主首次推送、revision 回退、或变化行超过一半时发完整 `document`。其余情况发 `delta`。
- 宿主侧每个订阅者一个 projector；projector 只保存上一份完整文档，不共享。

### 行情

key 增加可选 `delta: true`。

```ts
interface QuotesDelta {
  upsert: WatchlistQuote[];
}

interface QuotesFrame {
  quotes?: WatchlistQuote[];
  delta?: QuotesDelta;
  /** 首帧 = 0，之后每帧 +1；增量带 base = 上一帧 seq。 */
  seq: number;
  base?: number;
}
```

- 首帧完整 `quotes`；之后只带字段有变化的行情行。
- 行集合或列字段集合变化会换订阅身份，新身份首帧仍是完整帧。
- 上游漏掉某一行时保持该行上一份行情（与当前整帧合并的行为一致），不发删除。行集合的删除由文档/组合的行增量负责，行情增量不承担它。
- 空增量仍然带 `seq` 与 `meta.asOf`：客户端用它推进新鲜度时钟（状态列按 `quote.asOf` 与当前时刻重算），但不改行情 Map、不写行情缓存。
- 行相等的判据是「表格会读到的全部字段」，不含 `fetchedAt`：价格/前收/涨跌/量额/换手/量比/资金费率/开高低、`spark`、`name`/`code`/`market`、`cells`、`fieldAsOf`、`asOf`、`stale`、`providerId`。`fetchedAt` 每次读取都变，算进相等会让增量退化成整帧；详情的取数时间用帧时间显示。这个判据同时替换宿主报价订阅里现有的 `sameQuote`，修掉「spark/name 单独变化不推送」。

### 组合

key 增加可选 `delta: true`；资产页不传，继续收完整帧。

```ts
interface PortfoliosDelta {
  upsert: PortfolioView[];
  remove: string[];
}

interface PortfoliosFrame {
  portfolios?: PortfolioView[];
  failures?: { id: string; message: string }[];
  delta?: PortfoliosDelta;
  /** 首帧 = 0，之后每帧 +1；增量带 base = 上一帧 seq。 */
  seq: number;
  base?: number;
}
```

- 组合粒度按 portfolio 切片：切片内任一持仓变化就 upsert 整个切片；切片消失走 `remove`。
- 完整帧与增量帧都带 `failures`；增量帧的 `failures` 是当前全量失败清单（数量很小）。
- `ctx.investAsset` 的订阅选项增加 `delta?: boolean`，回调保持 `onPortfolios` 收完整帧，另加可选 `onDelta(delta, meta)` 收增量。自选持仓页签订阅时传 `delta: true`，首帧仍走 `onPortfolios`。
- `portfolios` 的完整帧类型不变，资产页继续按 `frame.portfolios` / `frame.failures` 读。
- 组合增量也带 `seq/base`：漏帧后旧的切片可能永久落后，必须按 `seq` 不匹配重订阅拿完整帧。

## 客户端

### store

`WatchlistStore` 增加 `applyDocumentFrame(frame)`：

- `document`：直接采用，不再发 HTTP 读。
- `delta` 且 `delta.baseRevision === snapshot.document.revision`：应用增量到当前文档，更新 revision/source，写文档缓存。
- 其余情况（基准不匹配、形状不认）：`refresh()` 整份读取。

`startChanges` 从「只回调 refresh」改为把帧交给 `applyDocumentFrame`。变更推送断开时仍按原节奏回退轮询。

行情订阅保持 `onQuotes(quotes[])` 收完整帧，另加可选 `onQuotesDelta(delta, meta)` 收增量：

- 完整帧：按原逻辑合并并写缓存。
- 增量：按 instrumentId upsert，再写缓存；不改未出现的行。
- 空增量：只更新快照里的 `lastUpdated` 与新鲜度时钟，不改 Map、不写缓存。
- `seq` 与客户端上一帧不等（`base` 对不上）：停掉当前订阅并重新订阅，拿新身份的首帧完整帧。

持仓订阅增加 `onDelta`：按 portfolio id upsert/remove，合并后的完整 portfolios 写持仓缓存。增量的 `seq/base` 对不上时重新订阅（`attempt + 1`），不能用旧状态套增量。

### 表格

`GridTable` 维护上一帧的列 id、行 id 和单元格值：

- 列结构（id/宽度/顺序）变化：沿用当前重建路径。
- 行 id 与顺序不变：逐列比较值，变化的单元格走 `setCell`。
- 末尾追加行：`setRow` 追加；末尾删除行：`deleteRows`。
- 其余行变化：整表推数据。
- `setCell` 必须触发该格的 formatter/style 重跑；真实 Grid 不重跑时退化为 `setRow` 更新整行。
- 每次增量后调用 `viewport.updateRows()`，重放选中态、分组标题、排序指示器与读屏摘要，并重新上报可见范围。
- 表格增加一个跟随行情帧时刻的 `frameAt`，进入 `buildGridPayload` 的 `now`。空增量也会推进它，于是状态列（实时/延迟/过期）的文本会更新，而单元格 diff 只会改文本真的变了的那一格。

### 首屏

- 删除「文档未到就整页 loading」的提前返回。工具栏、分组条、表头先画。
- 没有文档缓存时，表格用零行 + 表头挂载，Grid 的空数据文案用 `surface.loading`；文档到达后行填充。
- 持仓页签没有持仓缓存时同样先画表头；持仓帧到达后行填充。
- 有缓存时直接画缓存的文档、持仓、行情单元格，真实帧到达后覆盖。
- 行集合为空且已完成读取时，仍走现有空态（搜索无结果、没有持仓等）。
- 表头不再等字段目录：内建列立即出现；字段目录从缓存或文档帧的 `fields` 到达后追加。

## 单元格缓存

`cache.ts` 的行情缓存从「内存 30 秒」改为「内存 + `localStorage`，30 分钟」：

- 键：`dsh-invest:watchlist:quotes:v1:<quotesCacheKey>`，`quotesCacheKey` 与持仓缓存一致（工作区路径 > 会话 id > 作用域）。
- 持久化对 `workspace:<路径>`、`session:<id>` 与 `global` 生效；裸 `workspace`（工作区未知）不落盘，避免串工作区。
- store 创建时先读一次缓存；如果创建时缓存还没写进来，第一次需要行情时再读一次（覆盖「另一个表面先写、本表面后挂载」的时序）。
- 值：`{ quotes: readonly WatchlistQuote[], at: number }`。
- 读取时校验数组形状与 `instrumentId`；坏数据整份丢弃。
- 最多持久化 2,000 行（按最近写入保留），避免 10,000 行撑爆 localStorage；内存 Map 不设这个上限。
- 30 分钟与 `QUOTE_DELAYED_MS` 对齐：超过这个年龄的行情本来就显示为 stale，不再值得回填。
- 文档、字段目录、持仓缓存保持现有键与寿命。

## 兼容

- 核心新增 `tableDelta` 能力；自选客户端按它决定是否在 `watchlist` / `quotes` / `portfolios` 的 key 里带 `delta`。
- 没有这个能力时：文档继续走完整帧 + 轮询回退，行情/组合继续完整帧；客户端增量、渐进首屏、单元格缓存仍生效。持仓页签不会因为不支持的 key 落进错误态。
- 资产页始终不传 `delta`，继续按完整帧读。

## 接口清单

- `packages/dsh-invest/src/client/invest/service.ts`：`INVEST_FEATURES` 增加 `tableDelta`，表示这次构建的 mux 接受 `delta` key 与增量帧。
- `packages/dsh-invest/src/client/mux/port.ts`：`WatchlistDocumentFrame`、`QuotesFrame`、`PortfoliosFrame` 与 delta 类型；key 的 `delta` 字段；解析完整/增量两种载荷。报价与组合的完整帧回调保持不变，增量走新增的 `onQuotesDelta` / `onDelta`。
- `packages/dsh-invest/src/host/mux/kinds/watchlist.ts`：`delta` key、字段目录注入、文档 projector。
- `packages/dsh-invest/src/host/mux/kinds/quotes.ts`：`delta` key、行情 projector、表格字段相等判据（替换 `sameQuote`）。
- `packages/dsh-invest/src/host/mux/kinds/portfolios.ts`：`delta` key、组合 projector。
- `packages/dsh-invest/src/client/watchlist-document-api.ts`、`portfolios-api.ts`、`invest-asset` 服务：透传 `delta`。
- `packages/dsh-invest-watchlist/src/client/changes.ts`：把帧交给 store，并把 `fields` 交给表面。
- `packages/dsh-invest-watchlist/src/client/store.ts`：`applyDocumentFrame`、增量行情合并。
- `packages/dsh-invest-watchlist/src/client/positions.ts`：组合增量合并。
- `packages/dsh-invest-watchlist/src/client/cache.ts`：行情单元格持久化。
- `packages/dsh-invest-watchlist/src/client/components/grid-table.tsx`：单元格/行增量。
- `packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx`：首屏与字段目录接线。

## 验收

单元测试：

- 文档 projector：首帧完整；第二帧只带变化行；删除行；labels/view 变化；revision 回退发完整帧。
- 行情 projector：首帧完整；第二帧只有变化行；spark/name 单独变化能发出来；空增量；`seq/base` 不匹配时客户端重订阅。
- 组合 projector：首帧完整；切片 upsert/remove；`seq/base` 不匹配时客户端重订阅。
- store：基准匹配时应用增量且不发 HTTP；基准不匹配时回退整份读取；增量行情合并不丢未变化的行。
- 表格：行序不变时只调用 `setCell`；追加/删除行调用 `setRow`/`deleteRows`；列变化重建；空增量只推进 `frameAt`，不重写所有格。
- 缓存：行情跨 cache 实例读取；TTL 过期；坏数据丢弃。
- 首屏：文档未到时表头已存在，表格空数据文案是读取中；缓存命中时刷新前就有行和价格。

e2e：

- 拦截 `quotes` 订阅、延迟首帧，播种文档/持仓/行情缓存，打开持仓页签，断言价格单元格在首帧前已有值。
- 拦截 `watchlist` 与 `quotes` 订阅，首帧后推增量帧，断言表格单元格/行更新且没有整页重建。
