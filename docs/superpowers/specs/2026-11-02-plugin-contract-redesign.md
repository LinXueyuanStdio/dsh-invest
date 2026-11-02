# 插件契约重设计：一个原子词汇表 + 六个组合面

- 状态：草案（待评审）
- 日期：2026-11-02
- 关联：[11 层级](../../architecture/11-layering.md)、[17 数据源插件](../../architecture/17-data-source-plugins.md)、[05 数据](../../architecture/05-data.md)、[2026-10-26 行情湖](../specs/2026-10-26-market-data-lake-design.md)
- 范围：`dsh-invest` 对子插件暴露的**类型契约**。不改宿主 API，不改 npm 包名，不改路由前缀。

## 0 · 一句话

现有插件契约不是「一套原子类型 + 组合」，而是**同一概念在四层里各定义一次**：契约层（`shared/market`）、feed 层（`host/feed`）、交易层（`host/trading`）、湖层（`host/lake`），再加上三份插件包内的本地副本。重设计的做法是：

> **只保留一套原子词汇表；每个插件面 = 身份 ⊕ 分类 ⊕ 展示 ⊕ 能力 ⊕ 行为。描述符是纯数据，行为单独放。wire 就是描述符，快照只存引用。**

这样同时消灭三类问题：重复类型、手写投影、核心按交易所 id 分支。

## 1 · 诊断（证据）

### 1.1 同一个「源/场所」有 6 份定义

| 定义 | 位置 | 它认为自己是什么 |
|---|---|---|
| `ProviderDescriptor` | [`coverage.ts:106`](../../../packages/dsh-invest/src/shared/market/coverage.ts) | 能力矩阵 + 信任 + 限速 |
| `PluginSourceInfo` | [`sources.ts:28`](../../../packages/dsh-invest/src/shared/sources.ts) | 展示 + 动态筛股 + 可选 venue 投影 |
| `Venue`（feed） | [`venues.ts:38`](../../../packages/dsh-invest/src/host/feed/venues.ts) | 请求/解析 + 周期 + 上限 + 错误状态 |
| `BarSource`（湖） | [`venues/types.ts:42`](../../../packages/dsh-invest/src/host/lake/venues/types.ts) | 历史采集 + 限速 + 名录 |
| `ExchangeAdapter` | [`exchange-registry.ts:81`](../../../packages/dsh-invest/src/host/trading/exchange-registry.ts) | Key → 能力 → 卡片 → venue |
| `ExchangeDescriptor` | [`exchanges.ts:39`](../../../packages/dsh-invest/src/shared/exchanges.ts) | 上面那个的 wire 投影 |

每一份都有自己的 `label` 类型（`LocalizedText` 或 `string`）、自己的 id 类型（`string`）、自己的市场词汇（`market: string` / 内联联合 / `MarketType`）、自己的能力词汇（`CoverageCell` / `CapabilityDescriptor` / `kinds` / `orderTypes`）、自己的错误词汇（`DataError` / `FeedError` / `VenueErrorKind` / `ExchangeError` / 抛字符串码）。

### 1.2 同一个「时间频率」有三套编码

| 层 | 编码 | 例子 |
|---|---|---|
| 契约层 | `Resolution` | `'1m' / '60m' / '1d'` |
| feed / 图表 | `timeframes: readonly string[]` | `'1' / '60' / 'D'` |
| 湖 | `Timeframe` | `'1m' / '1h' / '4h'` |

三套之间靠手写映射表转换（[Binance 的 `BINANCE_INTERVALS`](../../../integrations/dsh-invest-provider-binance/src/host/venue.ts)、[湖的 `TIMEFRAMES`](../../../packages/dsh-invest/src/host/lake/types.ts)），任何一处漏改都表现为「界面上有这个档位，点了报错」。

### 1.3 同一个「K 线」有两个类型，且都叫 Bar

- 契约层 `Bar`：`eventTime: EpochMs`、`amount`、`openInterest`（[`series.ts:35`](../../../packages/dsh-invest/src/shared/market/series.ts)）。
- feed `FeedBar`：`time: number`、`quoteVolume`（[`index.ts:48`](../../../packages/dsh-invest/src/host/feed/index.ts)）。

湖的注释逐字写着「存储记录就是契约层的 `Bar`，不自造第二套 K 线类型」（[`lake/types.ts:3`](../../../packages/dsh-invest/src/host/lake/types.ts)），但 feed 仍是第二套。于是自选、图表、湖三处的时间字段名与成交额字段名各不相同。

### 1.4 同一个「标的身份」有三套模型

| 写法 | 出现处 | 问题 |
|---|---|---|
| `BINANCE:BTCUSDT` / `BTC/USDT` | 交易、自选、图表 | 字符串解析散落在 `runtime.ts`、`triggers.ts`、`feed-quotes.ts`；`BTC/USDT` 没有 venue，靠「去掉非字母数字再大写」比较 |
| `venue` + `ticker` | feed 路由、Vela | 与上面靠 `replace(/[^A-Za-z0-9]/g,'')` 对齐 |
| `venue` + `marketType` + `symbol` + 复合 `instrumentId` | 湖 `InstrumentFile` | 身份同时以「组件」和「拼好的字符串」存在，注释自己说「不从 instrumentId 反解」 |

### 1.5 描述符与投影成对出现，靠手写函数同步

- `ExchangeAdapter` → `ExchangeDescriptor`（`descriptorOf`，[`exchange-registry.ts:159`](../../../packages/dsh-invest/src/host/trading/exchange-registry.ts)）
- `Venue` → `ProviderVenueInfo`（`venueInfoOf`，[`sources/registry.ts:66`](../../../packages/dsh-invest/src/host/sources/registry.ts)）
- `TradingExecutor` → `ExecutorInfo`（`routes.ts:417` 手拼）
- `ExchangeCapabilityDescriptor`（静态）与 `ExchangeCapabilitySettings`（静态 + 探针结果）混在一起

每对都是「字段复制 + 人肉保持一致」。上一轮发现的 20 处 Binance 分支，根因就是这些投影里丢了展示面。

### 1.6 三份插件装配代码逐字重复

`shared/register.ts` 三份、`host/lake-types.ts` 两份（除模块名外逐字相同）、client 图表注册两份。原因写在文件头：核心的 `bar()` / `TF_MS` / `instrumentFileOf()` 是**值**，而构建门禁止运行期 import 核心。

## 2 · 四条设计律

1. **描述符是纯数据。** 没有函数、没有类、没有 `Date`/`Map`。`JSON.parse(JSON.stringify(d))` 必须深等于 `d`。
2. **行为与描述分离。** 一个插件贡献 = `{ descriptor, behavior }`。wire 只发 `descriptor`，注册表存 `contribution`。
3. **一个概念只有一个定义。** 跨层不复制，靠组合（interface extends / 交叉类型 / 判别联合）。新增一个面时，不许改已有面的字段。
4. **派生优于存储。** 展示文案、能力标签、目录、默认值都从描述符派生；持久化只存 id、用户配置、探针结果。

推论：

| 现在 | 重设计后 |
|---|---|
| `descriptorOf()` / `venueInfoOf()` / `route` 手拼 | **删掉**；wire = `descriptor` |
| `ExecutorInfo` / `ProviderVenueInfo` / `ExchangeCapabilitySettings` | **删掉**；直接用描述符 / `CapabilityProbe` |
| `ExchangeConnectionSettings` 同时装用户配置、描述符快照、派生结果 | 拆成 `ConnectionConfig` ⊕ `ConnectionState` |
| 核心字典翻译插件能力 | 插件给 `LocalizedText`，核心只用 `resolveText` |
| `DEFAULT_CHART_DOCUMENT = BINANCE:BTCUSDT` | `defaultInstrumentOf(catalog)` |

## 3 · 原子层

