# 行情、券商与交易所凭据指南

[返回工作台数据源清单](./README.md#整合包预装的数据源交易所应用) · [English](./CREDENTIALS.en.md)

使用腾讯公开行情时，可以直接[打开日线图](./README.md#用公开行情看日线)。下表只列出需要授权或可以选配密钥的服务。

## 如何配置

1. **确认服务和用途。** 从下表打开服务商的申请页，选择所需的数据权限。模拟盘、测试网和实盘分别使用对应环境的凭据。
2. **配置行情。** 打开「投资 → 设置 → 提供商配置」，或点击插件详情页的数据源齿轮，核对当前字段并保存。若没有配置表单，按插件文档将对应环境变量设在启动 DSH 的进程中，重启后选择该来源的标的验证行情。
3. **连接账户。** 需要账户或交易功能时，另在「设置 → 交易账户」中配置。使用独立券商网关时，网关所需的变量应设在网关进程中。只查行情时无需开通交易权限。

表中列出默认变量名。点击服务名查看插件文档，只填写所选登录方式对应的一组凭据。请勿将密钥、令牌或签名私钥贴进对话、日志、截图或代码仓库。

[股票、基金与全球行情](#股票基金与全球行情) · [预测市场与加密货币](#预测市场与加密货币) · [券商与交易终端](#券商与交易终端) · [CCXT](#ccxt)

## 股票、基金与全球行情

| 服务与插件文档 | 申请与授权 | 默认环境变量 |
| --- | --- | --- |
| <a id="provider-lixinger"></a>[理杏仁](./integrations/dsh-invest-provider-lixinger) | [获取 Token](https://www.lixinger.com/open/api/token) | `LIXINGER_TOKEN` |
| <a id="provider-tushare"></a>[TuShare Pro](./integrations/dsh-invest-provider-tushare) | [获取 Token](https://tushare.pro/user/token) | `TUSHARE_TOKEN` |
| <a id="provider-ths"></a>[同花顺金融数据](./integrations/dsh-invest-provider-ths) | [官方接口申请 API Key](https://fuyao.aicubes.cn/admin/) | `HITHINK_FINANCE_API_KEY` |
| <a id="provider-klineshare"></a>[KlineShare](./integrations/dsh-invest-provider-klineshare) | [签发 API Key](https://data.klineshare.cn/user) | `KLINESHARE_API_KEY` |
| <a id="provider-tickdb"></a>[TickDB](./integrations/dsh-invest-provider-tickdb) | [获取 API Key](https://tickdb.ai/login) | `TICKDB_API_KEY` |
| <a id="provider-longbridge"></a>[长桥](./integrations/dsh-invest-provider-longbridge) | [开发者中心](https://open.longbridge.com/dashboard) | 应用凭据<br>`LONGBRIDGE_APP_KEY`<br>`LONGBRIDGE_APP_SECRET`<br>`LONGBRIDGE_ACCESS_TOKEN`<br>OAuth 2.0<br>`LONGBRIDGE_CLIENT_ID`<br>`LONGBRIDGE_OAUTH_TOKEN` |
| <a id="provider-infoway"></a>[Infoway](./integrations/dsh-invest-provider-infoway) | [注册并获取套餐密钥](https://infoway.io/en/create-account) | `INFOWAY_API_KEY` |
| <a id="provider-fmp"></a>[FMP](./integrations/dsh-invest-provider-fmp) | [注册获取 API Key](https://site.financialmodelingprep.com/register) | `FMP_API_KEY` |
| <a id="provider-finnhub"></a>[Finnhub](./integrations/dsh-invest-provider-finnhub) | [注册获取 API Key](https://finnhub.io/register) | `FINNHUB_API_KEY` |
| <a id="provider-polygon"></a>[Polygon.io](./integrations/dsh-invest-provider-polygon) | [获取 Massive 密钥](https://massive.com/dashboard/keys) | `POLYGON_API_KEY` |
| <a id="provider-massive"></a>[Massive](./integrations/dsh-invest-provider-massive) | [获取 API Key](https://massive.com/dashboard/keys) | `MASSIVE_API_KEY` |
| <a id="provider-twelvedata"></a>[Twelve Data](./integrations/dsh-invest-provider-twelvedata) | [获取 API Key](https://twelvedata.com/account/api-keys) | `TWELVEDATA_API_KEY` |
| <a id="provider-alpaca"></a>[Alpaca](./integrations/dsh-invest-provider-alpaca) | [生成 API 密钥对](https://app.alpaca.markets/brokerage/dashboard/overview) | 实盘<br>`APCA_API_KEY_ID`<br>`APCA_API_SECRET_KEY`<br>模拟盘<br>`APCA_PAPER_API_KEY_ID`<br>`APCA_PAPER_API_SECRET_KEY` |
| <a id="provider-tiingo"></a>[Tiingo](./integrations/dsh-invest-provider-tiingo) | [获取 API Token](https://api.tiingo.com/account/api/token) | `TIINGO_API_KEY` |
| <a id="provider-jpx"></a>[日本 JPX](./integrations/dsh-invest-provider-jpx) | [日线申请 J-Quants 密钥](https://jpx-jquants.com/dashboard/quickstart) | `JQUANTS_API_KEY` |
| <a id="provider-krx"></a>[韩国 KRX](./integrations/dsh-invest-provider-krx) | [日线申请服务密钥](https://www.data.go.kr/data/15094808/openapi.do) | `DATA_GO_KR_KEY` |

## 预测市场与加密货币

| 服务与插件文档 | 申请与授权 | 默认环境变量 |
| --- | --- | --- |
| <a id="provider-polymarket"></a>[Polymarket](./integrations/dsh-invest-provider-polymarket) | [实盘 CLOB 凭据](https://docs.polymarket.com/trading/quickstart) | `POLYMARKET_PRIVATE_KEY`<br>`POLYMARKET_API_KEY`<br>`POLYMARKET_API_SECRET`<br>`POLYMARKET_PASSPHRASE` |
| <a id="provider-kalshi"></a>[Kalshi](./integrations/dsh-invest-provider-kalshi) | [Demo 与实盘密钥](https://docs.kalshi.com/getting_started/quick_start_authenticated_requests) | 实盘<br>`KALSHI_API_KEY_ID`<br>`KALSHI_PRIVATE_KEY`<br>Demo<br>`KALSHI_DEMO_API_KEY_ID`<br>`KALSHI_DEMO_PRIVATE_KEY` |
| <a id="provider-coingecko"></a>[CoinGecko](./integrations/dsh-invest-provider-coingecko) | [可选 Demo 密钥](https://www.coingecko.com/en/developers/dashboard) | `COINGECKO_API_KEY` |
| <a id="provider-coinglass"></a>[CoinGlass](./integrations/dsh-invest-provider-coinglass) | [获取 API Key](https://www.coinglass.com/user) | `COINGLASS_API_KEY` |
| <a id="provider-binance"></a>[Binance](./integrations/dsh-invest-provider-binance) | [账户与交易密钥](https://www.binance.com/en/my/settings/api-management) | 实盘<br>`BINANCE_API_KEY`<br>`BINANCE_API_SECRET`<br>测试网<br>`BINANCE_TESTNET_API_KEY`<br>`BINANCE_TESTNET_API_SECRET` |

## 券商与交易终端

| 服务与插件文档 | 申请与授权 | 默认环境变量 |
| --- | --- | --- |
| <a id="provider-chief"></a>[致富证券](./integrations/dsh-invest-provider-chief) | [APPID 与 SECRET](https://documents.chiefgroup.com.hk/open-link/) | 见插件文档 |
| <a id="provider-emquant"></a>[东方财富量化终端](./integrations/dsh-invest-provider-emquant) | [终端 Token](https://emt.18.cn/api/quant-help/guide/guide.html) | `EMQUANT_TOKEN` |
| <a id="provider-xtp"></a>[中泰 XTP](./integrations/dsh-invest-provider-xtp) | [软件开发代码](https://xtp.zts.com.cn/docs/xtp-api/交易Trader-API使用指南QuickStart.html) | 测试<br>`XTP_TESTNET_KEY`<br>实盘<br>`XTP_LIVE_KEY` |
| <a id="provider-shioaji"></a>[永丰金证券](./integrations/dsh-invest-provider-shioaji) | [API Key 与 Secret Key](https://www.sinotrade.com.tw/newweb/PythonAPIKey/) | `SJ_API_KEY`<br>`SJ_SEC_KEY` |
| <a id="provider-kabu"></a>[三菱 UFJ eSmart](./integrations/dsh-invest-provider-kabu) | [终端 API 令牌](https://kabucom.github.io/kabusapi/ptal/howto.html) | 见插件文档 |
| <a id="provider-kis"></a>[韩国投资证券](./integrations/dsh-invest-provider-kis) | [App Key、App Secret 与访问令牌](https://apiportal.koreainvestment.com/about-howto) | 见插件文档 |
| <a id="provider-tiger"></a>[老虎证券](./integrations/dsh-invest-provider-tiger) | [Tiger ID 与签名私钥](https://developer.itigerup.com/profile) | 见插件文档 |
| <a id="provider-usmart"></a>[盈立证券新加坡](./integrations/dsh-invest-provider-usmart) | [渠道号、签名私钥与令牌](https://www.usmart.sg/open-api) | 见插件文档 |
| <a id="provider-etrade"></a>[E*TRADE](./integrations/dsh-invest-provider-etrade) | [Consumer Key、Secret 与 OAuth 1.0 授权](https://developer.etrade.com/getting-started/) | 见插件文档 |
| <a id="provider-webull"></a>[Webull](./integrations/dsh-invest-provider-webull) | [个人应用密钥或 Connect 授权](https://developer.webull.com/apis/docs/authentication/IndividualApplicationAPI/) | 见插件文档 |
| <a id="provider-trading212"></a>[Trading 212](./integrations/dsh-invest-provider-trading212) | [API Key 与 API Secret](https://helpcentre.trading212.com/hc/en-us/articles/14584770928157-Trading-212-API-key) | 见插件文档 |
| <a id="provider-tradier"></a>[Tradier](./integrations/dsh-invest-provider-tradier) | [Live 与 Sandbox 令牌](https://web.tradier.com/user/api) | `TRADIER_MARKET_TOKEN` |
| <a id="provider-tradestation"></a>[TradeStation](./integrations/dsh-invest-provider-tradestation) | [应用密钥申请，插件使用 OAuth 令牌](https://api.tradestation.com/docs/faq/) | 见插件文档 |
| <a id="provider-saxo"></a>[Saxo](./integrations/dsh-invest-provider-saxo) | [应用授权，插件使用 OAuth 令牌与 AccountKey](https://www.developer.saxo/openapi/learn/request-app-access) | 见插件文档 |
| <a id="provider-robinhood"></a>[Robinhood](./integrations/dsh-invest-provider-robinhood) | [Trading MCP 授权，只读](https://robinhood.com/us/en/support/articles/agentic-trading-overview/) | 见插件文档 |

## CCXT

公开行情通常无需密钥。连接账户时，先在 [CCXT 各交易所密钥入口](./integrations/dsh-invest-provider-ccxt/README.md#安装与配置)找到交易所，再核对变量名前缀。例如 Coinbase 使用 `COINBASE_API_KEY` 和 `COINBASE_API_SECRET`。工作台的 Binance 现货与永续使用[原生 Binance 插件](#provider-binance)。
