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

## 判据

不看状态文案：`state = done`、`coveragePct = 100`、`seriesDone = seriesTotal`，每条
`symbol × tf` 的序列 `bytes > 0` 且窗口内没有 `missing`。`follow` 没有终态，追平后
（`state = live`）断言数据再 `pause`，不给隔离湖留一条常驻订阅。
