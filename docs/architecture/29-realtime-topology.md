# 29 · 实时链路现状：Hub、选源与 mux

> 核实时间 2026-11-26。W7 已落地：**当前只有 `/dsh-invest/mux` 一条 WebSocket**；
> 旧 `/dsh-invest/ws`、`/dsh-invest/stream`、`/dsh-invest/detail/ws` 已删。本文
> §4.1–§4.3、§5 的旧路由描述是**退场前快照**，保留作对照。
> 只画**现在是什么**，不重复 [27](./27-frontend-subscription-plane.md) /
> [28](./28-ccxt-realtime-channels.md) 的裁定，也不把
> `docs/websocket/{index,next}.html` 的设计意图当成实现。

## 0. 一页图

```
浏览器页面（一个 DSH 会话）
└─ 1 × /dsh-invest/mux（有 connection 载体时）
   ├─ 控制车道  page / req / res / evt      ← 动作通道被折成 lane
   └─ 数据车道  sub / frame / status / err
        │
        ▼
   host/mux/server        连接级订阅表、心跳、控制/数据双队列、背压
        │
   host/mux/broker        进程级身份共享、refs、30s 宽限、30s last/replay
        │
   ┌────┼────────────┬───────────────┬──────────────────┬───────────────┐
   ▼    ▼            ▼               ▼                  ▼               ▼
InvestHub  DatasetHub  DetailService  ExecutorSessionApi  WatchlistService
   │         │            │               │                  │
provider   SceneRuntime  detail provider  eventStream/journal  getQuotes
stream     （选择/记账）  （选择/记账）      （迭代器）           → Router/feed
   │
上游 WS（Binance / CCXT Pro）
```

W7 之前旧的 `/dsh-invest/ws`、`/dsh-invest/stream`、`/dsh-invest/detail/ws` 仍然注册着；
现在只剩 mux 一条。

## 1. 四层，各管一件事

| 层 | 主要代码 | 回答的问题 | 不回答的问题 |
|---|---|---|---|
| 声明层 | `shared/invest/manifest.ts`、`shared/invest/dataset.ts`、`shared/invest/scene.ts`、`shared/detail.ts` | provider 能供什么：venue/market/channel/timeframe、dataset、scene binding、detail section | 这次用谁、连接怎么建 |
| 选源层 | `host/invest/scenes/{score,select,arbiter,stats,runtime}.ts`、`host/invest/bars-selection.ts`、`host/detail/selection.ts` | 读路径这次选哪个候选；选完记一条样本 | 不碰 socket，不建连接 |
| 上游扇出层 | `host/invest/hub/{slots,topics,pump,index}.ts`、`host/invest/datasets/hub.ts` | 同一份上游只开一次，扇给 N 个 sink；宽限、重连、背压 | 不在多个候选之间选源 |
| 下游订阅层 | `host/mux/**`、`shared/mux/**`、`client/mux/**` | 浏览器一条 socket 上「我要什么」→ 路由到上面某层 | 不自己读上游、不自己选 provider |

## 2. 三个容易混淆的边界

### 2.1 「一个 provider 一条 WS」只在 `connKey` 这一级成立

Hub 的物理连接键是 `slotKey = workspace + venue + connKey`（`hub/slots.ts:2`、
`hub/index.ts:225`）。`connKey` 由 provider 的 `StreamCaps.connKey(spec)` 声明
（`shared/invest/manifest.ts:177-198`），**不是**整个 provider 一个：

- Binance 合并流按市场：`${venue}:${market}#public`，现货 / USDⓈ-M / COIN-M 各一条
  （`integrations/dsh-invest-provider-binance/src/shared/manifest.ts:313-340`）。
- CCXT Pro 的 `bars/ticker/trades` 按 `channel + symbol`，私有流还按
  `credentialRef` 分开（`integrations/dsh-invest-provider-ccxt/src/shared/manifest.ts:323-331`）；Hyperliquid
  的非合并回退甚至按 `symbol + timeframe`（同文件 `:408-409`）。
