# 多频道合并推送（combined stream）设计

> 日期：2026-11-06 · 状态：已定稿（2026-11-06 评审通过并落地）
> 读者：接手的 builder。决策来源：**【用户】**＝提问方当场拍的；**【我的判】**＝代拍的；
> **【代码】**＝本地逐行核实过的现状。
> 相关：[05 §4.2](../../architecture/05-data.md)、[17 §4](../../architecture/17-data-source-plugins.md)、
> [2026-11-03 行情出站流量治理](../plans/2026-11-03-market-data-traffic.md)。

## 0 · 一句话

给 `VenueStream` 加一个**可选的** `batch` 能力描述，并在 `live.ts` **下面**加一层连接池：
同一个 `(工作区, venue)` 的所有 `(ticker, timeframe)` 频道共用一条上游 WebSocket，
频道按需 `SUBSCRIBE` / `UNSUBSCRIBE` 动态增删。Binance 是第一个实现者；没声明 `batch`
的源走原路径，行为一个字节都不变。

## 1 · 问题（代码现状）

今天的设计是「一条订阅一条 socket」：

| 事实 | 位置 |
|---|---|
| `makeSubscription` 自己持有 socket、重连链、轮询回退 | `host/feed/live.ts:140-367` |
| 建连是「一条订阅一次」 | `host/feed/live.ts:285` |
| 去重按**序列**做：不同序列互不相干 | `host/feed/live-registry.ts:126` |
| Binance 的频道是「一 symbol 一 interval 一个 URL」 | `integrations/dsh-invest-provider-binance/src/host/stream.ts:97` |

于是：一个工作区开 10 个面板（10 条**不同**序列），宿主就挂 10 条到同一 origin 的
WebSocket —— 10 次 TLS 握手、10 条重连链、10 份 ping/pong。`live-registry` 只能把
「同一条序列被盯盘和图表各订一次」收成一条，收不了 10 条不同序列。

Binance 侧这是一笔硬账（[官方文档][bn-ws]，2026-11-06 核对）：单连接最多 1024 个
stream、入站消息 5 条/秒、**300 次连接/5 分钟/IP**，且单条连接 24 小时会被强制断开。
10 条连接里跑的本来可以是同一条。

另一半：`parseBinanceFrame` **已经**能解合并帧（`{stream, data}` 那一层，
`stream.ts:66-88`）。缺的只有两件：怎么把多条频道拼进一条连接、怎么把帧分回去。

[bn-ws]: https://github.com/binance/binance-spot-api-docs/blob/master/web-socket-streams.md

## 2 · 为什么不把 Binance 特例写进核心

两条现成的红线：

- **微内核**：核心里出现某个交易所的**协议知识**（频道拼法、`stream` 字段）就是缺陷
  （AGENTS.md「微内核的判据」）。所以「能不能多频道」必须是 `VenueStream` 上的能力
  声明，具体频道怎么写留在 provider 包。
- **`VenueStream` 是 provider 的公开契约**（provider 从 `dsh-invest` import 它）。
  加**可选**字段是向后兼容的；加必填字段等于逼 8 个 provider 一起改。

【我的判】能力放契约、实现放 provider，**这次只实现 Binance**。CCXT 的多频道语义
各家不同（有的要 `subscribe` 帧、有的按 `{op, args}`），另开一份设计。

## 3 · 契约（core，`host/feed/streams.ts`）

### 3.1 `VenueStream.batch`

