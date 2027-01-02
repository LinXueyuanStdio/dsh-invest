<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-ccxt/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-ccxt</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-ccxt"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-ccxt?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-ccxt/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[CCXT](https://ccxt.com/) 为加密货币交易所和预测市场提供统一接口。本包提供行情和交易账户连接。预测市场按事件结果分别报价和下单。

## 安装与配置

```bash
pnpm add dsh-invest-provider-ccxt
```

公开行情通常不需要密钥。查询账户或下单时，请在对应交易所创建凭据，按「设置 → 提供商配置」或交易所连接中的字段填写。CCXT 不统一发放 API Key，各交易所需要的 Secret、口令和账户标识也可能不同，详见 [CCXT 手册](https://docs.ccxt.com/docs/manual)。

常用入口有 [Coinbase](https://portal.cdp.coinbase.com/api-keys/secret)、[OKX](https://www.okx.com/account/my-api)、[Bybit](https://www.bybit.com/app/user/api-management)、[Kraken Pro](https://support.kraken.com/articles/how-to-create-an-api-key-on-kraken-pro) 和 [Hyperliquid API 钱包](https://app.hyperliquid.xyz/API)。`ccxt.polymarket` 对应 [Polymarket 永续合约](https://docs.polymarket.com/perps/overview)，与预测市场的 CLOB 凭据分开。

## 预测市场

启动时从 `ccxt.prediction.exchanges` 自动发现，注册为 `ccxt.prediction.<交易所 id>`。
在标的选择器搜索平台名和事件，选择带 CCXT 的预测市场源。每个结果独立报价，例如
`CCXT.PREDICTION.HYPERLIQUID:BTC_ABOVE_81023_20260513:NO`。目录按上游分页取一批活跃市场，覆盖范围随时间变化。

CCXT 4.5.98 的 9 家都支持目录与报价。下表列出另外可用的功能和行情凭据。

| 交易所 id | K 线与模拟盘 | 行情凭据 |
|---|---|---|
| `hyperliquid`、`kalshi`、`limitless`、`myriad`、`opinion`、`polymarket` | 支持，周期按平台声明 | 无 |
| `sxbet` | 无 | 无 |
| `predictfun` | 无 | `CCXT_PREDICTION_PREDICTFUN_API_KEY` |
| `binance` | 无 | `CCXT_PREDICTION_BINANCE_API_KEY` 和 `CCXT_PREDICTION_BINANCE_API_SECRET` |

需要凭据时，在「设置 → 提供商配置」搜索对应的 CCXT Prediction 条目。行情使用专用凭据，和普通交易账户分开。
空盘口且无成交价时显示缺失。预测市场模拟盘按美元记账，使用行情估值，不自动兑付。
独立源 `kalshi` 和 `polymarket` 继续使用各自的标的代码和账户设置。

### 预测市场实盘

安装的 CCXT 声明支持 `createOrder` 且能确定签单凭据时，插件自动注册 `live:ccxt.prediction.<id>:prediction`。
4.5.98 的 9 家均可注册。添加交易账户时选择对应的 **CCXT · 平台名 Prediction** 连接。
连接测试只读取账户数据，成功后生成账户卡，实际下单还需要平台授予交易权限。
实盘凭据按连接隔离，也可用 `CCXT_PREDICTION_<大写交易所 ID>_LIVE_` 加下列后缀配置。

| 交易所 id | 凭据后缀 | 资金账户 |
|---|---|---|
| `binance` | `API_KEY`、`API_SECRET`、`WALLET_ADDRESS` | 指定预测钱包，使用 SPOT 可支付的 USDT |
| `hyperliquid` | `PRIVATE_KEY`、`WALLET_ADDRESS` | USDC |
| `kalshi` | `API_KEY`、`PRIVATE_KEY`（RSA PEM） | USD |
| `limitless` | `API_KEY`、`API_SECRET`、`PRIVATE_KEY` | 账户指定的交易钱包，USDC |
| `myriad` | `PRIVATE_KEY` | BNB Chain 的 USD1 订单簿，未启用链上 AMM |
| `opinion` | `API_KEY`、`PRIVATE_KEY`、`WALLET_ADDRESS` | USDT |
| `polymarket` | `PRIVATE_KEY`、`WALLET_ADDRESS`、`API_KEY`、`API_SECRET`、`PASSWORD` | USDC 存款钱包（签名类型 3），需签名人已有的 L2 密钥与口令 |
| `predictfun` | `API_KEY`、`PRIVATE_KEY`、`WALLET_ADDRESS` | USDT |
| `sxbet` | `API_KEY`、`PRIVATE_KEY`、`WALLET_ADDRESS` | USDC |

选择具体结果后按份数提交限价单或市价单，限价和市价参考价都要在 0 和 1 之间。
请配合支持 `liveMarketOrder` 的核心版本使用。原有的实盘审批、额度和熔断检查继续生效。

CCXT 4.5.98 的预测市场统一使用 `createOrder`，单独的 `createMarketOrder` 和 `createLimitOrder` 快捷方法标记均为 false。
插件按各适配器的 `createOrder` 参数声明补齐下表，结合运行时能力生成表单和校验规则。每列首项为默认值。

| 平台 | 限价有效期 | 市价有效期 | 限价只挂单 |
|---|---|---|---|
| Binance | GTC | FOK | 否 |
| Hyperliquid | GTC、IOC | IOC | 是 |
| Kalshi | GTC、IOC、FOK、GTD | IOC、FOK | 否 |
| Limitless | GTC、IOC | FOK | 是 |
| Myriad、Polymarket | GTC、IOC、FOK、GTD | FOK、IOC | 是 |
| Opinion | GTC | 平台默认，不传有效期 | 是 |
| Predict.fun | GTC、FOK、GTD | FOK | 是 |
| SX Bet | GTC、IOC、FOK、GTD | IOC、FOK | 否 |

GTC 持续到撤销，IOC 允许部分成交并取消余量，FOK 要求立即全部成交。平台的 FAK 对应 IOC。
只挂单仅能搭配 GTC。GTD 限价单按本地时间选择实际到期时间，API 传 `timeInForce: "GTD"` 和 `expiresAt`（Unix 毫秒，整秒）。市价单不能指定到期时间。
CCXT 声明关闭 GTD 时隐藏该选项。声明缺失时仅对已核实到期参数的适配器开放。
[Kalshi](https://docs.kalshi.com/api-reference/orders/create-order-v2) 用 GTC 加 expiration_time，SX Bet 用 expiry，Predict.fun 用 expiration，Myriad 和 Polymarket 用 GTD 加 expiration。
[Polymarket](https://docs.polymarket.com/trading/place-orders) 提前一分钟停止撮合，适配器在提交时自动补上这一分钟，实际到期时间需距现在超过 120 秒。
Predict.fun 的限价单若在 API 中省略有效期，仍沿用 CCXT 的一小时签名期限。显式选择 GTC 时使用[官方 SDK 的无到期日约定](https://github.com/PredictDotFun/sdk-python/blob/main/src/predict_sdk/order_builder.py#L481)。

- 市价单使用行情参考价估算金额，实际成交按回报或成交明细记账。Kalshi 通过带价格的即时限价单执行，Hyperliquid 使用 CCXT 的滑点设置，均可能无法成交。
- Binance、Limitless 和 Opinion 的市价买入以份数乘参考价作为支付金额，实际份数可能变化。卖出按份数提交。
- SX Bet 只接受买入，投入额为份数乘限价或参考价。即时单只返回平台编号时标为待核实，可通过订单同步查证。

撤单、查单和账户查询按平台能力启用。Binance 从订单列表按平台编号查单，现金只统计可用于预测交易的金额。
Limitless 和 Predict.fun 未声明余额接口，不提供完整资金快照。Limitless 仅查询当前连接跟踪的结果的挂单。
成交额暂时无法核实时，通过平台订单号继续对账，不重复下单。

## 默认加密交易所

| venue | 上游交易所 | 市场 | 说明 |
| --- | --- | --- | --- |
| `ccxt.coinbase` | `coinbase` | 现货 | Coinbase USD 公开 K 线(原核心自带,现由 ccxt 提供) |
| `ccxt.hyperliquid` | `hyperliquid` | 永续 | Hyperliquid 永续公开 K 线 + WS 推送(原核心自带) |
| `ccxt.polymarket` | `polymarket` | 永续 | Polymarket 永续(`api.perpetuals.polymarket.com`)。预测市场另有 `ccxt.prediction.polymarket` 和独立源 `polymarket` |
| `ccxt.okx` | `okx` | 现货 | OKX 公开 K 线 |
| `ccxt.bybit` | `bybit` | 现货 | Bybit 公开 K 线 |
| `ccxt.kraken` | `kraken` | 现货 | Kraken 公开 K 线 |

**加密交易所的 venue id 为 `ccxt.<上游交易所 id>`**，分隔符是 `.`。`VENUE:TICKER`
里的冒号已经被符号本身用掉(永续 ticker 是 `SP500/USD:PUSD`)。ccxt 是聚合器,它镜像的是上游的 id 空间;
venue id 是本插件的公共身份(图表标的的 provider 段、湖目录、执行器 id、自选条目),
必须由接入方拥有 —— 否则同一平台的两个产品(预测市场 vs 永续)与两个插件服务同一
交易所时,「谁注册成功」会变成加载顺序的函数。上游 id 只在 provider 内部用于加载
ccxt、拼请求与凭据环境变量(`COINBASE_API_KEY` 这类名字**不**带前缀)。

加一个交易所 = 在 `src/shared/descriptor.ts` 多一条记录;核心不用动。

### 加密交易所的自动发现

`ccxt.exchanges`(4.5.96 是 105 个)在插件启动后**运行时发现**:curated 六个先同步
注册,其余 98 个在动态 `import('ccxt')` 成功后逐个注册为长尾源(`market: 'any'`,
标的表按 ccxt 的市场类型过滤,`type` 由每个市场自己决定)。它们的 venue id 同样是
`ccxt.<上游 id>`;执行器 id 是 `live:<venue>:<market>`(如 `live:ccxt.coinbase:spot`),
与图表标的的 provider 段同一个身份。

- **跳过原生插件已覆盖的 id**:`binance` / `binanceusdm` / `binancecoinm` 不再由 ccxt
  注册(原生 `dsh-invest-provider-binance` 覆盖同一批市场)。这是**确定性的跳过**,
  不是「谁先注册谁赢」:否则插件加载顺序会决定原生 Binance 还是 ccxt 那一条缺席。
  其余交易所照常进入注册尝试。`binanceus` 是另一家交易所,保留。
- **失败隔离**:每条源在自己的 `ctx.effect(() => ctx.invest.provideVenue(manifest))` 里注册;
  一条撞车/校验失败只让那一条缺席(失败的那条不留下半条注册),不会把同批其它源一起废掉。
- **能力来自 ccxt 元数据**:发现阶段会实例化每个交易所、读 `has` / `timeframes` /
  `requiredCredentials`(不联网)。长尾源的周期表是 ccxt 认的档位;`has.fetchOHLCV`
  为 false 的交易所仍然注册,但周期表是空的 —— 取数会被明确判成 not-covered。
- **错误三分类**:ccxt 的限速/未知标的/不支持的能力(`NotSupported`)折成
  `rate-limited` / `not-covered`,其余 `upstream-error`;核心不再一律当成上游故障。
- **限速**:ccxt 构造时 `enableRateLimit: true`,按交易所自己的 rateLimit 节流。
- **标的精度**:`precisionMode` + `precision.price` 能安全换算时给 `mintick`。
- **行情湖**:每个 `has.fetchOHLCV` 的交易所注册一条 `BarSource`,服务它真实存在的
  marketType(`spot` / `linear-usdt` / `inverse-usd` …):`listInstruments` 按每条
  ccxt market 自己的 `linear`/`inverse`/`settle` 折成 `InstrumentFile`,`fetchBars` 走
  `fetchOHLCV`,权重来自 ccxt 的 `rateLimit`,错误折成 `rate-limit` / `transient` /
  `fatal`。湖里的符号是 `encodeURIComponent(unified symbol)`(路径安全,请求时解回)。
- **交易所 Key 适配器**:每个交易所注册一个 `ExchangeAdapter`。凭据字段来自 ccxt
  `requiredCredentials`(`apiKey` / `secret` / `password` / `uid` / `token`);`probe`
  用 `loadMarkets` 判行情、用 `fetchBalance` 判账户;`cards` 把可用能力折成 spot/perp
  账户卡与数据源卡;`venue` 把派生源变成 ccxt venue。`has.sandbox` 为真时才有 testnet。
- **交易执行器**:每个交易所 × 真实 marketType × 模式注册
  `live:ccxt:<id>:<marketType>` / `testnet:ccxt:<id>:<marketType>` 工厂;没有
  `has.sandbox` 的交易所只有 live。`place` 走 `createOrder`(限价未成交返回挂单,
  成交返回流水;衍生品先 `setLeverage`),
  `orderStatus` 走 `fetchOrder`,`openOrders`/`cancel` 走 `fetchOpenOrders`/`cancelOrder`,
  `snapshot` 现货走 `fetchBalance`+`fetchTicker`、永续走 `fetchPositions`,
  `funding` 走 `fetchFundingRate`,`reconcile`/`probe` 走 `fetchBalance`。
  与 adapter 的 `executorIds` 用同一个拼法,账户卡指得到执行器。
- **长尾是尽力而为**:curated 六个有请求/解析测试,其余只保证「能注册、取数失败时
  给可读错误」。需要 API Key 的交易所会报凭据缺失,这是预期结果。
- **E2E(真实 DSH 页面点击+截图)**:`e2e/integrations/dsh-invest-provider-ccxt/` 的 mock 故事覆盖 ccxt 图表、
  交易所 Key 探针/卡片、账户与下单;`scripts/network-smoke.mjs` 对全部
  OHLCV-capable 交易所跑真实公网可达性报告。
- **功能缺口是下一阶段的目标**:交易执行器、交易所 Key 适配器、行情湖驱动、全量
  WS 推送、按交易所的能力元数据尚未做到与 Binance 接入等价 —— 见
  `docs/market/12-ccxt-parity.md`。
- **不做动态选股**:长尾源的 `dynamicScreen` 为 false,只有 curated 的现货源参与
  动态分组,避免一次筛股打 100 个端点。

`coinbase` / `hyperliquid` 只在 `ctx.invest.charts` 登记**周期表**,不注册浏览器直连
provider:数据一律走宿主的 `/data/:venue/*`(前端不取数、不直连交易所)。

## 标的详情（盘口）

本包通过每个 manifest 的 `detail` 切面注册一份 **`<venue>:detail`** provider
（`gate:detail`、`okx:detail` …），给「标的详情」的 `盘口` tab 供长尾加密交易所的五档：

- **只提供 `depth`**：调用 ccxt unified `fetchOrderBook` 取五档。加密没有统一的
  公司 F10 / 公告形状，所以 `news` / `profile` 不实现 —— 面板显示空态，不伪造资料。
- **认得谁**：图表 venue 就是 venue id(`ccxt.<上游 id>`)；curated 六个在 `apply` 时同步可用，
  其余长尾交易所要等运行时发现完成。还没发现的 venue 保持 `not-covered`，不猜。
- **符号**：长尾交易所的 ticker 本来就是 ccxt unified symbol（`BTC/USDT`）；
  Coinbase / Hyperliquid 的旧写法（`BTC-USD` / `BTC`）会先映射成 unified symbol。
- **出站**：仍走宿主 `ports.fetchJson`（`fetchImplOf` 换成 ccxt 的
  `fetchImplementation`），不新增任何网络依赖。
- **时间**：`DepthSnapshot.timezone` 固定 `UTC`；`asOf` 用交易所返回的盘口
  `timestamp`，缺失时退回取数时间，不编时间。
- **空/失败**：空盘口是**成功**结果 + `note`（面板画空梯子）；交易所没有该 symbol
  → `not-covered`；429 → `rate-limited`；其它上游错误 → `upstream-error`；ccxt
  装不上 → `unavailable`。零/负档位直接丢弃，**绝不补 0**。
- **让位专家源**：`priority: 200`，同一市场有原生 provider（如 Binance）时先选原生源。

单元测试注入假 ccxt 客户端，钉住 accepts / 映射 / 空盘口 / 429 / 5xx；e2e 用
`e2e/fixtures/mock-ccxt.mjs` 在真实 DSH 页面点出 `盘口` tab（截图 `s14-ccxt-depth.png`，
由 `e2e/packages/stock-detail` 的故事写进 `artifacts/e2e/results-<executorSessionId>/`，不进仓库）。

## 运行时依赖

`ccxt` 是**运行时依赖**(`dependencies`),装本包时一并装上(约 11 MB 下载、72 MB 解压)。
本包不静态 import 它:说明符是变量,ccxt 因此不被打进 `lib/`,E2E 也能用
`DSH_INVEST_CCXT_MODULE` 换成 mock 模块。

## 边界

- **ccxt 不烘焙进产物**:它写在 `dependencies`,但不静态 import,`lib/` 里没有它。
- **凭据由 provider 自己读写**:公开 K 线不需要 Key;适配器的 `probe`/`cards` 与执行器通过宿主注入的凭据面读写，默认实现把记录写进 DSH 官方凭据域，并读 `<EXCHANGE>[_TESTNET]_API_KEY` / `_API_SECRET` 作为默认值。本包不落盘、不日志凭据；curated 交易所还会在「设置 → 提供商配置」里注册一张全局 API Key 卡片（写入官方凭据域，覆盖环境变量）。
- **宿主半 + 浏览器半**:宿主注册 manifest;浏览器半只通过 `ctx.invest.charts` 登记周期表,不直连交易所、不打包 Vela 的 provider。

## 永续模拟盘

`linear-*` 和 `inverse-*` 按合约乘数和结算币计算保证金、资金费与盈亏。新仓采用账户配置的保证金模式，
缺省全仓。模式变更不改已有仓位。持仓与未成交开仓单共同占用可用资金。

每个 tick 先结算资金费。逐仓用本仓抵押金和浮盈亏判断风险，全仓共享扣除逐仓抵押金后的权益。
权益小于或等于维持保证金时按标记价平掉该组仓位、撤销相关挂单并记录强平费和坏账。
逐仓跳空不会扣其他仓位的抵押金。纯全仓强平后停止开仓。重启后未确认的事件沿用原编号。

维持保证金率优先使用相应标的的最高杠杆档，缺省 0.5%，强平费率缺省 1.25%。
这是模拟盘的单档全平模型，未模拟交易所的分档减仓和强平队列。

## 开发

```bash
pnpm --filter dsh-invest-provider-ccxt test
pnpm --filter dsh-invest-provider-ccxt check:all
```

测试注入一个假的 ccxt 客户端,不装 ccxt、不碰网络。

## License

MIT