依赖方向只有一条：`shared/ids.ts` ← `shared/market/**` ← `shared/plugin/**`。身份原子放在最底层，避免「契约层 import 插件层」的环。

```ts
// src/shared/ids.ts —— 只有身份，没有领域；契约层与插件层共用
declare const BRAND: unique symbol;
export type Brand<K extends string> = { readonly [BRAND]: K };
export type Id<K extends string> = string & Brand<K>;

export type VenueId = Id<'venue'>;            // 'binance' / 'binance-futures-usdm-perp' / 'tencent'
export type ProviderId = Id<'provider'>;      // 插件包 id
export type ProviderName = Id<'provider-name'>; // Vela provider 段，仅 [A-Za-z0-9_.]
export type ExchangeId = Id<'exchange'>;
export type ExecutorId = Id<'executor'>;
export type EngineId = Id<'engine'>;
export type CapabilityId = Id<'capability'>;
export type ConnectionId = Id<'connection'>;
export type AccountId = Id<'account'>;
export type CredentialKey = Id<'credential'>;
export type Ticker = Id<'ticker'>;
export type RunId = Id<'run'>;
export type StrategyId = Id<'strategy'>;
export type OrderId = Id<'order'>;
export type ClientOrderId = Id<'client-order'>;
export type FillId = Id<'fill'>;
export type TriggerId = Id<'trigger'>;
export type SignalId = Id<'signal'>;
export type ApprovalId = Id<'approval'>;
export type PortfolioId = Id<'portfolio'>;

export function idOf<K extends string>(kind: K, raw: string): Id<K> {
  const value = raw.trim();
  if (value === '') throw new TypeError(`${kind}: 空 id`);
  return value as Id<K>;
}
```

**全品牌化的边界**：插件面与领域契约里**不再出现裸 `string` id**。`TradingAccount.id`、`OrderIntent.runId`、`ApprovalRequest.strategyId` 等全部换成上面的别名；`InstrumentId` / `ListingId` / `EpochMs` 沿用 `shared/market` 已有的品牌。宿主服务的会话 id、路由参数等**宿主侧**标识不强行品牌化，只在进入插件契约的那一层转换。

**id 形状：任意非空字符串。**

`idOf(kind, raw)` 只 trim + 拒绝空串。交易所的 id 可能带冒号（`ccxt:okx:spot`）、
下划线（`binance_spot_<connection>`）或空格，**把形状写进 id 最后会变成「为了不改
id 而改核心」**。由此派生三条规则：

| 场景 | 规则 |
|---|---|
| 路由 `/data/:venue` | `encodeURIComponent(venue)`；路由参数解码后再 `idOf('venue', ...)` |
| 文件系统（湖目录、缓存） | `slug(id)`：小写 + 非 `[a-z0-9._-]` 折成 `-`；有损时追加 8 位哈希防碰撞 |
| Vela provider 段 | `ProviderName` 仍是外部格式，只认 `[A-Za-z0-9_.]`；由插件显式声明，不从 id 推导 |

```ts
export function idOf<K extends string>(kind: K, raw: string): Id<K>;
export function slug(raw: string, maxLength?: number): string;
//   slug('binance')            -> 'binance'
//   slug('binance:spot:ab12')  -> 'binance-spot-ab12-<hash8>'
//   slug('a:b') !== slug('a-b')
```

```ts
// src/shared/plugin/atom.ts —— 组合原语
export interface Identified<K extends string> { readonly id: Id<K>; }
export interface Owned { readonly providerId: ProviderId; }
export interface Labelled { readonly label: LocalizedText; }
export interface Described { readonly description?: LocalizedText; }
export interface Iconed { readonly icon?: IconRef; }
export interface Linked { readonly links?: readonly Link[]; }
export interface Presentable extends Labelled, Described, Iconed, Linked {}
export interface Ordered { readonly order?: number; }
export interface Featured { readonly features?: readonly FeatureId[]; }
export interface Extensible { readonly extensions?: Readonly<Record<`${string}/${string}`, unknown>>; }

export type BuiltinIconId =
  | 'bitcoin' | 'landmark' | 'candlestick' | 'wallet'
  | 'exchange' | 'chart' | 'lake' | 'engine';

export interface BuiltinIcon { readonly kind: 'builtin'; readonly id: BuiltinIconId }

/** 插件自带的 SVG。只允许几何子集，见下方 sanitizer 规则。 */
export interface SvgIcon {
  readonly kind: 'svg';
  /** 必填，形如 `0 0 24 24`。 */
  readonly viewBox: string;
  /** 只允许 path/circle/rect/line/polyline/polygon/g/defs/linearGradient/stop。 */
  readonly body: string;
}

export type IconRef = BuiltinIcon | SvgIcon;

export type FeatureId = 'egress-ip' | 'leverage' | 'hedge-mode' | 'stop-limit' | (string & {});

export type LinkRel = 'homepage' | 'docs' | 'api-key' | 'support' | 'status';
export interface Link {
  readonly rel: LinkRel;
  readonly url: string;
  /** 只对 `api-key` 有意义：实盘与测试网不是同一个站。 */
  readonly mode?: ConnectionMode;
  readonly label?: LocalizedText;
}
```

**图标规则**（按裁定 5）：

- 核心自带 `BuiltinIconId` 闭集，插件优先用它；未知/缺省走 `landmark`。
- 允许 `SvgIcon`，但只接受**几何子集**：`path / circle / rect / line / polyline / polygon / g / defs / linearGradient / stop`。
- 拒绝 `script`、`foreignObject`、`image`、`use`、`style`、任何 `on*` 属性、任何 `href`/`xlink:href`、外部 URL、`<animate>`；`body` 上限 8 KiB，`viewBox` 必须是四个有限数。
- 校验在 `defineSource()` / `defineExchange()` / `defineExecutor()` 注册时做一次，客户端渲染前再做一次（不信任 wire）。两处共用同一个 sanitizer。
- 渲染统一包一层 `<svg viewBox=... aria-hidden="true">`，不把插件字符串注入到非 SVG 容器。

`LocalizedText` 直接复用 [`shared/locale.ts`](../../../packages/dsh-invest/src/shared/locale.ts)，不新造。

## 4 · 领域原子（收敛到契约层）

契约层 `shared/market/` 已经是最接近「原子」的一层：`EpochMs`、`AsOf`、`DataResult`、`Bar`、`RangeSpec`、`CoverageCell`。本次做的是**加法与改名**，不另起炉灶。

### 4.1 标的身份：`InstrumentKey`

```ts
// shared/market/ids.ts
export interface InstrumentKey {
  readonly venue: VenueId;
  readonly ticker: Ticker;
}
export function instrumentKey(venue: VenueId, ticker: string): InstrumentKey;
export function formatInstrument(
  key: InstrumentKey,
  style: 'route' | 'chart' | 'vela',
  provider?: ProviderName,
): string;
//   route: 'binance-futures-usdm-perp:BTCUSDT'
//   chart: 'BINANCEFUTURES.HOST:BTCUSDT'
//   vela:  'BINANCEFUTURES:BTCUSDT'
export function parseInstrument(
  text: string,
  providers?: { readonly byName: (name: ProviderName) => VenueId | undefined },
): InstrumentKey | undefined;
//   只接受带 venue/provider 的写法。'BTC/USDT' 不再合法 —— 端点必须由标的自己携带。
```

**`VenueId` 与 `ProviderName` 是两个东西**（裁定 3 的直接结果）：

| | 例子 | 约束 | 用在哪 |
|---|---|---|---|
| `VenueId` | `binance-futures-usdm-perp` | URL/文件名安全，可带连字符 | 配置、湖目录、`InstrumentKey`、路由 `/data/:venue` |
| `ProviderName` | `binancefutures` | Vela 的 provider 段，只认 `[A-Za-z0-9_.]` | 图表标的 `BINANCEFUTURES.HOST`、`createVelaProviders` 的 key |

