<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-binance/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-binance</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-binance"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-binance?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-binance/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[Binance](https://www.binance.com/) 提供加密资产现货与合约交易。本包可查看公开行情、查询合约规则和运行回测，这些功能无需账户密钥。

## 安装与配置

```bash
pnpm add dsh-invest-provider-binance
```

访问账户和提交订单需要一对 API Key 与 Secret。实盘请进入 [API 管理](https://www.binance.com/en/my/settings/api-management)，按[官方指引](https://www.binance.com/en-GB/support/faq/how-to-create-api-keys-on-binance-360002502072)创建系统生成的 HMAC 密钥。测试时请在[现货测试网](https://testnet.binance.vision/)或 [Demo API 管理](https://demo.binance.com/zh-CN/my/settings/api-management)中单独创建对应凭据。在「投资 → 设置 → 提供商配置」里选择 Binance 对应的环境，或在交易账户中配置相应市场的凭据。

## 查询 U 本位永续合约

用 `data.search_instrument` 传入 `venue: "binance"` 和 `underlyingType: "EQUITY"`，可以查到交易中的股票永续合约。将返回的 `rows[].symbol` 传给 `data.view_instrument`。以下参数查询某个合约的公开规则，并用假设的名义价值和杠杆估算保证金。

```json
{
  "symbol": { "venue": "binance", "market": "linear-usdt", "ticker": "TSLA/USDT:USDT" },
  "sections": ["underlying", "specification", "leverage", "margin", "funding"],
  "notional": 180000,
  "leverage": 10,
  "limit": 3
}
```

- `binance:underlyings` 和 `binance:instrument-context` 共享 [Binance 合约表](https://fapi.binance.com/fapi/v1/exchangeInfo)。表里有标的代码、资产类别和子类，未提供公司全名、行业和主题。
- [公开风险档位](https://www.binance.com/bapi/futures/v1/friendly/future/common/brackets) 按名义价值取档，区间左开右闭。金额以报价资产计。初始保证金按名义价值除以指定杠杆估算，维持保证金按名义价值乘以该档维持保证金率，再减去速算扣除额。账户档位可能有调整。[实际强平价](https://www.binance.com/en-AE/support/faq/detail/b3c689c1f50a44cabb3a84e663b81d93) 还需要持仓和账户信息，本查询不会读取账户。
- `funding.reference` 是标记价格接口的参考费率，`funding.settlements.items` 按结算时间倒序。`data.view_instrument` 的 `limit` 默认 10，最多 50。直接读取 `binance:instrument-context` 时默认 3，最多 1000。费率为小数，时间为 Unix 毫秒。未公布调整周期时，`funding.terms` 会注明原因。
- 合约表、档位和费率调整表按工作区复用 60 秒，单标的上下文缓存 5 秒。各分区独立返回来源。缺失时查看 `available: false` 和 `reason`。

## 历史订单流回测

在 Pine 面板选择 UTC 起止时间并运行含 `request.footprint()` 的脚本。回测按需读取 [Binance Public Data](https://github.com/binance/binance-public-data#trades) 的原始 `daily/trades`，覆盖现货、U 本位和币本位。方向取主动成交方，币本位按基础币数量与 K 线对齐。单次双边区间上限为 10 万根 K 线。

首次读取按 UTC 日下载并核对官方 SHA-256，原始压缩包和校验记录保存在 `$DSH_HOME/invest/lake/binance/<market>/<symbol>/trades/`。重复运行先校验本地文件，损坏时由持有写锁的宿主重新下载。`download.storage` 的市场明细中，`tradeDays` 为标的日分片数，`bytes.tradeArchives` 为压缩包字节数。

未指定日期时只取近期快照。当日和昨日未发布的部分也需要近期逐笔完全覆盖。历史缺档、校验失败、成交量与 K 线不符都会中止回测。订单流用于生成策略信号，成交撮合仍遵循 Pine 策略的 K 线规则。

## 永续合约全仓结算

在 Pine 面板「运行」里选择已收盘的连续行情，填写杠杆、挂单和吃单费率及维持保证金档位。每档上限按结算币填写，费率单位为基点，1 bp 等于 0.01%。用 `chart.backtest.run` 时传入同名 `margin` 对象。例如下面是 AVAXUSD_PERP 回测的**测试参数**，实际回测请按账户和时期填写。

```json
{
  "margin": {
    "leverage": 5,
    "makerBps": 2,
    "takerBps": 5,
    "tiers": [
      { "cap": 200, "maintenanceBps": 50, "maxLeverage": 50 },
      { "cap": 2000, "maintenanceBps": 100, "maxLeverage": 20 }
    ]
  }
}
```

- 单标的、单向全仓，支持做多、做空、加减仓和反手。脚本使用固定数量，`commission_value` 留空或填 0，手续费在面板分别填写。需要完整逐笔覆盖时请指定日期范围。
- `strategy.entry` 和 `strategy.order` 可传 `limit`、`stop` 或同时传两者。止损限价先触发再执行限价约束，跳过限价后继续排队。用 `strategy.exit` 的 `limit/stop` 或 `profit/loss` 设置止盈限价和止损市价，使用原生撤单和数量预留。合约最新成交价触发条件单。[U 本位条件单规则](https://developers.binance.com/docs/derivatives/usds-margined-futures/trade/rest-api/New-Algo-Order) · [币本位条件单规则](https://developers.binance.com/docs/derivatives/coin-margined-futures/trade/rest-api/New-Order)
- 默认市价单使用下一根的首笔成交。`strategy.close`、`strategy.close_all` 的 `immediately=true` 和 `strategy(process_orders_on_close=true)` 使用信号 K 线最后一笔。PineTS 处理滑点、持仓与退出。移动止损、成交后重算和标记价条件单暂未接入。
- 历史逐笔缺少当时的完整订单簿。挂单使用 executor 的纯逐笔队列，只有对向主动单严格穿价才按挂单价成交，按价格、挂单先后分配每笔可用量，余量继续排队。同价不假定成交。主动单用触发成交价模拟，无法还原价差、冲击成本或真实排队位置。每笔记录在 `contract.events[].execution`，包含原始成交 ID、成交价、订单 ID、触发方式及 Maker/Taker。
- U 本位的 `initial_capital` 用结算稳定币，`qty` 用基础币。币本位的本金、余额、盈亏和保证金用基础币，`qty` 用整张。反向持仓按调和平均价计成本，毛盈亏等于有符号张数 × 每张美元面值 × (1 / 开仓价 − 1 / 平仓价)。[Binance 合约盈亏](https://www.binance.com/en/support/faq/detail/3a55a23768cb416fb404f06ffedde4b2)
- 合约规格读取运行时公开的 `exchangeInfo`，历史结算读取 `fundingRate` 和一分钟 `markPriceKlines`。回测不读取账户凭据，不推测历史档位。结果文件的 `contract` 保留了参数、规格、来源和结算事件。标记价缺分钟、常规八小时结算点缺记录或资金费缺计费价时中止。
- 以标记价计算仓位价值，初始保证金等于仓位价值除以杠杆，维持保证金按各档累进计算。根据钱包余额和浮盈亏跨档求解强平价。[Binance 强平规则](https://www.binance.com/en-AE/support/faq/detail/ceccfcfb4e3a45e3b48b0b1bb1a8ae46)
- 同毫秒先结算旧仓的资金费，再按逐笔顺序处理成交。无法确定分钟内标记价与减仓的先后时，先检查旧仓的不利极值。按分钟检查开盘、资金费和对持仓不利的标记价极值，权益触及维持保证金即停止。报告保留风险分钟和未平仓头寸。分钟行情无法还原极值先后或强平队列，回测不会生成推测的强平成交。

## 从旧身份升级

核心不再接受 `BINANCEFUTURES:` / `BINANCECOINM:` 与 `.P` 写法。已有工作区用一次性脚本迁移
（只改图库/自选文件，不改运行时）：

```bash
node packages/dsh-invest/scripts/migrate-binance-identity.mjs <workspace> --write
```

脚本默认只打印将改的文件；`--write` 落盘并留 `.bak-identity`。

## 注册的身份与切面

只注册两份 manifest：`binance`（一个身份，三个市场）与 `binance-testnet`
（独立上游）。四个上游 origin 仍在切面内部分派，但不再是四个 venue。

| manifest facet | 内容 |
| --- | --- |
| `catalog` / `history` / `snapshot` | 现货、USDⓈ-M 与 COIN-M 的公开行情（三个市场都可读） |
| `stream` | 现货 / USDⓈ-M / COIN-M 的 K 线推送；一条连接只装一个市场（三个 origin） |
| `lake` | 三个驱动（spot / linear-usdt / inverse-btc），三个市场都可热读 |
| `execution` | `paper`（现货 / USDⓈ-M / COIN-M）/ `testnet` / `live` 执行器 + Binance 交易所适配器；`instrumentIdOf` 提供图表下单的标的身份 |
| `detail` | 币种资料 + Binance 公告（盘口走 `stream` 的 `orderbook`） |

市场写在 ticker 里，标的用**规范写法**（`BASE/QUOTE[:SETTLE]`），两者一起构成
行情面身份：

| 市场 | ticker | 交易面 instrumentId |
| --- | --- | --- |
| 现货 | `BINANCE:spot:BTC/USDT` | `BTC/USDT` |
| USDⓈ-M | `BINANCE:linear-usdt:BTC/USDT:USDT` | `BTC/USDT:USDT` |
| COIN-M | `BINANCE:inverse-btc:BTC/USD:BTC` | `BTC/USD:BTC` |

上游 API 前会把市场键与结算段摘掉（`BTCUSD_PERP` / `BTCUSDT`）；不再接受
`BINANCEFUTURES:` 这类旧 venue 名。旧 ticker（`BINANCE:BTCUSDT`、
`BINANCE:BTCUSD_PERP`、`BINANCE:linear-usdt:BTCUSDT`）只在**读取**时兼容，
跑一次 `node packages/dsh-invest/scripts/migrate-binance-identity.mjs <workspace> --write`
就会全部改写成新写法。

### COIN-M 的单位（与现货 / USDⓈ-M 不同）

| 位置 | 单位 | 说明 |
| --- | --- | --- |
| K 线 `volume` | **币**（BTC） | dapi 第 8 列就是币量；第 6 列是张数，不用 |
| K 线成交额 | 省略 | 上游不给 USD 额；拿币量或张数冒充会让同一个字段变意思 |
| 24h 快照 `quoteVolume` | USD | `baseVolume × weightedAvgPrice` |
| 24h 量 / 额（详情） | 币 / USD | 同上两个字段 |
| 盘口数量 | **币**（已换算） | dapi 的 `@depth` / `@bookTicker` 给的是张；按 `张 × contractSize / price` 折算（面值读 `dapi/exchangeInfo`，缓存 10 分钟），读不到就让这条订阅可重试地失败 |
| 推送帧 `volume` | **币** | kline 帧里 `v` 是张数、`q` 才是币量（与 REST 第 6/8 列同义）；取错会让最新一根跳三个数量级 |

交易面（下单 / 持仓 / 风控白名单）用另一套写法：行情面 ticker 由
`execution.instrumentIdOf` 折成 `BTC/USD:BTC`（反向永续）或 `BTC/USDT`（现货与
USDⓈ-M），图表下单不再自己拼字符串。

### 标的详情：币种资料 + Binance 公告

每个 manifest 的详情切面只认**自己的 venue**：`binance` 认线上交易对，
`binance-testnet` 认测试网交易对；两份不会再同时接受同一个请求。USDⓈ-M 用
`linear-usdt:` 前缀指认（`AAPL` 不算）。

盘口不在详情里（详情只剩 `news` / `profile`）：五档走 market 的 `orderbook`
通道，与图表/详情面板的盘口 tab 同一份上游；买一/卖一在前，价或量为 0/负数的
坏档直接丢掉，**不补 0**。
- **24h 快照**：`/api/v3/ticker/24hr` 的最新价、24h 开/高/低、涨跌、成交量与
  成交额；`timezone: 'UTC'`。24h 统计不是「昨收」，字段名仍按面板契约放在
  `prevClose`/`open` 等格子里。
- **币种资料**：Binance 公开资产目录 `bapi/asset/v2/.../get-all-asset` 的
  全名/中文名/标签/上线时间/精度/币安介绍链接，加同一交易对的 24h 行情。
  它是**币种资料**，不是公司 F10；目录按 10 分钟缓存，避免每次打开都拉 1 MB。
- **资讯**：Binance CMS 公告 `bapi/composite/v1/public/cms/article/list/query`，
  按标题里的资产代码/全名过滤（如 `BTC` / `Bitcoin`）。这是**币安公告**
  （上币/产品/活动），不是通用币圈新闻；没有命中时给空列表，不拿公告冒充新闻。
- 未挂牌/不存在的交易对由上游 `-1121 Invalid symbol` 折成 `not-covered`；
  详情接口的 429、418 和 `-1003` 折成 `rate-limited`，交给调用方退避。

### 公开行情 dataset

浏览器半注册现货和合约交易组件。合约票据订阅 `ticket:binance-premium`，
例如 `{"ticker":"BTCUSDT"}`。来源为 `binance:premium-index` 时，标记价和最新价
必须同时是有效正数，任一响应缺失或合约不匹配时整帧失败。

`binance:top-tickers` 一次读取全部现货交易对的 24 小时统计，在本地筛选 USDT 交易对并排序。
例如 `{"sort":"volume","limit":10}` 返回成交额前十名。`limit` 不影响下载量。
这条榜单的读取和出站超时均为 12 秒，轮询下限和缓存时间均为 30 秒。

六个公开 dataset 按主机共享本地保护。五秒滑窗内，全市场现货榜最多两次，
资金费率历史和调整周期合计五次，多空人数比八次，其余接口合计四十次。
这些是为其它调用预留余量的本地限制，实际请求还受宿主出站管理约束。
HTTP 429 或业务码 `-1003` 冷却 30 秒，HTTP 418 冷却 120 秒。冷却期不发新请求。
测试网和生产网分别计数，多个进程共用出口时需另行协调总量。

缺了这个包,界面上的表现是:图表里没有 `BINANCE`,交易账户页没有 Binance
连接卡,行情湖里没有这一格,盘口与 Binance 公告都读不到 —— 核心本身不会因此报错。

### 本地模拟盘(paper):和线上同一个执行器接口

`paper:binance:spot` / `paper:binance:linear-usdt` / `paper:binance:inverse-btc` 是**三个独立执行器**（现货、U 本位与币本位的账户与费用模型不同），
都实现核心的 `TradingExecutor`，所以订单门、
风控、账户页、`result.json` 采样与资金费路由都和实盘走同一条路径。不同之处都在本包内：

- **订单生命周期与线上同接口**：限价单可以**挂着等价格**（不再用
  `paper-limit-not-crossed` 直接拒单）；`cancel` / `openOrders` / `orderStatus` 都是真的，
  挂单与历史单随 checkpoint 一起往返。
- **成交价不占便宜**：可立即成交的限价按对手价成交；挂单要等**更晚的 bar** 穿过，
  开盘跳过限价时按开盘价（价格改善）成交；同一根 bar 不重复撮合。
- **条件单/追踪单**：stop-limit / stop-market / take-profit-limit / take-profit-market
  （永续另有 trailing-stop）在触发价未被穿过时挂着；触发后按市价或限价腿成交。
  追踪止损按极值回撤触发，回撤判定用收盘价，避免同一根宽幅 bar 里「先涨后跌」被
  当成两次行情。
- **费用分档**：挂单成交按 maker 基点、吃单/触发按 taker 基点。现货 10/10，
  USDⓈ-M 与 COIN-M 2/5（与线上 VIP0 同档）。
- **TIF / post-only**：`GTC` / `IOC` / `FOK` 与 post-only 都按线上语义执行 ——
  会立即吃单的 post-only 被拒，IOC/FOK 不能立即成交时被拒，不会留在簿子上。
- **账本按 Executor Session 记，落在 Executor Session 目录**：执行器只持有内存账本，`readState` 交给核心写进
  `strategies/<slug>/sessions/<slug>/checkpoint.json` 的 `state`；重启时核心把 state 交回
  `restoreState`。执行器自己不落任何文件，工作区根没有 `paper/` 目录。
- **价格/资金费来自湖**：成交用最后一根已安装 bar；资金费按湖的 funding 序列逐条
  入账。没有数据时明确报 `history-not-installed` / 不结算，不偷偷读实时行情。
  挂单由核心的 tick 周期（只在 paper 账户上）调 `orderStatus` 收敛，重启时
  走同一条恢复路径。
- **现货**：只做多、quote cash、10bps 手续费；没有保证金/杠杆/资金费。
- **永续**：有符号持仓、`notional / leverage` 保证金检查，平仓才把已实现盈亏
  记进现金；反手时新仓保证金不足会整张拒单，不先平旧仓。
- **维持保证金与强制平仓**：每个 tick 结算资金费后检查
  `equity <= Σ|qty|×mark×维持保证金率`；触发时按标记价**全平**、收强平费，
  `cash = max(0, equity − fee)`，不足部分记 `badDebt`。默认维持保证金 0.5%、
  强平费 1.25%（模拟盘近似值，不是交易所档位表，可用执行器参数覆盖）。
  COIN-M 的权益/维持保证金/强平费全部以**币**计；多持仓不给单仓强平价。
- **强平后的账户**：所有 open orders 立即标记 canceled，`place` 以
  `rejected` / `liquidated` 拒绝新单（直到新会话）；checkpoint 保留
  `liquidated` / `badDebt` / 待确认 effect，账户快照本身只报现金与持仓。
- **强平进 journal**：一笔强平写成 `order/filled`（`source:'external'`、
  `kind:'liquidation'`、`orderType:'market'`、`reduceOnly:true`）+
  `fill/fill` + 一等事件 `risk/liquidation`（权益、维持保证金、强平价、坏账、
  币种）+ 被撤挂单的 `order/canceled` + `book/snapshot` +
  `plugin:executor-state`。`effectId` 由持仓的 `openedSeq` 派生，重放/重启
  不会重复记账；先写成交、后写原因，崩在中间时账本仍然对。
- **资金费**：正费率多头付、空头收，单独累计，不进手续费；拉不到记录时**不推进
  游标**，下次补上；不会编一个固定费率。
- **账户页取最近一本账**：`snapshot(account)` 不再永远返回「起始现金 + 空仓」；
  带 Executor Session 的读取仍然只看点名的账本。

核心不知道 `fundingRate`、保证金或费率这些词；它只调用执行器接口。这也是
「微内核」在交易侧的判据：`dsh-invest` 里出现某个交易所的协议字段就是缺陷。

## 凭据

提供商配置卡片与 `settings.list_providers` 按会话工作区读
`<工作区>/.env`，读不到再退启动环境、最后退官方凭据域。账户/连接自己的凭据记录
优先于这套默认值。

执行器默认按市场和环境选择前缀，分别追加 `_API_KEY` 和 `_API_SECRET`。例如现货实盘读取 `BINANCE_API_KEY` 和 `BINANCE_API_SECRET`，现货测试网读取 `BINANCE_TESTNET_API_KEY` 和 `BINANCE_TESTNET_API_SECRET`。提供商配置中的 paper 只读项使用 `BINANCE_PAPER_API_KEY` 和 `BINANCE_PAPER_API_SECRET`。

| 市场 | 实盘前缀 | 测试网前缀 |
|---|---|---|
| 现货 | `BINANCE` | `BINANCE_TESTNET` |
| U 本位 | `BINANCE_FUTURES` | `BINANCE_FUTURES_TESTNET` |
| 币本位 | `BINANCE_COINM` | `BINANCE_COINM_TESTNET` |

写进面板的值存官方凭据域（不是 `.env`）；`.env` 只做读取层。

## 边界

- **零运行期依赖**:产物只有 `lib/index.js`,不 import 核心(只 `import type`)。
- **不持有凭据**:API Key/Secret 由宿主凭据面持有,执行器按账户引用解析。
- **没有自己的界面**:不注册浏览器席位;左侧栏/图表/账户界面由核心按 `/sources`、
  `/exchanges` 的投影渲染。本包不注册图表 provider —— 图表侧一律走宿主路由。

## 开发

```bash
pnpm --filter dsh-invest-provider-binance test        # vitest，import src/**
pnpm --filter dsh-invest-provider-binance build       # lib/index.js
pnpm --filter dsh-invest-provider-binance check:all   # build → typecheck → verify:pack → test
```

测试不需要先构建:用例 import `src/**`。`verify:pack` 用 `pnpm pack --dry-run`
检查 tarball —— 用户装到的是那个包,`files` 写错时构建全绿也照样「什么都没发生」。

## License

MIT
