# downloads —— 执行器的数据下载全形状

| 故事 | 回答什么 |
|---|---|
| `01-executor-ledger` | `/executors` 里的每个 paper 执行器都在管理页有一行，且每个代表市场的台账能打开「补齐缺口」弹窗、周期与湖的市场元数据一致 |
| `02-data-matrix` | 代表执行器（binance spot/coinm/usdm、腾讯 A 股、上交所/深交所 ETF、东财 ETF、ccxt.okx mock、Polymarket）的下载矩阵：最近 1 年、从最早到现在、指定 6 个月、多周期、多标的、组合、1 分钟单日、latest、follow；每条都真的由湖调度器取数、落盘、结算，断言读 `/lake/intents/:id` 与 `/lake/series?intentId=` |

## 跑

```bash
DSH_E2E_PATH=e2e/downloads pnpm run e2e                 # 默认矩阵：binance:spot + ccxt.okx:spot
DSH_E2E_DOWNLOAD_MARKETS=binance:spot,binance:coinm,tencent:stock,sse:etf,eastmoney.sh.etf,ccxt.okx:spot,polymarket:prediction \
  DSH_E2E_PATH=e2e/downloads pnpm run e2e               # 全部代表市场
```

默认只用 binance 公网 + ccxt mock，是因为 1 年/全史的矩阵在真实 provider 上是分钟级 +
真实配额；全量代表市场是手动/夜间跑的。账户类 provider（FMP/Longbridge/Infoway）不在
矩阵里：没有凭据时它们的下载与目录都不可用，故事会在枚举阶段发现它们不在管理页。

## 已实跑过的市场（2026-11-22，本机）

| 市场 | 结果 |
|---|---|
| `binance:spot` | ✅ 10 条全部 done，3.2 分钟 |
| `binance:spot` + `ccxt.okx:spot` | ✅ 20 条全部 done，5.4 分钟（默认矩阵） |
| `binance:coinm` + `binance:usdm` | ✅ 期货两条腿的 1 年/全史（2021 起；更早上线前的窗口湖会算缺口，见下）/6 个月/多周期/多标的/1 分钟 |
| `sse:etf` | ✅ 7 条全部 done，8.1 分钟（需要下面的休市日历修复） |
| `tencent:stock` | ⛔ 本机**直连**腾讯 `fqkline` 被 WAF 回 501；同一请求走 `http_proxy` 是 200（`curl --noproxy '*'` vs 默认代理实测）。E2E 的 host 出站没有吃到 `settings.json` 的 proxy，所以这条腿在本机跑不出来。 |
| `szse:etf` / `eastmoney.sh.etf:etf` | ⛔ 上游目录本机不可达（深交所 502、东财 000），故事按 `skip ... catalog empty` 跳过，不伪装通过。 |
| `polymarket:prediction` | ⚠️ 取数链路能落盘，但事件合约**没有成交的日子就是没有 bar**；湖把空响应记成 `missing`/blocked，不会自动 `done`。要 `done` 得人工 `verified-empty` 断言（`/lake/checks`）。这是预测市场的语义边界，不是下载链路的错。 |

两条数据边界：

- A 股/ETF 的「从最早到现在」从 **2024-01-01** 起：providers 的休市日清单只覆盖
  2024–2026，更早的工作日休市没有日历可判，湖会诚实地算成缺口。加密市场没有这个问题
  （2018/2019 起）。
- 日线全史按 90 天切窗，A 股跨周末的窗口会更碎（一个交易周一个窗口）；一个市场
  100+ 个请求是正常的，等待用 `TICK_WAIT_MS`（30 分钟）。

- **上市前窗口**（合约/ETF 的第一根 bar 之前）湖没有「已知为空」的依据，会记成
  `missing`：从标的上市前开始的全史下载不会自动 `done`。矩阵里的全史起点按数据
  可用性收敛（加密现货 2018、永续 2021、A 股/ETF 2024），这个语义要等
  「instrument listings → verified-empty」接进覆盖解析后再放开。

## 判据

不看状态文案：`state = done`、`coveragePct = 100`、`seriesDone = seriesTotal`，每条
`symbol × tf` 的序列 `bytes > 0` 且窗口内没有 `missing`。`follow` 没有终态，追平后
（`state = live`）断言数据再 `pause`，不给隔离湖留一条常驻订阅。