```ts
/** 一条流「把多条频道装进一条连接」的能力。缺席 = 一条订阅一条 socket。 */
export interface VenueStreamBatch {
  /** 一条订阅在合并连接里的频道名；拼不出时返回 undefined（该订阅直接轮询）。 */
  channel(query: StreamQuery): string | undefined;
  /** 建连用的 URL：给定初始频道集合；拼不出时 undefined（回退轮询）。 */
  url(channels: readonly string[]): string | undefined;
  /**
   * 连上之后增订的帧。缺席 = 只能建连时一次性给全，池不会往这条连接上加频道
   * （即：第二个订阅者会另开一条连接）。
   */
  subscribe?(channels: readonly string[]): unknown;
  /** 退订帧；缺席时池只做本地计数，不通知上游。 */
  unsubscribe?(channels: readonly string[]): unknown;
  /** 合并帧 → 频道名；不是频道帧（控制回复 / 心跳 / 错误）时返回 undefined。 */
  channelOf(payload: unknown): string | undefined;
}

export interface VenueStream {
  readonly id: string;
  url(query: StreamQuery): string | undefined;
  parse(payload: unknown): StreamBar[];
  subscribe?(query: StreamQuery): unknown;
  /** 【新】这条流支持一条连接装多条频道。 */
  readonly batch?: VenueStreamBatch;
}
```

三条口径：

1. **`channel` 的返回值就是上游唯一的频道名**，池按它去重：`(ticker, timeframe)`
   相同 ⇒ 同一条频道。`session` 不进频道名（Binance 的 kline 与 session 无关），
   也不进 `attach` 的入参：每个订阅者自带一个 sink，池按**频道 → sink 集合**计数，
   所以 `live-registry` 那两条 regular / extended 记录各收各的 `closed`/`transport`，
   上游只订一次。
2. **`channelOf` 必须认这条连接上的所有频道帧**，读不懂就 `undefined`（一帧坏数据
   不能断连接）；`undefined` 的帧直接丢。
3. **声明了 `batch` 的流，运行时不再调 `url(query)` / `subscribe(query)`**（单流那两个
   入口对它是死路径，但留在契约里给测试与其它消费者）。

### 3.2 兼容性

- 可选字段 ⇒ 现有 8 个 provider 零改动；`VENUE_STREAMS` 仍然为空。
- 单流路径（`url` + `subscribe` + `parse`）的代码路径原样保留 —— 它是 Coinbase、
  Hyperliquid、以及所有轮询源的唯一路径。

## 4 · 运行时：`host/feed/pool.ts`（新文件）

### 4.1 为什么是新文件而不是塞进 `live.ts`

`live.ts` 现在是「一条订阅的生命周期」（socket、连接超时、轮询回退、重连退避、
generation 防陈旧回调），已经 387 行、是全仓最脆的文件。池是**另一种**生命周期
（连接的生命周期，多个订阅共享），两者混在一个文件里，下一个改重连的人会同时改到
两条路径。所以：新文件放连接，`live.ts` 只多一个「有 `batch` 就走池」的分支。

### 4.2 面

```ts
export interface ChannelPool {
  /**
   * 占一个频道。**登记完成后、返回之前**同步播一次连接状态：
   * `open` ⇒ `sink.up()`；`down` ⇒ `sink.down()`；`connecting` ⇒ 不回调
   * （与 `MarketStream.onStatus` 的「立即回调一次当前值」同一条约定，
   * `client/chart/market-stream.ts:204`）。
   */
  attach(input: {
    // 键就是 query.venue（代理按它选；工作区由 LiveBars 实例隐含）
    readonly query: StreamQuery & { readonly venue: string };
    readonly channel: string;
  }, sink: {
    /** 这条频道的一帧（已由 stream.parse 解过）。 */
    bars(items: readonly StreamBar[]): void;
    /** 连接开着 / 断了 —— 订阅者据此切 websocket ⇄ polling。 */
    up(): void;
    down(): void;
  }): { stop(): void };
  stop(): void;
}
```

**为什么 `up`/`down` 必须「播种」而不是只发事件**：一个面板晚一步挂到已经开着的连接上，
如果只等状态**变化**，它永远收不到 `up()` ⇒ `transport()` 整个生命周期都是 `connecting`，
而 `market-stream.ts:184` 会把这个值原样 ack 给浏览器；反过来，在退避期间（默认最长
`reconnectMaxMs`）挂上来的订阅永远收不到 `down()` ⇒ `live.ts` 不启动轮询、也收不到
任何数据 —— 正是仓库数据态约定里禁止的「永恒转圈」。所以 attach 必须同步播一次；
**只有 `connecting` 不播**（那时 `connecting` 就是真话，播 `down` 会让 `live.ts`
白打一次 REST 轮询）。

