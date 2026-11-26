# 05 · 详情 / 批量报价 / 快照 / 推送

> 核实于 2026-11-27。四个切面共用一份 manifest，契约互不相同；详情源常常**没有
> venue 轴**（见 [`03-venue.md`](./03-venue.md) §6）。
>
> 行号路径：没写前缀的 `shared/…` / `host/…` / `client/…` 都在
> `packages/dsh-invest/src/` 下；`integrations/…` 与 `packages/dsh-invest-*` 是仓库根相对路径。
>
> **盘口不在这里**：它是 `stream` 的 `orderbook` 通道
> （`packages/dsh-invest/src/shared/detail.ts:6`、
> `packages/dsh-invest/src/host/mux/kinds/market.ts:44`）。`detail` 只有三个内容
> section。

## 1 · detail：三个 section

契约在 `packages/dsh-invest/src/shared/invest/manifest.ts:258-292`
（`DetailCaps` / `DetailTarget` / `DetailFacet`），payload 在
`packages/dsh-invest/src/shared/detail.ts`。section 是**闭集**：
`news` / `announcements` / `profile`（`shared/detail.ts:21`）。

```ts
detail: {
  caps: { sections: ['news', 'announcements', 'profile'] },
  priority: 100,                                    // 小的先；缺省 100
  accepts: ({ venue, symbol }: DetailTarget) => venue === 'acme', // 纯函数；抛错按 false
  news?(q: DetailQuery, ports) { … },
  announcements?(q, ports) { … },
  profile?(q, ports) { … },
  live?(section, q, ports, onResult) { … },
}
```

| 规则 | 细节 |
|---|---|
| **`sections` 与实现方法一一对应** | 声明了没实现、实现了没声明，**双向都拒**（`shared/invest/validation.ts:203-226`；`packages/dsh-invest/src/testing.ts:209-228` 同一条） |
| `accepts` 是纯函数 | 核心 try/catch，抛错按 false（`host/invest/detail.ts:60-68`）；不许联网 |
| `accepts` 入参是 `DetailTarget{ venue, symbol }` | 字段名是 **`symbol`**（`packages/dsh-invest/src/shared/invest/manifest.ts:271-274`） |
| 方法与 `live` 的第二个参数是 `DetailQuery{ venue, ticker, locale, limit?, cursor?, credentials? }` | 字段名是 **`ticker`**（`shared/detail.ts:42-58`）；`limit`/`cursor` 只对 `news` 有意义（`:49-52`） |
| 返回 `DetailResult<T>` | `{ ok:true, data, asOf, stale? }` 或 `{ ok:false, code, message, retryable? }`（`shared/detail.ts:137-152`）。**不抛**；抛了核心折成 `upstream-error` 并继续问下一个（`host/detail/service.ts:317-331`） |
| 同一 section 多个 provider | 按 `priority` 升序**回退**，首个成功胜出（`host/detail/merged.ts:71-74`、`packages/dsh-invest/src/host/detail/service.ts:364-384`）；`news`/`announcements` 还会先过场景仲裁器重排（`packages/dsh-invest/src/host/detail/service.ts:285-296`） |
| **只有 `profile` 合并** | `MERGED_SECTIONS = ['profile']`（`packages/dsh-invest/src/host/detail/service.ts:114`）；段落按 provider 顺序拼接、同 id 后者丢弃、标题取第一份、`warnings` 全留（`packages/dsh-invest/src/host/detail/service.ts:133-153`） |
| 一个 section 失败不拖垮别的 | 内部按 section 隔离；可选段失败用 `ProfileDocument.warnings`（`shared/detail.ts:241-243`），整体仍 `ok:true` |

**两个对象别混**：facet 的 `accepts` 收 `{ venue, symbol }`，而投影出来的
`DetailProvider.accepts` 收 `{ venue, ticker }` —— 桥在
`host/invest/detail.ts:60-68` 里逐字把 `symbol` 改成 `ticker`。把 `symbol` 写到
`q` 上的结果是「拿不到参数、又不报错」。

**返回类型**：

