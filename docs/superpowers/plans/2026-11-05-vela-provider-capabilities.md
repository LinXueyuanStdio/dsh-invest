# Vela 宿主 Provider 能力补齐实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: 用 `superpowers:subagent-driven-development`（推荐）或 `superpowers:executing-plans` 逐 Task 执行。步骤用 `- [ ]` 勾选。

**Goal:** 把 Vela `DataProvider` 的可选面（时区/时段、开市日历、能力声明、标的图标）补进宿主 `Venue` 契约与 `/data/:venue/*` 路由，让 `createHostProvider` 不再把 `24x7` / `Etc/UTC` / 全 `true` / crypto CDN 写死；前端仍然不直连交易所。

**Architecture:** 交易所时钟与能力由 provider 在 `Venue` 上声明；宿主把 venue 级元数据投影到 `/sources`，把按标的解析的时钟放进 `/data/:venue/symbol`，把开市窗口放进新的 `/data/:venue/calendar`；客户端适配器只做映射。`session` 沿 bars/推送链路透传，内存缓存按 session 分键，落盘缓存布局不动、非 regular 不落盘。

**Tech Stack:** TypeScript、`Intl.DateTimeFormat`（时区/DST）、vitest（host + jsdom 两个 project）、`@luxalgo/vela` 的 `DataProvider` 纯类型。

**Spec:** [`docs/superpowers/specs/2026-11-05-vela-provider-capabilities-design.md`](../specs/2026-11-05-vela-provider-capabilities-design.md)

## Global Constraints

- **交易所知识只进 provider**：核心不出现 `Asia/Shanghai`、`09:30`、任何交易所名。
- **时钟缺省 = 24x7 / UTC**：`Venue.clock` 省略即连续市场；不要用 `{open:'00:00',close:'24:00'}` 表达 24x7。
- **周末默认休市**；`holidays` 只列额外休市日（与 lake 的 `MarketCalendar` 口径不同，见 spec §5）。
- **v1 不支持跨午夜 session**：`normalizeVenueClock` 返回 `undefined`，调用方回退 24x7。
- `session` 是封闭集合 `'regular' | 'extended'`；缺席按 `'regular'`。
- **落盘缓存布局不变**：`cache/<source>/<SYMBOL>/<SYMBOL>_<timeframe>.parquet`；非 regular 的读写都不碰它。
- 所有 wire 新字段可选；旧宿主/旧客户端忽略后行为与今天一致。
- 不恢复 `registered.create`，不新增 provider 包，不改 provider id。
- 只跑受影响包的定向测试；**不跑全量**（AGENTS.md）。
- 每个 Task 末尾提交一次；不丢弃工作区里别人的改动。

## Review Focus

- **非法时区**（如 `Asia/Shanghia`）：`normalizeVenueClock` 返回 `undefined`，图表回退 24x7 并照常出图，不空白、不 500。
- **DST 切换日**：`America/New_York` 2026-03-08 前后，09:30 当地对应的 UTC 时刻必须差一小时（EST 14:30Z / EDT 13:30Z）。
- **A 股午休**：`getCalendar` 返回 `09:30–11:30` + `13:00–15:00` 两段；Vela 的阴影仍是一段 `0930-1500`（已知限制，测试钉住窗口而不是阴影）。
- **regular 与 extended 并发**：同一 `(venue,ticker,timeframe)` 的两种 session 不能共用单飞、不能互相覆盖内存缓存，也不能写进同一个 parquet。
- **无目录的插件源**：`enumerate=false` 时 `listSymbols` 在适配器里短路；`symbolInfo=false` 且没有 venue clock 时 `getSymbolInfo` 也短路，不产生注定 404 的请求。

---

### Task 1: 时钟模型与纯函数

