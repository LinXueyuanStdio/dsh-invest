# 宿主 Provider 能力补齐（Vela DataProvider 可选面）设计

> 日期：2026-11-05 · 状态：待评审
> 读者：接手的 builder。决策来源：**【用户】**＝提问方当场拍的；**【我的判】**＝代拍的；
> **【代码】**＝本地逐行核实过的现状。
> 相关：[05 §4](../../architecture/05-data.md)、[17 §4](../../architecture/17-data-source-plugins.md)、
> [06 §7 U-12](../../architecture/06-plugin-contract.md)。

## 0 · 一句话

**不恢复浏览器直连**。把 Vela `DataProvider` 的可选面——时区/交易时段、开市日历、
能力声明、标的图标——补进**宿主 `Venue` 契约**与 `/data/:venue/*` 路由，让
`createHostProvider` 不再把 `24x7` / `Etc/UTC` / 全 `true` / crypto CDN 写死。

## 1 · 问题（代码现状）

`createVelaProviders` 从 5313c66 起把 `registered.create` 置空（
`packages/dsh-invest/src/client/chart/vela-controller.ts:189-218`，`void registered` 在 197），
所有源一律走 `createHostProvider`。于是 Vela 的可选面被压成常量：

| Vela 能力 | 现状 | 位置 | 后果 |
|---|---|---|---|
| `SymbolInfo.session` | 恒 `'24x7'` | `host-provider.ts:265` | Vela 用 `session !== '24x7'` 判有没有会话；所有股票源的 session 开关、时段阴影、开市状态、`syminfo.session` 全关 |
| `SymbolInfo.timezone` | 恒 `'Etc/UTC'` | `host-provider.ts:264` | 交易所时区错，会话窗口按 UTC 算 |
| `getCalendar` | 恒返回整段开市 | `host-provider.ts:507-509` | 因上一行 Vela 从不调用它，是死代码 |
| `BarRange.session` / `subscribe(opts.session)` | 丢弃 | `host-provider.ts:334-366`、`:456` | regular / extended 拿同一份数据 |
| `info().capabilities` | 写死 `{true,true,true}` | `host-provider.ts:529` | 不可枚举的插件源也会被当成可枚举 |
| `resolveSymbolIcon` | 恒 crypto CDN | `host-provider.ts:443-447` | A 股每行 404 → 首字母兜底 |

根因不只在 `createVelaProviders`：宿主 `Venue` 契约
（`packages/dsh-invest/src/host/feed/venues.ts:81-160`）**没有地方**声明时区、时段、
日历、能力与图标。即使恢复 `registered.create`，现有 8 个 provider 包也写不出来。

## 2 · 为什么选 A（补宿主契约），不选 B（恢复 create）

- 【代码】红线 2「不许绕过服务面直接取数」是现行约束
  （`docs/architecture/06-plugin-contract.md` §5）。B 会为每个源开一个绕过
  宿主代理/缓存/计量的取数入口，需要一条新的 D-xx 例外。
- 【代码】5313c66 关掉 `create` 的两条理由里，「每个 provider 都拉整份目录」
  已被同日更晚的 2bafc2f（只为用到的 venue 建 provider/索引）解决；
  但另一条「一个源一个名字」与 `create` 无关。理由被削弱 **不等于** 该走 B。
- 【用户】2026-11-05 明确选 A：把能力补进宿主契约，保持前端不取数。

`ctx.invest.charts.register` 的 `create` 字段继续保持无消费者；本次不删除这个
注册面（它仍承载周期表与 order-panel 的 id 发现），只在文档里写清它不是取数入口。

## 3 · 契约

### 3.1 时钟（`shared/venue-clock.ts`，双半共享）

```ts
export interface VenueSession {
  /** 本地时间 `HH:MM`；`close` 允许 `24:00`。 */
  readonly open: string;
  readonly close: string;
}

/** 一个交易所的时钟。**缺席 = 连续市场（24x7 / UTC）**。 */
export interface VenueClock {
  /** IANA 时区，如 `Asia/Shanghai`。 */
  readonly timezone: string;
  /** 常规时段，至少一段；可以多段（A 股午休）。 */
  readonly sessions: readonly VenueSession[];
  /** 扩展时段（盘前/盘后）；缺省表示没有扩展时段。 */
  readonly extended?: readonly VenueSession[];
  /** 额外休市日 `YYYY-MM-DD`（按 `timezone` 的当地日期）；周末默认休市，不用列。 */
  readonly holidays?: readonly string[];
}

export interface ProviderVenueCapabilities {
  readonly enumerate: boolean;
  readonly stream: boolean;
  readonly symbolInfo: boolean;
}

export function normalizeVenueClock(value: unknown): VenueClock | undefined;
export function velaSessionOf(clock: VenueClock | undefined): {
  readonly session: string;
  readonly sessionExtended?: string;
};
```