| 方法 | 返回 |
|---|---|
| `news` / `announcements` | `DetailResult<NewsFeed>`（`NewsItem` 在 `shared/detail.ts:183-195`） |
| `profile` | `DetailResult<ProfileDocument>`（`:234-243`） |
| `live` | `DetailLive`，只有 **`close()`** 和一个可选 `source`（`shared/detail.ts:117-121`） |

**`news` 与 `announcements` 是两个 section，不是同一件事的两种叫法。** 前者是媒体
报道，后者是监管/交易所公告（巨潮的 `announcements`，见
`integrations/dsh-invest-provider-cninfo/src/shared/manifest.ts:26-29`）。同一 section
的多个 provider 是**回退链**，不是合并；想在一条流里聚合就在 provider 内部自己聚合。

**缓存 TTL 与推送节奏是两件事**：`host/detail/service.ts:41-46` 的 TTL 是
`news 60s` / `announcements 300s` / `profile 600s`，失败不缓存（只有成功才
`remember`，`packages/dsh-invest/src/host/detail/service.ts:237-239`,382,410`）。而 mux 的 `detail` kind 三个 section 都
**5 分钟**轮询一次（`host/mux/kinds/detail.ts:19-23`），详情 dataset 的
`minIntervalMs` 才与 TTL 同值（`host/detail/datasets.ts:30-52`）。所以订阅面上看到的
新鲜度由轮询决定，不是 TTL。

**`live` 的语义与清理**：`DetailLivePorts` 里的 `connect` **一定存在**
（`shared/detail.ts:124-126`）；`host/detail/service.ts:424-481` 在
`deps.connect` 缺席时直接回 `undefined`（`:430`），provider 抛错或返回 `undefined`
就试下一个（`:449-479`），全都不成时面板回退 REST 轮询。**现在生产里没有调用点**：
mux 的 `detail` kind 只轮询 `read`（`host/mux/kinds/detail.ts:99-150`），
`detail.read` 动作也只走 `read`（`host/detail/actions.ts:234`）。写 `live` 之前先
确认谁调；清理责任在拿到 handle 的人 —— `close()` 之后不许再回调 `onResult`，这条是
义务，代码不替你兜（`packages/dsh-invest/src/host/detail/service.ts:470-475` 只是把 `close` 转发出去）。

**没有数据给 `not-covered`，不要用 K 线编五档。** 「这家公司没有简况」不是错误：
`not-covered` 不算 provider 失败、也不会被记住（`packages/dsh-invest/src/host/detail/service.ts:394-395`），全部候选都
不覆盖时返回一句可读的 `not-covered`（`:216-224,413`）。`NewsFeed` 的空 `items`
是合法结果（`host/detail/selection.ts:38-49` 只查形状）。

端口 `DetailPorts`（`shared/detail.ts:98-114`）：`fetchJson`（唯一出站面，代理/并发/
退避/计量都在宿主）、`now()`、`warn()`、`connect?`（只有 `live` 用，别自己 import
`ws`）、`credentials?`（与 `q.credentials` 同值 —— 但**默认装配不填**：注入口已废弃，
见 [`08`](./08-config-credentials.md) §3.5；要 Key 自己 `credentials.resolve`）、
`proxyUrl?`（给自己建 WS 的驱动，REST 不需要）。

**认领别人的 venue 是正常做法**：资讯源没有自己的行情，`accepts` 里比对的是「哪些
venue 的标的我能给资讯」（coindesk 认领各加密所）。巨潮认的是
`tencent`/`eastmoney`/`sse`/`szse`（`integrations/dsh-invest-provider-cninfo/src/host/detail.ts:58`）
—— 注意腾讯自己已经拆成 `tencent.sh` / `tencent.sz` / … 这类子 venue，ticker 带前缀
（`sh600519`，`integrations/dsh-invest-provider-tencent-finance/src/shared/manifest.ts:206-213`）。
认领表要跟着目标源的 venue id 走，别假设裸代码。

> ⚠️ **已知核心缺口（2026-11-27）**：manifest 的 `announcements` 没被投影。
> `host/invest/detail.ts:69-71` 只桥 `news` / `profile` / `live`；而
> `DetailProvider` 接口里明明有 `announcements`（`shared/detail.ts:299`），
> `packages/dsh-invest/src/host/detail/service.ts:282-284` 又按 `typeof provider[section] === 'function'` 过滤候选。
> 结果是：facet 里写了 `announcements`，面板永远拿到 `not-covered`。交付公告源之前
> 先在核心补这一行（一行的 spread），别在 provider 里绕。

## 2 · quote：批量报价

契约 `packages/dsh-invest/src/shared/invest/quote.ts`（`QuoteRow:13-29` /
`QuoteBatch:32-37` / `QuoteCaps:40-45`），切面在 `packages/dsh-invest/src/shared/invest/manifest.ts:385-396`。

```ts
quote: {
  caps: { markets: ['stock'], batch: 100 },   // batch = 上游单次真实上限
  async quote(ids, port) {
    // ids 是 `<venue>:<ticker>`，与 QuoteRow.instrumentId 同形（quote.ts:14-15）
    return { rows, asOf: Date.now(), ...(missing.length === 0 ? {} : { missing }) };
  },
  classifyError?(error) { /* 'rate-limited' | 'not-covered' | 'unconfigured' | 'upstream-error' */ },
}
```

| 规则 | 细节 |
|---|---|
| `instrumentId` 原样回填 | `<venue>:<ticker>`（`packages/dsh-invest/src/shared/invest/quote.ts:14-15`）；核心按 `venue + market` 分组后**整组一次**传给 facet（`host/quotes/service.ts:131-147,99`） |
| **`missing` 是「这条没覆盖到」** | 不抛整批（`packages/dsh-invest/src/shared/invest/manifest.ts:391`；`packages/dsh-invest/src/shared/invest/quote.ts:35-36`）；核心把它们连同「整组失败的 id」交给 `ticker` 聚合兜底（`host/quotes/service.ts:102,110-121`） |
| 整批失败才 reject | 抛出的那一组全部转 `ticker` 兜底（`packages/dsh-invest/src/host/quotes/service.ts:103-105`）；全都没有价时返回 `quote-failed`（`packages/dsh-invest/src/host/quotes/service.ts:123-126`） |
| `caps.batch` 说真话 | 正整数（`validation.ts:230-233`）；**但核心不按它分片** —— `packages/dsh-invest/src/host/quotes/service.ts:99` 整组传给你，超了要自己分或自己拒 |
| 缓存 | 键是 `(workspace, venue, market)`，TTL = `max(5s, refreshSec)`（`host/quotes/service.ts:78,84,92-96`）。**5 秒地板在缓存里**，不在 `refreshSec` 值域 |
| 价格字段 | `price` 数字；`pct` 是百分数；`prevClose`/`chg` 可缺省（核心能反推时自己补，`host/quotes/service.ts:50-67`）；`timestamp` 是**数据点时间**（`packages/dsh-invest/src/shared/invest/quote.ts:27-28`） |

**`quote.classifyError` 目前是死的**：报价服务整组 `catch` 后直接回落 ticker 聚合
（`host/quotes/service.ts:103-107`），没有任何代码调它。写了不报错，但没有作用 ——
别指望它能让界面显示「被限流」。

**谁消费它**：

```
自选页 → ctx.invest.quotes（client/index.ts:394, client/quotes-api.ts:52-75）
       → mux `quotes` kind（host/mux/kinds/quotes.ts:97-162）
       → QuoteService.read（index.ts:5250-5253）→ quote 切面 / ticker 聚合