构造参数：`stream: VenueStream & { batch: VenueStreamBatch }`、`connect`、
`connectTimeoutMs`、`reconnectMinMs`、`reconnectMaxMs`、`warn`、
`maxChannelsPerConnection`（缺省 256）。

### 4.3 六条实现口径

1. **键是 `venue`，不是 stream.id、不是 origin。**
   代理是按 **provider/venue** 配的（`src/index.ts:1884` 的 `hostProviderOf`），
   跨 venue 合并等于让一条连接替另一条走代理 —— 那类错误只会表现为「某些请求走了
   别人的代理」，没有报错。`LiveBars` 本身已经是**每个工作区一个实例**
   （`src/index.ts:1862`），所以工作区天然在键里，池不用再存 root。
   池把**第一个** attach 的 `query` 留给 `connect(url, query)` —— 代理选择读的是它。
2. **同 venue 可以有多条连接**：每条连接最多 `maxChannelsPerConnection` 个频道。
   缺省 **256** 不是拍的：**实测** 256 个频道拼成 5935 字节的 URL 建连成功，且
   `LIST_SUBSCRIPTIONS` 回全 256 条（见 §9）。用户的 HTTP 代理不影响这件事 ——
   `CONNECT` 请求行只带 `host:port`，长 URL 在隧道里。满了就在同一 venue 下开
   第二条连接：宁可多一条连接，也不静默丢频道。
3. **频道集合怎么交给上游**：
   - **建连**：URL 带**当时**的全部频道（`/stream?streams=a/b/c`）。
   - **`open` 之后**：只把**握手期间新挂上来**的频道（`pending` 集合）合成**一帧**
     `SUBSCRIBE` 发出去；如果 URL 已经带全了，这一帧根本不发。
   - **运行期新增**：按 tick 合并成帧（每帧 ≤ 200 个频道），入站预算（Binance
     5 条/秒，含 ping/pong）里留余量。
   - **移除**：`UNSUBSCRIBE`，且只在**该频道的最后一个订阅者**离开时才发。
   两条都是实测过的（§9）：URL 里已有的频道再 `SUBSCRIBE` **不会重复推送**，所以
   `pending` 帧即使与 URL 撞上也无害；`UNSUBSCRIBE` **能拆掉 URL 建立的频道**，所以
   不需要「URL 频道不可撤」的特殊路径。
4. **连接级失败只有一条重连链**：失败 → 通知这条连接上所有订阅者 `down()`
   （它们各自回退轮询，REST 没法合并），然后按 `reconnectMinMs` 指数退避、上限
   `reconnectMaxMs`；每次尝试有 `connectTimeoutMs` 握手超时；重连成功后
   **按当前频道集合重建 URL**（不额外发全量帧），再通知 `up()`。
   这一条是本设计最实质的收益：今天一次断线 = N 条订阅各起一条重连 + 各一轮轮询，
   正是 2026-11-03 那次流量事故的形态。
5. **不加宽限期**：`live-registry` 已经有 30 秒（`live-registry.ts:116`），再叠一层
   只会让空连接多活 30 秒。最后一个频道离开 ⇒ 立即 `close()`。
   （registry 的宽限期保住的是**订阅**，订阅还在 ⇒ 频道还在 ⇒ 连接还在，抖动时不会拆。）
6. **provider 的每个回调都在错误边界里**。`channelOf` / `url` / `subscribe` /
   `unsubscribe` 与 `parse` 一样是外部代码:它们从 ws 的 message 事件、定时器与
   `onopen` 里被调用,抛出去就是未捕获异常(宿主判致命)。所以 `channelOf` 抛错只丢
   这一帧、`url` 抛错按连接失败处理、控制帧生成/发送抛错只 warn 且**不**把频道记成
   已订阅(否则要等到下次重连才会重订)。