- CCXT Pro 内部还会按 `(出站面, exchange, wsProxy, credential)` 复用一个 Pro client
  （`integrations/dsh-invest-provider-ccxt/src/host/venue.ts:438-464`），所以「Hub 看到的多个 driver」在
  ccxt 内部可能仍是一条底层 WS。

准确的表述是：**同一个 `(workspace, venue, connKey)` 只维护一条；不同 connKey 可以有
多条。** Hub 的引用计数只保证「同一条订阅单位不重复建连」。

### 2.2 权重是「读路径选源」，不是「连接选择」

样本账本的键是 `(plane.id, plane.version, source)`（`scenes/arbiter.ts:133-135`、
`scenes/stats.ts:19-26`）。目前只有三类 plane：

| plane id | 谁声明 | 候选 `source` | 入口 |
|---|---|---|---|
| 场景 id，如 `market:index-valuation` | 应用插件 `provideScene` + provider `provideSceneBinding` | dataset id，如 `lixinger:index-valuation` | `DatasetHub` / mux `dataset` kind（key 带 `scene: true`） |
| `bars:history:<plane>` | 核心内建（`bars-selection.ts`）；分组由 provider 的 `history.caps.planes` 声明，缺省是市场键 | venue id（`synthetic` 的不进平面） | `Router.tryBars` |
| `detail:<section>:<plane>`，如 `detail:news:crypto:spot` | 核心内建（`detail/selection.ts`）；plane 由 detail 切面的 `caps.planes` / `planeOf` 声明 | `<venue>:<section>`，如 `coindesk:news` | `DetailService.read` |

场景 plane 的候选 dataset id 只由 provider 绑定声明；应用客户端只发 scene id，不硬编码
候选 id，也不自己写回退顺序。

打分与选择（`scenes/score.ts`、`scenes/select.ts`、`scenes/arbiter.ts`）：

- `utility = reliability × speed × freshness`；
- `reliability` 用 Beta(2,1) 平滑，窗口最近 40 条、14 天；
- `speed = budget / (budget + p50)`，`p50` 只取成功样本；
- `stale` 的最近一次样本把 `freshness` 腰斩到 0.5；
- 冷启动配额（`n < 3`、同候选 30s 间隔）、30 分钟再探测、60s 粘滞 + δ=0.05、
  失败一次软降级 30s、连续 2 次硬熔断 60s（rate-limited 用 `retryAfterMs`，上限
  10 分钟）、冷却后半开；
- 一次读最多两次上游：首选失败且预算还够，才 `forwardOnly` 回退一次；缓存命中与
  取消不算样本。

**实时 stream 不走这套。** 图表订阅的是 `(venue, symbol, timeframe, channel)`，venue
已经是请求身份的一部分；Hub 只会在同一个 venue 上重连，不会改选别的 venue。权重只
影响「历史 bars 先问哪个 venue」「这个场景先问哪个 dataset」「这个详情 section 先问
哪个 provider」。`declared` 模式会把这套整个关掉（bars/detail 按旧顺序，dataset 取
第一个候选）。

### 2.3 mux 是浏览器侧的订阅平面，不是数据源

mux 自己不读上游。它把每条 `sub` 交给对应 kind 的 planner（`host/mux/kinds/index.ts`），
planner 再调用 Hub / DatasetHub / DetailService / 执行会话 API / WatchlistService。所以
「选源」发生在 mux **下面**；mux 只决定「这条订阅归哪个 kind、能不能和别的页面共用
一份上游、断了怎么补」。

## 3. WebSocket 端口清单

宿主只注册一条 upgrade：`/dsh-invest/mux`（`src/index.ts` 的 mux 注册段）。

| 路径 | 信封 | 谁在连 | 宿主入口 | 上游 |
|---|---|---|---|---|
| `/dsh-invest/mux` | `ch` | `client/mux` | `host/mux/server.ts` + `broker.ts` | 内建 kind，见 §4.4 |

