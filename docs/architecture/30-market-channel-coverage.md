# 30 · Provider 行情通道覆盖

> 2026-11-26。只记「哪些 provider 的上游有实时行情、我们接到哪一步」。
> 契约见 [`shared/invest/stream.ts`](../../packages/dsh-invest/src/shared/invest/stream.ts)；

## 1. 状态表

`✅` 已接入并有单测；`⚠️` 上游有实时接口但本版未接（写明原因）；`—` 上游没有可用的实时行情接口。

| provider / venue | bars | ticker | trades | orderbook | mark/funding/liq/bids | private | 上游 |
|---|---|---|---|---|---|---|---|
| `binance`（spot/linear/inverse） | ✅ | ✅ | ✅ | ✅ | ✅（仅期货/币本位） | ✅（仅永续） | Binance WS |
| `binance-testnet` | ✅ | ✅ | ✅ | ✅ | — | — | Binance testnet WS |
| `ccxt.*` | ✅* | ✅* | ✅* | ✅* | ✅* | ✅* | ccxt Pro `watch*` |
| `polymarket` | — | — | ✅ | ✅ | — | — | CLOB market WS |
| `sina.futures` | — | ✅ | — | — | — | — | `wss://w.sinajs.cn/wskt` |
| `longbridge` | — | ✅ | ✅ | ✅ | — | ✅（orders/myTrades 推送，余额/持仓 30s 快照） | Longbridge OpenAPI SDK（QuoteContext/TradeContext） |
| `tencent-finance` | — | ✅（轮询 5s） | ✅（轮询 3s，当日分笔） | ✅（轮询 3s） | — | — | 只有 HTTP（`qt.gtimg.cn` / `stock.gtimg.cn`） |
| `eastmoney` | — | ✅（轮询 5s） | — | ✅（轮询 3s，只 ETF） | — | — | 只有 HTTP（`push2`） |
| `infoway` | — | — | — | ✅（轮询 3s） | — | — | 只有 HTTP；免费档 1 次/秒 |
| `fmp` | — | — | — | — | — | — | EOD REST |
| `coingecko` | — | — | — | — | — | — | REST |
| `cninfo` / `coindesk` / `theblock` | — | — | — | — | — | — | 内容/RSS |
| `sina`（`sina:global` 等 dataset） | — | — | — | — | — | — | 只有 dataset，不是 venue |
| `sse` / `szse` / `cnindex` / `tushare` / `lixinger` / `ths` / `viben` | — | — | — | — | — | — | 无实时行情接口；只有 history/dataset |

`*` 只在 ccxt 发现的 `hasWatch*` 为真时声明；没有该能力的交易所不会假装有推送。

「轮询」指 provider 的 `stream` 切面里按固定间隔读一次 HTTP 快照，连接/宽限/重连仍归
Hub：对使用方它和推送是同一个 `ticker` / `orderbook` 通道。

## 2. 已接入的细节

### 2.1 Binance

`connectBinanceMarketStream` 把合并流按 channel 拼成
`wss://<origin>/stream?streams=...`：

- `bars`：`<symbol>@kline_<interval>`；
- `ticker`：`<symbol>@ticker`；
- `trades`：`<symbol>@aggTrade`；
- `orderbook`：`<symbol>@depth{5|10|20}@<speed>`，`speed` 按市场取 —— 现货 `1000ms`、U 本位/币本位 `500ms`（期货上游不认 `1000ms`：不报错但**不发帧**，盘口会一直空着）；档位字段也按市场分两种：现货 `bids`/`asks`、期货 `b`/`a`；
- `markPrice` / `fundingRate`：共用 `<symbol>@markPrice@1s`；
- `liquidations`：`!forceOrder@arr`（全市场）或 `<symbol>@forceOrder`；
- `bidsAsks`：`<symbol>@bookTicker`。

币本位的档位数量是「张」：建这条连接前先读一次 `dapi/exchangeInfo` 的 `contractSize`
（缓存 10 分钟），把 `@depth` / `@bookTicker` 的数量折成「币」；读不到就让订阅可重试地失败，
不拿张当币画。

`markPrice/fundingRate/liquidations` 只对 USDⓈ-M / COIN-M 声明，并写进
`StreamCaps.channelMarkets`；spot 在 Hub 订阅入口就得到 `not-covered`，不会把同一条
slot 上支持的通道一起拖垮。私有 user data stream 仍只服务执行器，没有变成
`balance/orders/positions/myTrades`。