7. **入站解码不能直接复用 `decodeFrame`**：那个函数把「文本 → JSON → `parse`」一次做
   完，池在中间还需要读到 `channelOf`。所以池自己做前三步（文本/`Uint8Array` → JSON），
   再 `channelOf` → `stream.parse`。`parse` 抛错按「这一帧丢掉」处理（契约要求它
   不抛，但 provider 是外部代码：一次坏帧不该断掉整条连接上的 10 个频道）。

### 4.4 `live.ts` 只改两处

1. `makeSubscription` 开头解析出 `stream` 后：有 `batch` **且** `batch.channel(query)`
   有值 ⇒ 走池分支，否则走今天的路径。池分支里 `transport` 初值 `connecting`，
   `up()` ⇒ `websocket` + 停轮询，`down()` ⇒ `polling` + 起轮询（沿用现有的
   `startPolling` / `pollDelay` 退避），`bars()` ⇒ `emit({ bar, closed, transport: 'websocket' })`。
2. `stopAll()` 连带 `pool.stop()`；`transports()` 语义不变（仍是每条订阅一行）。

**不加 `stats()`**：诊断数据在测试里已经拿得到 —— `live.spec.ts` 注入的 `connect`
（`FakeSocket.instances`）数一数就知道开了几条连接；线上验收看代理/`lsof`。
加一个只有测试读的公开方法会顺带逼所有 `LiveBars` 替身补实现（例如
`tests/host/trading/market-watch.spec.ts:34`），不值。

## 5 · Binance 的实现（`provider-binance/src/host/stream.ts`）

```ts
const batch: VenueStreamBatch = {
  channel({ ticker, timeframe }) {
    const interval = BINANCE_STREAM_INTERVALS[timeframe];
    if (interval === undefined) return undefined;
    return `${tickerOf(ticker).toLowerCase()}@kline_${interval}`;
  },
  url(channels) {
    return channels.length === 0 ? undefined : `${origin}/stream?streams=${channels.join('/')}`;
  },
  subscribe(channels) {
    return { method: 'SUBSCRIBE', params: channels, id: nextControlId() };
  },
  unsubscribe(channels) {
    return { method: 'UNSUBSCRIBE', params: channels, id: nextControlId() };
  },
  channelOf(payload) {
    const name = recordOf(payload)?.['stream'];
    return typeof name === 'string' && name !== '' ? name : undefined;
  },
};
```

- **即使只有一条频道也走 `/stream?streams=`**。否则「第二条频道进来」就只能重连，
  而那会把第一条也断掉。`parseBinanceFrame` 两种外壳都吃，不需要改。
- `id` 用模块级自增；`{result:null,id}` 与 `{code,msg}` 都不带 `stream` ⇒
  `channelOf` 返回 undefined ⇒ 池丢弃。
- 三个 venue（`binance` / `binance-testnet` / `binancefutures`）共用 `binanceStream()`，
  所以 `batch` 一次写好三个都拿到。

## 6 · 行为矩阵

| 源 | 今天 | 之后 |
|---|---|---|
| Binance 现货 / 测试网 / 永续 | N 序列 = N 条 socket | 每个 venue 1 条（频道 ≤ 256），同一频道只订一次 |
| Hyperliquid（CCXT，URL 自带频道 + `subscribe` 帧） | 1 序列 1 条 | 不变（未声明 `batch`） |
| 无推送描述的源（Coinbase 等） | 直接轮询 | 不变 |
| 盯盘 / 图表 / 自选 | 经 `live-registry` 复用 | 不变（池在它下面） |
| 浏览器 ⇄ 宿主线协议 | `shared/market-stream.ts` | **一个字都不动** |

## 7 · 非目标

- **不跨 venue 合并**，也不合并 spot + perp：不同 origin，且代理按 venue 配。
- **不合并 REST 轮询**：`feed.bars` 是一条序列一次读，没有可合并的通道。
- **不解决「订阅成功但上游永不推送」的静默冻结**（今天单流也一样）：那需要一个
  按频道计的 watchdog，另开。
- **不改浏览器 ⇄ 宿主的线协议**：`shared/market-stream.ts` 与 `market-stream.ts`
  一行不改；浏览器仍然是「一页一条 WS + `id` 多路复用」。