`velaSessionOf` 的口径：

- 无 clock，或唯一一段 `00:00–24:00` 且无 `extended`/`holidays` ⇒ `{ session: '24x7' }`。
- 否则 `session` = 第一段 `open` 到最后一段 `close` 的 `HHMM-HHMM` 跨度
  （A 股两段 ⇒ `0930-1500`）。
- `sessionExtended` **总是给**（有扩展时段且它**包住**常规跨度时用扩展跨度，否则与
  `session` 相同）。原因是 Vela 在缺省 `session_extended` 时把整日 `00:00–24:00`
  当扩展时段，会在图上把整圈都涂成盘前/盘后；而一个不包住常规时段的扩展时段会被
  Vela 判成非法并触发同一条整日回退。

`normalizeVenueClock` 拒绝：非对象、未知时区、空 sessions、`close <= open`、
跨午夜（v1 不支持）、非 `YYYY-MM-DD` 假期。失败返回 `undefined`（失败开放），
调用方按 24x7 处理。

### 3.2 `Venue` 新增字段（host-only）

```ts
interface Venue {
  /** venue 级时钟；缺省 24x7。 */
  readonly clock?: VenueClock;
  /** 按标的细化时钟（多市场 venue，如 `700.HK` / `AAPL.US`）。 */
  clockOf?(ticker: string): VenueClock | undefined;
  /** 标的图标 URL 模板，占位符 `{ticker}` / `{base}`；缺省无图标。 */
  readonly symbolIcon?: string;
  /** 只影响 `ProviderInfo.requiresApiKey` 提示；值始终由宿主持有。 */
  readonly requiresApiKey?: boolean;
  /** 逐标的能力；经 `/symbol` 响应带给客户端。 */
  capabilitiesFor?(ticker: string): ProviderVenueCapabilities | undefined;
}
```

`clockOf` **不过 wire**：它在 `/data/:venue/symbol` 与 `/data/:venue/calendar`
里由宿主解析。`clock`/`symbolIcon` 过 `/sources`，供 `info()` 与图标使用。

### 3.3 Wire（`shared/sources.ts`）

```ts
export interface ProviderVenueInfo {
  readonly id: string;
  readonly timeframes: readonly string[];
  readonly maxLimit: number;
  readonly displayName?: LocalizedText;
  readonly requiresApiKey?: boolean;
  readonly clock?: VenueClock;
  readonly symbolIcon?: string;
  readonly capabilities?: ProviderVenueCapabilities;
}
```

`venueInfoOf` 计算能力：

- `enumerate` = 有 `symbols`，或有 `symbolsRequest` + `parseSymbols`；
- `symbolInfo` = `enumerate` **或** venue 声明了 `clock`/`clockOf`（没有目录也能回答
  「这个标的的时区/时段」，长桥就是这种：它没有目录，但 `clockOf` 按 `.HK/.US/.SG`
  给出时钟）；
- `stream` = 恒 `true`（适配器**总是**实现 `subscribe`，没有上游 WS 时自己回退轮询）。

### 3.4 宿主路由

| 路由 | 变化 |
|---|---|
| `GET /data/:venue/symbol?ticker=` | 响应可带 `clock`（`clockOf(ticker) ?? clock`）；**没有目录但有时钟时也返回** `{ ticker, clock }`，不再 404 |
| `GET /data/:venue/calendar?ticker=&from=&to=&session=` | **新增**；返回 `{ windows: [[start,end], ...] }`，`session ∈ {regular, extended}` |
| `GET /data/:venue/bars?...&session=` | 新增可选 `session`；透传到 `VenueQuery.session` |

`HostFeed` 新增可选方法：

```ts
calendar?(venue: string, ticker: string, range: {
  readonly from: number;
  readonly to: number;
  readonly session: 'regular' | 'extended';
}): Promise<{ readonly windows: ReadonlyArray<readonly [number, number]> }>;
```

`openWindows(clock, range, session)` 在 `host/feed/session.ts`：

- 24x7 / 无 clock ⇒ `[[from, to]]`；
- 否则按当地日展开 `sessions`（`extended` 时把 `extended` 的跨度拆成
  `[extStart, regStart) + sessions + (regEnd, extEnd]`），跳过周六/周日与
  `holidays`，裁剪到 `[from, to]`，合并相邻窗口；
- 时区换算与 DST 收敛沿用 `host/lake/market.ts` 的算法（复制注释说明为何不直接
  复用：lake 的口径要求周末显式列进 `holidays`，feed 的时钟默认周末休市）。

### 3.5 缓存与落盘

- 内存缓存键加 `session`：`(venue, ticker, timeframe, session)`；`'regular'` 与
  缺省归一成同一个键。