**Files:**
- Create: `packages/dsh-invest/src/shared/venue-clock.ts`
- Test: `packages/dsh-invest/tests/shared/venue-clock.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface VenueSession { readonly open: string; readonly close: string }
  export interface VenueClock {
    readonly timezone: string;
    readonly sessions: readonly VenueSession[];
    readonly extended?: readonly VenueSession[];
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

- [ ] **Step 1: 写失败测试**。覆盖：
  - A 股时钟 `{timezone:'Asia/Shanghai',sessions:[{open:'09:30',close:'11:30'},{open:'13:00',close:'15:00'}]}` 被规整为深拷贝且 `holidays: []`；
  - `velaSessionOf(undefined)` 等于 `{session:'24x7'}`；
  - 上面的 A 股时钟等于 `{session:'0930-1500',sessionExtended:'0930-1500'}`；
  - 美股 `{timezone:'America/New_York',sessions:[{open:'09:30',close:'16:00'}],extended:[{open:'04:00',close:'20:00'}]}` 等于 `{session:'0930-1600',sessionExtended:'0400-2000'}`；
  - 扩展时段**不包住**常规时段（如 regular `09:30–16:00`、extended `10:00–15:00`）时，`sessionExtended` 回退成与 `session` 相同（Vela 会把不包住的扩展判非法并整日回退）；
  - 唯一一段 `00:00–24:00` 且无 extended/holidays ⇒ `{session:'24x7'}`；
  - 非法输入（未知时区 `Asia/Shanghia`、空 sessions、`15:00–09:30`、`2026-1-1` 假期）⇒ `undefined`。
- [ ] **Step 2: 运行确认失败**：`pnpm --filter dsh-invest exec vitest run tests/shared/venue-clock.spec.ts` ⇒ 模块不存在。
- [ ] **Step 3: 实现**。`normalizeVenueClock` 校验后返回新对象（数组都复制、sessions 按 `open` 排序）；`velaSessionOf` 只做字符串换算：跨度取第一段 `open` 到最后一段 `close`，`HH:MM` → `HHMM`；`sessionExtended` 在非 24x7 时**总是有值**：`extended` 的跨度必须 `extStart <= regStart && extEnd >= regEnd` 才用它，否则与 `session` 相同（Vela 对不包住的扩展会整日回退）。
- [ ] **Step 4: 运行确认通过**（同一条命令）。
- [ ] **Step 5: 提交** `git add packages/dsh-invest/src/shared/venue-clock.ts packages/dsh-invest/tests/shared/venue-clock.spec.ts && git commit -m "feat(shared): venue clock model"`

---

### Task 2: Venue 契约、wire 投影与客户端解析

**Files:**
- Modify: `packages/dsh-invest/src/host/feed/venues.ts`（`Venue`、`VenueQuery`）
- Modify: `packages/dsh-invest/src/shared/sources.ts`（`ProviderVenueInfo`）
- Modify: `packages/dsh-invest/src/host/sources/registry.ts`（`venueInfoOf`）
- Modify: `packages/dsh-invest/src/client/settings-api.ts`（`venueInfoOf`）
- Modify: `packages/dsh-invest/src/index.ts`、`packages/dsh-invest/src/host/feed/index.ts`（类型 re-export）
- Test: `packages/dsh-invest/tests/host/sources/registry.spec.ts`、`packages/dsh-invest/tests/client/settings-api.spec.ts`

**Interfaces:**
- Consumes: `VenueClock`、`ProviderVenueCapabilities`（Task 1）。
- Produces:
  ```ts
  interface Venue {
    readonly clock?: VenueClock;
    clockOf?(ticker: string): VenueClock | undefined;
    readonly symbolIcon?: string;
  }
  interface VenueQuery {
    // 现有字段不变
    readonly session?: 'regular' | 'extended';
  }
  interface ProviderVenueInfo {
    readonly id: string;
    readonly timeframes: readonly string[];
    readonly maxLimit: number;
    readonly clock?: VenueClock;
    readonly symbolIcon?: string;
    readonly capabilities?: ProviderVenueCapabilities;
  }
  ```

- [ ] **Step 1: 写失败的 registry 测试**：一个带 `clock`/`symbolIcon`/`symbols` 的 venue，注册后 `registry.list()[0].venue` 含 `clock`（规整后的深拷贝）、`symbolIcon` 与 `capabilities:{enumerate:true,stream:true,symbolInfo:true}`；一个只有 `request/parse` 的 venue ⇒ `{enumerate:false,stream:true,symbolInfo:false}`；一个只有 `request/parse` + `clockOf` 的 venue（长桥形状）⇒ `{enumerate:false,stream:true,symbolInfo:true}`。
- [ ] **Step 2: 运行确认失败**：`pnpm --filter dsh-invest exec vitest run tests/host/sources/registry.spec.ts`。
- [ ] **Step 3: 实现投影与类型**。`venueInfoOf` 用 `normalizeVenueClock(venue.clock)` 过滤非法时钟；`enumerate` 的判据是 `venue.symbols !== undefined || (venue.symbolsRequest !== undefined && venue.parseSymbols !== undefined)`；`symbolInfo` 的判据是 `enumerate || venue.clock !== undefined || venue.clockOf !== undefined`（长桥没有目录但 `clockOf` 能回答时钟）；`stream` 恒 `true`。补 `src/index.ts` / `host/feed/index.ts` 的 `VenueClock`、`VenueSession`、`ProviderVenueCapabilities` 类型导出。
- [ ] **Step 4: 运行确认通过**，并跑 `pnpm --filter dsh-invest run typecheck`。
- [ ] **Step 5: 写失败的 settings-api 测试**：`listSources` 响应里带 `clock`/`symbolIcon`/`capabilities` 时原样保留；`clock` 非法时被丢弃而不是整条源丢掉；不带新字段的旧响应仍然解析成功。
- [ ] **Step 6: 运行确认失败**：`pnpm --filter dsh-invest exec vitest run tests/client/settings-api.spec.ts`。
- [ ] **Step 7: 实现 `venueInfoOf` 的新字段解析**（`clock` 走 `normalizeVenueClock`；`capabilities` 三个布尔都认才收；`symbolIcon` 非空字符串才收）。
- [ ] **Step 8: 运行确认通过**，提交 `git add ... && git commit -m "feat(host): project venue clock and capabilities over /sources"`

---

### Task 3: 宿主开市窗口与标的时钟

**Files:**
- Create: `packages/dsh-invest/src/host/feed/session.ts`
- Modify: `packages/dsh-invest/src/host/feed/index.ts`（`VenueSymbol.clock`、`symbolInfoOf`、`HostFeed.calendar`）
- Test: `packages/dsh-invest/tests/host/feed/session.spec.ts`、`packages/dsh-invest/tests/host/feed/plugin-venue.spec.ts`

**Interfaces:**
- Consumes: `VenueClock`、`normalizeVenueClock`、`velaSessionOf`、`Venue.clock/clockOf`。
- Produces:
  ```ts
  export function openWindows(
    clock: VenueClock | undefined,
    range: { readonly from: number; readonly to: number },
    session: 'regular' | 'extended',
  ): ReadonlyArray<readonly [number, number]>;

  interface VenueSymbol {
    // 现有字段不变
    readonly clock?: VenueClock;
  }

  interface HostFeed {
    calendar?(venue: string, ticker: string, range: {
      readonly from: number;
      readonly to: number;
      readonly session: 'regular' | 'extended';
    }): Promise<{ readonly windows: ReadonlyArray<readonly [number, number]> }>;
  }
  ```

- [ ] **Step 1: 写失败的纯函数测试**（`session.spec.ts`）：
  - A 股 `2026-11-05`（周四），范围 `[2026-11-05T00:00Z, 2026-11-06T00:00Z)` ⇒ `[[2026-11-05T01:30Z, 03:30Z], [05:00Z, 07:00Z]]`；
  - 同一时钟，范围 `[2026-11-07T00:00Z, 2026-11-08T00:00Z)`（周六）⇒ `[]`；
  - 同一时钟，`holidays:['2026-11-05']`，范围回到 11-05 ⇒ `[]`；
  - 24x7（`clock === undefined`）⇒ `[[from,to]]`；
  - 美股 `2026-03-06` 与 `2026-03-09` 的 09:30 分别等于 14:30Z / 13:30Z（DST）；
  - 美股 `extended:[{open:'04:00',close:'20:00'}]`、regular `09:30–16:00`、`session:'extended'` ⇒ 当地 04:00–20:00 的一段（相邻窗口合并）。
- [ ] **Step 2: 运行确认失败**：`pnpm --filter dsh-invest exec vitest run tests/host/feed/session.spec.ts`。
- [ ] **Step 3: 实现 `openWindows`**。入口先 `normalizeVenueClock(clock)`；`normalizeVenueClock` 失败或 `velaSessionOf(...).session === '24x7'` 时直接返回 `[[from,to]]`（`to <= from` 返回 `[]`）。否则按当地日迭代（前后各留一天），周末与 holidays 跳过，`extended` 拆成 `[extStart,regStart) + sessions + (regEnd,extEnd]`，裁剪并合并。时区/DST 用与 `host/lake/market.ts:270-355` 相同的 `Intl` 收敛算法；文件头注明为何复制而不 import（lake 要求周末显式列 holidays，feed 默认周末休市）。
- [ ] **Step 4: 运行确认通过**。
- [ ] **Step 5: 写失败的 feed 集成测试**（`plugin-venue.spec.ts`）：给测试 venue 加一个只含 `sh600519` 的 `symbols`，`feed.symbolInfo()` 的返回值含 `clock`；`clockOf` 覆盖 venue 级 clock；一个**没有目录**但有 `clockOf` 的 venue（长桥形状）对合法 ticker 返回 `{ticker, clock}`，对 `accepts` 拒绝的 ticker 仍 404；`feed.calendar()` 返回午休两段；没有 `calendar` 的 feed 不实现该方法（负向断言留到 Task 4 的路由）。
- [ ] **Step 6: 运行确认失败**。
- [ ] **Step 7: 实现**：`symbolInfoOf` 先定位 venue；有目录时照旧从 `symbolsOf` 查；查不到（或没有目录）时，若 `clockOf(ticker) ?? clock` 存在且 `accepts` 不拒绝（`accepts` 抛错按拒绝），返回最小 `{ticker, clock}`，否则 `not-covered`。更新 `HostFeed.symbolInfo` 的 JSDoc（不再承诺「一定来自目录」）。新增 `calendar` 方法（找不到 venue ⇒ `not-covered`，空 ticker ⇒ `bad-args`）。
- [ ] **Step 8: 运行确认通过**，提交 `git add ... && git commit -m "feat(feed): per-symbol clock and session windows"`

---

### Task 4: `/data/:venue/calendar` 路由

**Files:**
- Modify: `packages/dsh-invest/src/host/feed/route.ts`
- Modify: `packages/dsh-invest/src/host/feed/shared-feed.ts`（把 `calendar` 像 `symbolInfo` 一样透传）
- Modify: `packages/dsh-invest/src/index.ts`（404 路由清单、文件头注释）
- Modify: `packages/dsh-invest/scripts/verify.mjs`
- Test: `packages/dsh-invest/tests/host/feed/route.spec.ts`、`packages/dsh-invest/tests/host/handler.spec.ts`、`packages/dsh-invest/tests/host/feed/shared-feed.spec.ts`

**Interfaces:**
- Consumes: `HostFeed.calendar`（Task 3）。
- Produces: `GET /dsh-invest/data/:venue/calendar?ticker=&from=&to=&session=` ⇒ `{ windows: [[start,end], ...] }`；共享层把 `calendar` 透传给路由看到的那个 `HostFeed`。

- [ ] **Step 1: 写失败的路由/共享层测试**：`handleBarsRoute` 对 `/data/tencent/calendar?...` 返回 200 与 `{windows}`；缺 `ticker`/`from`/`to` ⇒ 400；`session=foo` ⇒ 400；未知 venue ⇒ 404；`feed.calendar` 缺席 ⇒ 404；`shared-feed` 对 `inner.calendar` 透传（inner 有则外层有，inner 无则外层无）。
- [ ] **Step 2: 运行确认失败**：`pnpm --filter dsh-invest exec vitest run tests/host/feed/route.spec.ts tests/host/feed/shared-feed.spec.ts`。
- [ ] **Step 3: 实现**：加 `calendarMatch = /^\/data\/([^/]+)\/calendar$/`，在 `symbol` 分支之前处理；`from/to` 必须是有限数且 `from < to`；`session` 缺省 `regular`，只认 `regular|extended`；`shared-feed.ts` 照 `symbolInfo` 的写法透传 `calendar`。
- [ ] **Step 4: 更新路由清单**：`src/index.ts` 的 404 `routes` 数组加 `GET ${ROUTE_PREFIX}/data/:venue/calendar`；`tests/host/handler.spec.ts` 的期望数组同步；`scripts/verify.mjs` 加一条 `routes.includes('GET /dsh-invest/data/:venue/calendar')` 检查。
- [ ] **Step 5: 运行确认通过**：`pnpm --filter dsh-invest exec vitest run tests/host/feed/route.spec.ts tests/host/feed/shared-feed.spec.ts tests/host/handler.spec.ts`。
- [ ] **Step 6: 提交** `git add ... && git commit -m "feat(feed): /data/:venue/calendar route"`

---

### Task 5: bars 的 `session` 透传、缓存与落盘分离

**Files:**
- Modify: `packages/dsh-invest/src/host/feed/index.ts`（`FeedQuery`、`NormalizedQuery`、`normalizeQuery`、`fetchBars`、`bars`）
- Modify: `packages/dsh-invest/src/host/feed/shared-feed.ts`（内存窗口键加 session；非 regular 不读/不写湖）
- Modify: `packages/dsh-invest/src/host/feed/route.ts`（`session` 参数）
- Test: `packages/dsh-invest/tests/host/feed/feed.spec.ts`、`packages/dsh-invest/tests/host/feed/shared-feed.spec.ts`、`packages/dsh-invest/tests/host/feed/route.spec.ts`

**Interfaces:**
- Consumes: `VenueQuery.session`（Task 2）。
- Produces:
  ```ts
  interface FeedQuery {
    // 现有字段不变
    session?: 'regular' | 'extended';
  }
  ```
  缓存键变为 `(venue, ticker, timeframe, session ?? 'regular')`。

- [ ] **Step 1: 写失败的 feed/shared-feed 测试**：
  - venue 的 `request(query)` 记录 `query.session`；`feed.bars({...})` 不传 session 时收到 `'regular'`，传 `'extended'` 时收到 `'extended'`；
  - 连续两次「不传」与「传 regular」只打一次上游；再传 `extended` 打第二次；
  - 注入一个记录 `write`/`read` 的 `BarsDiskCache` 替身：`extended` 读不 `read` 也不 `write`，`regular` 照旧；
  - `shared-feed` 的内存窗口键按 session 分开（同样的 query 换个 session 会再打一次 `inner.bars`）；
  - `shared-feed` 在 `session:'extended'` 时不调用湖的 `readSeries`/`record`。
- [ ] **Step 2: 运行确认失败**：`pnpm --filter dsh-invest exec vitest run tests/host/feed/feed.spec.ts tests/host/feed/shared-feed.spec.ts`。
- [ ] **Step 3: 实现**：`normalizeQuery` 校验 session 封闭集合、写入 `NormalizedQuery.session`；`cacheKey` 加 session；`fetchBars` 把 session 传给 `venue.bars` 与 `venue.request`；`bars()` 里 `disk` 的读写只在 `session === 'regular'` 时执行（在文件头写清为什么）。`shared-feed.ts` 的 `windowOf` 键带 session（`'regular'` 与缺省归一）；`session !== 'regular'` 时跳过湖的读与写回（`live.last()` 保持不带 session：形成中的那根与时段无关）。
- [ ] **Step 4: 运行确认通过**。
- [ ] **Step 5: 写失败的路由测试**：`session=extended` 进 `FeedQuery`，`session=foo` ⇒ 400；然后实现 `route.ts` 的参数解析。
- [ ] **Step 6: 运行确认通过**，提交 `git add ... && git commit -m "feat(feed): session-aware bars cache"`

---

### Task 6: 客户端适配器

**Files:**
- Modify: `packages/dsh-invest/src/client/chart/host-provider.ts`
- Test: `packages/dsh-invest/tests/client/chart/host-provider.spec.ts`

**Interfaces:**
- Consumes: `ProviderVenueInfo`、`normalizeVenueClock`、`velaSessionOf`、`openWindows`（仅用于测试断言，不直接调用）。
- Produces:
  ```ts
  export function registerHostVenue(info: ProviderVenueInfo): void; // 取代 registerHostTimeframes
  interface HostProvider extends DataProvider {
    // 现有方法不变；getCalendar/ info/getSymbolInfo 行为按 spec
  }
  ```

- [ ] **Step 1: 写失败的适配器测试**：
  - `registerHostVenue({id:'tencent',timeframes:['1','D'],maxLimit:320,capabilities:{enumerate:true,stream:true,symbolInfo:true}})` 后 `createHostProvider('tencent').info()` 的 `capabilities` 与 `supportedTimeframes` 来自元数据；**没有元数据时仍是今天的** `{enumerate:true,stream:true,symbolInfo:true}`（交易所 Key 派生源不在 `/sources`，默认 false 会关掉它们的标的搜索）；
  - `getBars(..., {session:'extended'})` 的 URL 带 `session=extended`；`{session:'foo'}` 不带；
  - `getBarsProgressive` 的每一页都带 session；
  - `getSymbolInfo` 收到 `clock` 时产出 `timezone:'Asia/Shanghai'`、`session:'0930-1500'`、`session_extended:'0930-1500'`；没有 clock 时 `Etc/UTC` + `24x7` 且无 `session_extended`；
  - 元数据 `capabilities.symbolInfo === false` 且**没有** `clock` 时 `getSymbolInfo` 返回 `undefined` 且**不发请求**；同一条件下**有** venue 级 `clock` 时返回合成的最小 `SymbolInfo`（`tickerid`/`prefix`/`timezone`/`session`），仍不发请求；`enumerate === false` 时 `listSymbols` reject 且不发请求；
  - `/symbol` 返回 404 且元数据有 `clock` 时，`getSymbolInfo` 回退到同一条合成路径；
  - `getCalendar` 打 `/data/:venue/calendar` 并把 `{windows}` 映射成 `[start,end]` 数组；
  - `resolveSymbolIcon`：元数据 `symbolIcon:'https://x/{base}.png'` 时按 `baseAssetOf` 渲染；没有模板时 `undefined`。
- [ ] **Step 2: 运行确认失败**：`pnpm --filter dsh-invest exec vitest run tests/client/chart/host-provider.spec.ts`。
- [ ] **Step 3: 实现**：`HOST_TIMEFRAMES` 换为 `Map<string, ProviderVenueInfo>`，加 `metaOf(id)`（裸 id → 最长 `_` 前缀 → `clientChartProviderOf`）；按 spec §3.6 改 `info`/`getSymbolInfo`/`listSymbols`/`getCalendar`/`getBars`/`getBarsProgressive`/`resolveSymbolIcon`。
- [ ] **Step 4: 运行确认通过**，并跑 `pnpm --filter dsh-invest run typecheck`。
- [ ] **Step 5: 提交** `git add ... && git commit -m "feat(client): host provider reads venue clock, capabilities and calendar"`

---

### Task 7: 推送链路的 `session`

**Files:**
- Modify: `packages/dsh-invest/src/shared/market-stream.ts`
- Modify: `packages/dsh-invest/src/client/chart/market-stream.ts`
- Modify: `packages/dsh-invest/src/host/feed/market-stream.ts`
- Modify: `packages/dsh-invest/src/host/feed/live.ts`
- Modify: `packages/dsh-invest/src/host/feed/live-registry.ts`
- Modify: `packages/dsh-invest/src/index.ts`（`liveForRoot.bars`、`liveSourceFor`）
- Test: `packages/dsh-invest/tests/client/chart/market-stream.spec.ts`、`packages/dsh-invest/tests/host/feed/market-stream.spec.ts`、`packages/dsh-invest/tests/host/feed/live.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  interface MarketStreamQuery { venue: string; ticker: string; timeframe: string; session?: 'regular' | 'extended' }
  interface StreamQuery { ticker: string; timeframe: string; session?: 'regular' | 'extended' }
  interface LiveQuery { venue: string; ticker: string; timeframe: string; session?: 'regular' | 'extended' }
  interface LiveKey { root: string; venue: string; ticker: string; timeframe: string; session?: 'regular' | 'extended' }
  ```
  浏览器 `subscribe` 帧新增可选 `session`；`'regular'` 与缺席在宿主侧归一到同一个键。

- [ ] **Step 1: 写失败的解析/客户端测试**：`parseMarketClientFrame` 接受 `session:'extended'`、拒绝 `session:'foo'`；客户端 `subscribe({...,session:'extended'})` 发出的帧含它。
- [ ] **Step 2: 运行确认失败**：`pnpm --filter dsh-invest exec vitest run tests/client/chart/market-stream.spec.ts`。
- [ ] **Step 3: 实现** wire 类型、解析、客户端查询类型。
- [ ] **Step 4: 写失败的宿主测试**：同一 venue/ticker/timeframe 的 `regular` 与 `extended` 订阅建**两条**上游（`live.subscribe` 调用两次），`session` 原样传给 `live`；`live.ts` 轮询回退把 `session` 传给 `bars`。
- [ ] **Step 5: 运行确认失败**：`pnpm --filter dsh-invest exec vitest run tests/host/feed/market-stream.spec.ts tests/host/feed/live.spec.ts`。
- [ ] **Step 6: 实现**：`keyOf` 归一 `session ?? 'regular'`；`market-stream` 把 `session` 放进 `sharedFor` 的 query；`live-registry` 键加 session；`live.ts` 的 `bars` 查询加 `session`；`src/index.ts` 的 `liveForRoot.bars` 把 `session` 转给 `feed.bars`。
- [ ] **Step 7: 运行确认通过**，提交 `git add ... && git commit -m "feat(feed): session-aware live subscriptions"`

---

### Task 8: 图表页注册整份 venue 元数据

**Files:**
- Modify: `packages/dsh-invest/src/client/components/chart-page.tsx:463`
- Test: 由 Task 6 的 `registerHostVenue` 单测覆盖；本 Task 以 `typecheck` 为门。

**Interfaces:**
- Consumes: `registerHostVenue`（Task 6）。
- Produces: `/sources` 到达时把 `source.venue` 整份登记，而不是只登记 `timeframes`。

- [ ] **Step 1: 改 import 与循环**：`registerHostTimeframes(source.venue.id, source.venue.timeframes)` → `registerHostVenue(source.venue)`；删掉不再使用的 import。
- [ ] **Step 2: typecheck**：`pnpm --filter dsh-invest run typecheck` 通过。
- [ ] **Step 3: 提交** `git add ... && git commit -m "feat(client): register whole venue metadata from /sources"`

---

### Task 9: 腾讯 A 股时钟（模板）

**Files:**
- Modify: `integrations/dsh-invest-provider-tencent-finance/src/host/venue.ts`
- Test: `integrations/dsh-invest-provider-tencent-finance/tests/venue.spec.ts`

**Interfaces:**
- Produces: `tencentVenue().clock` = `{ timezone:'Asia/Shanghai', sessions:[{open:'09:30',close:'11:30'},{open:'13:00',close:'15:00'}] }`。

- [ ] **Step 1: 写失败测试**：`expect(tencentVenue().clock).toEqual({...})`。
- [ ] **Step 2: 运行确认失败**：`pnpm --filter dsh-invest-provider-tencent-finance exec vitest run tests/venue.spec.ts`。
- [ ] **Step 3: 实现**：在返回对象里加 `clock`；文件头注明「连续竞价 09:30–11:30 / 13:00–15:00，不含集合竞价」。
- [ ] **Step 4: 运行确认通过**，提交 `git add ... && git commit -m "feat(tencent): declare A-share trading clock"`

---

### Task 10: 上交所 / 深交所 / 东方财富时钟

**Files:**
- Modify: `integrations/dsh-invest-provider-sse/src/host/venue.ts`
- Modify: `integrations/dsh-invest-provider-szse/src/host/venue.ts`
- Modify: `integrations/dsh-invest-provider-eastmoney/src/host/venue.ts`
- Test: 各自的 `tests/venue.spec.ts`

**Interfaces:**
- Produces: 三个 venue 的 `clock` 与 Task 9 相同（A 股时段；ETF 同时段）。

- [ ] **Step 1: 写三个失败测试**（各自断言同一个 clock 对象）。
- [ ] **Step 2: 运行确认失败**：三个包各跑一次 `tests/venue.spec.ts`。
- [ ] **Step 3: 实现**：三处返回对象各加同样的 `clock`。
- [ ] **Step 4: 运行确认通过**，提交 `git add ... && git commit -m "feat(providers): declare A-share clock for sse/szse/eastmoney"`

---

### Task 11: FMP 美股时钟

**Files:**
- Modify: `integrations/dsh-invest-provider-fmp/src/host/venue.ts`
- Test: `integrations/dsh-invest-provider-fmp/tests/venue.spec.ts`

**Interfaces:**
- Produces: `createFmpVenue(...).clock` = `{ timezone:'America/New_York', sessions:[{open:'09:30',close:'16:00'}] }`；**不声明 extended**（FMP 的盘前盘后是否返回未核实，不猜）。

- [ ] **Step 1: 写失败测试**（断言 clock，且 `extended` 为 `undefined`）。
- [ ] **Step 2: 运行确认失败**。
- [ ] **Step 3: 实现**。
- [ ] **Step 4: 运行确认通过**，提交 `git add ... && git commit -m "feat(fmp): declare US equity clock"`

---

### Task 12: 长桥按标的时钟

**Files:**
- Modify: `integrations/dsh-invest-provider-longbridge/src/host/venue.ts`
- Test: `integrations/dsh-invest-provider-longbridge/tests/venue.spec.ts`

**Interfaces:**
- Produces: `createLongbridgeVenue().clockOf('700.HK')` = `{timezone:'Asia/Hong_Kong',sessions:[{open:'09:30',close:'12:00'},{open:'13:00',close:'16:00'}]}`；`AAPL.US` = `{timezone:'America/New_York',sessions:[{open:'09:30',close:'16:00'}]}`；`D05.SG` = `{timezone:'Asia/Singapore',sessions:[{open:'09:00',close:'12:00'},{open:'13:00',close:'17:00'}]}`；非法标的返回 `undefined`（不抛）。

- [ ] **Step 1: 写失败测试**（三个市场 + 一个非法标的）。
- [ ] **Step 2: 运行确认失败**。
- [ ] **Step 3: 实现**：`clockOf` 复用 `normalizeLongbridgeSymbol` + `marketOfSymbol`，`try/catch` 折成 `undefined`。
- [ ] **Step 4: 运行确认通过**，提交 `git add ... && git commit -m "feat(longbridge): per-market trading clock"`

---

### Task 13: 加密标的图标

**Files:**
- Modify: `integrations/dsh-invest-provider-binance/src/host/venue.ts`
- Modify: `integrations/dsh-invest-provider-ccxt/src/host/venue.ts`
- Test: `integrations/dsh-invest-provider-binance/tests/venue.spec.ts`、`integrations/dsh-invest-provider-ccxt/tests/venue.spec.ts`（若无则新建）

**Interfaces:**
- Produces: 两个包的 venue 返回对象与 ccxt 动态 venue 都带 `symbolIcon: 'https://crypto-icons.ledger.com/{base}.png'`。

- [ ] **Step 1: 写失败测试**：binance 三个 venue 与 ccxt 的 venue 工厂都断言 `symbolIcon`。
- [ ] **Step 2: 运行确认失败**。
- [ ] **Step 3: 实现**。
- [ ] **Step 4: 运行确认通过**，提交 `git add ... && git commit -m "feat(providers): declare crypto symbol icons"`

---

### Task 14: 文档与 CHANGELOG

**Files:**
- Modify: `docs/architecture/17-data-source-plugins.md`（§4 契约）
- Modify: `docs/architecture/06-plugin-contract.md`（U-12 记录选 A）
- Modify: `packages/dsh-invest/CHANGELOG.md`（Unreleased / Added）
- Modify: 各 provider 的 `CHANGELOG.md` 与 `README.md`（至少 tencent 的契约块）

**Interfaces:** 无代码。

- [ ] **Step 1: `17 §4` 加一节「时钟、日历、能力与图标」**：照 spec §3 写 `Venue.clock/clockOf/symbolIcon` 与 wire 字段；写明「feed 时钟默认周末休市，lake 的 holidays 必须显式列周末，两套口径不合并」。
- [ ] **Step 2: `06` 的 U-12 改成已裁决**：2026-11-05 选 A；`create` 保持退役，理由红线 2。
- [ ] **Step 3: 核心 CHANGELOG Unreleased/Added** 写一条：图表恢复时段/日历/能力/图标；落盘布局不变，非 regular 不落盘。
- [ ] **Step 4: 各 provider CHANGELOG/README** 各加一行 clock/icon；tencent README 的 `Venue` 代码块加 `clock`。
- [ ] **Step 5: 提交** `git add ... && git commit -m "docs: record venue clock and calendar contract"`

---

### Task 15: 下线 binance 的浏览器半

**Files:**
- Delete: `integrations/dsh-invest-provider-binance/src/client/index.ts`
- Delete: `integrations/dsh-invest-provider-binance/tests/client.spec.ts`
- Modify: `integrations/dsh-invest-provider-binance/package.json`（`exports['./client']`、`dsh.client`、`files`、devDependency `@luxalgo/vela`）
- Modify: `integrations/dsh-invest-provider-binance/scripts/build.mjs`
- Modify: `integrations/dsh-invest-provider-binance/scripts/verify-pack.mjs`
- Modify: `integrations/dsh-invest-provider-binance/THIRD-PARTY-NOTICES.md`
- Modify: `integrations/dsh-invest-provider-binance/README.md`
- Modify: `pnpm-lock.yaml`（由 `pnpm install` 生成）

**Interfaces:** 包只导出 `"."`；`cordis.patch.yml` 已经是 host-only，不改。

- [ ] **Step 1: 删除 client 源与测试**，确认没有别的文件 import `src/client/index.ts`（`grep -rn "client/index" integrations/dsh-invest-provider-binance`）。
- [ ] **Step 2: 改清单**：删 `exports['./client']`、`dsh.client`、`files` 里的 `lib/client.js`、`devDependencies['@luxalgo/vela']`。
- [ ] **Step 3: 改构建**：`scripts/build.mjs` 只构建 `src/index.ts → lib/index.js`，删 client banner/footer/`BinanceProvider` 标记检查与两段日志；`scripts/verify-pack.mjs` 删 `./client`、`dsh.client`、`lib/client.js` 的断言与 pack 期望。
- [ ] **Step 4: 改第三方声明与 README**：删 Vela 的 NOTICE 段与版本行；README 删 client 半描述。
- [ ] **Step 5: 更新锁文件与构建**：`pnpm install`（只应出现 binance importer 的 `@luxalgo/vela` 移除）；`pnpm --filter dsh-invest-provider-binance run check:all`。
- [ ] **Step 6: 提交** `git add ... && git commit -m "chore(binance): drop retired browser provider half"`

---

## 执行顺序与依赖

1 → 2 → 3 → 4/5（可并行） → 6 → 7 → 8 → 9/10/11/12/13（可并行） → 14 → 15。

Task 6 依赖 Task 3 的 `VenueSymbol.clock` 与 Task 4 的路由；Task 7 依赖 Task 5 的 `FeedQuery.session`。Task 13 与 Task 15 都改 binance 包：先做 13（venue 图标），再做 15（删 client 半），避免在删除后还要改 `src/client`。

## 完成判据

- [ ] Task 1-15 全部勾选并提交。
- [ ] `pnpm --filter dsh-invest run typecheck` 通过。
- [ ] 受影响测试全绿：`tests/shared/venue-clock.spec.ts`、`tests/host/sources/registry.spec.ts`、`tests/host/feed/session.spec.ts`、`tests/host/feed/plugin-venue.spec.ts`、`tests/host/feed/route.spec.ts`、`tests/host/feed/feed.spec.ts`、`tests/host/feed/market-stream.spec.ts`、`tests/host/feed/live.spec.ts`、`tests/client/settings-api.spec.ts`、`tests/client/chart/host-provider.spec.ts`、`tests/client/chart/market-stream.spec.ts`、`tests/host/handler.spec.ts`。
- [ ] 受影响 provider 包的 `typecheck` + `tests/venue.spec.ts` 全绿。
- [ ] `pnpm --filter dsh-invest-provider-binance run check:all` 通过。
- [ ] 不跑全量 `check:all`（AGENTS）。

---

## 追加（2026-11-05，用户要求补齐剩余可选面）

- **`ProviderInfo.displayName`**：`/sources` 的 `venue.displayName` 带双语 label；客户端 `registerHostVenue(info, locale)` 在登记时选定一个字符串，`info()` 返回它。设置里的自定义源/交易所派生源也按 label 补展示名。
- **`ProviderInfo.requiresApiKey`**：`Venue.requiresApiKey` → `/sources` → `info()`；FMP 与长桥声明为 true（值始终由宿主设置/凭据面持有）。
- **`capabilitiesFor(ticker)`**：`Venue.capabilitiesFor` 经 `/symbol` 的 `capabilities` 下发；客户端在 `getSymbolInfo` 时缓存，之后同步返回，缺省回退 venue 级。
- **`holidays`**：A 股（沪深 2026 安排）、美股（NYSE 2026）、港股（HKEX CT/075/25）、新加坡（MOM 2026）写进各 provider 的 clock；半日市不建模。
- **明确非目标**：`configure()` 仍是空操作（客户端没有凭据/代理可配）；FMP 用官方 image-stock 图标，A 股/港股没有可靠图标源，`resolveSymbolIcon` 继续返回 undefined。