- **不加新依赖**：控制帧就是 `socket.send(JSON.stringify(...))`。
- **不补「重连期间漏掉的 bar」**：与今天一致（`market-watch` 自己按 transport 变化
  补历史；图表等下一帧）。
- **不动 `live-registry` 的键与宽限期**，也不动 `shared-feed` 的读路径。
- **不给其它 provider 加 `batch`**。

## 8 · 验收

1. 一个工作区对 `binance` 开 10 个不同 symbol 的面板 ⇒ 注入的 `connect` 只被调用
   **1 次**（测试里数 `FakeSocket.instances`）；宿主侧对本机代理/`lsof` 只有一条到
   `data-stream.binance.vision` 的连接。
2. 新开第 11 个面板 ⇒ **不重建连接**，只多发一帧 `SUBSCRIBE`；关掉一个 ⇒ 一帧
   `UNSUBSCRIBE`；关完 ⇒ 连接关闭、没有残留定时器。
3. 掐断连接 ⇒ 只见**一条**重连尝试序列；期间 10 条订阅各自回退轮询且
   `transport()` 报 `polling`；重连成功按当前集合**重建 URL**（期间没有新增就
   一帧也不发），`transport()` 回到 `websocket`。
4. 非 `batch` 源行为与今天逐字节一致：`tests/host/feed/live.spec.ts` 现有用例全绿。
5. 频道数超过 `maxChannelsPerConnection` ⇒ 同一 venue 下开第二条连接，**不丢频道**。
6. 握手期间挂上来的频道 ⇒ `open` 后一帧 `SUBSCRIBE` 补发，**不重连**；已经开着的
   连接上再挂新订阅 ⇒ `up()` 立刻到达（`transport()` 是 `websocket` 而不是
   `connecting`）；退避期间挂上来 ⇒ `down()` 立刻到达并开始轮询。
7. 定向测试（不跑全量，见 AGENTS.md）：
   - 新增 `tests/host/feed/pool.spec.ts`：一连接多频道 / 握手期新增走 `pending` 帧 /
     增订不重连 / 退订只发一次 / 退订后不再派发 / 连接级失败只重连一次 /
     重连按集合重建 URL / `attach` 同步播种 `up`·`down` / 上限溢出开第二条 /
     `stop()` 清干净；
   - `tests/host/feed/live.spec.ts` 加 3 例：`batch` 时走池、池断线时回退轮询并恢复、
     非 batch 流不受影响；
   - `integrations/dsh-invest-provider-binance/tests/stream.spec.ts`：`channel` /
     `url` / `channelOf`（裸帧与合并帧两种外壳）。

## 9 · 风险与实测结论

以下四条是 2026-11-06 在本机用 `ws` 直连 `data-stream.binance.vision` 实测的，
它们直接决定了 §4.3 的口径：

- **合并流端点可用**：`/stream?streams=btcusdt@kline_1m/ethusdt@kline_1m` 建连成功；
  连上后发 `{"method":"SUBSCRIBE","params":["btcusdt@kline_5m"],"id":1}` 收到
  `{"result":null,"id":1}`，新频道**立刻开始推流、没有重连**；每条帧都带 `stream`。
  ⇒ origin 不用换成 `stream.binance.com`。
- **URL 里已有的频道再 SUBSCRIBE 不会重复推送**：21 秒收到 10 帧（2 秒一拍的正常
  节奏），没有一对同 `E` 的重复帧，`LIST_SUBSCRIPTIONS` 里也只有一条。⇒ `pending`
  帧与 URL 撞上无害，不必做「哪些频道由 URL 建立」的簿记。
- **`UNSUBSCRIBE` 能拆掉 URL 建立的频道**：拆后 11 秒 0 帧。⇒ 不需要「URL 频道不可撤」
  的特殊路径，关面板就是关频道。
- **长 URL 不是问题**：256 个频道拼成 **5935 字节**的 URL 建连成功，
  `LIST_SUBSCRIPTIONS` 回全 256 条。⇒ 缺省上限 256 是测得的值，不是猜的。用户的
  HTTP 代理也不受影响（`CONNECT` 只带 `host:port`）。

