# e2e/providers —— 每个 provider 一条「点得开」的故事

十五条故事，一条一个源（`11` 与 `01` 同一个源的两个市场；`15` 是核心插件详情页）:**搜到它的一只标的 → 点中 → 图上画出 K 线**,每一步留一张截图。

| 文件 | 源 | 检索词 | 需要什么 |
|---|---|---|---|
| `01-binance.spec.ts` | Binance | `ETHUSDT` | 公网 |
| `11-binance-coinm.spec.ts` | Binance COIN-M（dapi） | `BTCUSD_PERP` | 公网 |
| `02-ccxt.spec.ts` | CCXT(coinbase) | `BTC/USDT` | 公网(默认走 mock) |
| `03-tencent.spec.ts` | 腾讯 A 股 | `600519` | 公网 |
| `04-eastmoney.spec.ts` | 东方财富 ETF | `510050` | 公网 |
| `05-sse.spec.ts` | 上交所 ETF | `510050` | 公网 |
| `06-szse.spec.ts` | 深交所 ETF | `159915` | 公网 |
| `07-fmp.spec.ts` | FMP 美股 | `AAPL` | `FMP_API_KEY` |
| `08-longbridge.spec.ts` | 长桥 | `700.HK` | `LONGBRIDGE_OAUTH_TOKEN` 或 Legacy token |
| `09-polymarket.spec.ts` | Polymarket 预测市场 | 目录第一行 | 公网 |
| `10-ccxt-polymarket.spec.ts` | CCXT × Polymarket 永续 | 目录第一行 | 公网(默认走 mock) |
| `12-tushare.spec.ts` | TuShare A 股（沪市） | `600519` | `TUSHARE_TOKEN` + `TUSHARE_E2E=1`(2000 积分) |
| `13-infoway.spec.ts` | Infoway 美股 | `infoway.us:AAPL.US` | `INFOWAY_API_KEY` |
| `15-invest-plugin-settings.spec.ts` | 投资核心插件详情页 | 通用 / 回放 / 代理分组；通用里的更新通道行（`latest` ⇄ `next`，通道名即 dist-tag）；截图 `invest-plugin-settings-top.png`/`invest-plugin-settings.png`/`invest-plugin-settings-channel.png` | 无 |
| `21-finnhub.spec.ts` | Finnhub 美股 | `AAPL` | `FINNHUB_API_KEY` |
| `16-external-links.spec.ts` | 投资插件详情页（内核或工作台，取决于装法） | 外部链接开关 → 链接右键菜单（应用内/浏览器/复制）→ 左栏全局面板里的应用内浏览器页（内嵌探测判死后给替代面板） | 无数据源；需要能访问 github.com |

判据分三段,断在哪一段由截图和日志说明:

1. **目录进得来** —— 页面里 `fetch('/dsh-invest/data/<venue>/symbols')` 必须 200 且非空;
2. **那一行点得中** —— `.vela-sp-row[data-ticker="…"]` 出现并被点击;
3. **点完取得到数** —— 必须真的发出 `/data/<venue>/bars` 请求。

第 3 段刻意分三种结局:200 → 通过;有请求但非 200 → **skip** 并写明状态码(这个源在当前网络下取不到数,与界面无关);压根没请求 → **失败**(点中了却没切过去,是我们的 bug)。

截图落在 `artifacts/e2e/results-<executorSessionId>/providers-*/`:`01-open-*.png`(刚打开)、`02-search-*.png`(输入检索词)、`03-hit-*.png`(结果行)、`04-chart-*.png`(K 线出来)。

## 跑

```bash
# 只跑这一套(会自己起隔离的 DSH + 装全部 provider)
DSH_E2E_PATH=e2e/providers pnpm run e2e:run
```

CI 里它是矩阵的一个套件(`gh workflow run E2E -f suites=providers`)。目录下还嵌着两个子套件
`ccxt/` 与 `longbridge/`，它们各自是一个 CI 套件，用 `--project` 收窄；直接跑
`e2e/providers` 会把三个套件一起带上。

## 已知的「在这里跳过」

- `eastmoney` / `szse` 的目录端点偶尔直接 502(交易所/东财的公开端点对这台机器/这个网络不友好);
- `sse` 的目录能取到,但 K 线取数是 404 —— 目前按「这个源在这里取不到数」跳过,**这条值得单独查**;
- `fmp` / `longbridge` 没有凭据就不排进矩阵;
- `tushare` 没有 `TUSHARE_TOKEN` 或没设 `TUSHARE_E2E=1` 时自己 skip(它挂在 `providers` 套件里,不能让整个套件红);
- `infoway` 没有 `INFOWAY_API_KEY` 时自己 skip;免费档每秒 1 次请求,目录+日线会各自退避约 1 秒。