所以 `SourceEndpoint.provider` 是 `ProviderName`，而 `SourceDescriptor.id` 是 `VenueId`。图表写法由 provider 段生成，宿主路由与湖路径用 venue id。两者通过目录表 join，不在字符串里互相推导。

旧写法保留为 **alias**：`SourceDescriptor.aliases?: readonly string[]`（例如 `['binancefutures', 'binance-usdm', 'BINANCEFUTURES']`），迁移期由目录解析；解析失败才报 `bad-request`。alias 只用于读旧数据，新写入一律用规范 id。

**刻意不再提供**「`BTC/USDT` → 某个 venue」的推断。现在的 `sameInstrument()` 把 `BTC/USDT` 与 `BINANCE:BTCUSDT` 当同一标的（[`runtime.ts:554`](../../../packages/dsh-invest/src/host/trading/runtime.ts)、[`triggers.ts:33`](../../../packages/dsh-invest/src/host/trading/triggers.ts)），同一个 ticker 在现货与永续上会静默串台。

`InstrumentId`（不透明实体 id）保留给 `Instrument` / `Listing` 的实体层；插件面一律用 `InstrumentKey`。两者之间只有一个方向的桥：`instrumentIdOf(key)`，插件永远不需要解析 id。

每个 venue 可以自带 ticker 编解码，放在端点描述符上：

```ts
export interface TickerCodec {
  readonly parse: (text: string) => Ticker | undefined;
  readonly format: (ticker: Ticker) => string;
}
```

### 4.2 频率：一个 `Resolution`

在契约层 [`time.ts`](../../../packages/dsh-invest/src/shared/market/time.ts) 的 `RESOLUTIONS` 上做两件事：

1. 补 `1h / 2h / 4h / 6h / 8h / 12h`；
2. 把 `60m` 归一化成 `1h`（解析器接受 `60m`，输出 `1h`）。

删除湖的 `Timeframe` 与 `TF_MS`。`resolutionMs()` 扩展后成为唯一换算。Vela 的分钟写法**只在客户端边界**存在：

```ts
export type VelaInterval = string;
export function toVelaInterval(resolution: Resolution): VelaInterval | undefined;
export function fromVelaInterval(interval: string): Resolution | undefined;
```

`SourceEndpoint.resolutions: readonly Resolution[]`；图表 provider 的周期表也是 `Resolution[]`。

**迁移（裁定 2：要）**：

```ts
/** 读旧值时接受 60m 与 Vela 写法，写回一律是规范 Resolution。 */
export function normalizeResolution(input: string): Resolution | undefined;
//   '60m' | '60' | '1h' → '1h'
//   '240' | '4h' → '4h'；'D' | '1d' → '1d'；'W' → '1w'；'M' → '1M'
```

- 图表文档的 `timeframe` 从 Vela 写法读入、按 `Resolution` 写回；旧文档不迁移也能打开，第一次保存后才变成规范值。
- 湖目录本来就只用 `1h`，不需要重命名。
- 设置里没有 timeframe 字段，无需迁移。
- 构建期加一条往返测试：每个 `RESOLUTIONS` 项都满足 `normalizeResolution(toVelaInterval(r)) === r`。

### 4.3 K 线：一个 `Bar`

删除 `FeedBar`。契约层 `Bar` 加一个字段别名规则：

| 旧 | 新 |
|---|---|
| `FeedBar.time` | `Bar.eventTime` |
| `FeedBar.quoteVolume` | `Bar.amount` |
| 湖 `Bar` | 已经就是契约层 `Bar` |

`FeedBar` 的接收方（图表、自选、缓存、湖）统一用 `Bar`。`FeedBar` 不再导出。

### 4.4 失败：一个 `Result` / `Failure`

```ts
// shared/market/result.ts
export type FailureKind =
  | 'bad-request' | 'no-provider' | 'not-covered'
  | 'rate-limited' | 'upstream' | 'malformed'
  | 'unavailable' | 'not-implemented'
  | 'rejected' | 'unknown';

export interface Failure {
  readonly kind: FailureKind;
  /** 机器码。插件自己的码必须带命名空间，例如 `binance/order-too-small`。 */
  readonly code: string;
  readonly message: string;
  /** 由 kind 推导，不允许调用方自己填。 */
  readonly retryable: boolean;
  readonly providerId?: ProviderId;
  readonly retryAfterMs?: number;
  readonly detail?: unknown;
}

export type Result<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: Failure };

export function failure(kind: FailureKind, message: string, detail?: Partial<Failure>): Failure;
```

`DataError` 变成 `Failure` 的别名（`kind` 替代旧的 `code`）。`FeedError`、`VenueErrorKind`、`ExchangeError`、执行器抛的 `'binance-...'` 全部收敛到它。

规则（裁定 4：**全部改成 `Result`**）：**插件面的每一个操作都返回 `Result`** —— `request` / `parse` / `fetch` / `list` / `decode` / `url` / `subscribe` / `probe` / `cards` / `source` / `place` / `cancel` / `openOrders` / `snapshot` / `funding` / `reconcile` / `listInstruments` / `estimate` / `run`。**纯投影**（`providerOf` / `venueViews` / `formatInstrument` / `engineCovers`）是输入已校验的纯函数，仍返回普通值；它们没有可恢复的失败面，包一层 `Result` 只会让调用点多一层无意义的判断。

抛异常只剩两种含义：**编程错误**（不变量被破坏）与 **bug**。所有预期失败（缺凭据、上游 4xx/5xx、限速、未覆盖、结果未知）都走 `Result`。

### 4.5 凭据：一个 `CredentialField`

```ts
export interface CredentialField {
  readonly key: CredentialKey;
  readonly label: LocalizedText;
  readonly secret?: boolean;
  readonly required?: boolean;
  readonly placeholder?: LocalizedText;
}
export type Credentials = Readonly<Record<string, string>>;
```

删除 `ExchangeCredentialField`。`CredentialField.label` 从 `string` 变成 `LocalizedText` —— 现在 ccxt 的 `'API Key'` / `'Passphrase'` 在中文界面里是英文，Binance 的能力标签反过来是英文，都是因为这里只有一个 `string`。

### 4.6 模式与状态

```ts
export type ConnectionMode = 'live' | 'testnet';
export type ExecutionMode = 'paper' | ConnectionMode;
export type AccountState = 'connected' | 'read-only' | 'unauthorized' | 'unreachable';
export type ProbeState = AccountState;
export type MarketType = 'spot' | 'perp' | 'future' | 'option' | 'stock' | 'fx';
export type Settlement = 'usdm' | 'coinm' | 'linear' | 'inverse';
export type AssetClass = /* shared/market/ids.ts 的封闭集合 */;
```

`ExecutionMode` 由 `ConnectionMode` 组合，不再两处各写一遍。`ProbeState` 就是 `AccountState`，不再复制一个少一个值的联合。

### 4.7 能力：静态与动态分开

```ts
export type CapabilityKind = 'data' | 'account' | 'execution';

export interface CapabilityRef extends Identified<'capability'> {
  readonly label: LocalizedText;
  readonly kind: CapabilityKind;
  readonly marketType: MarketType;
}

export interface CapabilityProbe extends Identified<'capability'> {
  readonly available: boolean;
  readonly state?: ProbeState;
  readonly message?: string;
}
```

交易所描述符只带 `CapabilityRef[]`；探针只返回 `CapabilityProbe[]`；连接持久化只存 `CapabilityProbe[]`。界面按 id join。不会再出现「一个类型既是目录又是探针结果」的 `ExchangeCapabilitySettings`。

### 4.8 出站端口

```ts
export interface HttpRequest {
  readonly url: string;
  readonly init?: { readonly method?: string; readonly headers?: Readonly<Record<string, string>>; readonly body?: string };
}
export interface DataPorts {
  readonly fetchJson: FetchJson;   // 核心的唯一出站面
  readonly signal?: AbortSignal;
}
```