仍然未验证的：

- **futures（`fstream.binance.com`）的合并流**：同一台机器上裸 `/ws` 与
  `/stream?streams=` **都**超时（端点不可达，大概率地域/网络，与合并流无关）。
  它走的是同一套协议，但「同一套」是推断不是证据。
  **决定（2026-11-06，落地时）：保留 `binancefutures` 的 `batch`。** 本机不可达是
  网络/地域问题，不是形状不对；而且万一 `/stream?streams=` 真被 futures 拒掉，失败
  路径是握手失败 → `fail()` → 这条连接上的订阅回退 HTTP 轮询（今天的行为），不是
  静默丢数据。哪天有人实测到被拒，第一件事是把这一条改成确认结论。
- **futures 的频道数上限**本次按现货文档执行；实施时看一眼 futures 文档，若有更小的
  上限，只改 `maxChannelsPerConnection`。
- **5 条/秒的入站预算**：池按 tick 合并，但「面板疯狂开关」仍可能把预算打满。
  v1 不做秒级限流；真出现就加一个 1 秒窗口的令牌桶（今天的单流路径同样没限）。
- **合并帧每帧多一个 `stream` 字段**（约 20–30 字节）。10 条频道、1 秒 2 帧的
  量级下可以忽略；如果将来换成逐笔，重新算一遍。

## 10 · 文档同步（实施时一起改）

### 实测记录（2026-11-06，本机）

- 用真实端点直接驱动连接池（`binance` / `data-stream.binance.vision`，不经过界面）：
  3 条不同 symbol 的 1m 频道 → **1 条 socket**，URL 只带第一条
  （`/stream?streams=btcusdt@kline_1m`）；握手完成之后第 4 条频道挂上来 → 仍是
  **1 条** socket（走 `SUBSCRIBE` 帧，不重连）。24 秒内各频道收到的 K 线数是
  11/11/11/7（第 4 条晚 12 秒才挂上，2 秒一拍），`up()` 四条都收到。
- **走 `index.ts` 同一条装配**（`createLiveBars` + `createLiveRegistry` + 真实 `ws`）再跑一次：
  3 条订阅 → **1 条** socket；9 秒后仍是 1 条，三条 `transports()` 都是 `websocket`；
  掐断这条连接 → **只重连 1 次**（不是 3 条各一次）、只 warn 一行，5 秒后三条都恢复
  推送（K 线数从 4 涨到 8）。这就是 §8.3 的「一次断线一条重连链」。
- **界面级 e2e 已补**（`e2e/stream/01-single-upstream.spec.ts`，2026-11-06 本机通过）：
  隔离的 DSH_HOME + 临时工作区里，paper Run 盯 `BTC/USDT` + `ETH/USDT`，再把图表切回来
  叠一只 —— 宿主到 `data-stream.binance.vision:443` 的 CONNECT 隧道**全程只有 1 条**
  （等它出现后采样 15 秒峰值 = 1；图表起来后仍是 1）。合并之前这里是 2~3 条。
  观测点不是 `lsof` 而是工作区设置里指向测试自带代理的 `proxy.url`：这台机器上
  Playwright worker 里的 `lsof` 看不到 e2e 宿主进程的 socket（同一条命令在 shell 里
  能看见），代理是唯一稳定的观测点，且它测的正是宿主真实的出站路径。
- 未做：界面里开 10 个**图表标签**（这个 UI 一次只活一张 Vela，多图不会同时订阅；
  多序列的真实来源是盯盘的白名单/持仓），所以 e2e 用「盯盘两只 + 图表一只」。

`docs/architecture/05-data.md` §4.2 的第一句现在写的是「`host/feed/live.ts`：**每条**
`(venue, ticker, timeframe)` 先建 WebSocket」。合并流落地后这句是错的，要改成
「声明了 `batch` 的流按 `(工作区, venue)` 共用一条连接，其余仍是一条订阅一条」。
这是唯一一处需要改的架构文档；`17-data-source-plugins.md` 讲的是 provider 怎么注册，
契约新增的是可选字段，不需要改。