HTTP 回退 GET /watchlist/quotes → WatchlistService.getQuotes（host/watchlist/service.ts:330-364）
       → 同一个 quoteReader = QuoteService.read（index.ts:4538）
```

`quotes` kind 的 `refreshSec` 缺省 **5 秒**、钳到 **1..300**（`host/mux/kinds/quotes.ts:56-59,82-88`），
并且**进身份**（`:106-115`）：同一批 ids + 同一节奏才共用一条上游，两个页面偏好不同
就各一条，不会让「设置里的 5 秒」变成谎话。批量上限在系统层是
`WATCHLIST_LIMITS.quoteBatch = 500`（`shared/watchlist.ts:78`），由 kind 与
`WatchlistService.getQuotes` 各查一次（`kinds/quotes.ts:79`、
`host/watchlist/service.ts:332-337`）。

**资产页不在这里**：它读一次 `/asset` 组合，从来没有批量报价轮询
（`packages/dsh-invest-asset/src/shared/prefs.ts:7-8`）。

**注册期检查**：`quote()` 必须是函数、`caps.batch` 正整数（`validation.ts:227-234`）、
`caps.markets ⊆` 声明市场（`:184`）。`describeVenue` **没有**单独的 quote 检查条目，
只沾了第一条 `validateManifest` 与通用的 `caps.markets` 检查（`packages/dsh-invest/src/testing.ts:97`,114-119,147-158`）。

