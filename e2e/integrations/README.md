# e2e/integrations —— 每个整合包的故事

一个目录 = 一个 npm 包 `integrations/dsh-invest-provider-*`。故事按**它测的面**落位：

| 子目录 | 放什么 | 判据 |
|---|---|---|
| `venues/<venue-id>/` | 「搜到它的一只标的 → 点中 → 图上画出 K 线」 | `/data/<venue>/symbols` 200、点中目标、K 线响应成功、图表已就绪，落盘标的与市场一致 |
| `data/` | 直接打 `/dsh-invest/router`、`/data`、`/datasets` 的取数故事 | 响应状态与 bars/dataset 形状 |
| `ui/` | 插件详情页、设置、账户/下单、自选等界面点击 | 页面上的文案、状态与路由 |

`venues/<venue-id>` 用 provider 注册的 venue id 命名（如 `sse`、`tencent`、
`ccxt.coinbase`、`tushare.sh.stock`）。一个故事跨多个交易所时放到对应口径最窄的那个
venue 下；没有目录面的源（Yahoo）放 `data/`。

每个 provider 目录在 CI 里都是独立套件，ID 由相对 `e2e/` 的路径把斜杠换成连字符得到。
Playwright 仅为 `ccxt` 和 `longbridge` 设置了独立 project，其他 provider 归 `main`。
手动选择 `suites=integrations` 会把整组送进 CI 矩阵。索引见 [总览](../README.md)。

## 行情故事（搜到 → 点中 → 画出 K 线）

| 文件 | 源 | 检索词 | 需要什么 |
|---|---|---|---|
| [`dsh-invest-provider-binance/venues/binance/01-binance.spec.ts`](./dsh-invest-provider-binance/venues/binance/01-binance.spec.ts) | Binance | `ETH/USDT` | `spot`，先探测 `spotData` |
| [`dsh-invest-provider-binance/venues/binance/11-binance-coinm.spec.ts`](./dsh-invest-provider-binance/venues/binance/11-binance-coinm.spec.ts) | Binance COIN-M（dapi） | `BTC/USD:BTC` | `inverse-btc`，先探测 `inverseData` |
| [`dsh-invest-provider-ccxt/venues/ccxt.coinbase/02-ccxt.spec.ts`](./dsh-invest-provider-ccxt/venues/ccxt.coinbase/02-ccxt.spec.ts) | CCXT(coinbase) | `BTC/USDT` | 默认 CCXT 替身 |
| [`dsh-invest-provider-ccxt/venues/ccxt.polymarket/10-ccxt-polymarket.spec.ts`](./dsh-invest-provider-ccxt/venues/ccxt.polymarket/10-ccxt-polymarket.spec.ts) | CCXT × Polymarket 永续 | `SP500/USD:PUSD` | 默认 CCXT 替身 |
| [`dsh-invest-provider-tencent-finance/venues/tencent/03-tencent.spec.ts`](./dsh-invest-provider-tencent-finance/venues/tencent/03-tencent.spec.ts) | 腾讯 A 股 | `600519` | 公网 |
| [`dsh-invest-provider-eastmoney/venues/eastmoney.sh.etf/04-eastmoney.spec.ts`](./dsh-invest-provider-eastmoney/venues/eastmoney.sh.etf/04-eastmoney.spec.ts) | 东方财富 ETF | `510050` | 公网 |
| [`dsh-invest-provider-sse/venues/sse/05-sse.spec.ts`](./dsh-invest-provider-sse/venues/sse/05-sse.spec.ts) | 上交所 ETF | `510050` | 公网 |
| [`dsh-invest-provider-szse/venues/szse/06-szse.spec.ts`](./dsh-invest-provider-szse/venues/szse/06-szse.spec.ts) | 深交所 ETF | `159915` | 公网 |
| [`dsh-invest-provider-fmp/venues/fmp/07-fmp.spec.ts`](./dsh-invest-provider-fmp/venues/fmp/07-fmp.spec.ts) | FMP 美股 | 目录第一行 | `FMP_API_KEY` |
| [`dsh-invest-provider-longbridge/venues/longbridge/08-longbridge.spec.ts`](./dsh-invest-provider-longbridge/venues/longbridge/08-longbridge.spec.ts) | 长桥 | `700.HK` | [长桥凭据](./dsh-invest-provider-longbridge/README.md) |
| [`dsh-invest-provider-polymarket/venues/polymarket/09-polymarket.spec.ts`](./dsh-invest-provider-polymarket/venues/polymarket/09-polymarket.spec.ts) | Polymarket 预测市场 | 目录第一行 | 公网 |
| [`dsh-invest-provider-tushare/venues/tushare.sh.stock/12-tushare.spec.ts`](./dsh-invest-provider-tushare/venues/tushare.sh.stock/12-tushare.spec.ts) | TuShare A 股（沪市） | `600519` | `TUSHARE_TOKEN` + `TUSHARE_E2E=1`，另测分钟权限 |
| [`dsh-invest-provider-infoway/venues/infoway.us/13-infoway.spec.ts`](./dsh-invest-provider-infoway/venues/infoway.us/13-infoway.spec.ts) | Infoway 美股 | `infoway.us:AAPL.US` | `INFOWAY_API_KEY` |

