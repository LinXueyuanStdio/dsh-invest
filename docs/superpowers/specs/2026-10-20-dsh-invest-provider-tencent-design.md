# dsh-invest-provider-tencent 设计

> 日期：2026-10-20 · 状态：待评审
> 读者：接手的 builder。凡是「这是谁定的」都标来源：**【用户】**= 提问方当场拍的；
> **【我的判】**= 我代拍的；**【实测】**= 我当场对线上端点发了请求。

---

## 0 · 一句话

新建 `dsh-invest-provider-tencent`：一个只有 host 半的包，向核心的 `investSources`
注册一个 **venue `tencent`**（A 股 / 指数 K 线，前复权）。核心不认识腾讯；缺了这个包，
图表里就没有 `TENCENT.HOST`，自选里 `tencent:600519` 只会是一行明确的失败说明。

## 1 · 为什么

- 【用户】要求：增加 `dsh-invest-provider-tencent` 腾讯的 A 股数据源，**图表 + 自选完整闭环**。
- 核心今天**没有**第三方 venue 的注册缝。`createVenues()` 只认
  `BUILTIN_FACTORIES` + 用户自定义 URL 模板（`src/host/feed/venues.ts:463`），
  而 `investSources` 只存展示元数据（`src/host/sources/registry.ts`），
  接不进取数。照 [`docs/market/06-provider-plugin-contract.md`](../../market/06-provider-plugin-contract.md)
  的说法，这是「装上但没数据」的假成功。