`FetchJson` 沿用 [`host/feed/index.ts:110`](../../../packages/dsh-invest/src/host/feed/index.ts)。插件不许自己造第二个出站。

代理设置沿用现有 `ProxySettings`（[`shared/settings.ts:82`](../../../packages/dsh-invest/src/shared/settings.ts)），下文写作 `ProxyConfig`：`export type ProxyConfig = ProxySettings`。

## 5 · 组合面

六个面全部是**同一个泛型**：

```ts
interface Facet<D, B> {
  readonly descriptor: D;   // 纯数据，过 wire
  readonly behavior: B;     // 函数，只在 host
}
```

```ts
type Source     = Facet<SourceDescriptor, SourceBehavior>;
type Exchange   = Facet<ExchangeDescriptor, ExchangeBehavior>;
type Executor   = Facet<ExecutorDescriptor, ExecutorBehavior>;
type LakeDriver = Facet<LakeDescriptor, LakeBehavior>;
type Engine     = Facet<EngineDescriptor, EngineBehavior>;
type Chart      = Facet<ChartDescriptor, ChartBehavior>;
```

不再有 `*Contribution` / `*Registration` / `*Info`：它们是同一件事的不同阶段，
各造一个接口只会让“注册一个源”需要同时理解三四个名词。

### 5.1 Source（`investSources`）

```ts
// shared/plugin/source.ts
export interface SourceEndpoint {
  /** Vela 的 provider 段（不能带连字符）；缺省等于 id。 */
  readonly provider: ProviderName;
  readonly assetClass: AssetClass;
  readonly marketType: MarketType;
  readonly resolutions: readonly Resolution[];
  readonly maxLimit: number;
  readonly settlement?: Settlement;
  readonly defaultInstrument?: InstrumentKey;
}

export interface SourceDescriptor
  extends Identified<'venue'>, Owned, Presentable, Ordered {
  readonly providerKind: ProviderKind;       // public-endpoint / broker / …
  readonly endpoint: SourceEndpoint;
  readonly fields: readonly DataField[];
  readonly freshness: Freshness;
  readonly credentials: 'none' | 'user-provided';
  readonly limits?: ProviderLimits;
  readonly instruments?: readonly InstrumentKey[];
  readonly dynamicScreen?: boolean;
  /** 旧 venue id / 旧 provider 段；只用于读迁移期数据。 */
  readonly aliases?: readonly string[];
}

/** 覆盖层的对偶：从端点派生，不再手写一份。 */
export function providerOf(source: SourceDescriptor): ProviderDescriptor;

export type SourceDataPlane =
  | {
      readonly kind: 'rest';
      readonly request: (query: DataQuery) => Result<HttpRequest>;
      readonly parse: (payload: unknown) => Result<readonly Bar[]>;
    }
  | {
      readonly kind: 'sdk';
      readonly fetch: (query: DataQuery, ports: DataPorts) => Promise<Result<readonly Bar[]>>;
    };

export type SymbolPlane =
  | {
      readonly kind: 'rest';
      readonly request: () => Result<HttpRequest>;
      readonly parse: (payload: unknown) => Result<readonly SymbolInfo[]>;
    }
  | {
      readonly kind: 'sdk';
      readonly list: (ports: DataPorts) => Promise<Result<readonly SymbolInfo[]>>;
    };

export interface StreamPlane {
  readonly kind: 'websocket';
  /** 这个周期/标的不支持推送时返回 `ok(undefined)`，调用方回退轮询。 */
  readonly url: (query: DataQuery) => Result<string | undefined>;
  readonly decode: (payload: unknown) => Result<readonly BarEvent[]>;
  readonly subscribe?: (query: DataQuery) => Result<unknown>;
}

/** 一条源“能做什么”。 */
export interface SourceBehavior {
  readonly data: SourceDataPlane;
  readonly ticker?: TickerCodec;
  readonly symbols?: SymbolPlane;
  readonly stream?: StreamPlane;
}

/** 插件注册的一条静态源。 */
export type Source = Facet<SourceDescriptor, SourceBehavior>;

/** 用户对静态源的覆盖（设置里只存改过的字段）。 */
export interface SourceOverride {
  readonly kind: 'override';
  readonly id: VenueId;
  readonly enabled?: boolean;
  readonly proxy?: ProxyConfig;
  readonly baseUrl?: string;
}

/** 一条连接派生源 —— 它是**配置**，不是插件贡献。 */
export interface SourceBinding {
  readonly kind: 'binding';
  readonly id: VenueId;
  readonly base: VenueId;
  readonly connectionId: ConnectionId;
  readonly marketType: MarketType;
  readonly baseUrl: string;
  readonly provider: ProviderName;
  readonly enabled?: boolean;
  readonly proxy?: ProxyConfig;
}

/** 设置里的源配置：静态源覆盖，或连接派生源。 */
export type SourceConfig = SourceOverride | SourceBinding;
```

**四个名字，四件事**：

| 名字 | 角色 | 位置 |
|---|---|---|
| `SourceDescriptor` | 它是什么 | wire / 目录 |
| `SourceBehavior` | 它能做什么 | host |
| `Source` | 注册单位 = `Facet<descriptor, behavior>` | `investSources` |
| `SourceConfig` | 用户覆盖或连接派生源 | `InvestSettings.sources` |

**派生源不是“源”**：它不需要 plugin descriptor、不进 `investSources`、不参与
`FacetRegistry`。它只是设置里的一条 `SourceBinding`，用 `base` 指回静态源；
`venueViews` 在视图层 join，湖/图表/默认标的都从 base 取。

```ts
export interface DataQuery {
  readonly instrument: InstrumentKey;
  readonly resolution: Resolution;
  readonly range: RangeSpec;
  readonly limit: number;
}

export interface SymbolInfo {
  readonly ticker: Ticker;
  readonly name?: string;
  readonly assetClass?: AssetClass;
  readonly marketType?: MarketType;
  readonly tickSize?: number;
}

export interface BarEvent { readonly bar: Bar; readonly closed: boolean; }
```

**消灭的东西**：feed 的 `Venue`（全部 14 个字段）、`VenueStream`、`VenueSymbol`、`FeedBar`、`ProviderVenueInfo`、`PluginSourceInfo`。

`coverageOf(source)` 把一条源投影成一格 `CoverageCell`，于是 `planProvider()` / `cellCovers()` 第一次真正接在同一个源目录上（[17 §6 缺口 1](../../architecture/17-data-source-plugins.md)）。不再有 `ProviderDescriptor` 这个“第二个源描述符”。

**一条规则**：**一个 `SourceDescriptor` = 一个端点 = 一格覆盖**。一个插件要覆盖两个市场，就注册两条 source（这正是 Binance 今天的 `binance` / `binance-futures-usdm-perp` / `binance-testnet`，provider 段分别是 `binance` / `binancefutures` / `binance`）；不要在一个描述符里塞多个 `CoverageCell`。这样 `coverageOf()` 是单射，覆盖层与取数层永远对得上。

### 5.2 Exchange（`investExchanges`）

