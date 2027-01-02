# Longbridge E2E 故事

真实 DSH 页面点击 + 截图。`scripts/e2e/run.mjs` 把启动环境里的 Longbridge 凭据传给
`dsh web`,宿主里的插件再按 `LONGBRIDGE_OAUTH_TOKEN` / `LONGBRIDGE_CLIENT_ID`
(或 Legacy 三项)解析;凭据**不写进** profile、设置文件或仓库。

| 故事 | 覆盖 | 产物(`artifacts/e2e/results-*/`) |
| --- | --- | --- |
| `venues/longbridge/01-quote-chart.spec.ts` | 导入 `LONGBRIDGE:700.HK` / `D` → 真实 `/data/longbridge/bars` 200 → 画出 K 线 → 设置里看见插件源;第二条用 `AAPL.US` 证明美股同一套 venue | `longbridge-hk-daily.png`、`longbridge-us-daily.png`、`longbridge-installed.png` |
| `ui/02-account.spec.ts` | 设置 → 交易所连接 → 长桥探针成功 → 派生账户卡 → 组合快照读到现金/权益 → 交易账户页出现受管账户 | `longbridge-probe.png`、`longbridge-connected.png`、`longbridge-portfolio.png`、`longbridge-accounts.png` |
| `venues/longbridge/08-longbridge.spec.ts` | 通用 provider 故事，搜索 `700.HK` 后点中并核对 K 线 | [通用截图步骤](../README.md) |

## 运行

行情:

```bash
# 事先在环境中配置 OAuth 配对或 Legacy 凭据
DSH_E2E_PATH=e2e/integrations/dsh-invest-provider-longbridge/venues/longbridge/01-quote-chart.spec.ts pnpm run e2e:run
```

账户/交易(必须用**勾了账户/交易 scope** 的 OpenAPI 凭据):

```bash
LONGBRIDGE_E2E_ACCOUNT=1 \
DSH_E2E_PATH=e2e/integrations/dsh-invest-provider-longbridge/ui/02-account.spec.ts pnpm run e2e:run
```

## 已知

- `01` 通过导入布局指定标的，`08` 单独验证目录和搜索链路。行情用例使用 `LONGBRIDGE_OAUTH_TOKEN` 与 `LONGBRIDGE_CLIENT_ID`，或 Legacy 凭据。
- 本地 `02` 未打开账户开关时跳过，CI 会打开它。需要具备账户权限的凭据，探针或账户权限失败不能当成成功。
- 故事不提交真实订单(只读探针 + 组合快照);下单路径由 `tests/executor.spec.ts`
  的假出站面覆盖,避免 e2e 动到真钱。