旧 `/dsh-invest/ws`、`/dsh-invest/stream`、`/dsh-invest/detail/ws` 三条 upgrade 已删除；
W7 之后旧 bundle 必须刷新页面。下面 §4.1–§4.3 是退场前链路，保留作对照。

另有 **provider 出站 WS**（不是 DSH 路由）：Binance 的
`wss://data-stream.binance.vision` / `wss://fstream.binance.com` /
`wss://dstream.binance.com` / 测试网，CCXT Pro 由 ccxt 自己建（走 `wsProxy`），
Longbridge 由官方 SDK 建，Sina/Polymarket 由 provider 自己建。它们都由宿主侧的
`openLiveSocket` / `ConnectionInit.openSocket` 或 provider SDK 建立，浏览器看不到。

> 执行会话旧路径是 HTTP `text/event-stream`（`/executor-sessions/:id/stream` 与
> `/journal`），不是 WS；mux 把它变成 `exec-view` / `exec-journal` 两个 kind，直接消费
> 迭代器，不再经 SSE 文本（`host/mux/kinds/executor.ts:1-16`）。

## 4. 每条链路的上下游

### 4.1 W7 前：`/dsh-invest/ws`（动作通道）

```
agent 工具 / CLI
  → host channel.request(sessionId, action, args)
  → { ch:'req', id, action, args, deadlineMs? }（20s 默认超时）
  → client/channel 按 id 找 handler
  → shell 的动作注册表执行
  → { ch:'res', id, ok, result | code, message }
  → host 按 id 对回 promise
```

页面方向：

```
shell 就绪 → { ch:'evt', topic:'ready', path, paths, actions, indicatorEngines, epoch, sessionId?, workspace? }
页面卸载 → { ch:'evt', topic:'not-ready' }
宿主接管 → { ch:'evt', topic:'superseded' }
导航/展示 → { ch:'evt', topic:'navigate' | 'display' | 'view' }
```

要点：

- 会话键是 `sessionId`；同一会话只认 epoch 最大的活动页面，不同会话互不接管
  （`host/channel/server.ts:1-25`）。
- 重连后客户端必须重发 `ready`，但 epoch 不变，否则一次网络抖动会被当成新页面。
- 迟到的 `res` 只计数、不认领（超时后无法区分）。
- 在 mux 上它不再开 socket：`client/mux/lane.ts` 把同一条 mux socket 伪装成
  `WebSocketLike`；宿主 `mux/server.ts` 给每条连接租一条 lane 给进程级 `Channel`
  （`src/index.ts:5106`）。只放行 `req` / `evt`，`doc` 被丢掉（D-52/D-61）。
- `channel.legacyClients()` 只数非 lane 的真旧连接；`/health.mux.legacy.channel` 用它。

### 4.2 W7 前：`/dsh-invest/stream`（旧数据面）

```
图表 sharedMarketStream() / datasetStore
  → client/data-stream（id 前缀 m / d）
  → { op:'subscribe', id, kind:'market'|'dataset', ... } / { op:'refresh' } / { op:'unsubscribe' }
  → host HubStreamChannel.attach
      ├─ market  → InvestHub.subscribe(venue, StreamRequest, sink)
      └─ dataset → DatasetHub.subscribe(dataset, params, workspace, sink)
  → topic 扇出
  → { op:'frame', id, payload, asOf, stale? } / status / error
```

market 上游：

```
InvestHub.subscribe
  → caps.channels / markets / timeframes 能力门
  → connKey → slotKey
  → slot 0→1：provider.stream.connect(init)
      → init.openSocket(url) → openLiveSocket（Node ws、代理、8s 握手超时）
      → provider 发上游订阅帧
  → driver.frames 泵 → topic.publish
  → 1→0：等 30s 宽限再关
  → frames 结束：同 slotKey 退避 1s/2s/4s…30s 重连；ready 超时 15s
```