- 腾讯的公开行情端点是 B 类源（`credentials: 'none'`）：无需 API_KEY，不需要
  [D-18](../../architecture/17-data-source-plugins.md#d-18) 的凭据面。它适合当第一个
  「一个源一个包」的真实样例。

⇒ 本设计**必须先补核心的 venue 注册缝**，再交付腾讯包。缝要窄：只加「插件自述一个
venue」这一件事，不碰 `host/providers/**` 那套尚未接线的旧契约层，也不做插件级启停。

## 2 · 目标 / 非目标 / 反目标

### 目标（按交付顺序）

1. **核心注册缝**：`investSources.register()` 可带一个 host-only 的 `Venue`；
   `/sources` 只投影可过 wire 的元数据；`createVenues()` 合并插件 venue；
   HostFeed 按注册表变化重建。
2. **腾讯包**：`tencentVenue()` 实现 `request` / `parse` / `accepts`；
   `apply()` 动态注入 `investSources` 并注册。
3. **图表**：`/sources` 带回 `timeframes`；图表页注册 `TENCENT.HOST`，
   `TENCENT.HOST:600519` / `TENCENT.HOST:sh600519` 能画出 K 线。
4. **自选**：`tencent:600519` 能手动加入、能读到价、点行切图到 `TENCENT.HOST`。
5. **可验证**：单测（符号、请求、解析、注册）+ 核心既有链全绿 + 一次真实端点核对。

### 非目标（v1 明确不做）

- **不做实时逐笔 / 盘口 / 分时图**。只做 Vela 需要的 OHLCV K 线；`qt.gtimg.cn`
  的 GBK 报价不接（它只服务自选的「最新价」，而自选的最新价来自 1 分钟 K 线）。
- **不做财务数据、板块、龙虎榜、资金流**。
- **不做交易通道**。腾讯没有 A 股交易 API；`kind: 'broker'` 不适用。
- **不做自选目录搜索**。A 股标的靠手动输入 / TradingView 导入加入；
  「添加标的」仍是 crypto 目录。
- **不做插件 venue 的启停开关 / 设置页代理行**。装了就有，卸了就消失；
  代理走全局设置（`settings.proxy`）。
- **不做 A 股交易日历 / 集合竞价 / 半日市模型**。日线时间戳取 UTC 日界，
  和 HostFeed/自选既有的日界假设一致；非交易日靠「最后一根日线 + stale」回答。

### 反目标（出现就算失败）

- **装上了但没数据、也没报错**。
- **图表显示 4 小时周期**，但腾讯没有 4 小时接口。
- **把 `tencent:000001` 静默说成上证指数**（它必须是平安银行 `sz000001`）。
- **拿 `sh000001` 的上证指数价格冒充 `sz000001` 的平安银行价格**。
- **在周末 / 收盘后把自选整行变成错误**；正确行为是「最后一根日线 + stale」。

## 3 · 已定决策

| # | 决策 | 来源 |
|---|---|---|
| D1 | 包名 `dsh-invest-provider-tencent`，只有 host 半，MIT | 【用户】+【我的判】 |
| D2 | venue id / provider id 都是 `tencent`；图表写作 `TENCENT.HOST`，自选写作 `tencent:600519` | 【我的判】（跟 `binance` 的命名一致） |
| D3 | 核心扩 `investSources` 的**注册形状**，不新增第二个注册方法 | 【我的判】（沿用 [gateio 设计 §5.2](./2026-10-19-gateio-provider-design.md) 的收窄版） |
| D4 | 插件 venue 无设置开关：装了即启用，卸了即消失 | 【我的判】（v1 不引入 `settings.plugins`） |
| D5 | 代理：插件 venue 使用全局 `settings.proxy` | 【我的判】（没有 per-venue 设置面） |
| D6 | 前复权（`qfq`），不是不复权 / 后复权 | 【我的判】（图表最常用；复权方式只能有一个默认） |
| D7 | 日线时间戳 = 该交易日的 `00:00 UTC` | 【我的判】（见 §4.4 的时区约束） |
| D8 | 周期 = `1/5/15/30/60/D/W/M`；**不含 `240`** | 【实测】腾讯只有 m1/m5/m15/m30/m60 + day/week/month |
| D9 | 自选日线窗口从 2 天放宽到 **30 天 + limit 40**；「必须有今天」的判据去掉，改成「必须有两根」，非今日的最后一根标 stale | 【我的判】（A 股不是 24/7；见 §5.7） |

## 4 · 腾讯端点事实（2026-10-20 实测）

### 4.1 日 / 周 / 月 K 线

```
GET https://web.ifzq.gtimg.cn/appstock/app/fqkline/get
    ?param=<symbol>,<day|week|month>,<start>,<end>,<count>,<qfq|hfq>
```

- `<symbol>`：`sh600519` / `sz000001` / `bj430047` / `sh000001`（指数）。
- 响应：`{ code: 0, data: { <symbol>: { qfqday: [...], qt: {...}, ... } } }`。
  指数 / 无复权数据时 key 是 `day` / `week` / `month`（没有 `qfq` 前缀）。
- 每行：`[date, open, close, high, low, volume]`（**不是 OHLC 顺序**，第 2 列是 close）。
- **所有数字都是字符串**（`"1286.000"`）。解析必须接受非空数字字符串；空串 / `"-"` / 缺列
  才抛错。这是本包自己的 `numberOf`，不 import 核心的运行期函数。
- `date` 是 `YYYY-MM-DD`；周/月线的日期是该周期最后一个交易日。
- `volume` 的单位是**手**（1 手 = 100 股）。
- `count` 只是提示：`count=2` 实测返回 3 行；不要依赖精确根数。
- 实测日期窗口有效：`param=sh600519,day,2026-10-15,2026-10-17,2,qfq` 返回 10-15、10-16 两根。
- 未知代码返回 `200` + 空数组（`data.sh999999.day = []`），不是 4xx。

### 4.2 分钟 K 线

```
GET https://ifzq.gtimg.cn/appstock/app/kline/mkline
    ?param=<symbol>,<m1|m5|m15|m30|m60>,,<count>
```

- 响应：`data.<symbol>.<m5> = [[...], ...]`。
- 每行：`[YYYYMMDDHHMM, open, close, high, low, volume, {}, ...]`，数字同样是字符串。
- **只返回最近 count 根**，没有 `from/to` 参数；分钟窗口只能靠 count 近似。
  所以 `from/to` 在分钟周期上**不生效**：返回的是「最近 N 根」，不是「请求的那段」。
  这是 v1 已知限制，UI 的分钟图只承诺最新一段；不要假装支持历史分钟窗口。
- 指数同样支持（`sh000001` 的 `m5` 有数据）。
- ⚠️ **主机用 `https://ifzq.gtimg.cn`（没有 `web` 前缀）**：`web.ifzq.gtimg.cn`
  的 `mkline` 实测 301 到 `web3.ifzq.gtimg.cn`（该主机在当前网络 TLS 失败），
  而 `ifzq.gtimg.cn` 对 `fqkline` 与 `mkline` 都是 200。两个端点共用这个 origin。

### 4.3 符号规则（实测代码 + 参照原型）

`/Users/lxy/.../.tmp/wl/03-core.js:162` 的 `normalizeSymbol` 与交易所前缀规则一致：

| 输入 | 归一化 | 说明 |
|---|---|---|
| `sh600519` / `SH600519` | `sh600519` | 显式前缀优先 |
| `600519` | `sh600519` | `6` / `9` 开头 → 上交所 |
| `000001` | `sz000001` | `0` / `3` 开头 → 深交所（**平安银行**） |
| `430047` | `bj430047` | `4` / `8` 开头 → 北交所 |
| `sh000001` | `sh000001` | 显式前缀 → **上证指数**（与 `000001` 不同） |
| `BTCUSDT` | 拒绝 | 不是 6 位 A 股代码 |

### 4.4 时区（必须固定的两条）

- 分钟时间戳是**北京时间**（`202610201500` = 2026-10-20 15:00 +08:00），必须按
  `+08:00` 解析，不能按服务器本地时区。
- 日线时间戳固定为该交易日的 `00:00 UTC`。理由：`HostFeed` / 自选把日界对齐到
  UTC 日（`floor(now / DAY) * DAY`），而自选用 `lastDaily.time < today` 判断
  「今天有没有日线」。香港/上海零点（16:00Z 前一天）会让每个交易日都被判成
  「缺少今日」，整行自选失败。用 UTC 日界后，日期字符串不变，图的日线轴也不变。

### 4.5 限速 / ToS

公开端点，**借用的**，没有 SLA。上游 429 由 `HostFeed` 折成 `rate-limited`；
本包不自带限速器（与 Binance / Coinbase / Hyperliquid 三个内置 venue 一致，
全局限速留给后续的 provider 出站层）。

## 5 · 核心要改什么（窄缝）

### 5.1 可过 wire 的 venue 元数据（`src/shared/sources.ts`）

```ts
export interface ProviderVenueInfo {
  readonly id: string;
  readonly timeframes: readonly string[];
  readonly maxLimit: number;
}

export interface PluginSourceInfo {
  // …现有字段不动
  /** 有它 = 这条源能取数；wire 上只有这份投影，不带函数。 */
  readonly venue?: ProviderVenueInfo;
}
```

### 5.2 注册表（`src/host/sources/registry.ts`）

```ts
export type SourceRegistration = Omit<PluginSourceInfo, 'venue'> & {
  /** host-only：request/parse/accepts 不参与 wire。 */
  readonly venue?: Venue;
};

export interface InvestSourcesRegistry {
  register(source: SourceRegistration): () => void;
  /** 展示用投影（venue 只留元数据）。 */
  list(): readonly PluginSourceInfo[];
  /** 取数用（host 内部）。 */
  venues(): readonly Venue[];
  /** 当注册表变化时改变；HostFeed 的缓存签名读它。 */
  signature(): string;
}
```

规则：

1. `venue.id` 不能是内置 provider id（`BUILTIN_PROVIDERS` 里已有的）。
2. 同一次注册里 `venue.id` 与 `source.id` 不必相同（本项目相同）；同一注册表内
   `venue.id` 不能重复。
3. `list()` 投影 `venue: { id, timeframes, maxLimit }`，**绝不把 Venue 对象塞进
   `JSON.stringify`**（函数会被静默丢掉，表现是「看得见、取不到」）。
4. disposer 同时移除元数据与 venue；`signature()` 对 `(id, venue.id)` 排序后拼接。

### 5.3 合并进 `createVenues`（`src/host/feed/venues.ts`）

```ts
export function createVenues(
  settings: InvestSettings,
  pluginVenues: readonly Venue[] = [],
): Venue[];
```

顺序：内置（启用）→ 自定义（启用）→ 插件；按 id 去重，先到的胜出。插件 venue
冲突时它只是不生效，**不抛**（一条坏插件不该让所有行情取不到）。

### 5.4 `Venue.accepts`（新增可选方法）

```ts
readonly accepts?: (ticker: string) => boolean;
```

`HostFeed` 在 `normalizeQuery` 里调用；`false` → `not-covered`（404）。
抛错也按 `false` 处理（插件 bug 只能少一只票，不能把路由打成 500）。
这样 `tencent:BTCUSDT` 得到的是「没有这个标的」，而不是一个 200 的空数组。

### 5.5 HostFeed 与运行时

- `createHostFeedFor(settings, options)` 增加 `pluginVenues?: readonly Venue[]`；
  venue 没有 `hostProviderOf` 配置时，代理退回 `settings.proxy`（原来这里是非空断言）。
- `createInvestRuntime` 增加 `pluginVenues?: () => readonly Venue[]` 与
  `venueSignature?: () => string`；feed 缓存签名 = `JSON.stringify(settings)` +
  `venueSignature()`。插件晚注册 ⇒ 下一次取数重建 HostFeed。
- `src/index.ts` 的 `apply` 把 `() => sourceRegistry.venues()` 传给运行时。

### 5.6 图表客户端

- `host-provider.ts` 增加 `registerHostTimeframes(venueId, timeframes)`：
  模块级 `Map`，`info().supportedTimeframes` 先查内置表，再查它，最后 `[]`。
- `chart-page.tsx` 在设置读取的同一个 effect 里并联 `listSources()`：
  - 失败只当作「没有插件源」（不覆盖 settingsError，不挡图）；
  - 对每个 `source.venue` 调 `registerHostTimeframes`；
  - `providerIdsOf(settings, sources)` 追加 `source.venue.id`；
  - 保存设置后的 `ensureProviders` 也带上这些 id（用 ref 保存 sources）。
- `createVelaProviders` 不用改：它已经按 id 生成 `<id>.host`。
- ⚠️ **`activeProvider` 不能承载插件 venue**（评审发现的实际 bug）：
  `normalizeActive` 只认内置/自定义/直连，`activeProvider: 'tencent'` 会被规整回
  `binance`。而 chart-page 的文档同步 effect 会把文档 provider 写进草稿；一次
  「只改代理」的保存就会拿规整后的 `binance` 重算标的，把
  `TENCENT.HOST:600519` 变成 `BINANCE.HOST:600519USDT`。
  修法（**不改 `normalizeSettings`**）：
  - 文档同步 effect 只把**设置里认识的** provider 写进草稿；插件 venue 不写；
  - `saveSettings` 先记 `previous.activeProvider` 与 `next.activeProvider`；
    用户**没有显式换源**时，标的的 provider 取当前文档的 provider（插件 venue 得以保留）；
    显式换源时才用 `saved.activeProvider`。
  - `tickerForProvider('tencent', ticker)` 走「不认识的 provider 原样返回」，
    不做 `USDT` 之类的拼接。
  这样 `activeProvider` 仍是「内置/自定义/直连」的偏好，插件 venue 由文档标的表达。

### 5.7 自选（核心）

- `assetOf` 对未知 venue 已经返回 `stocks`，`marketOf` 返回 `spot`：**不改**。
- ⚠️ **`feed-quotes.ts` 的日线窗口必须放宽**（评审发现的硬阻塞）：
  现在是 `[today-DAY, today+DAY]` + `limit:3`。周一 / 节后第一天 / 每天盘前，
  这个两天窗口里只有一根日线，`previousDaily === undefined` 必然抛
  「日线窗口不完整」——M4 的「周末/盘前不是错误」根本过不了。
  放宽成 **`[today-30*DAY, today+DAY]` + `limit:40`**：
  - 30 天覆盖春节等长假，窗口里至少有两根交易日线；
  - Binance 的 `limit` 从 `startTime` **往后**数，40 根足够跨过 30 天窗口到达今天，
    所以最后两根仍是「今天 + 上一交易日」；这一点与原来的 2 天窗口不同，必须在
    注释里写清（否则下一个人会以为 `limit` 只是「要几根」）。
  - Tencent 的日期范围 + `count` 是「范围里的交易日」，最后两根同样是最近两个交易日。
- 判据（D9）：

```ts
if (previousDaily === undefined) throw new Error(`${venue}:${ticker} 日线窗口不完整(缺少上一交易日)`);
const latestSessionIsToday = lastDaily.time >= today;
// ...
stale: !latestSessionIsToday || lastMinute === undefined || fetchedAt - asOf > QUOTE_LIVE_WINDOW_MS
```

周末 / 盘前：最后一根日线是上一交易日，价格与涨跌仍正确，但标 `stale`。
`feed-quotes.spec.ts` 要补两条：周一窗口（只有上一交易日）返回报价且 stale；
30 天窗口 + limit 40 的请求参数。

## 6 · 新包 `dsh-invest-provider-tencent`

```
packages/dsh-invest-provider-tencent/
├─ package.json              name=dsh-invest-provider-tencent, license=MIT,
│                            peerDependencies: { dsh-invest: workspace:^ }
├─ cordis.patch.yml          insert: id/name = dsh-invest-provider-tencent
├─ README.md LICENSE THIRD-PARTY-NOTICES.md
├─ scripts/build.mjs         只构建 lib/index.js（无 client 半）
├─ scripts/verify-pack.mjs   清单 + tarball 内容
├─ src/index.ts              apply(ctx) → 动态注入 investSources
├─ src/shared/descriptor.ts  id / label / description / baseUrl / timeframes
├─ src/host/symbol.ts        tencentSymbolOf(raw)
├─ src/host/parse.ts         parseDaily / parseMinute（纯函数，可单测）
├─ src/host/venue.ts         tencentVenue(baseUrl)
├─ src/shared/register.ts    registerSource(ctx, source)
└─ tests/                    symbol / parse / venue / register
```

依赖纪律：`dsh-invest` 只在 `peerDependencies` + `devDependencies`（`workspace:`），
**绝不**进 `dependencies`；产物里不出现运行期 `import 'dsh-invest'`。

### 6.1 `Venue` 实现要点

- `id/provider`: `tencent`；`maxLimit: 320`（腾讯一次最多给约 320 根）；
  `notCoveredStatus: []`（形状不对靠 `accepts` 拦；形状对但代码不存在由 `qt.<sym>`
  空数组判成可读错误，见 §6.1）。
- `timeframes`: `['1','5','15','30','60','D','W','M']`。
- `accepts(ticker)`: `tencentSymbolOf(ticker) !== undefined`。
  形状不对（`BTCUSDT`、7 位数字）→ 404 `not-covered`；形状对但不存在
  （`sh999999`）→ `qt.<sym>` 空数组 → `upstream-error`「代码可能不存在」，
  不能只说「上游挂了」。代码存在而区间没有交易日不是错误（见下面 parse 一节）。
- `request(query)`：
  - 日/周/月：`/appstock/app/fqkline/get?param=<sym>,<period>,<start>,<end>,<limit>,qfq`；
    `start` / `end` 用 `toISOString().slice(0,10)`（UTC 日界，见 §4.4）。
  - 分钟：`/appstock/app/kline/mkline?param=<sym>,m<tf>,,<limit>`（忽略 from/to，见 §4.2）。
  - 两个端点共用 origin `https://ifzq.gtimg.cn`（见 §4.2 的 301 实测）。
- `parse(payload)`：按 §4.1 / §4.2 的列序读；本包自带 `numberOf`：
  - 接受有限数与非空数字字符串（上游全是字符串）；
  - 空串、`"-"`、缺列、布尔、`null` → 抛错（不补 0）；
  - 升序去重自己实现（不 import 核心的运行期 `normalizeBars`，构建闸禁止
    `lib/index.js` 运行期 import `dsh-invest`）。
- 空数组分两种，靠同一包络里的 `qt.<sym>` 区分（2026-11-14 补裁）：
  - `qt.<sym>` 是空数组 → 上游不认识这个代码 → 抛可读错误
    （「代码可能不存在」）；
  - `qt.<sym>` 非空 → 代码存在、只是这段区间没有交易日（上市前 / 长假 / 停牌）
    → **返回空数组**，不是错误。Vela 的回溯分页会请求上市日之前的窗口，那一页
    返回空是正常终止条件；报 502 会让已画出的整批 K 线被丢掉（688836 日线只剩
    1 根的现场）。
- `code !== 0` / 缺 `data.<sym>` / 缺对应的 K 线数组 → 抛可读错误。

### 6.2 类型从哪来（评审问题）

核心产物没有 `.d.ts`，但 pine/watchlist 的先例是 `tsconfig.json` 的
`paths: { "dsh-invest": ["../dsh-invest/src/index.ts"] }` + `import type`。
本包照抄，并要求核心 `src/index.ts` 补四个**类型**导出：

```ts
export type { FeedBar } from './host/feed/index.ts';
export type { Venue, VenueInit, VenueQuery } from './host/feed/venues.ts';
```

只导出类型，不新增任何运行期入口；`lib/index.js` 里不会因此多一行代码。
注册表那一面用局部结构类型（照 pine 的 `EngineRegistryLike`），不把核心的
`InvestSourcesRegistry` 拉进公共契约。

## 7 · 自选的手动加入（watchlist 包）

`AddSymbolDialog` 增加一个**手动输入行**：

- 接受 `venue:ticker`（如 `tencent:600519`），也接受裸 A 股代码
  （`600519` / `sh600519` → `tencent:<code>`）。
- 有 `groupId` 时直接调 `props.onAdd([{ instrumentId, groupId }])`，成功清空输入；
  失败沿用对话框现有的错误提示。
- 不做静默归一化之外的猜测：`600519` 是上交所，`000001` 是深交所（§4.3）。
- `tradingview.ts` 的 `VENUES` 增加 `SSE` / `SZSE` / `BSE` → `tencent`，
  于是 TradingView 导出的 `SSE:600519` 能直接导入。
- **不把 `cn:` 别名到 `tencent`**：`cn:600519` 是仓库既有文档/测试里的示例 id，
  不是已注册的 venue；静默别名会给同一只票造出第二个身份。用户可见的示例
  （`dsh-invest-watchlist/src/host/tools.ts` 的工具描述）改成 `tencent:600519`。
- **手动输入不做「tencent 是否已安装」的前置门**：装了没有由这一行自己的行情
  失败说明回答；为它再拉一次 `/sources` 会把一个纯输入框绑到异步注册表上，
  而失败文案已经能说清「没有这个 venue」。裸 6 位代码默认补 `tencent:`，
  这是 v1 唯一的内置 A 股约定，写在输入框的 placeholder 里。

## 8 · 里程碑

| # | 交付 | 依赖 |
|---|---|---|
| **M1** | 核心：`ProviderVenueInfo` / 注册表 `venues()` / `signature()` / `createVenues` 合并 / `accepts` / 运行时签名 | — |
| **M2** | 新包：符号、解析、venue、注册、构建与打包验证 | M1 |
| **M3** | 图表：`/sources` 带 venue、`registerHostTimeframes`、chart-page 并联 sources | M1 |
| **M4** | 自选：日线判据放宽、手动输入、TradingView 前缀 | M2 |
| **M5** | 根 `build:all`/`check:all`、文档、真实端点核对 | M1–M4 |

## 9 · 验收（每条都必须是可断言的文本/状态）

### M1

- [ ] `investSources.register({ id:'x', label:'X', venue })` 后
      `list()` 不含函数、`venues()` 含 venue。
- [ ] `list()[0].venue` 只有 `{ id, timeframes, maxLimit }`。
- [ ] `createVenues(DEFAULT_SETTINGS, [tencentVenue()])` 末尾出现 `tencent`。
- [ ] 同 id 的插件 venue 被去重，不抛。
- [ ] `feed.bars({ venue:'tencent', ticker:'BTCUSDT' })` → `not-covered`（`accepts` 挡）。
- [ ] `tencent` 对形状合法但不存在的代码（`sh999999`）返回 `upstream-error`，
      文案同时提到「代码可能不存在 / 区间没有交易日」。
- [ ] 插件晚注册后，同一个 runtime 的下一次 `feed()` 能看到新 venue。

### M2

- [ ] `tencentSymbolOf('600519') === 'sh600519'`；`'000001' → 'sz000001'`；
      `'sh000001'` 保持 `sh000001`；`'BTCUSDT' → undefined`。
- [ ] 日线 fixture（数字全为字符串）的 `[date, open, close, high, low, volume]`
      映射成 `time=UTC 日界`、`open/close/high/low` 不串列；相邻两根满足「前收 = 后开」。
- [ ] 分钟 fixture 的北京时间解析正确；`m60` 的时间是 `15:00 +08:00`。
- [ ] 空串 / `"-"` / 缺列 / 非对象响应都抛可读错误。
- [ ] `request` 的日线 URL 带 UTC 日期；分钟 URL 忽略 `from/to`。
- [ ] origin 是 `https://ifzq.gtimg.cn`（没有 `web` 前缀）。
- [ ] `apply(fakeCtx)` 在服务缺席、形状不符、重复注册三种情况下都只告警不抛。

### M3

- [ ] `/sources` 里出现 `tencent`，`venue.timeframes` 是八档。
- [ ] `TENCENT.HOST:SH600519` 能画出日线；`TENCENT.HOST:600519` 同样。
- [ ] 周期选择器里没有 `4 小时`。
- [ ] 相邻两根日线「前收 = 后开」。
- [ ] 打开 `TENCENT.HOST:600519` 后只改代理保存：标的仍是 `TENCENT.HOST:600519`，
      不会变成 `BINANCE.HOST:600519USDT`；显式「设为当前」才换源。

### M4

- [ ] 手动输入 `tencent:600519` 能加入自选；行上有价、有涨跌。
- [ ] 点行切到 `TENCENT.HOST:600519`。
- [ ] 周末 / 周一盘前：报价仍显示最后一根日线的价格，状态是 stale，不是错误；
      日线请求的窗口是 30 天、`limit` 是 40。
- [ ] TradingView 导入 `SSE:600519` 得到 `tencent:600519`。
- [ ] `cn:600519` **不**被别名成 `tencent:600519`（仍是明确的失败）。

### M5

- [ ] 根 `pnpm run check:all` 绿（含新包）。
- [ ] `pnpm --filter dsh-invest-provider-tencent run verify:pack` 绿。
- [ ] 一次真实端点核对：`sh600519` 日线、`sh000001` 日线、`m5` 分钟线。

## 10 · 留给 builder 的

1. 新包的文件拆分粒度（`parse.ts` / `venue.ts` / `symbol.ts` 已给最小集）。
2. `maxLimit` 取 320 还是更小；`count` 的实测偏差（多一根）是否需要主动 slice。
3. 手动输入行的视觉位置（搜索栏下方 / 详情面板底部）与失败文案。
4. 是否给 `tencent` 增加一个 `order` 排序值（我按 10 写）。
5. `THIRD-PARTY-NOTICES.md` 的具体条目（本包无第三方代码，只写数据来源与 ToS）。

## 11 · 与既有契约文档的偏离

- [`docs/market/06-provider-plugin-contract.md`](../../market/06-provider-plugin-contract.md)
  要求 `ProviderPluginDescriptor` 带 `kind` / `freshness` / `credentials` / `limits` /
  `coverage`。本设计**不实现**这五个字段：它们服务「全市场格子表」与凭据分级，
  而本包只填 A 股这一格。腾讯是 `credentials: 'none'` 的公开源，不参与 coverage 记账。
  将来做覆盖率面板时，`tencent` 会显示成「未声明的源」，而不是「已覆盖」。
- [gateio 设计](./2026-10-19-gateio-provider-design.md) §5.4 的 `settings.plugins`
  与 per-venue 代理：本设计不做（D4/D5）。腾讯是公开源，没有主网/测试网两套 key，
  也没有需要用户填的凭据；装了即启用是最短的可信路径。
- `docs/market/README.md` 的「路线 B 当前没有注册缝」在本设计落地后**部分过时**：
  注册缝有了（只到 venue 这一层），但 [`host/providers/**`](../../../packages/dsh-invest/src/host/providers)
  那套契约层仍然没有接进 `apply`。这次不改它，避免把两条数据路径同时点燃。

## 12 · 评审后的补裁（builder check，2026-10-20）

这七条是第一版没写清、builder 会猜错的地方；现已写进上面各节，记在这里是为了
让后人不把它们当成「可选优化」：

| # | 问题 | 裁定 | 落在哪 |
|---|---|---|---|
| 1 | 周一/盘前的自选日线窗口只有一根，`previousDaily` 必失败 | 窗口放宽到 30 天 + `limit:40`；去掉「必须有今天」 | §5.7 / `feed-quotes.ts` |
| 2 | `activeProvider: 'tencent'` 被规整回 `binance`，保存会把图切到 `BINANCE.HOST:600519USDT` | 不改 `normalizeSettings`；chart-page 不把插件 venue 写进草稿，未显式换源时标的 provider 取当前文档 | §5.6 / `chart-page.tsx` |
| 3 | `web.ifzq.gtimg.cn` 的 `mkline` 301，且 `web3` 在当前网络 TLS 失败 | 两个端点统一用 `https://ifzq.gtimg.cn` | §4.2 / `descriptor.ts` |
| 4 | 上游数字全是字符串，核心 `numberOf` 的严格版会拒绝每一行 | 本包自带 `numberOf`，接受非空数字字符串 | §6.1 / `parse.ts` |
| 5 | 分钟端点没有 `from/to`，历史窗口取不到 | v1 明确只承诺「最近 N 根」，文档与测试都写清 | §4.2 / §6.1 |
| 6 | 形状合法但不存在的代码返回 200 + 空数组，会被说成「上游挂了」 | 空数组 → `upstream-error`，文案提到「代码可能不存在」；**2026-11-14 修正**：`qt.<sym>` 非空时空数组改判为「该区间没有交易日」的正常空结果，否则图表的回溯分页会被 502 打断 | §5.4 / §6.1 |
| 7 | 插件从哪拿 `Venue` / `FeedBar` 类型 | 核心 `src/index.ts` 补四个**类型**导出；注册表用局部结构类型 | §6.2 |

另两条小裁：`cn:` 不做别名（§7）；手动输入不前置检查 tencent 是否安装（§7）。