```ts
// shared/plugin/exchange.ts
export interface ExchangeDescriptor
  extends Identified<'exchange'>, Owned, Presentable, Featured {
  readonly modes: readonly ConnectionMode[];
  readonly executors: readonly ExecutorId[];
  readonly credentials: readonly CredentialField[];
  readonly capabilities: readonly CapabilityRef[];
}

export interface ProbeInput {
  readonly mode: ConnectionMode;
  readonly credentials: Credentials;
  readonly ports: DataPorts;
  readonly proxy: ProxyConfig;
  readonly now: () => EpochMs;
}

export interface ProbeReport {
  readonly capabilities: readonly CapabilityProbe[];
  /** 只交给同一个适配器的 `cards()`，不落盘。 */
  readonly meta?: unknown;
}

export interface AccountCard {
  readonly marketType: MarketType;
  /** 可选覆盖文案；缺省由核心用「连接名 · 市场名」拼。 */
  readonly label?: LocalizedText;
  readonly executorId: ExecutorId;
  readonly state?: AccountState;
}

export interface SourceCard {
  readonly marketType: MarketType;
  readonly label?: LocalizedText;
  readonly baseUrl: string;
}

export interface CardsInput {
  readonly connectionId: ConnectionId;
  readonly label: string;
  readonly mode: ConnectionMode;
  readonly probes: readonly CapabilityProbe[];
  readonly meta?: unknown;
}

export interface SourceInstance {
  readonly id: VenueId;
  /** 它属于哪个静态源；适配器据此选协议。 */
  readonly base: VenueId;
  readonly connectionId: ConnectionId;
  readonly marketType: MarketType;
  readonly baseUrl: string;
}

export interface ExchangeBehavior {
  readonly probe: (input: ProbeInput) => Promise<Result<ProbeReport>>;
  readonly cards: (input: CardsInput) => Result<{ readonly accounts: readonly AccountCard[]; readonly sources: readonly SourceCard[] }>;
  /** 只返回**行为**；展示面来自 `base` 指向的静态源与连接名。 */
  readonly source: (instance: SourceInstance) => Result<SourceBehavior | undefined>;
}

/** 插件注册的一个交易所面。 */
export type Exchange = Facet<ExchangeDescriptor, ExchangeBehavior>;
```

`ExchangeDescriptor` 直接就是 `/trading/exchanges` 的 wire 形状。`descriptorOf()` 删除。

### 5.3 Executor（`investExecutors`）

```ts
// shared/plugin/executor.ts
export interface ExecutorDescriptor
  extends Identified<'executor'>, Owned, Presentable, Featured {
  readonly modes: readonly ExecutionMode[];
  readonly marketType: MarketType;
  readonly orderTypes: readonly OrderType[];
  readonly credentials: readonly CredentialField[];
  readonly venue?: VenueId;
}

/** 结果未知是一等状态，不是异常。 */
export type TradeReceipt =
  | { readonly status: 'filled'; readonly fills: readonly OrderFill[] }
  | { readonly status: 'resting'; readonly order: RestingOrder }
  | { readonly status: 'unknown'; readonly clientOrderId: ClientOrderId };

export interface AccountSnapshot {
  readonly cash: number;
  readonly equity?: number;
  readonly positions: readonly HoldingView[];
}

export interface ReconcileReport {
  readonly ok: boolean;
  readonly message?: string;
}

export interface ExecutorBehavior {
  readonly place: (intent: OrderIntent, account: TradingAccount, credentials?: Credentials) => Promise<Result<TradeReceipt>>;
  readonly cancel?: (clientOrderId: ClientOrderId, account: TradingAccount, credentials?: Credentials) => Promise<Result<boolean>>;
  readonly openOrders?: (account: TradingAccount, credentials?: Credentials) => Promise<Result<readonly OpenOrderView[]>>;
  readonly snapshot?: (account: TradingAccount, credentials?: Credentials) => Promise<Result<AccountSnapshot>>;
  readonly funding?: (account: TradingAccount, instrument: InstrumentKey, credentials?: Credentials) => Promise<Result<FundingView>>;
  readonly reconcile?: (account: TradingAccount, credentials?: Credentials) => Promise<Result<ReconcileReport>>;
  readonly probe?: (account: TradingAccount, credentials?: Credentials) => Promise<Result<ProbeState>>;
}

/** 插件注册的一个执行器面。 */
export type Executor = Facet<ExecutorDescriptor, ExecutorBehavior>;
```

`place()` 不再返回 `unknown`，`openOrders()` 不再返回 `readonly unknown[]`。`status: 'unknown'` 把 11 §2.1 的「结果未知」变成类型里的一支，而不是调用方去猜。

同一批品牌化会改到 `OrderIntent` 与账本：

| 现在 | 新 |
|---|---|
| `OrderIntent.instrumentId: string` | `OrderIntent.instrument: InstrumentKey` |
| `OrderIntent.runId / accountId / clientOrderId: string` | `RunId / AccountId / ClientOrderId` |
| `TradingAccount.id / executorId / connectionId` | `AccountId / ExecutorId / ConnectionId` |
| `TradingRun.id / strategyId / sessionId` | `RunId / StrategyId`；会话 id 仍由宿主拥有，不品牌化 |
| `OrderFill.fillId` / `RestingOrder.orderId` | `FillId` / `OrderId` |

### 5.4 Lake（`investLakeVenues`）

```ts
// shared/plugin/lake.ts
export type Window =
  | { readonly kind: 'relative'; readonly amount: number; readonly unit: 'd' | 'w' | 'y' }
  | { readonly kind: 'from'; readonly from: EpochMs };

export interface ScopeEntry {
  readonly venue: VenueId;
  readonly instruments: readonly InstrumentKey[] | '*';
  readonly kinds: readonly DataKind[];
  readonly resolutions: readonly Resolution[];
  readonly since: Window;
  readonly order?: 'amount' | 'volume' | 'none';
}

export interface LakeLimits extends ProviderLimits {
  readonly weightPerMinute: number;
}

export interface LakeDescriptor
  extends Identified<'venue'>, Owned, Presentable, Ordered {
  readonly assetClass: AssetClass;
  readonly marketType: MarketType;
  readonly settlement?: Settlement;
  readonly kinds: readonly DataKind[];
  readonly limits: LakeLimits;
  readonly defaultScope?: ScopeEntry;
}

export interface SeriesRequest {
  readonly instrument: InstrumentKey;
  readonly resolution: Resolution;
  readonly kind: DataKind;
  readonly range: RangeSpec;
  readonly limit: number;
}

export interface SeriesPage {
  readonly bars: readonly Bar[];
  readonly nextFrom?: EpochMs;
}

export interface LakeBehavior {
  readonly listInstruments: () => Promise<Result<readonly InstrumentRecord[]>>;
  readonly fetch: (request: SeriesRequest) => Promise<Result<SeriesPage>>;
}

/** 插件注册的一个湖驱动面。 */
export type LakeDriver = Facet<LakeDescriptor, LakeBehavior>;
```

```ts
export type InstrumentStatus = 'trading' | 'halted' | 'delisted' | 'unknown';

export interface ContractSpec {
  readonly tickSize?: number;
  readonly stepSize?: number;
  readonly minQty?: number;
  readonly minNotional?: number;
  readonly pricePrecision?: number;
  readonly quantityPrecision?: number;
}

export interface ListingWindow {
  readonly validFrom: EpochMs;
  readonly validTo?: EpochMs;
}

export interface InstrumentRecord {
  readonly key: InstrumentKey;          // 身份只有这一处
  readonly status: InstrumentStatus;
  readonly contract?: ContractSpec;
  readonly listings: readonly ListingWindow[];
  readonly adjustments?: readonly Readonly<Record<string, unknown>>[];
}
```

`InstrumentRecord` 删掉 `instrumentId: string` + `venue` + `marketType` + `symbol` 四份身份。`marketType` 从 `InstrumentKey` 的 venue 目录派生，不再进序列键。

### 5.5 Chart（`ctx.invest.charts`）

```ts
// shared/plugin/chart.ts（纯数据部分）
export interface ChartDescriptor extends Identified<'venue'>, Presentable {
  readonly resolutions: readonly Resolution[];
}
```

```ts
// client/chart/contract.ts（客户端部分，允许 Vela 类型）
export interface ChartBehavior {
  readonly create?: () => DataProvider;
}

/** 插件注册的一个图表 provider 面。 */
export type Chart = Facet<ChartDescriptor, ChartBehavior>;
```

`ctx.invest.charts.register(contribution)`。核心不再有 `HOST_VENUES` / `hostProviders` 三件套；`.host` 适配器按 `VenueId` 懒建，表从目录来。