### 2.2 CCXT

`channelsOf` 增加 `hasWatchOrderBook`，`proStream.connect` 增加
`watchOrderBook` 分支；`DepthSnapshot` 由 `bids/asks` 的 `[price, amount]` 折成，
按 `spec.depth` 截断。其余公开/私有通道沿用既有 `watch*`。

### 2.3 Polymarket

CLOB 公共 WS：`wss://ws-subscriptions-clob.polymarket.com/ws/market`。按 token id
订阅 `{type:'market', assets_ids:[...]}`；`book` 是快照、`price_change` 是增量、
`last_trade_price` 是成交。每 10s 发 `PING`。`ticker` 没有稳定上游，未声明。

### 2.4 Binance 私有流

只接 USDⓈ-M / COIN-M 永续：

- `POST /fapi/v1/listenKey`（或 `/dapi/v1/listenKey`）→ `wss://fstream|dstream/ws/<key>`；
- `ACCOUNT_UPDATE` → `balance` / `positions`；
- `ORDER_TRADE_UPDATE` → `orders` / `myTrades`；
- 每 25 分钟续期；`credentialRef` 解析为凭据存储的 id，读不到就 `forbidden`；
- 现货 user data stream 不在本版（会 warn 后忽略），不假装支持。

### 2.5 Longbridge

通过官方 `longbridge` SDK 的 `QuoteContext`：

- `setOnQuote` → `ticker`；
- `setOnDepth` → `orderbook`；
- `setOnTrades` → `trades`；
- `subscribe(symbols, [SubType.Quote|Depth|Trade])` / `unsubscribe` 跟着 spec 增删；
- SDK 自己维护 binary WS 与重连；`createLongbridgeQuoteContext` 从
  `CredentialSeam` / 环境变量读 `LONGBRIDGE_APP_KEY` / `APP_SECRET` / `ACCESS_TOKEN`。
- 私有 `TradeContext`（`TopicType.Private`）已接 `orders` / `myTrades`：订单变化
  按 `executedQuantity` 增量发成交。
- `balance` / `positions` 没有推送接口：`accountBalance()` / `stockPositions()` 在
  建连时各发一次快照，之后 30s 刷新；这是快照节奏，不是逐笔推送。

### 2.6 A 股：腾讯与东财的 ticker

两家都只有 HTTP 快照，`ticker` 与 `orderbook` 从同一份快照（或同一张报价表）里取，
不是两条上游：

- **腾讯**：`ticker` 与 `orderbook` 是**两条独立的连接**（`tencent#ticker#<symbol>` /
  `tencent#orderbook#<symbol>`），各自轮询、各自退订 —— 盘口那条要拿名称与五档、还会
  回退，ticker 只读报价，一条出问题不连累另一条。ticker 5s、盘口 3s；行情时间不再
  前进（休市/午休/停牌）时降到 60s。上游的简版接口 `q=s_<code>` 只有价/涨跌/量/额，
  没有开高低与昨收，所以 ticker 用全量 `q=`（只解析报价字段）。覆盖 0/3/6 开头的
  A 股，场内基金（5/1 开头）仍不给。
- **东财**：ticker 与 orderbook **分开 connKey**（`#ticker#` / `#orderbook#`）。盘口
  只认场内 ETF（五档），个股是 `not-covered`；共用一个连接会让一条盘口订阅把 ticker
  一起拖垮。ticker 读 `push2/stock/get` 的报价字段，个股与 ETF 都给。两家都靠
  `fltt=2&invt=2` 让上游直出小数价 —— 不带的话上游按 `f59` 给整数（茅台 `f43=146900`）。
  2026-11-26 盘后实测：该端点**不回** `f11..f40`（只回价/量/额），所以东财盘口在盘后
  没有档位；ticker 只依赖价/量/额，不受影响。

`StreamTicker` 因此有 `open/high/low/prevClose` 四个可选字段：加密是 24 小时窗口，
股票是当日。长桥的报价没有昨收，缺省。

### 2.6.1 腾讯的 `trades`

逐笔是**第三条独立连接**（`tencent#trades#<symbol>`），读
`stock.gtimg.cn/data/index.php?appn=detail&action=data&c=<symbol>&p=<page>`：
一页 70 笔，`p` 从 0 递增，翻过末页回**空 body**。量是手、额是元，方向是 `S`/`B`/`M`
（中性，如集合竞价与盘后定价），约 3 秒一笔的**分笔**，不是 Level-2 逐笔。
2026-11-27 实测：`sh600519` 全天 3700 笔 / 53 页，`sz000001` 4620 笔 / 67 页。