dataset 上游：

```
DatasetHub.subscribe(dataset, params, workspace, sink, via = 'dataset')
  → via = 'scene'？→ SceneRuntime.read（选择/回退/记账）；没注册 → not-covered
  → via = 'dataset'？→ DatasetProvider.read / subscribe（不探测场景表）
  → topic key = datasetTopicKey(workspace, dataset, params)
  → 5s 地板、首帧立即、1→0 等 5s、maxTopics 64、maxPollers 32
```

要点：

- 行情与 dataset 共用一条 socket，靠 `kind` 与 id 前缀区分。
- 慢消费者：`bufferedAmount > 1 MiB` 时 `push` 返回 false；topic 层 latest 只留一帧、
  journal 触发 reset/断开（`stream-channel.ts:320-340`、`hub/topics.ts`）。
- 客户端断线后退避重连，并按当前订阅集重发全部 id；宿主连接关掉即停全部订阅。

### 4.3 W7 前：`/dsh-invest/detail/ws`（旧详情推送）

```
详情面板首屏 → HTTP GET /dsh-invest/detail/:venue/:ticker/:section
后续更新     → sharedDetailStream()
  → { topic:'subscribe', id, venue, ticker, section, locale }
  → host/detail/stream.ts 的 shared 表（key = root+venue+ticker+section+locale）
      ├─ provider 有 live（目前是 depth）→ live 推送
      └─ 否则按 section 轮询：news/profile/announcements 5min、depth 3s
  → { topic:'subscribed', mode, intervalMs } / { topic:'snapshot', response } / { topic:'error' }
```

要点：

- 首屏永远 HTTP，WS 只负责后续快照；两个 section 各读一次，不合并也不翻倍。
- 旧路径支持 provider 的原生 `live`（Binance depth WS）。
- 最后一个订阅者离开就停上游，没有宽限（`host/detail/stream.ts:114-128`）。

### 4.4 `/dsh-invest/mux`（新订阅平面）

浏览器侧：

```
client/index.ts（connection 服务到位才装）
  → createMuxTransport({ url: wsUrlOf(MUX_PATH), WebSocketImpl: carrierSocketImpl(MUX_PATH) })
  → 一条 socket：hello { protocol:1, revision, sessionId?, wants: all KIND_IDS }
  → ready { protocol, epoch, kinds(按 wants 过滤), datasets, limits }
  → client/mux/client.ts：每条订阅 <kind>:<uuid>，按 id 路由
  → 端口：market / dataset / detail / executor / quotes
  → lane：动作通道也挂这条 socket
```

传输的失败/恢复：

- 握手 15s 超时；重连 500ms 起、10s 封顶、±20% 抖动；从未 ready 过则 5 次后 `down`，
  之后每 60s 后台复查一次（`client/mux/transport.ts:260-360`）。
- ready 之后永不放弃；`down` 时上层自己回退（图表 3s 轮询、详情首屏 HTTP）。
- 看门狗：心跳周期内没有入站帧就发一次 `refresh` 探针，连续 3 次没有回帧按物理失败
  处理（D-63）。
- 页面隐藏发 `sub.active:false`，宿主停止投递、只留缓冲；恢复补 `replay`（D-65）。

宿主侧：

```
upgrade → mux/server.ts：hello → ready、心跳 15s×2 次无活动 terminate、
          maxSubscriptions 256、maxFrameBytes 2 MiB、控制/数据双队列
  → sub → broker.subscribe：
        identity → 已在表里就复用，refs+1；否则 plan.open 一次
        最后一个 ref 离开 → 30s 宽限；30s 内回来命中 last（replay）
        handle.dead → 宽限内也退役重开
  → kind planner → 上游
```

kind 与后端：