- 落盘缓存布局**不变**（`<SYMBOL>_<timeframe>.parquet`）。非 `regular` 的读
  **不写盘、不读盘**：一个文件装两套时段会互相覆盖；扩展时段是少数，先不扩布局。
- `getBarsProgressive` 每一页都带 `session`；单飞键沿用「cacheKey + window」。

### 3.6 客户端适配器（`client/chart/host-provider.ts`）

- `registerHostTimeframes` → `registerHostVenue(info: ProviderVenueInfo)`：存整份
  venue 元数据（按裸 id；派生 id 按最长 `_` 前缀回退）。
- `info()`：`supportedTimeframes` / `capabilities` 读元数据；**没有元数据时保持今天的
  `{ enumerate: true, stream: true, symbolInfo: true }`**（交易所 Key 派生源不在
  `/sources` 里，默认 false 会把它们的标的搜索关掉）。只有元数据**显式**
  `capabilities.enumerate === false` 时才短路。
- `registerHostVenue(info, locale)`：`displayName` 在登记时按 locale 选成字符串；
  `info().requiresApiKey` 透传 `Venue.requiresApiKey`。
- `capabilitiesFor(ticker)`：同步接口；`getSymbolInfo` 时缓存 `/symbol` 的
  `capabilities`，缺席回退 venue 级。
- `configure()`：空操作；凭据/代理/限速都在宿主侧。
- `getSymbolInfo()`：把 `/symbol` 返回的 `clock`（缺失时用元数据里的 `clock`）
  经 `velaSessionOf` 映射成 `timezone` / `session` / `session_extended`。
  元数据 `capabilities.symbolInfo === false` 时**不请求** `/symbol`；若元数据带
  venue 级 `clock`，用 `ticker` + `clock` 合成最小 `SymbolInfo`（session 仍然生效），
  没有 `clock` 才返回 `undefined`。`/symbol` 404 时同样回退到这条合成路径。
- `listSymbols()`：`capabilities.enumerate === false` 时直接抛可读错误，不请求 `/symbols`。
- `getCalendar()`：打新路由，映射成 `[start,end]` 数组。
- `getBars()` / `getBarsProgressive()` / `subscribe()`：只把 `'regular'|'extended'`
  透传下去。
- `resolveSymbolIcon()`：用元数据的 `symbolIcon` 模板（`{ticker}` / `{base}`）；
  没有模板 → `undefined`（首字母兜底，不再制造 404）。

### 3.7 推送

浏览器 `subscribe` 帧新增可选 `session`；契约解析只认 `regular|extended`。
宿主多路复用键与 `live-registry` 键都加 `session`（`'regular'` 与缺省归一），
轮询回退把 `session` 传给 `feed.bars`。

## 4 · 行为矩阵

| 源 | clock | Vela `session` | `getCalendar` |
|---|---|---|---|
| 加密（binance/ccxt） | 不声明 | `24x7` | 不会被调用；调用则整段 |
| A 股（tencent/sse/szse/eastmoney） | `Asia/Shanghai`，`09:30-11:30` + `13:00-15:00` | `0930-1500` | 两段；周末/声明假期闭市 |
| 美股（fmp） | `America/New_York`，`09:30-16:00` | `0930-1600` | 一段；周末闭市 |
| 长桥（HK/US/SG） | `clockOf` 按后缀 | 各市场不同 | 各市场不同 |

## 5 · 非目标

- **不恢复浏览器直连**（`create` 不复活）。
- `configure()` 仍是空操作：凭据/代理/限速都在宿主设置与凭据面，客户端没有可配的。
- 不做跨午夜 session（如部分期货夜盘）；`normalizeVenueClock` 直接拒绝。
- **不建模半日市**：HK 的 2/16、12/24、12/31 等提前收盘仍按整段常规时段处理。
- 股票图标只做了 FMP（`financialmodelingprep.com/image-stock/{ticker}.png`，CORS 干净）；
  A 股/港股没有可靠、CORS 干净的图标源，继续返回 `undefined` 让 Vela 用首字母兜底。
- 不把行情湖的 `MarketCalendar` 与 feed 时钟合并：lake 要求周末显式列进
  `holidays`，feed 默认周末休市，两套口径先在各自文件里写清。
- 不改 provider id、不改落盘布局、不新增 provider 包。

## 6 · 验收

1. A 股源：图表出现时段开关/阴影；状态行在午休与收盘后显示闭市；周末闭市。
2. 美股源：按 `America/New_York` 显示时段；DST 切换日窗口不偏移。
3. 加密源：行为与今天一致（`24x7`、无图标 404、无额外请求）。
4. 通用自定义源：`capabilities.enumerate=false`，Vela 不再为它建索引。
5. regular 与 extended 并发读：两次上游请求、两份缓存、落盘只有 regular 一份。
6. 全部受影响的包 `typecheck` + 定向测试通过；不跑全量测试（AGENTS）。