三个上游事实决定了驱动长什么样（实现在 `host/ticks.ts`）：

1. **没有「取最近 N 笔」的参数**，最新成交只在末页。页号单调，所以冷启动用
   倍增 + 折半找末页（约 12 次请求、实测 1.3s），稳态只重读已知末页。
   末页没满 70 笔就说明后面还没有新页，不必再探。
2. **只有 `HH:MM:SS`，没有日期**。交易日取自报价快照（`ticker` 的 `timestamp`），
   不是本地时钟 —— 开盘前上游可能还挂着上一交易日的明细，用本地时间会把整屏成交
   标成今天。换日靠**时刻回退**认（新一天最早那笔 09:25 一定早于昨天收盘），
   不靠序号：序号每天都从 0 重来，可能比昨天游标小、也可能正好撞上。
3. **响应是纯 ASCII**（数字 + `/` + `|` + `B/S/M`），按普通文本取即可，不用
   `binary` 与 GBK。

回填只发**最新 60 笔**：客户端本来就只留 60 条，而 `trades` 是 `journal` 投递、
隐藏期间的窗口只有 64 帧 —— 整日几千笔一次性灌进去只会溢出重来。翻页与解析在
`host/ticks.ts`，驱动只负责把新 `seq` 变成帧（`id` 用序号，客户端据此去重）。

「当日还没有成交」不是 `not-covered`：开盘前连上一整天都没有明细，报成不覆盖会让
界面把逐笔列永久隐藏（客户端只认一次）。只有上游明确说没有这只标的才 `not-covered`。

### 2.7 Sina 期货

`wss://w.sinajs.cn/wskt?list=nf_AU0` / `hf_GC`。只接入 `ticker`：内盘商品、中金所
股指、外盘三套列序分别解析；没有可靠的盘口列，所以不声明 `orderbook`。

## 3. `orderbook`、`ticker` 与 detail

`orderbook`、`ticker`、`trades` 都只来自 provider 的 `StreamFacet`；没有对应通道的 venue
返回 `not-covered`。详情页的 header 报价只订 `ticker`；盘口 tab 订 `orderbook` + `trades`
（五档 + 逐笔，激活时），`trades` 不被支持时整列隐藏；`detail` 只剩
`news` / `announcements` / `profile`，depth section 已删除。


## 4. 仍未接的实时接口

| 上游 | 阻塞 |
|---|---|
| Infoway 的 ticker | 上游只有逐标的的 `batch_trade`/`batch_depth`，没有横截面报价；免费档 1 次/秒，按标的轮询会把额度吃光，所以不声明 ticker |
| Infoway 的推送 | 上游 WS 没有公开协议/当前代码没有驱动 |
| Polymarket 的 ticker | CLOB 没有稳定的单标的「最新价」推送（`last_trade_price` 是逐笔），不用逐笔伪造 |
| 东财的 `trades` | 端点可用（`push2/api/qt/stock/details/get`），provider 未接。2026-11-27 在本机实测：`push2.*` 整族（含仓库自己在用的 `ulist.np`）TCP 都起不来，是 IP 级风控，字段位序与 `pos` 语义因此没能在真实响应上核对 —— 不拿没验过的解析落代码 |

## 5. 验证

```bash
pnpm --filter dsh-invest-provider-binance exec vitest run tests/market-stream.spec.ts tests/private-stream.spec.ts
pnpm --filter dsh-invest-provider-ccxt exec vitest run tests/stream-pro.spec.ts tests/manifest.spec.ts
pnpm --filter dsh-invest-provider-polymarket exec vitest run tests/stream.spec.ts
pnpm --filter dsh-invest-provider-sina exec vitest run tests/stream.spec.ts
pnpm --filter dsh-invest-provider-longbridge exec vitest run tests/stream.spec.ts tests/private-stream.spec.ts
pnpm --filter dsh-invest-provider-tencent-finance exec vitest run tests/orderbook-stream.spec.ts
pnpm --filter dsh-invest-provider-eastmoney exec vitest run tests/orderbook-stream.spec.ts tests/detail.spec.ts
```

`orderbook` 的核心侧回归：`tests/host/mux/kinds/market.spec.ts`、
`tests/host/invest/hub/orderbook.spec.ts`。