| 组 | kind | 后端 | 投递 | 备注 |
|---|---|---|---|---|
| 行情 8 | `bars` `orderbook` `ticker` `trades` `markPrice` `fundingRate` `liquidations` `bidsAsks` | `InvestHub` | bars/trades/liquidations journal，其余 latest | `orderbook` 由 provider 的 stream 切面供（Binance `@depth`、CCXT `watchOrderBook`、Polymarket CLOB、Longbridge SDK `setOnDepth`、Eastmoney/Infoway/Tencent orderbook 轮询）；`ticker` 由 Binance `@ticker`、CCXT `watchTicker`、Longbridge `setOnQuote`、新浪期货 WS、腾讯/东财轮询供（Polymarket 与 Infoway 没有）。`markPrice/fundingRate/liquidations/bidsAsks` 已接在图表交易面板的「市场」页（源不支持时显示不可用） |
| 私有 4 | `balance` `orders` `positions` `myTrades` | `InvestHub` | balance latest，其余 journal | `credentialRef` 进身份；`authorizeCredential` fail closed；已接在图表交易面板的「实时」页（Paper/无私有流的源显示不可用） |
| dataset 1 | `dataset` | `DatasetHub` | latest | scene 是虚拟 dataset；`source` / `degraded` 应随帧下发 |
| 详情 1 | `detail` | `DetailService.read` | latest | 首屏仍 HTTP；宿主按 section 轮询 |
| 执行 2 | `exec-view` `exec-journal` | `ExecutorSessionApi.eventStream` / `journal` | latest / journal | `fromSeq` 进身份；断流 1s/2s/4s…10s 自愈 |
| 自选 1 | `quotes` | `WatchlistService.getQuotes` | latest | `refreshSec` 是下限；身份含 session + sorted(ids) + 刷新秒数 + global |
| 资产 1 | `portfolios` | `TradingRuntime.portfolioViews` | latest | 首帧读一次，之后由成交 append 与账户/策略写入触发（见 D-76）；现价另走 `quotes`；身份只含 workspace |

mux 的返回帧：

- `ack { id, mode:'stream'|'poll', version?, intervalMs?, resumedFrom? }`
- `frame { id, seq, payload, asOf?, stale?, replay?, source?, degraded? }`
- `status { id?, state:'live'|'retrying'|'down' }`
- `err { id?, code, message, retryable?, details? }`
- 控制车道：`req` / `res` / `evt`

健康与回滚：

- `/health.mux`：`sockets`、`logical`、`shared`、`refs`、`dropped`、
  `framesOut`、`kinds`、`datasets`。W7 已删 `mode` 与 `legacy`。
- W7 已删 `cordis.yml` 的 `mux: off`；mux 是唯一 WebSocket，没有旧三条可回退。

一个容易忽略的边界：`/datasets` 来自 `investRuntime.datasets()`，只列
**dataset provider**，不列 scene。scene 可以订阅，但不在目录里；要发现它只能走
`GET /dsh-invest/scenes`。`ready.datasets` 已于 2026-12 按 D-71 删除。

### 4.5 provider 出站 WS

```
provider.stream.connect(init)
  ├─ init.openSocket(url)  → src/index.ts 的 openHubSocket
  │    → 按 workspace 读代理设置 → openLiveSocket（Node ws）
  │    → 8s 握手超时 → ConnectionSocket
  └─ 或 init.proxyUrl → ccxt 的 wsProxy（ccxt 自己建 WS）
```

- Binance 驱动：一条连接按市场装多个频道，`driver.subscribe(spec)` 发上游订阅帧；
  帧按频道映射回 `spec.key`；积压超过 1024 帧丢最旧（`integrations/dsh-invest-provider-binance/src/host/stream-driver.ts`）。
- CCXT Pro：`ccxt.pro.<id>` 的 `watch*`；REST 类上的同名方法是 `NotSupported` 桩。
- 重连只归 Hub：provider 的 `frames` 结束或抛错后，Hub 按 slot 退避重连；provider 不
  自己开定时器。