## 3 · snapshot：24h 行情

```ts
snapshot: {
  caps: { markets: ['spot'] },                   // manifest.ts:245-248
  async read(port) {
    const { status, body } = await port.fetchJson('https://api.example.com/tickers24h');
    if (status !== 200) throw new Error(`HTTP ${status}`);
    return {
      asOf: Date.now(),
      tickers: [{ ticker: 'AAPL', price: 213.4, changePct: 1.5, quoteVolume: 3.2e9 }],
    };
  },
  classifyError(error) { /* 同 04 §6 */ },
}
```

- 一次请求拿**全市场**，不要按 symbol 逐个查。缓存是**进程内** `tickerCache` Map，
  按 venue 一个条目、单飞、**TTL 60 秒**，不落盘（`host/feed/index.ts:1160,1308-1310,1325,1359`）。
  别把它和标的目录的 24h 磁盘期混了 —— 那是 `SYMBOLS_DISK_TTL_MS`（`:1162-1163`）。
- `price` 是数字；**`changePct` 是 24 小时百分数**（`packages/dsh-invest/src/shared/invest/manifest.ts:231`）；`quoteVolume`
  是计价货币成交额；`asOf` 是「拿到这份快照的时刻」（`packages/dsh-invest/src/shared/invest/manifest.ts:227-242`）。
- 失败只该让那一列/那个筛选失去数据，不该影响 K 线（`host/invest/router.ts:837-847`
  把失败折成 `DataError`，不冒到别的读路径）。

**它现在的真实用途只有两处**：`GET /data/:venue/tickers`
（`host/feed/route.ts:143`）供给自选「加标的」候选表的一列
（`packages/dsh-invest-watchlist/src/client/candidates.ts:63`）；以及
`GET /router/quote?instrument=` 单只报价（`host/invest/routes.ts:9,49,158` →
`packages/dsh-invest/src/host/invest/router.ts:956-980`，目前只有测试在调）。

**它不是自选批量报价的推荐面**：自选表的现价/涨跌幅走 `quote`（§2）。两个口径也不
一样 —— snapshot 是「24 小时涨跌」，自选列要的是「相对昨收」，由
`QuoteRow.prevClose` 表达（`shared/invest/quote.ts:17-19`）。给自选加价，写 `quote`。

## 4 · stream：推送