[runProviderStory](../support/provider-story.ts) 的成功路径按下列步骤取证。

1. 读取对应 venue 的非空目录。大目录用 `catalogWaitMs` 等索引，动态榜单可用 `discover: 'first'`。
2. 在搜索弹窗内按检索词、标的与来源定位，点击后等弹窗消失。
3. 检查 `/router/history` 或 `/data/<venue>/bars` 的响应，允许故事声明的来源与子 venue。没发请求就失败。
4. 从当前标签的 `chart.json` 核对 ticker 及指定的 market，等 `data-chart-state="ready"`。默认还检查一页日线多于一根，只有确实只返回单根的源才关闭该检查。

截图在 `artifacts/e2e/results-<RUN_ID>/<测试目录>/`，按步骤为 `01-open-*.png`、`02-search-*.png`、`03-hit-*.png`、`04-chart-*.png`。受限时记录 `upstream-restriction` 并尝试保存 `05-restricted-*.png`。

## 其余故事

| 文件 | 测什么 | 需要什么 |
|---|---|---|
| [`dsh-invest-provider-ccxt/venues/ccxt.gate/01-chart-source.spec.ts`](./dsh-invest-provider-ccxt/venues/ccxt.gate/01-chart-source.spec.ts) | 导入 `GATE:BTC/USDT` 图表并画出 K 线 | 本地 CCXT 替身 |
| [`dsh-invest-provider-ccxt/ui/02-exchange-key.spec.ts`](./dsh-invest-provider-ccxt/ui/02-exchange-key.spec.ts) | 设置 → gate → probe → 账户卡 | ccxt mock |
| [`dsh-invest-provider-ccxt/ui/03-order-flow.spec.ts`](./dsh-invest-provider-ccxt/ui/03-order-flow.spec.ts) | Executor Session 里提交限价单 | ccxt mock |
| [`dsh-invest-provider-ccxt/ui/05-watchlist.spec.ts`](./dsh-invest-provider-ccxt/ui/05-watchlist.spec.ts) | 自选 gate 标的 → 新 tab 图表 | ccxt mock |
| [`dsh-invest-provider-ccxt/data/04-real-ccxt.spec.ts`](./dsh-invest-provider-ccxt/data/04-real-ccxt.spec.ts) | 真实 Gate/Coinbase/Hyperliquid 公网图表 | `DSH_E2E_REAL_CCXT=1` |
| [`dsh-invest-provider-fmp/venues/fmp/01-eod-chart.spec.ts`](./dsh-invest-provider-fmp/venues/fmp/01-eod-chart.spec.ts) | 导入 `FMP:AAPL` / `1D` → 真实 bars → 搜索与安装态 | `FMP_API_KEY` |
| [`dsh-invest-provider-fmp/ui/02-watchlist.spec.ts`](./dsh-invest-provider-fmp/ui/02-watchlist.spec.ts) | 自选加入 `fmp:AAPL` → 收盘价与涨跌幅 | `FMP_API_KEY` |
| [`dsh-invest-provider-longbridge/venues/longbridge/01-quote-chart.spec.ts`](./dsh-invest-provider-longbridge/venues/longbridge/01-quote-chart.spec.ts) | 港股/美股日线 → 真实 bars | 长桥凭据 |
| [`dsh-invest-provider-longbridge/ui/02-account.spec.ts`](./dsh-invest-provider-longbridge/ui/02-account.spec.ts) | 探针 → 账户卡 → 组合快照 | 长桥账户 scope |
| [`dsh-invest-provider-infoway/ui/14-infoway-plugin-page.spec.ts`](./dsh-invest-provider-infoway/ui/14-infoway-plugin-page.spec.ts) | Infoway 插件详情页的接入说明 | 无 |
| [`dsh-invest-provider-yahoo/data/15-yahoo.spec.ts`](./dsh-invest-provider-yahoo/data/15-yahoo.spec.ts) | 美股/港股/A 股三档周期直连 `router/history` | 公网 |
| [`dsh-invest-provider-polygon/data/16-polygon.spec.ts`](./dsh-invest-provider-polygon/data/16-polygon.spec.ts) | 美股 5m 取到多于一根 | `POLYGON_API_KEY` |
| [`dsh-invest-provider-twelvedata/data/17-twelvedata.spec.ts`](./dsh-invest-provider-twelvedata/data/17-twelvedata.spec.ts) | 美股 5m | `TWELVEDATA_API_KEY` |
| [`dsh-invest-provider-alpaca/data/18-alpaca.spec.ts`](./dsh-invest-provider-alpaca/data/18-alpaca.spec.ts) | 美股 5m | `APCA_API_KEY_ID` + `APCA_API_SECRET_KEY` |
| [`dsh-invest-provider-tiingo/data/19-tiingo.spec.ts`](./dsh-invest-provider-tiingo/data/19-tiingo.spec.ts) | 美股 5m | `TIINGO_API_KEY` |
| [`dsh-invest-provider-futu/data/20-futu.spec.ts`](./dsh-invest-provider-futu/data/20-futu.spec.ts) | 港股 5m | 默认本地 OpenD 替身，`FUTU_E2E=1` 连真实网关 |
| [`dsh-invest-provider-finnhub/data/21-finnhub.spec.ts`](./dsh-invest-provider-finnhub/data/21-finnhub.spec.ts) | 目录、报价、简况、新闻与免费 dataset | `FINNHUB_API_KEY` |
| [`dsh-invest-provider-finnhub/data/22-finnhub-premium.spec.ts`](./dsh-invest-provider-finnhub/data/22-finnhub-premium.spec.ts) | K 线、财报、预期、ETF 持仓、公告搜索与电话会 | `FINNHUB_API_KEY` + `FINNHUB_PREMIUM=1` |
| [`dsh-invest-provider-alpaca/ui/31-alpaca-live-modify.spec.ts`](./dsh-invest-provider-alpaca/ui/31-alpaca-live-modify.spec.ts) | 探针派生账户、下单、原生改单和撤单 | 交易接口走本地替身，CI 整包另需行情凭据 |
| [`dsh-invest-provider-kalshi/ui/32-kalshi-live-modify.spec.ts`](./dsh-invest-provider-kalshi/ui/32-kalshi-live-modify.spec.ts) | 合约单下单、amend 和撤单 | 本地交易替身 |
| [`dsh-invest-provider-massive/data/23-massive.spec.ts`](./dsh-invest-provider-massive/data/23-massive.spec.ts) | 美股日线、新闻、简况、宏观及衍生品数据集 | `MASSIVE_API_KEY` |
| [`dsh-invest-provider-tdx/09-lake-history.spec.ts`](./dsh-invest-provider-tdx/09-lake-history.spec.ts) | 按 Intent 下载 600519 近两周日线并核对结算、序列和数据 | 通达信盘后包公网 |
| [`dsh-invest-provider-ths/data/01-datasets.spec.ts`](./dsh-invest-provider-ths/data/01-datasets.spec.ts) | 公开榜单和官方基金数据集分开验证 | 公网，区分有无密钥 |
| [`dsh-invest-provider-ths/ui/01-ths.spec.ts`](./dsh-invest-provider-ths/ui/01-ths.spec.ts) | 配置入口、竞价、热点、事件与持仓 | `HITHINK_FINANCE_API_KEY` |
| [`dsh-invest-provider-ths/ui/02-research.spec.ts`](./dsh-invest-provider-ths/ui/02-research.spec.ts) | 复盘、递表、分类快讯和正文 | `HITHINK_FINANCE_API_KEY` |
| [`dsh-invest-provider-ths/ui/03-period-returns.spec.ts`](./dsh-invest-provider-ths/ui/03-period-returns.spec.ts) | 指数和 ETF 阶段涨跌、成分股报表 | `HITHINK_FINANCE_API_KEY` |

