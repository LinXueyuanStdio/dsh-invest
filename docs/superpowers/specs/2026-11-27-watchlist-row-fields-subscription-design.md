# 自选表：按可见行 × 可见列字段订阅

Status: implemented (2026-11-27；S1/S2 已落地，S3 provider 铺开另立；落地记录见 §17)
Date: 2026-11-27
Decision: **D-74**（实现时写入 [27 · 前端订阅平面](../../architecture/27-frontend-subscription-plane.md)）
关联：[27 · 前端订阅平面](../../architecture/27-frontend-subscription-plane.md) 的 D-58 / D-62 / D-67、
[2026-11-26 quote plane](2026-11-26-quote-plane-batch-and-ticker-design.md)、
[2026-11-26 subscription atomization](2026-11-26-subscription-atomization-design.md)

## 1 结论

自选表的行情从「一批标的的固定报价」长成「**可见行 × 可见列字段**」的一次订阅：

- 订阅 key 增加 `rows`（可见行，带 `market` 提示）与 `fields`（可见列声明的字段并集）；
  两者都去重排序，请求体是 O(行 + 列)，不是行 × 列。
- 行契约四字段（`price`/`prev-close`/`pct`/`chg`）由宿主总是并进请求（用户 2026-11-27 裁定）；
  其余字段严格随可见列，隐藏的列不进请求。
- payload 仍是 `{ quotes }`；`WatchlistQuote` 增加稀疏的
  `cells?: Record<fieldId, number | string>`（缺席 = 不知道，不补 0）。
- provider 在现有 `QuoteFacet` 上声明 `caps.fields`，`quote(ids, port, { fields, markets })`
  只返回被要求的字段；`QuoteService` 按 `(workspace, venue, market, fields)` 缓存。
- `quotes` kind 的 planner 从「每 5 秒读一次」改成：能用 ticker 推的保持订阅，
  只能 REST 的才按 `refreshSec` 轮询，合并后按 `refreshSec` 节流成一帧**全量快照**。
- 列贡献增加可选的 `data: readonly fieldId[]`；provider 用它现有的
  `ctx.invest.watchlist.registerColumn` 注册自己的列，watchlist 不需要为每一列写代码。
- **接口内部不读 watchlist 文档。** 可见行、可见列、行上的 `market` 都是客户端已经算好的
  事实；宿主唯一要读的配置是 provider 能力（manifest 的 caps），不是自选文件。

## 2 现状与问题

### 2.1 用户侧的事实

**「每 5 秒由前端轮询」只在没有 mux 的宿主上成立。** 有 mux 时：

