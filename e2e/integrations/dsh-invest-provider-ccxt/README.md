# CCXT E2E 故事

真实 DSH 页面点击 + 截图。默认由 `scripts/e2e/run.mjs` 把
`DSH_INVEST_CCXT_MODULE` 指到 `e2e/fixtures/mock-ccxt.mjs`（104 个交易所的本地
替身），常规故事无需真实交易所 Key。`04-real-ccxt.spec.ts` 单独走公网。

| 故事 | 覆盖 | 产物（`artifacts/e2e/results-*/`） |
| --- | --- | --- |
| `venues/ccxt.gate/01-chart-source.spec.ts` | 导入 `GATE:BTC/USDT` 图表 → 真实 `/data/.../bars` 返回 mock K 线 | `ccxt-gate-chart.png` |
| `ui/02-exchange-key.spec.ts` | 设置 → 交易账户选 gate → probe → 四项能力/账户卡 | `ccxt-gate-probe.png`、`ccxt-gate-connected.png`、`ccxt-gate-accounts.png` |
| `ui/03-order-flow.spec.ts` | 建策略/Executor Session → 经 host 路由启动（Executor Session 页的「开始交易」只复制提示词）→ 手工限价单 | `ccxt-order-placed.png` |
| `data/04-real-ccxt.spec.ts` | 真实 ccxt + 真实公网 Gate / Coinbase / Hyperliquid 图表：**API 播种**后在页面点开（默认跳过） | 需要 `DSH_E2E_REAL_CCXT=1` |
| `ui/06-prediction-gtd.spec.ts` | 模拟 Kalshi 账户 → GTD 限价单、过期校验、预览、市价切换与挂单到期时间 | `gtd-expired.png`、`gtd-ticket.png`、`gtd-limit.png`、`gtd-order.png`、`gtd-placed.png` |
| `ui/05-watchlist.spec.ts` | API 播种 `gate:BTC/USDT` 自选 → 点行 → 新 tab → `GATE` 图表 | `ccxt-watchlist.png`、`ccxt-watchlist-chart.png` |
| `venues/ccxt.coinbase/02-ccxt.spec.ts` | 搜索 `BTC/USDT` 并切换图表 | 通用 provider 截图 |
| `venues/ccxt.polymarket/10-ccxt-polymarket.spec.ts` | 搜索永续合约 `SP500/USD:PUSD`，核对独立 venue | 通用 provider 截图 |

## 运行

```bash
# mock 路径（默认）
DSH_E2E_PATH=e2e/integrations/dsh-invest-provider-ccxt pnpm run e2e:run

# 真实 CCXT 仅运行公网故事，需要 Gate、Coinbase 和 Hyperliquid 可达
gh workflow run e2e.yml -f suites=integrations-dsh-invest-provider-ccxt -f platforms=all -f real_ccxt=true
DSH_E2E_REAL_CCXT=1 DSH_E2E_PATH=e2e/integrations/dsh-invest-provider-ccxt/data/04-real-ccxt.spec.ts pnpm run e2e:run
```

## 运行边界

`04` 通过 `POST /dsh-invest/charts` 创建文档，重载后点标签验证图表。真实模式关注目标交易所的目录加载与 K 线，按环境配置代理。连接超时需要保留对应请求的证据，不能凭本机以往的运行结果判定。

`ccxt` 是独立 Playwright project。连接、账户与策略会保留在本次工作区中，组合运行时排在最后。