### 5.6 Engine（`investBacktestEngines`）

```ts
// shared/plugin/engine.ts
export type CostKind = 'fees' | 'slippage' | 'funding';

export interface EngineDescriptor
  extends Identified<'engine'>, Owned, Presentable, Ordered {
  readonly assetClasses: readonly AssetClass[];
  readonly marketTypes: readonly MarketType[];
  /** 缺省 = 所有 venue。 */
  readonly venues?: readonly VenueId[];
  readonly costs: readonly CostKind[];
}

export interface BacktestRequest {
  readonly instrument: InstrumentKey;
  readonly resolution: Resolution;
  readonly bars: readonly Bar[];
  readonly initialCash: number;
}

export interface CostInput {
  readonly instrument: InstrumentKey;
  readonly resolution: Resolution;
  readonly notional: number;
}

export interface CostEstimate {
  readonly feeBps: number;
  readonly slippageBps: number;
  readonly fundingBps: number;
  readonly asOf: EpochMs;
}

export interface BacktestTrade {
  readonly side: 'buy' | 'sell';
  readonly eventTime: EpochMs;
  readonly price: number;
  readonly qty: number;
  readonly fee: number;
}

export interface RunResult {
  readonly engineId: EngineId;
  readonly initialCash: number;
  readonly finalEquity: number;
  readonly pnl: number;
  readonly pnlPct: number;
  readonly maxDrawdownPct: number;
  readonly trades: readonly BacktestTrade[];
  readonly cost: CostEstimate;
}

export interface EngineBehavior {
  readonly estimate: (input: CostInput) => Promise<Result<CostEstimate>>;
  readonly run: (input: BacktestRequest) => Promise<Result<RunResult>>;
}

/** 插件注册的一个回测引擎面。 */
export type Engine = Facet<EngineDescriptor, EngineBehavior>;

export function engineCovers(
  engine: EngineDescriptor,
  need: { readonly venue: VenueId; readonly assetClass: AssetClass; readonly marketType: MarketType },
): boolean;
```

不再用 `sources: ['BINANCE', 'BINANCE_TESTNET']`。引擎声明的是**它能算什么市场**，不是一串大写源名。上一轮发现的 `BINANCEFUTURES` vs `BINANCE_TESTNET` 匹配 bug 在类型上不可能再出现。

### 5.7 一张清单的贡献

```ts
// shared/plugin/contribution.ts
export interface PluginContribution {
  readonly sources?: readonly Source[];
  readonly exchanges?: readonly Exchange[];
  readonly executors?: readonly Executor[];
  readonly lake?: readonly LakeDriver[];
  readonly engines?: readonly Engine[];
}
```

插件入口从「四次 `ctx.inject` + 四份 register 助手」变成：

```ts
export function apply(ctx: CtxLike): void {
  contribute(ctx, binanceContribution);
}
```

`contribute()` 是 SDK 函数：逐面动态注入、逐条注册、`effect` 包住、失败隔离。三份 `shared/register.ts` 合并成一份（见 §9）。

## 6 · 目录：一个 join，一条 wire

### 6.1 目录条目

```ts
// shared/plugin/catalog.ts
export type OriginKind = 'builtin' | 'plugin' | 'user';

export interface CatalogEntry<D extends { readonly id: string }> {
  readonly descriptor: D;
  readonly origin: OriginKind;
  readonly enabled: boolean;
}

export interface PluginCatalog {
  readonly revision: number;
  readonly sources: readonly CatalogEntry<SourceDescriptor>[];
  readonly lake: readonly CatalogEntry<LakeDescriptor>[];
  readonly exchanges: readonly CatalogEntry<ExchangeDescriptor>[];
  readonly executors: readonly CatalogEntry<ExecutorDescriptor>[];
  readonly engines: readonly CatalogEntry<EngineDescriptor>[];
}

export interface CatalogSnapshot {
  readonly catalog: PluginCatalog;
  readonly settings: InvestSettings;
}
```

**静态源的 join key 是 `VenueId`**：行情源、湖驱动、图表 provider 三件事天然落在同一行。**派生源不在目录里**，它在 `InvestSettings.sources` 里用 `base` 指回静态源，视图层 join。

### 6.2 唯一的客户端视图

```ts
export interface VenueView {
  /** 生效的 id：静态源是 descriptor.id，派生源是 binding.id。 */
  readonly id: VenueId;
  readonly label: string;
  readonly description?: string;
  readonly origin: OriginKind;
  readonly enabled: boolean;
  /** 静态源；派生源时是它的 base。 */
  readonly descriptor?: SourceDescriptor;
  /** 用户的覆盖或连接派生源。 */
  readonly config?: SourceConfig;
  readonly lake?: LakeDescriptor;
  readonly chart?: ChartDescriptor;
}

export function venueViews(snapshot: CatalogSnapshot, locale: LocaleId): readonly VenueView[];
export function labelOf(views: readonly VenueView[], id: VenueId): string;
export function defaultInstrumentOf(views: readonly VenueView[]): InstrumentKey | undefined;
```

策略向导的数据源、图表 provider 列表、`sourceLabel()`、自选筛选、回测引擎选择全部读这一个函数。上一轮「向导数据源为空」「`tencent` 显示成 `TENCENT`」两个问题在结构上消失。

### 6.3 一条 HTTP 接口

```
GET /dsh-invest/catalog -> { catalog, settings }
```

`revision` 在 `catalog` 里。`/sources`、`/trading/exchanges`、`/trading/executors`、`/backtest/engines` 保留一个迁移周期，返回值改成 `catalog.<facet>` 的切片。客户端只持有一份目录快照。

### 6.4 注册表原语

```ts
export interface FacetRegistry<F extends Facet<{ readonly id: string }, unknown>> {
  register(facet: F): Disposer;
  get(id: F['descriptor']['id']): F | undefined;
  list(): readonly F[];
  descriptors(): readonly F['descriptor'][];
  subscribe(listener: () => void): Disposer;
  revision(): number;
}
```

实现直接复用 [`shared/registry.ts`](../../../packages/dsh-invest/src/shared/registry.ts) 的三条纪律（同 id 拒绝 / disposer 身份检查 / 通知隔离），加一个 `validate` 与 `revision`。六个面都只是 `FacetRegistry<Source | Exchange | Executor | LakeDriver | Engine>` 的别名。

## 7 · 设置：只存引用与用户配置

### 7.1 连接

```ts
export interface ConnectionConfig extends Identified<'connection'> {
  readonly exchangeId: ExchangeId;
  readonly mode: ConnectionMode;
  readonly label: string;          // 用户起的名字，不是交易所名
  readonly proxy: ProxyConfig;
}

export interface ConnectionState extends Identified<'connection'> {
  readonly probes: readonly CapabilityProbe[];
  readonly accounts: readonly AccountId[];
  /** 指向 `InvestSettings.sources` 里的连接派生源 id。 */
  readonly sourceIds: readonly VenueId[];
  readonly credentialHint?: string;
  readonly createdAt: EpochMs;
  readonly updatedAt: EpochMs;
}

export type ExchangeConnection = ConnectionConfig & Omit<ConnectionState, 'id'>;
```

`exchangeLabel`、能力 `label`、数据源 `label` 都不再持久化。插件缺席时界面显示 id + 「适配器不可用」，而不是显示一份可能过期的旧名字。

### 7.2 源

```ts
export interface CustomSourceConfig extends Identified<'venue'> {
  readonly label: string;          // 用户输入，属于用户数据
  readonly urlTemplate: string;
  readonly enabled: boolean;
  readonly proxy: ProxyConfig;
}

export interface InvestSettings {
  readonly schemaVersion: 2;
  readonly general: GeneralSettings;
  readonly replay: ReplaySettings;
  readonly proxy: ProxyConfig;
  readonly customSources: readonly CustomSourceConfig[];
  /** 静态源覆盖 + 连接派生源，按 id 索引。 */
  readonly sources: Readonly<Record<string, SourceConfig>>;
  readonly connections: readonly ExchangeConnection[];
}
```