- `unwatch: true` 的驱动能发上游退订帧；`false` 的只能靠关连接退订。

## 5. 页面实际走哪条（W7 后）

```
W7 后：页面只有一条 WS
有 connection.openWebSocket？
├─ 否 → 不装 transport/lane；空行情端口 + 空 dataset 端口
│        图表 3s HTTP 轮询；详情 HTTP 首屏；动作通道没有可用 socket
└─ 是 → mux transport + lane + 五个端口
         ├─ /mux 正常 → 一条 socket；动作走 lane；数据走 kind
         └─ /mux down → 端口报 down；图表 3s 轮询、详情首屏仍走 HTTP，
                        不会开第二条旧 WS
```

W7 已删 `mux: 'off'` 与 `/health.mux.legacy`；不再有「旧三条」可回退。升级后旧
bundle 必须刷新页面（CHANGELOG 的 W7 条目逐字写了这一点）。

W7 之后 `client/index.ts` 的顺序是：载体 → transport → lane → 五个端口；壳在
`mountShell` 里建动作通道，没有 lane 就不拨号（不再退回独立动作通道）。

## 6. 现状与缺口

### 6.1 迁移状态

- W7 已在**当前工作区**（未提交）落地：旧三条 upgrade、客户端单例、`mux: off`、
  `health.mux.legacy`、`doc`/`broadcast` 死面都删除。当前 `package.json` 仍是 `0.4.0`，
  发布时按 0.6.0 写说明；`CHANGELOG.md` 的 Unreleased 已记「请刷新页面」。
- e2e 故事在 `e2e/packages/core/mux/01…10`；本文没有运行它们，只做代码核对。

### 6.2 broker 的 meta 转发（已修）

`source` / `degraded` 刚加进 mux 帧时，`host/mux/broker.ts` 的 `deliver` / `sinkOf`
只转发 `asOf`，`stale` 也会在扇出时丢掉。P0 同批已把完整 meta（`asOf/stale/source/
degraded`）转发给每个 ref，并让 `entry.last` 保留 meta，迟到者的 `replay` 也能带上
来源。单测：`tests/host/mux/broker.spec.ts` 的「meta 的 stale/source/degraded 原样
扇出，并在 replay 里保留」。

### 6.3 mux 的 detail kind 不用原生 live

`host/mux/kinds/detail.ts` 只调用 `DetailService.read` 并按 section 轮询；它没有接
`detailService.live(section, …)`。`detail` 现在只有 `news / announcements / profile`
三个 section；盘口走 market 的 `orderbook`，header 的报价走 `ticker`。

`orderbook` 只来自 provider 自己的 `stream` 切面：Binance `@depth`、CCXT
`watchOrderBook`、Longbridge SDK `setOnDepth`、Polymarket CLOB、腾讯/东财/Infoway
轮询。`ticker` 由 Binance `@ticker`、CCXT `watchTicker`、Longbridge `setOnQuote`、
新浪期货 WS、腾讯/东财轮询供。没有行情流的源（FMP 等）订阅 `orderbook`/`ticker` 会
`not-covered`。detail 的 depth section、旧 HTTP depth 路由与 `DetailProvider.depth`
已全部删除。

### 6.4 两套账本仍然重复

`host/mux/broker.ts` 的 identity/refs/grace/last 与 `host/invest/hub/topics.ts` 的
topic 账本、`DatasetHub` 的 source 账本是同构的。D-66 已把它记为「待合流（票据 09）」。
现在 market/dataset 的 dedupe 实际发生两次：broker 一次、Hub 一次。

### 6.5 其他已知边界

- `/datasets` 不列 scene（见 §4.4）。
- mux `dataset` planner 先查 provider、再查 scene；`DatasetHub.subscribe` 先查 scene、
  再查 provider。同 id 同时注册两者时，两条传输会选到不同实现。目前靠命名约定避免。