```ts
stream: {
  caps: {
    channels: ['bars', 'ticker'],                // 12 个已知通道，见下表
    markets: ['spot'],
    channelMarkets: { markPrice: ['perp'] },     // 单通道的市场范围；缺省 = markets
    timeframes: ['1m', '5m'],                    // 只列**会推送**的周期
    maxSymbolsPerConn: 200,
    unwatch: true,                               // 能不能真的发退订帧
    connKey: (spec) => `acme#${spec.channel}`,   // 非空；决定哪些 spec 共用一条物理连接
  },
  async connect(init) { return driver; },
}
```

**12 个通道**（`shared/invest/stream.ts:16-19`），前 8 公开、后 4 私有
（`PRIVATE_STREAM_CHANNELS`，`:22-24`）：

| 通道 | payload | 定义 |
|---|---|---|
| `bars` | `Bar`，可带 `closed: true` | `shared/market/series.ts:33-50`、`packages/dsh-invest/src/shared/invest/stream.ts:221-223` |
| `ticker` | `StreamTicker`（`last/bid/ask/open/high/low/prevClose/changePct/volume/timestamp`） | `packages/dsh-invest/src/shared/invest/stream.ts:57-74` |
| `orderbook` | `DepthSnapshot`（完整一份，缺档数组短，不补 0） | `shared/detail.ts:251-285` |
| `trades` | `StreamTrade` | `packages/dsh-invest/src/shared/invest/stream.ts:77-85` |
| `markPrice` | `StreamMarkPrice` | `packages/dsh-invest/src/shared/invest/stream.ts:88-93` |
| `fundingRate` | `StreamFundingRate` | `packages/dsh-invest/src/shared/invest/stream.ts:96-102` |
| `liquidations` | `StreamLiquidation`（全市场订阅时靠 `symbol` 区分） | `packages/dsh-invest/src/shared/invest/stream.ts:105-113` |
| `bidsAsks` | `StreamBidAsk`（比 ticker 更轻） | `packages/dsh-invest/src/shared/invest/stream.ts:116-122` |
| `balance` | `StreamBalance` | `packages/dsh-invest/src/shared/invest/stream.ts:125-130` |
| `orders` | `StreamOrder` | `packages/dsh-invest/src/shared/invest/stream.ts:133-145` |
| `positions` | `StreamPosition` | `packages/dsh-invest/src/shared/invest/stream.ts:148-159` |
| `myTrades` | `StreamMyTrade` | `packages/dsh-invest/src/shared/invest/stream.ts:162-171` |

- **`connKey` 会被抽样调用**：注册期对 `channels` × `caps.markets` 覆盖的每个市场各
  调一次（probe spec 是 `symbol:'PROBE'`、`timeframe:'1m'`），抛错或返回空串**当场
  拒注册**（`shared/invest/validation.ts:372-406`；`packages/dsh-invest/src/testing.ts:175-207` 同一条）。
- 物理连接键 = `workspace + venue + connKey`（`host/invest/hub/index.ts:235`）。不能
  合并的源按 `channel + symbol` 分（腾讯：`integrations/dsh-invest-provider-tencent-finance/src/host/orderbook-stream.ts:70`）；
  私有流必须按 `credentialRef` 分（CCXT：`integrations/dsh-invest-provider-ccxt/src/shared/manifest.ts:330-333`）。
- **`channelMarkets` 把拒绝提前到订阅入口**（`packages/dsh-invest/src/shared/invest/manifest.ts:202-209`）：Hub 订阅时查它
  （`host/invest/hub/index.ts:222-225`）。Binance 用它在永续/币本位限定
  `markPrice`/`fundingRate`/`liquidations`（`integrations/dsh-invest-provider-binance/src/shared/manifest.ts:349-353`）。
  它**没有注册期校验**（`validation.ts` 不查这张表），写错只会在订阅时变成 `not-covered`。
- **`unwatch` / `maxSymbolsPerConn` 目前只是声明**：注册期只校验类型（`validation.ts:360-365`），
  进 caps 投影（`projection.ts:144,150`），**核心没有任何消费者** —— Hub 退订看的是你的驱动
  有没有实现 `unsubscribe`（`hub/slots.ts:323,345`）。别把「声明了就会被强制」写进设计。
- **`timeframes` 会被 Hub 用来拒订阅**：声明了就只对这些周期放行 `bars`
  （`hub/index.ts:226-228`）；漏写反而等于「全放行」，但别靠这个空子。
- **帧要带上核心分配的 `spec.key`**（`packages/dsh-invest/src/shared/invest/stream.ts:173-177`），Hub 靠它路由回订阅者
  （`host/invest/hub/pump.ts:29-32`）；`status` 帧只广播给这条连接上的 topic（`pump.ts:24-27`）。

**驱动契约**（`packages/dsh-invest/src/shared/invest/stream.ts:275-281`）：

```ts
interface ConnectionDriver {
  readonly ready: Promise<void>;   // 连上且首批订阅被上游确认
  subscribe(spec: StreamSpec): void;      // 幂等，只在 topic 0→1 时调
  unsubscribe?(spec: StreamSpec): void;   // 可选；spec 引用归零时 Hub 调
  readonly frames: AsyncIterable<StreamFrame>;
  close(): Promise<void>;          // 幂等
}
```

`ConnectionInit`（`packages/dsh-invest/src/shared/invest/stream.ts:241-267`）里能拿到的只有：

```ts
interface ConnectionInit {
  readonly connKey: string;                        // (venue, connKey) 的后半段
  readonly venue?: string;                         // 原样带回，provider 不用读
  readonly specs: readonly StreamSpec[];           // 建连时一起上路的订阅
  readonly port: EgressPort;                       // 轮询式驱动用它
  readonly signal: AbortSignal;
  openSocket?(url: string, opts?: { workspace?: string }): Promise<ConnectionSocket> | ConnectionSocket;
  readonly proxyUrl?: string;                      // 自己建 WS 的驱动用
}

