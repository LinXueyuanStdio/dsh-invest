# Credentials for market data, brokers and exchanges

[Back to the provider list](./README.en.md#data-sources-and-exchanges-the-workbench-supports) · [简体中文](./CREDENTIALS.md)

You can [open a daily chart](./README.en.md#open-a-daily-chart-with-public-data) with public Tencent quotes right away. This guide covers services that require credentials or offer optional keys.

## How to connect

1. **Choose the service and the permissions you need.** Follow the application link in the table. Use the credentials for your chosen environment, whether that is a paper account, a test network or a live account.
2. **Set up market data.** Open **Invest → Settings → Provider settings** or use the data source gear on the plugin page. Check the field names and save your settings. If there is no form, follow the plugin instructions to set the variables in the environment that starts DSH. Restart DSH and open a symbol from that provider to verify access.
3. **Connect an account.** For account or trading features, open **Settings → Trading accounts**. If the broker uses a separate gateway, set its variables in the gateway process. Viewing quotes does not require trading permissions.

The tables show default variable names. Select a service for its plugin documentation and use the set of credentials for your chosen sign-in method. Keep keys, tokens and signing keys out of chats, logs, screenshots and source control.

[Stocks, funds and global markets](#stocks-funds-and-global-markets) · [Prediction markets and crypto](#prediction-markets-and-crypto) · [Brokers and trading terminals](#brokers-and-trading-terminals) · [CCXT](#ccxt)

## Stocks, funds and global markets

| Service and plugin docs | Application and authorization | Default environment variables |
| --- | --- | --- |
| <a id="provider-lixinger"></a>[Lixinger](./integrations/dsh-invest-provider-lixinger) | [Get token](https://www.lixinger.com/open/api/token) | `LIXINGER_TOKEN` |
| <a id="provider-tushare"></a>[TuShare Pro](./integrations/dsh-invest-provider-tushare) | [Get token](https://tushare.pro/user/token) | `TUSHARE_TOKEN` |
| <a id="provider-ths"></a>[THS](./integrations/dsh-invest-provider-ths) | [API key for official endpoints](https://fuyao.aicubes.cn/admin/) | `HITHINK_FINANCE_API_KEY` |
| <a id="provider-klineshare"></a>[KlineShare](./integrations/dsh-invest-provider-klineshare) | [Create API key](https://data.klineshare.cn/user) | `KLINESHARE_API_KEY` |
| <a id="provider-tickdb"></a>[TickDB](./integrations/dsh-invest-provider-tickdb) | [Get API key](https://tickdb.ai/login) | `TICKDB_API_KEY` |
| <a id="provider-longbridge"></a>[Longbridge](./integrations/dsh-invest-provider-longbridge) | [Developer center](https://open.longbridge.com/dashboard) | App credentials<br>`LONGBRIDGE_APP_KEY`<br>`LONGBRIDGE_APP_SECRET`<br>`LONGBRIDGE_ACCESS_TOKEN`<br>OAuth 2.0<br>`LONGBRIDGE_CLIENT_ID`<br>`LONGBRIDGE_OAUTH_TOKEN` |
| <a id="provider-infoway"></a>[Infoway](./integrations/dsh-invest-provider-infoway) | [Sign up for a plan key](https://infoway.io/en/create-account) | `INFOWAY_API_KEY` |
| <a id="provider-fmp"></a>[FMP](./integrations/dsh-invest-provider-fmp) | [Register for an API key](https://site.financialmodelingprep.com/register) | `FMP_API_KEY` |
| <a id="provider-finnhub"></a>[Finnhub](./integrations/dsh-invest-provider-finnhub) | [Register for an API key](https://finnhub.io/register) | `FINNHUB_API_KEY` |
| <a id="provider-polygon"></a>[Polygon.io](./integrations/dsh-invest-provider-polygon) | [Get Massive key](https://massive.com/dashboard/keys) | `POLYGON_API_KEY` |
| <a id="provider-massive"></a>[Massive](./integrations/dsh-invest-provider-massive) | [Get API key](https://massive.com/dashboard/keys) | `MASSIVE_API_KEY` |
| <a id="provider-twelvedata"></a>[Twelve Data](./integrations/dsh-invest-provider-twelvedata) | [Get API key](https://twelvedata.com/account/api-keys) | `TWELVEDATA_API_KEY` |
| <a id="provider-alpaca"></a>[Alpaca](./integrations/dsh-invest-provider-alpaca) | [Generate key pair](https://app.alpaca.markets/brokerage/dashboard/overview) | Live<br>`APCA_API_KEY_ID`<br>`APCA_API_SECRET_KEY`<br>Paper<br>`APCA_PAPER_API_KEY_ID`<br>`APCA_PAPER_API_SECRET_KEY` |
| <a id="provider-tiingo"></a>[Tiingo](./integrations/dsh-invest-provider-tiingo) | [Get API token](https://api.tiingo.com/account/api/token) | `TIINGO_API_KEY` |
| <a id="provider-jpx"></a>[JPX](./integrations/dsh-invest-provider-jpx) | [J-Quants key for daily bars](https://jpx-jquants.com/dashboard/quickstart) | `JQUANTS_API_KEY` |
| <a id="provider-krx"></a>[KRX](./integrations/dsh-invest-provider-krx) | [Service key for daily bars](https://www.data.go.kr/data/15094808/openapi.do) | `DATA_GO_KR_KEY` |

## Prediction markets and crypto

| Service and plugin docs | Application and authorization | Default environment variables |
| --- | --- | --- |
| <a id="provider-polymarket"></a>[Polymarket](./integrations/dsh-invest-provider-polymarket) | [Live CLOB credentials](https://docs.polymarket.com/trading/quickstart) | `POLYMARKET_PRIVATE_KEY`<br>`POLYMARKET_API_KEY`<br>`POLYMARKET_API_SECRET`<br>`POLYMARKET_PASSPHRASE` |
| <a id="provider-kalshi"></a>[Kalshi](./integrations/dsh-invest-provider-kalshi) | [Demo and live keys](https://docs.kalshi.com/getting_started/quick_start_authenticated_requests) | Live<br>`KALSHI_API_KEY_ID`<br>`KALSHI_PRIVATE_KEY`<br>Demo<br>`KALSHI_DEMO_API_KEY_ID`<br>`KALSHI_DEMO_PRIVATE_KEY` |
| <a id="provider-coingecko"></a>[CoinGecko](./integrations/dsh-invest-provider-coingecko) | [Optional Demo key](https://www.coingecko.com/en/developers/dashboard) | `COINGECKO_API_KEY` |
| <a id="provider-coinglass"></a>[CoinGlass](./integrations/dsh-invest-provider-coinglass) | [Get API key](https://www.coinglass.com/user) | `COINGLASS_API_KEY` |
| <a id="provider-binance"></a>[Binance](./integrations/dsh-invest-provider-binance) | [Account and trading keys](https://www.binance.com/en/my/settings/api-management) | Live<br>`BINANCE_API_KEY`<br>`BINANCE_API_SECRET`<br>Testnet<br>`BINANCE_TESTNET_API_KEY`<br>`BINANCE_TESTNET_API_SECRET` |

## Brokers and trading terminals

| Service and plugin docs | Application and authorization | Default environment variables |
| --- | --- | --- |
| <a id="provider-chief"></a>[Chief](./integrations/dsh-invest-provider-chief) | [APPID and SECRET](https://documents.chiefgroup.com.hk/open-link/) | See plugin docs |
| <a id="provider-emquant"></a>[Eastmoney Quant](./integrations/dsh-invest-provider-emquant) | [Terminal token](https://emt.18.cn/api/quant-help/guide/guide.html) | `EMQUANT_TOKEN` |
| <a id="provider-xtp"></a>[Zhongtai XTP](./integrations/dsh-invest-provider-xtp) | [Software developer code](https://xtp.zts.com.cn/docs/xtp-api/交易Trader-API使用指南QuickStart.html) | Test<br>`XTP_TESTNET_KEY`<br>Live<br>`XTP_LIVE_KEY` |
| <a id="provider-shioaji"></a>[SinoPac](./integrations/dsh-invest-provider-shioaji) | [API key and secret key](https://www.sinotrade.com.tw/newweb/PythonAPIKey/) | `SJ_API_KEY`<br>`SJ_SEC_KEY` |
| <a id="provider-kabu"></a>[MUFG eSmart](./integrations/dsh-invest-provider-kabu) | [Terminal API token](https://kabucom.github.io/kabusapi/ptal/howto.html) | See plugin docs |
| <a id="provider-kis"></a>[KIS](./integrations/dsh-invest-provider-kis) | [App key, app secret and access token](https://apiportal.koreainvestment.com/about-howto) | See plugin docs |
| <a id="provider-tiger"></a>[Tiger Brokers](./integrations/dsh-invest-provider-tiger) | [Tiger ID and signing key](https://developer.itigerup.com/profile) | See plugin docs |
| <a id="provider-usmart"></a>[uSMART SG](./integrations/dsh-invest-provider-usmart) | [Channel ID, signing key and token](https://www.usmart.sg/open-api) | See plugin docs |
| <a id="provider-etrade"></a>[E*TRADE](./integrations/dsh-invest-provider-etrade) | [Consumer key, secret and OAuth 1.0](https://developer.etrade.com/getting-started/) | See plugin docs |
| <a id="provider-webull"></a>[Webull](./integrations/dsh-invest-provider-webull) | [App keys or Connect authorization](https://developer.webull.com/apis/docs/authentication/IndividualApplicationAPI/) | See plugin docs |
| <a id="provider-trading212"></a>[Trading 212](./integrations/dsh-invest-provider-trading212) | [API key and API secret](https://helpcentre.trading212.com/hc/en-us/articles/14584770928157-Trading-212-API-key) | See plugin docs |
| <a id="provider-tradier"></a>[Tradier](./integrations/dsh-invest-provider-tradier) | [Live and Sandbox tokens](https://web.tradier.com/user/api) | `TRADIER_MARKET_TOKEN` |
| <a id="provider-tradestation"></a>[TradeStation](./integrations/dsh-invest-provider-tradestation) | [WebAPI key application, plugin uses OAuth token](https://api.tradestation.com/docs/faq/) | See plugin docs |
| <a id="provider-saxo"></a>[Saxo](./integrations/dsh-invest-provider-saxo) | [App authorization, plugin uses OAuth token and AccountKey](https://www.developer.saxo/openapi/learn/request-app-access) | See plugin docs |
| <a id="provider-robinhood"></a>[Robinhood](./integrations/dsh-invest-provider-robinhood) | [Trading MCP authorization, read-only](https://robinhood.com/us/en/support/articles/agentic-trading-overview/) | See plugin docs |

## CCXT

Public quotes usually work without a key. For account access, find your exchange in the [CCXT setup guide](./integrations/dsh-invest-provider-ccxt/README.md#安装与配置) and check its variable prefix. Coinbase uses `COINBASE_API_KEY` and `COINBASE_API_SECRET`, for example. For Binance spot and perpetual markets, use the [native Binance plugin](#provider-binance).
