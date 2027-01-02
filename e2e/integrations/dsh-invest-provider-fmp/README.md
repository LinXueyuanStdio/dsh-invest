# FMP E2E 故事

三份故事文件都需要真实的
Financial Modeling Prep API Key。`scripts/e2e/run.mjs` 把
`FMP_API_KEY` 从仓库根 `.env` 或启动环境传给 `dsh web`,宿主里的插件再按
`apiKeyEnv`(默认就是 `FMP_API_KEY`)解析。Key **不写进** profile、设置文件或
仓库。

| 故事 | 覆盖 | 产物(`artifacts/e2e/results-*/`) |
| --- | --- | --- |
| `venues/fmp/01-eod-chart.spec.ts` | 导入 `FMP:AAPL` / `1D` → 真实 `/data/fmp/bars` 200 → 画布画出 K 线 → 从真实 `/data/fmp/symbols` 取一个代码在搜索框里搜到 → 设置里看见插件源 | `fmp-eod-chart.png`、`fmp-symbol-search.png`、`fmp-installed.png` |
| `ui/02-watchlist.spec.ts` | 自选手动加入 `fmp:AAPL` → 真实收盘价与涨跌幅 → 刷新后仍在 | `fmp-watchlist.png`、`fmp-watchlist-reload.png` |
| `venues/fmp/07-fmp.spec.ts` | provider 通用故事：取当前目录第一行 → 搜到 → 点中 → 画出 K 线 | 与 `support/provider-story.ts` 的命名一致 |

## 运行

```bash
DSH_E2E_PATH=e2e/integrations/dsh-invest-provider-fmp pnpm run e2e:run
```

## 受限与订阅范围

[图表](./venues/fmp/01-eod-chart.spec.ts) 和 [自选](./ui/02-watchlist.spec.ts) 的受限分支用 `expectUnavailable` 校验响应，分别保存 `fmp-eod-chart-restricted.png` 和 `fmp-watchlist-restricted.png`。这些截图只证明错误分支。

- 日线故事导入 `AAPL` 的 `1D` 布局。盘中接口未启用时，自选可能显示最近的日线收盘价和过期状态。
- 可用标的随订阅范围和目录变化。搜索时使用本次响应里的代码。
- 日线读取按 ≤500 天分块(见包 README):图表默认要 1000 根,不分块会撞核心 10s
  的单请求超时。
- 图表的新建默认周期是 `60` 分钟,而 FMP 的免费订阅没有盘中端点(付费订阅也要
  先打开配置里的 `intraday`)。从自选点过去时先看到一句「盘中 K 线未启用」的说明,
  在图表头切到 `1D` 即可 —— 故事用导入的 `1D` 文档绕开这一步。