`builtins` / `custom` / `exchangeSources` 三个数组合并成「目录 + `SourceConfig` + 自定义 URL 源」三件事。静态源清单不再复制进设置文件；用户改过的启用/代理/baseUrl 与连接派生源都落在同一个 `sources` 表里。这是 §2 第 4 条的直接落地。

## 8 · 剩余三件横切

### 8.1 错误码

- 核心只认通用 `FailureKind`。
- 插件错误码必须命名空间化：`binance/order-too-small`、`ccxt/rate-limit`。
- 核心的 `ERROR_KEYS` / `ERROR_TEXT` 不再收 vendor 前缀码；未知码直接显示插件给的 `message`。
- `binance-credentials-missing` → `kind: 'unavailable'` + `code: 'credentials-missing'`；`binance-order-not-filled` → `kind: 'rejected'` + `code: 'order-not-filled'`。

现有数据码的映射（`kind` 是分类，`code` 保留旧值，便于日志与既有测试对照）：

| 旧 `DataError.code` | 新 `kind` | 新 `code` |
|---|---|---|
| `bad-request` | `bad-request` | `bad-request` |
| `no-provider` | `no-provider` | `no-provider` |
| `not-covered` | `not-covered` | `not-covered` |
| `rate-limited` | `rate-limited` | `rate-limited` |
| `upstream-error` | `upstream` | `upstream-error` |
| `malformed-source` | `malformed` | `malformed-source` |
| `storage-unavailable` | `unavailable` | `storage-unavailable` |
| `not-implemented` | `not-implemented` | `not-implemented` |

`retryable` 由 `kind` 推导：`rate-limited` / `upstream` / `unavailable` 为真，其余为假。`not-covered` 与 `no-provider` **刻意不自动重试**（理由见 [`result.ts` 文件头](../../../packages/dsh-invest/src/shared/market/result.ts)）。

### 8.2 本地化

- 所有描述符文本 `LocalizedText`。
- 客户端 `venueViews(snapshot, locale)` 一次性解析成 `string`。
- 持久化不含 `LocalizedText`（唯一例外：用户自己输入的 `label`）。
- ccxt 的 100+ 交易所用 `text('OKX')` 这类同值双语助手，不强迫翻译专有名词。

### 8.3 扩展位

- 插件私有数据进 `extensions: Record<'<plugin>/<field>', unknown>`。
- 核心不解释；插件用自己的 schema 读。
- `TradingAccount.extensions` 代替继续往核心账户类型上加交易所字段。

## 9 · 插件 SDK：一份运行期契约

现在 `shared/register.ts` 三份、`lake-types.ts` 两份，是「第二个插件落地后再抽」那条约定的触发点。建议：

**核心加一个 `exports["./plugin"]` 子路径**，只导出纯值助手：

```ts
// dsh-invest/plugin
export { contribute } from './shared/plugin/contribute.ts';
export { defineSource, defineExchange, defineExecutor, defineLake, defineEngine } from './shared/plugin/guard.ts';
export { bar, epochMs, resolutionMs, instrumentKey, formatInstrument, parseInstrument } from './shared/market/index.ts';
export { instrumentRecord, listingWindow } from './shared/plugin/lake.ts';
```

约束：

- 只允许 `import ... from 'dsh-invest/plugin'` 这一条运行期依赖；构建门把 `dsh-invest` 根入口继续判红。
- 这个子路径必须是**无状态纯函数**：不建注册表、不持有单例。于是即使装出第二份核心，也只是两份纯函数，不会有两份状态。
- 插件产物仍然把核心根入口当类型依赖擦除。

替代方案（不推荐）：独立 `packages/dsh-invest-plugin-kit`。它会让「子插件之间不横向依赖」那条铁律出现一个需要解释的例外，而收益与子路径相同。

## 10 · 迁移映射

| 现在 | 新 | 处置 |
|---|---|---|
| `host/feed/venues.ts#Venue` | `SourceDescriptor` + `SourceBehavior` | 接口删除 |
| `PluginSourceInfo` / `ProviderVenueInfo` | `SourceDescriptor` | 合并，wire 直接用描述符 |
| `SourceRegistration` | `Source = Facet<SourceDescriptor, SourceBehavior>` | 注册单位只剩一个 |
| `VenueStream` | `StreamPlane` | 改名 + 组合 |
| `VenueSymbol` | `SymbolInfo` | 改名，字段用 `AssetClass` / `MarketType` |
| `FeedBar` | `Bar` | 删除 |
| `FeedQuery` / `VenueQuery` | `DataQuery` | 用 `InstrumentKey` + `Resolution` + `RangeSpec` |
| `ExchangeAdapter` | `Exchange` | 描述符/行为分离 |
| `ExchangeDescriptor` | 同名 | 纯数据，无函数 |
| `ExchangeCapabilityDescriptor` + `ExchangeCapabilitySettings` | `CapabilityRef` + `CapabilityProbe` | 静态/动态分离 |
| `ExchangeCredentialField` + `CredentialField` | `CredentialField` | 合并 |
| `TradingExecutor` | `Executor` | 描述符/行为分离 |
| `ExecutorInfo` | `ExecutorDescriptor` | 投影删除 |
| `FeedError` / `VenueErrorKind` / `ExchangeError` / 执行器字符串码 | `Failure` / `Result` | 统一 |
| `DataError` | `Failure`（别名保留一版） | `kind` 替代 `code`，`retryable` 由 kind 推导 |
| `OrderIntent.instrumentId` / 自选 `instrumentId` / `Strategy.sourceIds` | `InstrumentKey` / `venue: VenueId` | 删掉无 venue 的 `BTC/USDT` 比较 |
| `TradingAccount.id/executorId/connectionId` | `AccountId` / `ExecutorId` / `ConnectionId` | 品牌化 + `extensions` |
| `host/lake/venues/types.ts#BarSource` | `LakeDriver` | 描述符/行为分离 |
| lake `BarRequest` / `BarPage` | `SeriesRequest` / `SeriesPage` | 用统一原子 |
| lake `Timeframe` / `TF_MS` | `Resolution` / `resolutionMs` | 删除第三套编码 |
| `InstrumentFile` | `InstrumentRecord` | 身份只留 `InstrumentKey` |
| `BacktestEngineInfo` | `EngineDescriptor` | `sources` → 市场分类 |
| `ClientChartProvider` | `Chart` | 描述符 + 行为 |
| `InvestSettings.builtins/custom/exchangeSources` | `sources: SourceConfig` + `customSources` | schemaVersion 2 迁移 |
| `ExchangeConnectionSettings` | `ConnectionConfig & ConnectionState` | 拆分 |
| `shared/sources.ts` 内联 `assetClass` 联合 | `AssetClass` | 复用契约层 |
| `BUILTIN_SOURCES` / `BUILTIN_PROVIDERS` / `VENUE_STREAMS` | `BUILTIN_FACETS` | 一张空表 |
| venue `binancefutures` / 湖 `binance:usdm` | `binance-futures-usdm-perp` + provider `binancefutures` | 目录 alias + 湖目录重命名 |
| 图表文档 `timeframe: '60'` / `'240'` / `'D'` | `'1h'` / `'4h'` / `'1d'` | `normalizeResolution` 读时迁移 |

**Binance 永续的最终形状**（裁定 3）：

| 概念 | 值 |
|---|---|
| `VenueId` | `binance-futures-usdm-perp` |
| `ProviderName`（Vela 段） | `binancefutures` |
| 图表标的 | `BINANCEFUTURES.HOST:BTCUSDT` |
| 路由 | `/dsh-invest/data/binance-futures-usdm-perp/bars` |
| 湖目录 | `<lake>/binance-futures-usdm-perp/perp/...` |
| alias | `binancefutures`、`binance-usdm`、`binance:usdm`、`BINANCEFUTURES` |