- 私有四个 kind 与行情四个扩展 kind 已有消费者：图表交易面板的「实时」页与
  「市场」页。资产页与 `ctx.investAsset` 都只订阅 `portfolios`（核心派生视图），
  不直接消费私有流，也不再轮询 `GET /dsh-invest/trading/portfolios`。
- 旧 detail 轮询表已随 `/detail/ws` 删除；现在只有 mux detail 一份。
- `quotes` 不是 dataset：`quotes` kind 把 `refreshSec` 钳到 1–300 秒并进身份
  （`host/mux/kinds/quotes.ts`），真正的 5 秒地板在报价缓存 `max(5s, refreshSec)`
  （`host/quotes/service.ts`）。
- mux detail 端口只剩三个内容 section；detail kind 不再接受 depth。

## 7. 读代码的顺序

1. `shared/invest/stream.ts` + `shared/invest/manifest.ts`：provider 能声明什么。
2. `host/invest/hub/index.ts` + `slots.ts`：一条上游怎么被复用。
3. `host/invest/scenes/score.ts` + `select.ts` + `arbiter.ts` + `runtime.ts`：怎么选源。
4. `host/invest/datasets/hub.ts`：dataset/scene 怎么被轮询、扇出、宽限。
5. `shared/mux/wire.ts` + `host/mux/server.ts` + `host/mux/broker.ts`：一条 socket 怎么
   承载订阅。
6. `host/mux/kinds/*`：每个 kind 落到哪个上游。
7. `client/mux/{transport,client,port,lane}.ts` + `client/index.ts`：页面怎么接。

## 8. detail 是不是「分子」，该不该还原成 dataset

> 落地设计（provider 缺口矩阵、目标 kind、组合订阅 hook、迁移顺序）见
> [2026-11-26 订阅原子化与组合订阅设计](../superpowers/specs/2026-11-26-subscription-atomization-design.md)。

先拆四个视角，否则「分子/原子」会指向不同东西：

| 视角 | detail 现在 | 是不是分子 |
|---|---|---|
| 线上订阅 | 每条 `sub` 带一个 `section`；broker identity 是 `(root, venue, ticker, section, locale)` | **不是**，每条订阅已经是一个原子 |
| 传输 kind | 一个 `detail` kind 覆盖 `news / announcements / profile` 三个 section，共用 `KindInfo.version = 1` | 是「家族」，但不是一次订阅三个 section |
| 数据契约 | 三个 section 的载荷形状不同，但共用一个 kind 版本；没有 per-section schema / 目录项 | **是**，这才是真正该原子化的地方 |
| 解析服务 | `DetailService` 做多 provider 的 `accepts` / priority / 选择 / `profile` 合并 / `live` | 是分子，而且应该保留为分子 |

`dataset` 也不是原子：普通 provider dataset 是原子，scene 是「候选池 + 仲裁器」的分子。
`dataset` 是**通用载体**，不是最小单位。所以「把 detail 还原成 dataset」只在「换一个
契约/载体」的意义上成立，不会自动让它变原子。

### 8.1 为什么它现在确实像一个分子

- `DETAIL_SECTIONS` 有三个：`news`、`announcements`、`profile`
  （`shared/detail.ts:21`）。
- 三个 section 的语义不同：`news/announcements` 是条目流，`profile` 是**多 provider
  合并**（`MERGED_SECTIONS` 只有 profile，`host/detail/service.ts:117`）。
- TTL / 轮询节奏不同：news 60s；announcements 300s；profile 600s（同文件
  `:41-47`、`host/mux/kinds/detail.ts:18-23`）。
- `DetailResponse` 自带 `source / asOf / fetchedAt / stale`，但 `detail` kind 只声明
  `version: 1`，三个 section 没有各自的 schema/版本。
- `DetailProvider.live` 只属于 detail，不属于 dataset；mux 的 `detail` kind 目前又
  只走 `read` 轮询，连这个 `live` 都没接（见 §6.3）。

### 8.2 如果还原，收益和代价

收益：