/** 核心已经应用代理/UA/握手超时；你只管收发字符串帧。 */
interface ConnectionSocket {
  onOpen(h: () => void): void;
  onMessage(h: (data: string) => void): void;
  onClose(h: () => void): void;
  onError(h: (error: unknown) => void): void;
  send(data: string): void;
  close(): void;
}
```

帧只有两种（`packages/dsh-invest/src/shared/invest/stream.ts:221-223`）：

```ts
type StreamFrame =
  | { kind: 'frame'; key: string; payload: unknown; closed?: boolean }
  | { kind: 'status'; state: 'live' | 'retrying' };
```

- **provider 只描述「怎么连」**：重连、宽限、引用计数、扇出、账本都在 Hub
  （`packages/dsh-invest/src/shared/invest/stream.ts:1-9`、`host/invest/hub/*`）。`frames` 结束或抛错 = 这条连接没了，
  Hub 在 slot 级退避（1s 起、30s 封顶，`hub/index.ts:117-151`）；`ready` 前失败不进退避
  —— 生产把 `ready` 上限设成 **15 秒**，超时按**这次订阅**失败返回并关掉半开连接
  （`packages/dsh-invest/src/index.ts:3009`、`hub/slots.ts:126-147`）。
- 1→0 之后有 **30 秒宽限**才真关（`hub/slots.ts:102,347-356`；装配值见 `packages/dsh-invest/src/index.ts:3005`）。
- **轮询式 provider 也走同一通道**：腾讯的 `ticker`/`orderbook` 就是
  `connect()` 里用 `init.port.fetchJson` 定时读（`integrations/dsh-invest-provider-tencent-finance/src/host/orderbook-stream.ts:1-10,47-53,118-170`），
  退订就停表（`:214-224`）。`init.port` 由装配侧按工作区现取（`packages/dsh-invest/src/index.ts:2985-2999`），
  不是那个「不提供 HTTP」的占位 —— 占位会让轮询源一建连就 `not-covered`
  （`hub/slots.ts:28-35`）。
- **没有 stream 也能用**：图表自己回退 3 秒轮询（`client/chart/host-provider.ts:116-117`），
  不需要为了「看起来实时」假装有推送。

**私有流**：`credentialRef` 是**不透明连接 id**（或 `testnet:<id>`），不是密钥
（`packages/dsh-invest/src/shared/invest/stream.ts:48-53`），并且进 topic 键（`:204`）。

- Hub 先挡空引用：私有通道 `credentialRef` 为空 → `bad-args`（`host/invest/hub/index.ts:205-207`）。
- mux 的私有 kind 在 planner 里校验归属，**fail closed**：没有授权回调就 `forbidden`，
  回调抛错按拒绝（`host/mux/kinds/private.ts:143-150`）；生产实现要求「工作区非空 +
  账户登记里真有这个连接 id」（`packages/dsh-invest/src/index.ts:3125-3126`,4676-4684`）。
- provider 只按 `credentialRef` 从**自己的**凭据商店读（CCXT 的 `authOf`，
  `integrations/dsh-invest-provider-ccxt/src/shared/manifest.ts:296-315`）；不要自己
  再判一次归属，也不要把它写进日志。

## 5 · 浏览器只有一条 mux socket

浏览器半不按 provider 建连：数据面统一走 **`/dsh-invest/mux`** 这一条 WS
（`shared/mux/wire.ts:19`；`packages/dsh-invest/src/index.ts:5314` 是唯一的 `registerUpgrade` 注册点，旧的
`/dsh-invest/ws`、`/stream`、`/detail/ws` 已经不在）。

| 组 | kind | 后端 |
|---|---|---|
| 行情 8 | `bars` `orderbook` `ticker` `trades` `markPrice` `fundingRate` `liquidations` `bidsAsks` | `InvestHub`（`host/mux/kinds/market.ts:33-51`） |
| 私有 4 | `balance` `orders` `positions` `myTrades` | `InvestHub`（`host/mux/kinds/private.ts:24-42`） |
| 数据/详情 2 | `dataset` `detail` | `DatasetHub` / `DetailService.read`（`packages/dsh-invest/src/index.ts:5257-5293`） |
| 执行 2 | `exec-view` `exec-journal` | `ExecutorSessionApi`（`host/mux/kinds/executor.ts:34-37`） |
| 自选 1 | `quotes` | `QuoteService.read`（§2） |

共 **17 个**，闭集在 `shared/mux/wire.ts:22-41`；kind 注册表**只在核心构造**
（`host/mux/kinds/index.ts:1-9`）—— provider 不能加 kind，它的扩展点是 dataset。

进程内同一身份只开一份上游：broker 按 identity 共享、最后一个引用离开后 30 秒宽限、
30 秒内回来命中 `last`（`host/mux/broker.ts:1-13,102-106`）。所以「两个页面订阅同一
标的」在 Hub 里也只看到一条连接 —— 前提是你的 `connKey` 没有按页面/请求 id 分家。

> 唯一的直连口子：图表 provider 注册面还留着 `create()`（浏览器直连的 Vela provider），
> 见 `client/chart/provider-registry.ts:19-28` 与 `vela-controller.ts:213-217`。**现在没有
> provider 用它**（CCXT 只登记周期，`integrations/dsh-invest-provider-ccxt/src/client/index.ts:52-65`），
> 规矩是「前端不取数」。要加一个直连实现，先想清楚代理、限速、凭据和计量怎么办。

## 6 · 四块分工速查

| 问题 | 面 |
|---|---|
| 用户点开某只标的的详情面板（资讯/公告/简况） | `detail` |
| 自选表的现价与涨跌幅（一批） | `quote` |
| 图表要实时跳动的最后一根 / 详情头的报价 / 五档盘口 | `stream`（`bars` / `ticker` / `orderbook`；没有推送就轮询） |
| 加标的候选表里一列「24h 涨跌」 | `snapshot` |
| 一股「全市场热度榜」 | **dataset**，不是 snapshot（[`07`](./07-dataset.md)） |
| 一条只在某只标的上出现的资讯 | `detail`（`accepts` 到那个 venue/symbol） |

## 7 · 自检

- `describeVenue()` 会查 `sections` 与实现的一一对应、`connKey` 抽样、`caps.markets`
  子集（`packages/dsh-invest/src/testing.ts:114-119`,147-158,175-207,209-228`）。**它没有 quote 专属条目**，
  也没有校验 `channelMarkets`。
- 单测里**不要打网**：给 `DetailPorts` / `EgressPort` 传固定响应的 `fetchJson`
  （配方见 [`12-testing.md`](./12-testing.md) §3）。
- `live` 的清理：写一个「`close()` 后不再回调」的用例 —— 这是唯一会静默泄漏的地方。
- `quote` 的回归：一次批量只有**一次** `fetchJson`；`missing` 里的 id 能吃到 ticker 兜底
  （`host/quotes/service.ts:110-121`）。