现货与测试网保持 `binance` / `binance-testnet`，provider 段都是 `binance`。旧的 `binance/usdm` 湖目录在 P3 做一次 rename；图表文档里的 `BINANCEFUTURES.HOST` 不用改，因为 provider 段没变。

## 11 · 守门

类型测试与构建门，防回退：

1. **描述符 JSON 往返**：每个 `defineX()` 的返回值和 `JSON.parse(JSON.stringify())` 深相等（函数会被 JSON 丢掉，于是漏进描述符的函数当场红）。
2. **类型级 JsonSafe**：`Equal<XDescriptor, JsonSafe<XDescriptor>>` 对六个描述符各断言一次。
3. **一个概念一个定义**：脚本 grep 禁止 `interface FeedBar`、`type Timeframe`、`interface PluginSourceInfo`、`interface ExchangeCapabilitySettings`、`interface ExchangeCredentialField`、`interface ExecutorInfo`、`interface ProviderVenueInfo`。
4. **频率往返**：`RESOLUTIONS` 每一项 `resolutionMs` 与 `toVelaInterval` 往返；`60m` 输入归一成 `1h`。
5. **标的往返**：`formatInstrument` / `parseInstrument` 三种 style 往返；`BTC/USDT` 解析失败。
6. **持久化不含展示面**：类型级断言 `InvestSettings` 里没有 `LocalizedText`。
7. **插件缺席降级**：目录里删掉某插件后，`venueViews` 仍返回该 venue（来自绑定），`labelOf` 回退到 id。
8. **包级验证**：三个 provider 包用新契约注册后，`/catalog` 的 venue 数、exchange 数、executor 数、engine 数与旧接口一致。
9. **全品牌化**：类型级断言六个描述符与 `TradingAccount` / `OrderIntent` / `TradingRun` 里没有裸 `string` id；`pnpm typecheck` 里任何 `id: string` 直接红。
10. **全部 Result**：类型级断言每个 `behavior` 的方法返回 `Result<T>` 或 `Promise<Result<T>>`；纯投影（`providerOf` / `venueViews` / `formatInstrument` / `engineCovers`）在豁免清单里。
11. **图标 sanitizer**：`<script>`、`onload`、`xlink:href`、外部 URL、超过 8 KiB 的 SVG 在 `define*()` 处全部拒绝；未知 `BuiltinIconId` 落到 `landmark`。
12. **Venue / Provider 分离**：`binance-futures-usdm-perp` + `binancefutures` 的 `formatInstrument` / `parseInstrument` 往返；四个 alias 都能解析；`BINANCEFUTURES.HOST:BTCUSDT` 仍指向同一个 `InstrumentKey`。

## 12 · 分期

| 期 | 内容 | 不改什么 |
|---|---|---|
| P0 | 契约层加法：`VenueId`/`Ticker`/`InstrumentKey`、`Resolution` 扩展、`Failure`/`Result`、`CapabilityRef/Probe`、`CredentialField` 合并；新增 `shared/plugin/**` 与守门测试 | 现有消费者不动 |
| P1 | Source 面迁移：feed `Venue`/`VenueStream`/`VenueSymbol`/`FeedBar` → 新契约；先迁 tencent，再 binance、ccxt | 交易/湖不动 |
| P2 | Exchange + Executor 面迁移；`/catalog` 端点；客户端 `venueViews` 接管设置页/账户页/向导/图表 provider | Source 已绿 |
| P3 | Lake + Engine 面迁移；删 `Timeframe`/`BarSource`/`InstrumentFile`；湖目录重命名 | 交易/图表已绿 |
| P4 | 设置 schemaVersion 2 + 删除三个数组；删除旧端点与别名；抽 `dsh-invest/plugin` | 全部已绿 |

每一期结束条件：`pnpm --filter dsh-invest-provider-binance check:all`、`-ccxt`、`-tencent-finance` 与核心 `check:all` 全绿；只跑相关包，不跑全量。

## 13 · 裁定与剩余待裁

### 已裁定（2026-11-02）

| # | 裁定 | 落点 |
|---|---|---|
| 1 | **全品牌化** | §3：`VenueId` / `ProviderId` / `ProviderName` / `ExchangeId` / `ExecutorId` / `EngineId` / `CapabilityId` / `ConnectionId` / `AccountId` / `CredentialKey` / `Ticker` / `RunId` / `StrategyId` / `OrderId` / `ClientOrderId` / `FillId` / `TriggerId` / `SignalId` / `ApprovalId` / `PortfolioId` 全部品牌化；插件面不再有裸 `string` id |
| 2 | **`60m` → `1h` 要迁移** | §4.2：`normalizeResolution` 读旧值、写规范值；图表文档读时迁移，湖目录本来就用 `1h` |
| 3 | **湖 venue 重命名为 `binance-futures-usdm-perp`** | §4.1 / §5.1 / §10：`VenueId` 与 `ProviderName` 拆开；provider 段仍是 `binancefutures`，图表写法不变；旧 id 走 alias |
| 4 | **全部改成 `Result`** | §4.4：所有插件面操作返回 `Result`；纯投影豁免，异常只表示 bug |
| 5 | **图标以自带为基础，允许 SVG** | §3：`BuiltinIconId` 闭集 + `SvgIcon`（几何子集 + sanitizer） |
| 6 | **id 允许任意非空字符串** | §3：`idOf` 只 trim + 非空；文件系统用 `slug()`；只有 Vela provider 段单独校验 |
| 7 | **源抽象收敛为 `Facet` + `SourceConfig`** | §5：`SourceDescriptor` / `SourceBehavior` / `Source` / `SourceConfig` 四个名字；删除 `SourceContribution`、`SourceRegistration`、`PluginSourceInfo`、`SourceRuntime` |

### 剩余待裁

1. **alias 保留多久。** 建议保留到 P4 结束（至少一个发布周期）；之后删除 `aliases` 字段与解析分支，旧数据打不开时给一条可重试的 `bad-request` 说明。
2. **SVG 白名单是否够用。** 当前只允许 `path / circle / rect / line / polyline / polygon / g / defs / linearGradient / stop`。如果品牌图标需要 `text` / `mask` / `clipPath`，需要单独裁定（每一项都要补 sanitizer 规则）。
3. **`/catalog` 的灰度方式。** 建议先新增、让旧端点返回切片、最后删除；不直接替换，否则迁移期无法回滚。
4. **`extensions` 的键格式。** 建议 `` `${providerId}/${field}` ``；若将来要跨插件读，再升成带 schema 的注册表。
5. **`ProviderName` 冲突策略。** 两个插件声明同一个 Vela provider 段时，建议后到者拒绝注册（与 venue id 同一条纪律），而不是静默覆盖。
6. **图表文档在目录到达前的解析。** `parseInstrument('BINANCEFUTURES.HOST:BTCUSDT')` 需要目录把 provider 段映射回 `VenueId`。目录未到时建议**保留原始字符串并显示只读/加载态**，不要猜一个 venue；目录到达后再解析。这与「永远不落进永恒转圈」的数据态约定需要一起验收。
7. **品牌化的迁移成本。** `RunId` / `StrategyId` / `OrderId` 品牌化会改 `shared/trading/**`、`host/trading/**`、`client/trading-api.ts` 与大量测试夹具；建议单独一个 commit，不与 facet 迁移混在一起，便于回滚。
8. **`SourceConfig` 的迁移。** 设置 schemaVersion 2 要把 `builtins/custom/exchangeSources` 折成 `sources: Record<VenueId, SourceConfig>`；连接派生源从 `connections[].bindings` 移到同一张表。需要一次读写迁移。
