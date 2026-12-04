# downloads —— 执行器的数据下载全形状

| 故事 | 回答什么 |
|---|---|
| `01-executor-ledger` | `/executors` 里的每个 paper 执行器都在管理页有一行，且每个代表市场的台账能打开「补齐缺口」弹窗、周期与湖的市场元数据一致 |
| `02-data-matrix` | 代表执行器（binance spot/coinm/usdm、腾讯 A 股、上交所/深交所 ETF、东财 ETF、ccxt.okx mock、Polymarket）的下载矩阵：最近 1 年、从最早到现在、指定 6 个月、多周期、多标的、组合、1 分钟单日、按成交量前 N、latest、follow；每条都真的由湖调度器取数、落盘、结算，断言读 `/lake/intents/:id` 与 `/lake/series?intentId=` |
| `03-rank-api` | 用户原请求的接口级回归：binance 现货 rank 100（按成交量）、100 只全部可交易、全部 done、没有 400 |
| `04-progress-restore` | 下载中离开数据台账再回来，进度卡片从湖里的 Intent 恢复（不是页面内存） |

## 跑

```bash
DSH_E2E_PATH=e2e/packages/download pnpm run e2e                 # 默认矩阵：binance:spot + ccxt.okx:spot
DSH_E2E_DOWNLOAD_MARKETS=binance:spot,binance:inverse-btc,tencent:stock,sse:etf,eastmoney.sh.etf,ccxt.okx:spot,polymarket:prediction \
  DSH_E2E_PATH=e2e/packages/download pnpm run e2e               # 全部代表市场
```

默认只用 binance 公网 + ccxt mock，是因为 1 年/全史的矩阵在真实 provider 上是分钟级 +
真实配额；全量代表市场是手动/夜间跑的。账户类 provider（FMP/Longbridge/Infoway）不在
矩阵里：没有凭据时它们的下载与目录都不可用，故事会在枚举阶段发现它们不在管理页。

## 已实跑过的市场（2026-11-22，本机）

| 市场 | 结果 |
|---|---|
| `binance:spot` | ✅ 10 条全部 done，3.2 分钟 |
| `binance:spot` + `ccxt.okx:spot` | ✅ 20 条全部 done，5.4 分钟（默认矩阵） |
| `binance:inverse-btc` + `binance:linear-usdt` | ✅ 期货两条腿的 1 年/全史（2021 起；更早上线前的窗口湖会算缺口，见下）/6 个月/多周期/多标的/1 分钟 |
| `sse:etf` | ✅ 7 条全部 done，2.1 分钟（休市日历 + 日线跨休市合并请求窗口后） |
| `tencent:stock` | ✅ 7 条全部 done，3.5 分钟（日线跨休市合并 + 20/min 按 3 秒摊平）。之前 501/429 是请求太密 + 每个交易周一个窗口导致的；现在不再触发 WAF。 |
| `szse:etf` / `eastmoney.sh.etf:etf` | ⛔ 上游目录本机不可达（深交所 502、东财 000），故事按 `skip ... catalog empty` 跳过，不伪装通过。 |
| `polymarket:prediction` | ✅ 4 条全部 done，3.1 分钟。事件合约没有成交的日子没有 bar：驱动声明 `emptyIsVerified`，调度器把空窗口写成 verified-empty 台账，完成判定按「已核实没有」算，不再卡在 missing。 |

两条数据边界：

- A 股/ETF 的「从最早到现在」从 **2024-01-01** 起：providers 的休市日清单只覆盖
  2024–2026，更早的工作日休市没有日历可判，湖会诚实地算成缺口。加密市场没有这个问题
  （2018/2019 起）。
- 日线全史按 90 天切窗；跨休市日会合并成同一个请求窗口（否则 A 股每个交易周
  一个请求，T 腾讯的 WAF 配额几十个请求就挡）。分钟级仍按 session 切。

- **上市前窗口**（合约/ETF 的第一根 bar 之前）湖没有「已知为空」的依据，会记成
  `missing`：从标的上市前开始的全史下载不会自动 `done`。矩阵里的全史起点按数据
  可用性收敛（加密现货 2018、永续 2021、A 股/ETF 2024），这个语义要等
  「instrument listings → verified-empty」接进覆盖解析后再放开。

## 上游限流（我们怎么不把上游打挂）

| 上游 | 公开依据 | 我们的设置 |
|---|---|---|
| Binance 现货 | 官方硬限制 6000 weight/min；klines limit≤1000 固定 weight 2 | 1200/min、cost 2（约 20%），请求间隔 50ms |
| Binance 合约 | 2400 weight/min；klines weight 随 limit 变 | 2400/min、costOf(limit)，间隔 25ms |
| 腾讯 A 股 | 不公开配额；WAF 对突发/总量都限制，封禁数分钟 | 20/min（3 秒一个），日线跨休市合并请求 |
| 沪深 ETF | 不公开配额；交易所 edge 对突发敏感 | 30/min（2 秒一个） |
| 东财 ETF | 不公开配额；push2 对突发敏感 | 30/min（2 秒一个） |
| Polymarket | CLOB 有 Cloudflare IP 限流（docs.polymarket.com/api-reference/rate-limits） | 30/min，远低于文档额度 |

调度器按市场维护 `nextSlotAt`：每个请求前等 `60000 / weightPerMinute`，把 tick
开头的突发摊平；token bucket 仍是每分钟硬上限。摊平后 tick 可能超过 60 秒，所以
加了 in-flight 守卫，下一拍不会叠上来重复取同一批窗口。

## 判据

不看状态文案：`state = done`、`coveragePct = 100`、`seriesDone = seriesTotal`，每条
`symbol × tf` 的序列 `bytes > 0` 且窗口内没有 `missing`。`follow` 没有终态，追平后
（`state = live`）断言数据再 `pause`，不给隔离湖留一条常驻订阅。