## 跑

```bash
# 仅运行 main 中的 provider，ccxt 和 longbridge 使用各自的 project
DSH_E2E_PROJECTS=main DSH_E2E_PATH=e2e/integrations pnpm run e2e:run

# 只跑一个 provider
DSH_E2E_PATH=e2e/integrations/dsh-invest-provider-fmp pnpm run e2e:run

# 只跑一个故事
DSH_E2E_PATH=e2e/integrations/dsh-invest-provider-yahoo/data/15-yahoo.spec.ts pnpm run e2e:run
```

CI 里每个 provider 目录是矩阵的一个套件：跑全部用
`gh workflow run E2E -f suites=integrations`，跑一个用
`gh workflow run E2E -f suites=integrations-dsh-invest-provider-ccxt`。

## 前置条件和上游限制

- `plan` 按 [SUITES](../../.github/workflows/e2e.yml) 的 `needs` 和长桥凭据条件筛选。必需凭据缺失会让完整矩阵无法通过。单条用例的 `test.skip` 另按[文件、原因和环境](../../scripts/e2e/policy.mjs)判定。
- 有 `services` 的故事由独立探针检查上游。探针通过后的产品请求错误要报错。其余故事校验结构化状态和可读原因，未知 502、普通 404、空成功、TLS 错误都不能直接归为上游受限。目录未就绪时另查对应 slot 的行数、刷新状态和 `lastError`。
- [上游判据](../support/upstream.ts)适用于直接读取数据的用例。TuShare 分钟线另核对 `404 + not-covered` 与权限说明。TDX 结算超时先看本次 Intent，再查宿主诊断环中匹配标的和盘后包的记录，找不到上游证据就重抛。
- Futu 默认验证本地 OpenD 替身，`FUTU_E2E=1` 需要真实网关。CCXT 的真实公网验证单跑 `04-real-ccxt.spec.ts`。