- 自选面板把 `ctx.invest.quotes` 交给 store（[watchlist-surface.tsx:831](../../../packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx#L831)）；
- store 走订阅，推送面在管时明确不发 HTTP
  （[store.ts:297-356](../../../packages/dsh-invest-watchlist/src/client/store.ts#L297-L356)）；
- 只有旧宿主 / 没有 mux / 订阅进终态才回落到 `GET /watchlist/quotes`
  （[routes.ts:206](../../../packages/dsh-invest/src/host/watchlist/routes.ts#L206)）。

**剩下的 5 秒在宿主。** `quotes` kind 的 planner 是一个 `setInterval`，按 `refreshSec`
调 `QuoteService.read`（[quotes.ts:106-147](../../../packages/dsh-invest/src/host/mux/kinds/quotes.ts#L106-L147)）。
`TickerAggregator` 虽然会向 Hub 订 ticker，但只取首帧就 `stop()`
（[ticker-aggregator.ts:98-160](../../../packages/dsh-invest/src/host/quotes/ticker-aggregator.ts#L98-L160)）。
所以即使 Binance / Longbridge 有原生推送，也还是每 5 秒重订一次。

**可见行已经收窄，可见列没有。** grid 把可见 `instrumentId` 交给 store
（[watchlist-surface.tsx:2893](../../../packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx#L2893)），
store 去重排序后放进订阅 key（[store.ts:303-318](../../../packages/dsh-invest-watchlist/src/client/store.ts#L303-L318)）。
但请求里没有任何列信息。

### 2.2 契约缺口

| 缺口 | 证据 | 后果 |
|---|---|---|
| `QuoteRow` 只有价格类六个字段 | [quote.ts:13-45](../../../packages/dsh-invest/src/shared/invest/quote.ts#L13-L45) | 换手/量比/资金费率永远拿不到 |
| `WatchlistQuote` 有 `turnover/vr/funding` 但没人填 | [watchlist.ts:256-307](../../../packages/dsh-invest/src/shared/watchlist.ts#L256-L307)、[columns.ts:176-189](../../../packages/dsh-invest-watchlist/src/client/columns.ts#L176-L189) | 内建列常年在 `—` 与 0 之间没有第三个答案 |
| 列贡献没有「这一列要什么数据」 | [client/invest/watchlist.ts:50-63](../../../packages/dsh-invest/src/client/invest/watchlist.ts#L50-L63) | 主表无法为插件列订阅 |
| ticker 是单标的固定载荷 | [stream.ts:57-74](../../../packages/dsh-invest/src/shared/invest/stream.ts#L57-L74) | 没有 PE/换手/资金流这些列字段，且 N 行 = N 条 topic |
| provider 能力无处声明「我能给哪些列字段」 | `QuoteCaps` 只有 markets/batch | 自定义列只能写死 |

### 2.3 为什么不是新 dataset

`DatasetProvider` 的 `read`/`subscribe` 很合适，但它的参数上限是 2048 字节
（[dataset.ts:19-23](../../../packages/dsh-invest/src/shared/invest/dataset.ts#L19-L23)），
大约只装得下 80 个 `venue:ticker`；而且非 control dataset 有 5 秒地板
（[registry.ts:100-108](../../../packages/dsh-invest/src/host/invest/datasets/registry.ts#L100-L108)），
会把自选设置里的 1–4 秒变成谎话。`quotes` kind 的 key 没有这个上限，也已经有页面级
合并、宽限与 last（[broker.ts:19-33](../../../packages/dsh-invest/src/host/mux/broker.ts#L19-L33)）。

## 3 目标 / 非目标 / 反目标

**目标**

1. 自选只订阅**可见行 × 可见列字段**；隐藏的列不产生字段请求。
2. provider 只要声明并实现字段，就能加一列；watchlist 不为具体列写代码。
3. 有推送的源保持一条长订阅，不再每 `refreshSec` 重订一次；没有推送的源由宿主代轮询。
4. 请求体保持 O(行 + 列)；payload 稀疏，缺字段就是缺，不补 0。
5. 旧宿主 / 旧客户端 / 首页卡片的 `quotes` 调用零改动。

**非目标**

- 不做「服务端读自选文档再回算可见窗口」。
- 不做每列一条订阅、每格一条订阅，或把列描述符塞进请求。
- 不把 K 线/分时序列塞进 `cells`（`spark` 仍走它自己的路径，v1 不参与字段订阅）。
- 不做字段目录 UI（用户从所有 provider 的字段里挑列）；v1 的列由 provider 自己注册。

**反目标**

- 可见窗口由宿主猜（过滤/排序/虚拟化都在客户端，猜必错）。
- 为了省一次请求把所有字段都带上（那就等于没有「可见列」）。
- 用 `0` 或空字符串表示「这个源没有这个字段」。

## 4 领域词

| 词 | 含义 |
|---|---|
| 行 | 一条可见 membership 对应的 `instrumentId`（`<venue>:<ticker>`），可带 `market` 提示 |
| 字段 | 一个语义列值，如 `price` / `turnover` / `pe`；核心语义 id 不带命名空间，provider 私有字段带 `<plugin>:` |
| cells | 一行里非基础字段的稀疏映射；缺席 = 不知道 |
| 行契约字段 | `price` / `prev-close` / `pct` / `chg`：`WatchlistQuote` 的非可选字段，总是请求 |
| 基础字段 | 行契约四字段 + `amount` / `volume`，仍用 `WatchlistQuote` 的具名槽 |
| 订阅 | 一个 `quotes` kind 的逻辑订阅：`rows + fields + refreshSec` 一个身份 |
| 快照帧 | 一次投递里包含**该身份全部行**的完整状态；不是 patch |

## 5 方案与取舍

### 5.1 三条路

| 路 | 做法 | 代价 |
|---|---|---|
| **A（选定）** | 扩展 `quotes` kind + `QuoteFacet` | `quotes` 语义从「批量报价」扩成「批量行字段」；planner 要重写 |
| B | 新 dataset `dsh-invest:watchlist-cells` | 参数 2KB 上限、5s 地板与可见窗口/1s 设置冲突；要改全局常量或分桶 |
| C | 接口只收 `(scope, membershipIds, columnIds)`，宿主读文档 | 行情面耦合文档；宿主复现不了可见窗口；列字段映射仍在浏览器注册表 |

### 5.2 为什么选 A

- 一个上游中心、一份缓存、一条回退链（`QuoteFacet` → ticker → bars），与 D-67 一致；
- 现有 `ctx.invest.quotes`、HTTP 兜底、首页卡片的 `useQuoteBatch` 都自动兼容；
- 请求体 O(行 + 列)，且不受 dataset 参数上限约束；
- `QuoteFacet` 是已经宣布「字段只增不减」的长期契约，扩字段正是它的既定方向。

### 5.3 为什么不做 C（读自选文档）

1. **可见窗口是客户端算出来的**：搜索、过滤、排序、分组、虚拟化都在浏览器侧；
   宿主拿文档 + 一个行号区间也复现不出这一屏。
2. **列 → 字段的映射不在文档里**：`view.columns` 只存 id/宽/序/显隐；字段声明在浏览器
   注册表（`registerColumn` 的贡献项），读文档补不到。
3. **身份会被文档污染**：身份一旦带 scope 或文档 revision，改备注/改分组名就换一条上游，
   同一批标的在两个窗口、两份自选之间无法共用。
4. **失败会互相拖累**：文档坏了/正在写，行情跟着一起没，而表本身还能显示。

宿主唯一该读的「配置」是 provider 能力（manifest 的 caps），不是自选文档。行上的
`market` 是 membership 自带的字段
（[watchlist.ts:151-185](../../../packages/dsh-invest/src/shared/watchlist.ts#L151-L185)），
由客户端带进请求；venue 仍取自 `instrumentId` 的前缀（与今天的 `QuoteService` 一致），
所以 `provider` 不单独带，旧文档里 provider 与 id 前缀不一致的情况不在本接口修。

## 6 接口

### 6.1 客户端 need

`ctx.invest.quotes` 新增一个方法（旧 `subscribe(ids, …)` 保留给旧调用点）：

```ts
export interface QuotesRowsNeed {
  /** 可见行；id 是 instrumentId，market 来自 WatchlistItem.market（可缺省）。 */
  readonly rows: readonly { readonly id: string; readonly market?: string }[];
  /** 可见列声明的字段并集；服务端会去重排序，并**自动并上**行契约四字段。 */
  readonly fields?: readonly string[];
  /** 节流下限（秒）；仍是 D-58/D-62 的语义。 */
  readonly refreshSec?: number;
}

export interface InvestQuotesApi {
  subscribe(
    ids: readonly string[],
    options: InvestQuotesOptions,
    onQuotes: (quotes: readonly WatchlistQuote[]) => void,
    onError?: (code: string, message: string) => void,
    onStatus?: (status: MuxStreamStatus) => void,
  ): (() => void) | undefined;
  /** 新面；旧核心没有它。能力探测看 features 里的 `quoteFields`。 */
  subscribeRows?(
    need: QuotesRowsNeed,
    handlers: {
      onQuotes(quotes: readonly WatchlistQuote[]): void;
      onStatus?(status: MuxStreamStatus): void;
      onError?(code: string, message: string): void;
    },
  ): (() => void) | undefined;
}
```

`features` 增加 `'quoteFields'`（只增不减，见
[INVEST_FEATURES](../../../packages/dsh-invest/src/client/invest/service.ts#L60)）。
旧核心没有这个能力时，watchlist 回退到 `subscribe(ids)`，自定义列显示 `—`。

### 6.2 列贡献声明

```ts
export interface WatchlistColumnContribution {
  readonly id: string;
  readonly title: string | (() => string);
  readonly width: number;
  readonly align?: 'left' | 'center' | 'right';
  readonly requires?: readonly string[];
  /** 新增：这一列依赖的字段；缺省 = 不需要行情。字段 id 规则见 §6.6。 */
  readonly data?: readonly string[];
  cell(props: WatchlistCellProps): ReactNode;
}
```

内建列的 `data`：

| 列 | data |
|---|---|
| `name` | `[]` |
| `price` | `['price']`（行契约，见下） |
| `pct` | `['pct']`（行契约） |
| `chg` | `['chg']`（行契约） |
| `amount` | `['amount']`（可选，列驱动） |
| `turnover` | `['turnover']` |
| `vr` | `['vr']` |
| `funding` | `['funding']` |
| `spark` | `[]`（v1 不参与） |
| `status` | `[]`（由行的 `asOf` 派生） |

**行契约字段（用户 2026-11-27 裁定，方案 A）：** `price` / `prev-close` / `pct` / `chg`
**总是**被请求。它们是 `WatchlistQuote` 的非可选字段，且不只被列消费：详情面板、
分组均价、`chg` 排序、CSV/导出、动态分组候选都无条件读。把它们做成列驱动，就得改
约 10 处读取并让所有缺值路径显示 `—`，收益只是请求里少三个字段名。

**可选字段**（`amount` / `volume` / `turnover` / `vr` / `funding` / provider 字段）
严格跟着可见列走：隐藏的列不进请求。`price` 同时是行锚：没有它就没有行，状态列
也无从判定。

provider 列由 provider 的浏览器半注册，示例：

```ts
invest.watchlist.registerColumn({
  id: 'tencent:turnover',
  title: () => t('column.turnover'),
  width: 72,
  data: ['turnover'],
  cell: ({ quote }) => quote?.cells?.['turnover'] ?? '—',
});
```

### 6.3 wire key 与归一

`quotes` kind 的 key 扩展为：

```ts
interface QuotesKey {
  rows: readonly { id: string; market?: string }[];   // 按 id 去重，按 id 排序；market 取首条
  fields: readonly string[];                          // 去重、排序；缺省 = []
  refreshSec: number;                                 // 1..300，缺省 5
}
```

归一规则（`normalizeQuotesKey` 扩展，旧 `ids` 仍接受）：

- `ids: string[]` 等价于 `rows: ids.map(id => ({ id }))`；两种写法同时出现时 `rows` 优先。
- `rows` 非空、≤ `WATCHLIST_LIMITS.quoteBatch`（500）；`id` 非空；`market` 非空或缺失。
- `fields` ≤ `WATCHLIST_LIMITS.quoteFields`（新增，建议 64，只数列字段；并上四字段后最多 68）；
  每个字段匹配 §6.6 的形状；
  未知字段**不报错**，在宿主侧按「没有源支持」处理（缺席，不是 400）。
  空数组或缺省 = 行契约四字段（见 §6.2）。
- `refreshSec` 夹到 1..300。
- 历史字段 `global` 继续接受但忽略（首页卡片的 NeedBus 仍在发，见
  [needs.ts:269-283](../../../packages/dsh-invest/src/client/mux/needs.ts#L269-L283)）；它不进身份。
- 宿主在归一后把 `ROW_CONTRACT_FIELDS`（§6.5）并进 `fields`；**身份与请求都用并集**。
  这条规则放在宿主，是因为 watchlist 子插件不能 value-import 核心常量，也不该靠
  “记得带上四个字段”来维持契约。
- **旧 `ids` 形式保持旧行为**：并上基础六字段（含 `amount`/`volume`），与今天的
  `QuoteService.read(ids)` 一致；只有 `rows` + `fields` 的新形式才是“行契约四字段 + 列字段”。
- 按 `id` 去重；`market` 取第一条非空值，作为**提示**进身份（不进行集）。同一 id 在同一
  窗口出现两个 `market` 时，第二份无法被 payload 表达（表本身已按 `instrumentId` 合并行情，
  `store` 的 Map 键就是它）——这是既有语义，不在本接口里修。

身份串：

```
quotes \0 workspace \0 intervalMs \0 rows(排序后) \0 fields(排序后)
```

`fields` 必须进身份：两个窗口行相同、可见列不同，若共用一条上游，先开的那条只会带上
自己的字段，后开的窗口永远缺列。`refreshSec` 的既有纪律不变（D-62）。

### 6.4 payload

信封不变：

```ts
{ quotes: WatchlistQuote[] }
```

`WatchlistQuote` 增加：

```ts
/**
 * 非基础字段的稀疏映射；缺席 = 不知道，不补 0。
 * 基础字段仍在具名槽位；`turnover`/`vr`/`funding` 由 cells 派生到具名槽以兼容旧列。
 */
readonly cells?: Readonly<Record<string, number | string>>;
```

- 一行只出现在一帧里一次；帧是**该身份全部行的全量快照**，不是 patch。
  这样 broker 的 `last` 对迟到者补发的是一份完整状态
  （[broker.ts:229-233](../../../packages/dsh-invest/src/host/mux/broker.ts#L229-L233)）。
- 行级 `asOf` 是这一行最近一次数据点时间；`stale` 表示这一行本次没有刷新成功。
  字段级时间戳不进 v1（见 §15）。
- 没有数据的行**不出现**；没有数据的字段**缺席**。两者都不写 0。
- 行从某一帧里消失不等于界面立刻清空：store 按 `instrumentId` 合并，旧值留在 Map 里，
  由行级 `asOf` 让它显示成「延迟/过期」。这是既有语义，不在这里改成删除。

### 6.5 provider 契约

`shared/invest/quote.ts`：

```ts
/** 行契约：总是请求，且是 WatchlistQuote 的非可选字段。 */
export const ROW_CONTRACT_FIELDS = ['price', 'prev-close', 'pct', 'chg'] as const;

/** 可选基础字段：列驱动；旧 read(ids) 路径仍会把它们一起问。 */
export const OPTIONAL_QUOTE_FIELDS = ['amount', 'volume'] as const;

/** 基础字段全集（旧路径与 caps 的默认支持集）。 */
export const BASE_QUOTE_FIELDS = [...ROW_CONTRACT_FIELDS, ...OPTIONAL_QUOTE_FIELDS] as const;

/** 从 cells 派生到 WatchlistQuote 具名槽的字段（兼容旧列）。 */
export const DERIVED_QUOTE_FIELDS = ['turnover', 'vr', 'funding'] as const;

export interface QuoteCaps {
  readonly markets?: readonly MarketKey[];
  readonly batch?: number;
  /** **额外**能填的字段（基础字段始终算支持）；缺省 = 无额外字段。 */
  readonly fields?: readonly string[];
}

export interface QuoteRow {
  readonly instrumentId: string;
  readonly price: number;
  /** 类型属性；wire 字段 id 是 `prev-close`（小写 kebab）。 */
  readonly prevClose?: number;
  readonly pct?: number;
  readonly chg?: number;
  readonly amount?: number;
  readonly volume?: number;
  /** 非基础字段；键是字段 id。 */
  readonly cells?: Readonly<Record<string, number | string>>;
  readonly timestamp: number;
}

export interface QuoteReadOptions {
  readonly fields?: readonly string[];
  /** id → 规范市场键；同一 venue 多市场时用它，缺省由 provider 自己解析。 */
  readonly markets?: Readonly<Record<string, string>>;
}

export interface QuoteFacet {
  readonly caps: QuoteCaps;
  quote(ids: readonly string[], port: EgressPort, options?: QuoteReadOptions): Promise<QuoteBatch>;
}
```

- 第三个参数对旧 provider 是可忽略的：现有 `quote(ids, port)` 实现仍然满足接口。
- 服务端只问 `requested ∩ (BASE_QUOTE_FIELDS ∪ caps.fields)`；`caps.fields` 是**在基础字段
  之外**声明的能力，provider 不需要把 `price` 重列一遍。provider 可以少返回（按行缺席），
  不能多返回未声明的字段（服务端会丢掉，防止契约漂移）。
- provider 自己负责慢字段的上游节流（例如 PE 内部缓存 60s）。宿主不按字段拆节奏（§15）。

### 6.6 字段 id

- 核心语义字段：小写 kebab，例如 `price`、`turnover`、`market-cap`。
- provider 私有字段：`<plugin>:<local>`，例如 `tencent:main-net-inflow`。
  形状：`/^[a-z][a-z0-9-]*(?::[a-z][a-z0-9-]*)?$/`，长度 ≤ 64。与列贡献 id 的
  `<plugin>:<local>` 风格一致（都小写），不要夹大写。
- 单位由 id 约定：`turnover` 是百分数、`vr` 是倍数、`amount` 是计价货币、
  `price`/`prev-close`/`chg` 同币种、`volume` 是基础货币量。provider 私有字段的百分数/倍数
  语义必须在 conformance fixture 里钉住，否则两张表的同名列不可比。
- 字段是**语义 id**，不是展示文案；展示（标签/精度）归注册列的那一方。

### 6.7 宿主计划

planner 只做 key 归一、工作区解析与身份；真正的取数在 `host/quotes/subscription.ts`
（新模块，可注入 Hub / QuoteService / 定时器，按身份开一条订阅）：

```ts
export interface QuotesSubscriptionOptions {
  readonly rows: readonly { readonly id: string; readonly market?: string }[];
  readonly fields: readonly string[];
  readonly refreshSec: number;
  readonly workspace?: string;
  readonly facetOf: (venue: string) => QuoteFacet | undefined;
  readonly streamOf: (venue: string) => StreamFacet | undefined;
  readonly hub: Pick<InvestHub, 'subscribe'>;
  readonly quoteService: Pick<QuoteService, 'readRows'>;
  readonly marketOf?: (venue: string, ticker: string) => string | undefined;
  readonly schedule: (fn: () => void, ms: number) => () => void;
  readonly now?: () => number;
  readonly emit: (frame: { quotes: readonly WatchlistQuote[] }, meta: { asOf: number }) => void;
  readonly status?: (state: 'live' | 'retrying' | 'down') => void;
  readonly error: (code: string, message: string) => void;
}

export function createQuotesSubscription(options: QuotesSubscriptionOptions): { stop(): void };
```

```
open(identity):
  for each venue 分组:
      supported = fields ∩ (BASE_QUOTE_FIELDS ∪ (facet?.caps.fields ?? []))
      ticker = streamOf(venue)?.caps.channels.includes('ticker') && streamOf(venue)?.caps.push === true
      if ticker && supported ⊆ TICKER_FIELDS:
          seed(rows, supported)            // 首帧：这一组能给的字段
          openTicker(ids, market)          // 持订阅；帧是 patch，按行合并
      else if facet:
          seed(rows, supported)            // 首帧就是这一组能给的字段
          pollAfter(refreshSec)            // 第一拍从下一个节流点开始，不立刻再读
      else if ticker:
          seed(rows, supported ∩ TICKER_FIELDS)
          openTicker(ids, market)
      else:
          seed(rows, BASE)                 // TickerAggregator + bars，沿用今天
          pollFallback(refreshSec)
  首帧立即发；之后每 refreshSec 至多发一帧全量快照
```

- `TICKER_FIELDS = ['price','prev-close','pct','chg','open','high','low','volume','amount']`；
  ticker 帧可能只带变化字段，订阅侧**按字段合并**，不能用一帧覆盖整行。
- **只有 `StreamCaps.push === true` 的驱动才走 ticker 快路径**（Binance / CCXT Pro /
  Longbridge 等原生推送）。腾讯 / 东财的 driver 虽然声明 `ticker`，其实是自己的定时器轮询；
  它们必须继续走 facet 轮询，否则一条批量请求会被放大成 N 条单标的 HTTP 请求。
- `openTicker` 的 `StreamRequest` 用 `market` 解析 family/contract（`marketOfKey`，
  与 [ticker-aggregator.ts:127-140](../../../packages/dsh-invest/src/host/quotes/ticker-aggregator.ts#L127-L140) 一致）；
  `market` 缺省时按 `marketOf(venue, ticker)` 或 `spot` 兜底。
- `openTicker` 失败（`not-covered` / 拒绝）时退回 `poll`；Hub 自己负责重连。
- `seed` 与 `poll` 用**同一组 fields**，所以 `QuoteService` 的缓存键一致：新身份每个 venue
  只打一次上游，下一拍才是第二次。
- 发射条件：**至少一行的可发射字段值变了**才发；`price` 这类高频字段在 tick 之间
  只保留最后一拍，按 `refreshSec` 节流 —— 表的可读性不需要 10Hz。
- 一个身份里**部分分组失败**只让那些行缺席；全部分组失败才 `sink.error('upstream-error')`。
- 推送 + 慢字段混用不在 v1：只要请求里有非 ticker 字段，该分组整组走轮询（§15）。
- 状态：推送分组把 Hub 的 `live`/`retrying` 折给 `status`；轮询分组保持现有的
  静默行为（不发 `status`），由行级 `asOf`/`stale` 说明新鲜度。

### 6.8 HTTP 兜底

`GET /dsh-invest/watchlist/quotes?ids=…&fields=…`：`fields` 可选、逗号分隔、同样的
形状校验与上限；不带 `fields` 时按旧行为取基础六字段，带了就并上行契约四字段。
旧客户端不传；新客户端在无 mux 时传。`WatchlistHostService.getQuotes` 增加可选的
第三参 `fields`。

## 7 身份、合并、生命周期

- **页面内**：store 的订阅 key 变成 `(refreshSec, scope, rows 排序, fields 排序)`；
  可见行或可见列变化才重订（§8.2）。同一批重复调用不重订。
- **连接内**：mux broker 按身份合并；两个窗口行相同、列相同 → 一条上游。
- **进程内**：`QuoteService` 缓存按 `(workspace, venue, market, fields)`；ticker 由 Hub 的
  topic 账本按 `(workspace, venue, family, symbol, ticker)` 合并
  （[stream.ts:187-205](../../../packages/dsh-invest/src/shared/invest/stream.ts#L187-L205)）。
- **宽限**：broker 30s、Hub 30s 不变；滚动换一批行时旧身份还会被轮询最多 30s，
  上游成本由 `QuoteService` 的 venue+market 缓存兜住；v1 不再加一层中心。
- **可见性**：store 在 `visible=false` 时直接退订（[store.ts:480-494](../../../packages/dsh-invest-watchlist/src/client/store.ts#L480-L494)），
  宿主约 30s 后停上游；mux 的 `active:false` 只停投递
  （[server.ts:685-710](../../../packages/dsh-invest/src/host/mux/server.ts#L685-L710)），不能代替退订。

## 8 界面

### 8.1 可见列 → 字段

surface 已经有 `visibleColumns`（[watchlist-surface.tsx:1016](../../../packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx#L1016)）。
收集：

```ts
// 只放可见列声明的字段；行契约由宿主并进去（§6.3）。
const fields = [...new Set(
  visibleColumns.flatMap((c) => c.contribution.data ?? []),
)].sort();
```

效果：

- 只显示名称 + 状态 → 请求里只有宿主并进来的行契约四字段，状态仍可用；
- 打开「换手」列 → 字段多一个 `turnover`，重订一次；
- 打开 provider 列 → 字段多一个该列的 id；
- 隐藏所有数据列再隐藏状态 → 仍是行契约四字段（表里还有行，名称/代码可能来自 labels，
  但行状态与后续打开列需要它）。

### 8.2 store

- `WatchlistQuotesStream` 的入参从 `ids` 改成窗口：

```ts
export interface WatchlistQuotesStream {
  subscribe(
    window: {
      readonly rows: readonly { readonly id: string; readonly market?: string }[];
      readonly fields: readonly string[];
      readonly refreshSec: number;
    },
    onQuotes: (quotes: readonly WatchlistQuote[]) => void,
    onError?: (error: { readonly code: string; readonly message: string }) => void,
    onStatus?: (status: 'live' | 'retrying' | 'down') => void,
  ): (() => void) | undefined;
}
```

- store 内部保留 `visibleRows` 与 `visibleFields`；`setQuotesVisible(rows)`（surface 把
  `instrumentId` 映射成 `{ id, market }`）与新增的 `setQuotesFields(fields)` 各自只改一半，
  `syncQuotes` 用一次微任务合并，避免同一帧里两个 setter 触发两次重订。
- 签名 = `(refreshSec, scope, rows 排序, fields 排序)`；变化才重订；
- `applyQuotes` 不变（按 `instrumentId` 合并整行）；`cells` 随行一起进 Map；
- HTTP 兜底调用 `api.quotes(scope, ids, fields)`（`WatchlistApi.quotes` 增加可选第三参）。

surface 映射 `market` 的方式：从文档的 `items` 建 `instrumentId → market`（第一条胜出），
`onVisibleRange` 给的 id 逐个查；查不到就只带 `id`（宿主按 ticker 猜，与今天一致）。

surface 构造这个适配器时：`face.subscribeRows` 是函数且 `features` 含 `quoteFields` 才走新面；
否则把 rows 的 id 摊平成 `ids` 走旧 `subscribe`，`fields` 被忽略（自定义列 `—`）。

一个身份的字段集在订阅期内固定；store 按 `instrumentId` 整行替换，其他行保留旧值。
这样「上游这次没给」会如实变成 `—`，而不是永远挂着上一次的值。

### 8.3 grid

`buildGridPayload` 对注入列的取值路径不变：仍然是
`nodeToText(contribution.cell({ item, quote, t }))`
（[grid.ts:706-778](../../../packages/dsh-invest-watchlist/src/client/grid.ts#L706-L778)）。
provider 列的 `cell` 读 `quote?.cells?.[field]`；内建列读具名槽，不感知 `cells`。

### 8.4 默认显隐

**我的裁定：provider 列默认隐藏。** 现在注入列默认可见
（[columns.ts:89-96](../../../packages/dsh-invest-watchlist/src/client/columns.ts#L89-L96)），
装一个 provider 就悄悄改用户的表。改成：内建列按 `HIDDEN_BY_DEFAULT`，注入列默认
`false`；用户在列菜单里勾选后写进 `view.columns`（未知 id 保留的规则不变）。
这是行为变更，`tests/client/columns.spec.ts` 需要同步。

## 9 兼容与迁移

| 组合 | 行为 |
|---|---|
| 新核心 + 旧 watchlist | 旧 `subscribe(ids)` 仍在；返回基础字段，无 `cells` |
| 旧核心 + 新 watchlist | `features` 无 `quoteFields`、无 `subscribeRows` → 走旧 `subscribe(ids)`；自定义列 `—` |
| 新核心 + 旧首页卡片 | `useQuoteBatch` 仍发 `{ ids, refreshSec, global }`；planner 忽略 `global`，按基础字段返回 |
| 新核心 + 旧 HTTP 调用 | `/watchlist/quotes` 不带 `fields` → 基础六字段（旧行为） |
| 旧 provider | 不声明 `fields`、忽略第三个参数 → 只有基础字段；不报错 |
| 新 provider + 旧核心 | 旧核心不传 `options`、不读 `cells`；单元格少一个字段，不影响 K 线/目录 |

不做 wire 版本号变更：key 是加上去的字段，`fields` 缺失即旧语义。

## 10 分阶段

| 阶段 | 内容 | 验收 |
|---|---|---|
| S1 契约与轮询 | 类型、字段 id、key 归一、`QuoteService.readRows`、`quotes` kind 走新 key、watchlist 列 `data` + `cells` + 派生槽、腾讯 `open/high/low`（换手/量比按 §12 先补 fixture） | A 股自选的附加列出数；请求体只含可见行+可见列 |
| S2 推送 | `host/quotes/subscription.ts`：ticker 持订阅、按字段合并、`refreshSec` 节流全量快照、首帧 seed、失败退回轮询 | 加密自选不再每 5 秒重订；`/health.hub` 的 ticker topic 不随拍重建 |
| S3 provider | 东财/新浪补字段；Binance/CCXT 用 ticker 推送基础字段；Longbridge 走原生 ticker；各 provider 注册自己的列 | 每个 provider 的 `caps.fields` 与返回的 `cells` 一致 |

S1 单独就能解决「自定义列拿不到数」；S2 才解决「宿主每 5 秒轮询」。

## 11 测试矩阵

| 层 | 用例 |
|---|---|
| key 归一 | 旧 `ids` 等价 rows；rows 去重排序；fields 去重排序/上限/形状；行契约四字段被并进 fields 与身份；`market` 保留；`refreshSec` 夹取 |
| 身份 | 行同列不同 → 两个身份；行列都同 → 一个身份；fields 顺序不影响身份 |
| `QuoteService` | `caps.fields` 交集；未声明字段被丢弃；`cells` 不补 0；`turnover/vr/funding` 派生到具名槽；缓存键含 fields；部分 missing 走 ticker/bars |
| 订阅模块 | ticker 帧按字段合并；节流到 refreshSec；首帧立即发；推送失败退回轮询；部分分组失败只缺行；全失败报 `upstream-error`；`stop` 后不再发帧 |
| `quotes` kind | 新 key 规划；`fields` 进身份；旧 key 行为不变 |
| watchlist store | `setQuotesVisible`/`setQuotesFields` 合并后只在行/列变化时重订；HTTP 兜底带 fields；`cells` 随行合并；旧面回退 |
| grid / columns | provider 列读 `cells`；列默认隐藏；可见列并集只含可见列；`price` 锚点始终在 |
| HTTP | `fields` 参数；超上限 400；旧调用不受影响 |
| provider 契约 | 每个新字段的 `quote()` 只返回声明过的字段；conformance 不断言内部调用次数 |

不要跑全量测试；按 AGENTS.md 只跑改动范围。

## 12 文件级动作

| 文件 | 动作 |
|---|---|
| `packages/dsh-invest/src/shared/invest/quote.ts` | 加字段常量、`QuoteCaps.fields`、`QuoteRow.cells`、`QuoteReadOptions` |
| `packages/dsh-invest/src/shared/invest/manifest.ts` | `QuoteFacet.quote` 第三参 |
| `packages/dsh-invest/src/shared/watchlist.ts` | `WatchlistQuote.cells`、`WATCHLIST_LIMITS.quoteFields` |
| `packages/dsh-invest/src/host/mux/kinds/quotes.ts` | key 归一、身份、改为调用订阅模块 |
| `packages/dsh-invest/src/index.ts` | `createQuotesPlanner` 传入 `hub` / `streamOf` / `facetOf` / `quoteService`（`buildMux` 已有这些） |
| `packages/dsh-invest/src/host/quotes/service.ts` | `readRows`、fields/markets、缓存键、cells→具名槽 |
| `packages/dsh-invest/src/host/quotes/subscription.ts` | **新增**：分组、ticker 持订阅、轮询、合并、节流快照 |
| `packages/dsh-invest/src/host/quotes/ticker-aggregator.ts` | 抽出 ticker→row 的字段映射供订阅模块复用 |
| `packages/dsh-invest/src/host/watchlist/service.ts` / `routes.ts` | `getQuotes(scope, ids, fields?)`、HTTP `fields` |
| `packages/dsh-invest/src/client/quotes-api.ts` | `subscribeRows` + `QuotesRowsNeed` |
| `packages/dsh-invest/src/client/mux/port.ts` | 端口的 `subscribeRows` |
| `packages/dsh-invest/src/client/invest/service.ts` | `features` 加 `quoteFields` |
| `packages/dsh-invest/src/client/invest/watchlist.ts` | 列贡献 `data` 与校验 |
| `packages/dsh-invest-watchlist/src/client/store.ts` | 行+列 key、`cells`、`setQuotesVisible(rows)` + `setQuotesFields(fields)` |
| `packages/dsh-invest-watchlist/src/client/api.ts` | `quotes(scope, ids, fields?)` |
| `packages/dsh-invest-watchlist/src/client/columns.ts` | 内建 `data`、注入列默认隐藏 |
| `packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx` | 收集可见字段、下发窗口 |
| `integrations/dsh-invest-provider-tencent-finance/src/host/datasets.ts` | `caps.fields` + `cells`：v1 先上已有 fixture 覆盖的 `open`/`high`/`low`/`amount`；换手/量比按上游字段表补 fixture 后再声明 |
| `integrations/dsh-invest-provider-tencent-finance/src/client/index.tsx` | 参考列注册（默认隐藏） |

## 13 验收

1. A 股自选打开一个 provider 列（腾讯 `open`；换手/量比在 fixture 补齐后同样成立）：单元格是数字，不是 `—`；同一拍上游只读一次，不按行读。
2. 只显示名称+状态：请求里恰好是行契约四字段，没有 `amount` 或任何列字段；状态可用。
3. 加密自选只显示价格/涨跌：打开后不再每 5 秒重订 ticker；`/health.hub` 的 topic 数稳定。
4. 行或列变化各只重订一次；同一批重复调用不重订；两个窗口同身份只开一条上游。
5. 隐藏列不产生字段请求；provider 列默认隐藏，勾选后才出现。
6. 缺字段显示 `—`，任何路径都不写 0。
7. 旧核心 + 新 watchlist：自定义列 `—`，不崩；新核心 + 旧首页卡片：价格照常。
8. 请求 key 里没有逐列描述符，也没有逐行字段表；体量随行+列线性增长。

## 14 风险

- **滚动换窗口**：每换一批可见行就是新身份，旧身份还会被轮询最多 30s；靠
  `QuoteService` 的 venue+market 缓存兜底。若实测上游压力大，下一版考虑按
  `(venue, market, fields)` 建中心，让不同身份共用一次读取。
- **ticker 持订阅的规模**：可见 100 行 = 100 条 topic，共用一条物理连接。
  Binance/CCXT 的连接级订阅上限足够，但驱动要能承受每秒多次 tick；节流只压下行，
  不压 Hub 的帧泵。需要实测；必要时低频窗口只保留轮询，把推送留给短周期窗口。
- **部分字段源**：v1 不做「推送 + 慢字段」混合，带额外字段的分组整组轮询；
  这会让加密的 PE 列把该组价格也拉回轮询。S3 再拆。
- **字段语义漂移**：provider 可能把百分数写成小数。字段 id 的约定 + conformance
  的固定 fixture 必须钉住；否则两张表的同名列不可比。
- **推送停更**：没有 tick 的冷门标的一直没有新帧；靠首帧 seed 与行级 `asOf` 如实显示
  「不新」，不要伪造 `stale: false`。
- **既有缺陷（不在本轮修）**：`QuoteService.quoteOf` 在 `prevClose` 与 `pct` 都缺时把
  `prevClose` 当 `price`、`pct` 当 0（`host/quotes/service.ts:65-67`），违反本设计的
  「缺就是缺」。行契约要求 provider 至少给 `price`；这条伪造另立票据，不在本接口里顺手改。

## 15 开放问题与我的裁定

| 问题 | 裁定 |
|---|---|
| 四个必需字段算不算“行契约”？ | 算（方案 A，用户 2026-11-27 裁定）：宿主总是并进请求；`amount`/`volume` 及 provider 字段仍列驱动。 |
| 凭什么判断一个源能推送？ | `StreamCaps.push === true`；缺省 false。轮询型 driver 不得声明 true。 |
| 宿主要不要按字段拆轮询节奏？ | 不拆。provider 自己缓存慢字段；宿主只按 `refreshSec` 一个拍。 |
| 推送 + 慢字段混用？ | v1 不混：有非 ticker 字段就整组轮询；S3 再拆。 |
| `spark` 进 `cells`？ | 不进。序列另有体积与节流语义，v1 保持现状。 |
| `turnover/vr/funding` 放 `cells` 还是具名槽？ | 两者都有：`cells` 是 wire 真源，三个具名槽由它派生，旧列零改动。 |
| provider 列默认显隐？ | 默认隐藏（§8.4）。 |
| 字段目录 UI？ | v1 不做；2026-11-28 已加 `/watchlist/fields` + 通用列（见 §18）。 |
| 要不要把 `quotes` 改名？ | 不改。语义扩了，但身份、端口、兜底都是同一条。 |
| 字段级时间戳？ | v1 不做；行级 `asOf`/`stale` 先如实。 |

## 16 不做

- 不读自选文档、不回算可见窗口。
- 不为每一列建一条订阅、不为每一格建参数。
- 不新增 mux kind；不新增 dataset id。
- 不删旧 `subscribe(ids)` / 旧 HTTP 调用。
- 不把 `price` 变成可选字段。
- 不改首页卡片的 `needs.ts`：它只发基础字段、`global` 被忽略；卡片要附加字段时另立票据。


## 17 落地记录（2026-11-27）

S1（契约 + 轮询）与 S2（ticker 持订阅 + 节流快照）已落地：

- 契约：`ROW_CONTRACT_FIELDS` / `OPTIONAL_QUOTE_FIELDS` / `BASE_QUOTE_FIELDS`、`isQuoteFieldId`、
  `QuoteRow.cells`、`QuoteCaps.fields`、`QuoteFacet.quote` 第三参。
- 服务：`QuoteService.readRows`（字段交集、`(workspace, venue, market, fields)` 缓存、
  `cells` 清洗与派生槽）；旧 `read(ids)` 仍走基础六字段。
- 传输：`quotes` key 扩为 `rows` + `fields`，身份含字段；planner 交给
  `host/quotes/subscription.ts`（ticker 持订阅 + 其余轮询 + `refreshSec` 节流全量快照）。
- 自选：`WatchlistQuote.cells`；列贡献 `data`；注入列默认隐藏；store 两个 setter（微任务合并）；
  surface 用 `quotesWindowOf` / `quotesStreamOf`；HTTP 兜底带 `fields`。
- provider：腾讯参考（`open`/`high`/`low` + 一列）。

**偏差与裁定**

- 字段 id 统一小写 kebab：`prevClose` 的 wire id 是 `prev-close`，`WatchlistQuote.prevClose`
  类型属性不变（服务负责对应）。
- `setQuotesVisible` 运行时也接受字符串 id（兼容旧调用点）；类型是 `string | WatchlistRowKey`。
- `createQuotesSubscription` 的 `mode` 在创建时按分组计划同步计算（推送被拒后不再翻转）。
- 一个分组内某行 ticker 被拒会为该组开一次轮询；组内其它行的推送仍在（v1 取舍）。
- Review 修复（2026-11-27）：ticker 快路径要求 `StreamCaps.push === true`（C1）；
  部分分组失败只缺行、全部失败才报一次 `upstream-error`（I1）；腾讯参考列标题是
  `开盘价`/`Open`（I2）；surface 的 market 映射按 document 记忆（I3）；轮询分组支持
  `refresh()`（M11）；轮询过滤非有限值、单一 cancel 槽、ticker 拒绝无 facet 也回退
  轮询（M2–M5）。
- 后续（2026-11-27）：字段并集抽成 `quotesFieldsOf`（M1）；`QuoteService` 缓存
  条目上限 256、超过淘汰最旧（M7）。
- 行契约四字段由**宿主**并进 `fields`，客户端只交可见列字段。

**S3（2026-11-27）**：东财 QuoteFacet 提供
`open/high/low/turnover/vr/pe/pb/market-cap/volume`，并注册 `eastmoney:turnover` /
`eastmoney:pe` 两列；新浪提供 `open/high/low`；腾讯补 `turnover/vr`；CCXT 的
`fetchTickers` 与 Binance 的 24h 快照补 `open/high/low/prevClose/volume`。推送源的
首帧（`TickerAggregator.rowOf`）也把 `open/high/low` 放进 `cells`，所以开盘价列
不用等第一帧 ticker。surface 增加了一条 `subscribeRows` 窗口接线测试。

**仍未做**：`quoteOfTicker` 的 prevClose/pct 伪造、字段级独立轮询节奏、
FMP/Lixinger 的基本面字段 facet。

## 18 字段目录、字段级时间戳与 provider 客户端半（2026-11-28）

- 宿主 `GET /watchlist/fields`：从已注册 venue 的 `QuoteFacet.caps.fields` 聚合语义字段，
  返回 `{ id, kind, precision }`；核心目录 `WATCHLIST_FIELD_CATALOG` 只列已知语义字段。
- 客户端按目录补通用列（`dsh-invest-watchlist:field.<id>`），默认隐藏；单字段列按 id
  后缀去重（`tencent:open`、`eastmoney:pe` 抑制同名目录列），组合列
  （`sina:range`、`polymarket:notional`）不抑制。
- `needs.ts` 的 `price` / `quote-batch` 支持 `fields`，同组取并集。
- `WatchlistQuote.fieldAsOf`：字段级时间戳（wire field id → epoch ms），服务与订阅按
  row/frame 时间写入；目录列的 cell 用 `title` 显示该字段时间。
- 新浪补浏览器半：`sina:range`（开/高/低组合）；Polymarket 补浏览器半：
  `polymarket:notional`（24h 成交额，美元缩写）。
- 不做：字段级独立轮询节奏（仍按行 `refreshSec`）。