- `/datasets` 能列全（含 `versions`/`schemas`），`/datasets/:id` 能按 id 读一份；
- 复用 `DatasetHub` 的 dedupe、5s 地板、宽限、`last`、`source/degraded/stale`；
- 旧 `/stream` 与 mux 的 detail 订阅可共享同一份上游，消掉 §6.5 的双轮询；
- `subscribe` 能接 `DetailService.live`，顺带修掉 mux detail 丢原生盘口推送；
- 通用 `useDataset` 可以渲染 detail section，不必为 detail 单独维护一个端口。

代价：

- `DetailService` 的多 provider 选择、`profile` 合并、`accepts`/priority 不会被
  `DatasetProvider` 替代；必须保留，dataset 只是外面一层适配器；
- `dataset` 是开放命名空间（`<plugin>:<local>`，`shared/invest/dataset.ts:34`），
  要保留 `detail:*` 或改用 `dsh-invest:detail-*` 并防占名；
- `DetailResponse` 已经是带 `source/asOf/fetchedAt/stale` 的信封，套进 `DatasetEvent`
  会出现两层 `source/asOf`；`degraded` 目前 detail 没有，要补；
- 三个 section 需要三个 dataset id 或一组按 section 分版本的契约；一个
  `dsh-invest:detail` + `params.section` 仍然是一个分子，且拿不到 per-section 版本。

### 8.3 三种做法

**A. 保留 kind，只补契约元数据（最小改动）**

- 给 `detail` 增加 per-section 的 `DetailSectionInfo`（schema/版本/节奏）或扩展
  `KindInfo`；帧上补 `source/degraded`；mux detail kind 接 `live`。
- 不改变解析层和传输层，风险最低。
- 适合「只是想让 detail 更可发现/更可解释」，不适合「统一数据面」。

**B. 四个 core-owned dataset，DetailService 继续做 resolver（推荐，如果要做）**

- 注册 `dsh-invest:detail-news`、`...-announcements`、`...-profile`；
  每个 dataset 声明 schema/version/`minIntervalMs`/`cacheTtlMs`。
- `read` 包 `DetailService.read`；`subscribe` 包 `DetailService.live`，没有 live 就
  回退轮询（`DatasetHub` 已支持）。
- `DetailService` 的候选选择、`profile` 合并、`accepts` 一概不动；不要把这些 provider
  再注册成 dataset 候选，否则会在 dataset 层和 detail 层各选一次。
- 保留 `detail` kind 一个 minor 做兼容，然后退场；旧 `/detail/ws` 按 D-57 的节奏处理。
- 这条路同时解决 §6.3 和 §6.5 的两条现状缺口。

**C. 把每个 detail provider 变成 dataset provider（不建议）**

- `profile` 的合并语义、`accepts`、`priority`、`live` 都没有对应的 dataset 概念；
- 同一个 section 会在 dataset 层和 detail 层各选一次，样本账本被拆成两份；
- 只是把 `DetailService` 的职责摊到多个 dataset 上，概念没有变少。

### 8.4 判据

一个「原子」应该同时满足：**一个稳定身份、一个稳定载荷契约、一种投递语义、一个
owner**。`detail:<section>[:<plane>]` 今天满足身份 / 投递 / owner，缺的是 per-section 的载荷
契约与目录；所以该补的是**契约粒度**，不是把 `DetailService` 拆掉。

如果目标是「统一 kind 分类」，更自然的轴不是「分子/原子」，而是 **stream vs read**：

- stream：`market`（8）、`private`（4）、`exec`（2）；
- read/poll：`dataset`（通用载体）；`detail`、`quotes` 可以作为 core-owned dataset
  收进来。

这样 kind 从 17 个降到 14 个，read 面只剩一个 `dataset`，而 `DetailService` /
`WatchlistService` 仍然是它们各自的 resolver。这是一个自洽的终局，但它是一次契约层
重构，不是给 `detail` 改个名字。
