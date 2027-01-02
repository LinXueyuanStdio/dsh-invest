---
title: HTTP 路由
description: 按功能查阅 DSH 宿主的 HTTP 方法和路由路径，了解如何替换参数、查询历史行情、读取动作目录，以及哪些动作调用需要 CLI 令牌。
---

{/* 由 scripts/gen-reference.mjs 生成，不要手改 */}

路径以 DSH 服务地址为基准。将 `:venue`、`:ticker` 等占位符换成实际值。例如 `GET /dsh-invest/data/tencent/bars?ticker=600519&timeframe=D&limit=3` 请求最近三根日线。排查步骤见[数据读取与订阅](/data-flow)。

路由存在不代表当前环境具备访问权限。`/dsh-invest/actions` 和 `/dsh-invest/actions/:name` 需要 CLI 令牌。只查动作定义请使用[动作目录](/actions)。

## 宿主、偏好与诊断

| 方法 | 路径 |
| --- | --- |
| GET | `/dsh-invest` |
| GET | `/dsh-invest/bootstrap` |
| GET | `/dsh-invest/browser-probe` |
| POST | `/dsh-invest/client-log` |
| GET | `/dsh-invest/health` |
| GET | `/dsh-invest/onboarding` |
| PUT | `/dsh-invest/onboarding` |
| GET | `/dsh-invest/outbox` |
| POST | `/dsh-invest/outbox` |
| POST | `/dsh-invest/outbox/read` |
| GET | `/dsh-invest/profile` |
| PUT | `/dsh-invest/profile` |
| GET | `/dsh-invest/settings` |
| PUT | `/dsh-invest/settings` |
| POST | `/dsh-invest/settings/proxy-test` |
| GET | `/dsh-invest/stages` |
| GET | `/dsh-invest/telemetry` |
| GET | `/dsh-invest/update-check` |

## 动作目录与调用

| 方法 | 路径 |
| --- | --- |
| GET | `/dsh-invest/action-catalog` |
| GET | `/dsh-invest/action-traces` |
| GET | `/dsh-invest/actions` |
| POST | `/dsh-invest/actions/:name` |

## 行情、目录与数据集

| 方法 | 路径 |
| --- | --- |
| GET | `/dsh-invest/catalog/alternatives` |
| GET | `/dsh-invest/catalog/event` |
| GET | `/dsh-invest/catalog/instrument` |
| POST | `/dsh-invest/catalog/refresh` |
| GET | `/dsh-invest/catalog/search` |
| GET | `/dsh-invest/catalog/slots` |
| GET | `/dsh-invest/catalog/status` |
| GET | `/dsh-invest/catalog/symbol` |
| POST | `/dsh-invest/catalog/warm` |
| GET | `/dsh-invest/data/:venue/bars` |
| GET | `/dsh-invest/data/:venue/calendar` |
| GET | `/dsh-invest/data/:venue/symbol` |
| GET | `/dsh-invest/data/:venue/symbols` |
| GET | `/dsh-invest/data/:venue/tickers` |
| GET | `/dsh-invest/datasets` |
| GET | `/dsh-invest/datasets/:id` |
| GET | `/dsh-invest/detail/:venue/:ticker/:section` |
| GET | `/dsh-invest/router/catalog` |
| GET | `/dsh-invest/router/coverage` |
| GET | `/dsh-invest/router/history` |
| GET | `/dsh-invest/router/hub` |
| GET | `/dsh-invest/router/query` |
| GET | `/dsh-invest/router/quote` |
| GET | `/dsh-invest/scenes` |
| POST | `/dsh-invest/scenes/:id/choices` |
| PUT | `/dsh-invest/scenes/:id/exclude` |
| PUT | `/dsh-invest/scenes/:id/pin` |

## 图表与自选

| 方法 | 路径 |
| --- | --- |
| GET | `/dsh-invest/charts` |
| POST | `/dsh-invest/charts` |
| DELETE | `/dsh-invest/charts/:slug` |
| GET | `/dsh-invest/charts/:slug` |
| PATCH | `/dsh-invest/charts/:slug` |
| POST | `/dsh-invest/charts/:slug` |
| PUT | `/dsh-invest/charts/:slug` |
| POST | `/dsh-invest/charts/:slug/backtests` |
| GET | `/dsh-invest/charts/:slug/backtests/:run` |
| POST | `/dsh-invest/charts/:slug/backtests/:run/commit` |
| PUT | `/dsh-invest/charts/active` |
| GET | `/dsh-invest/charts/explore` |
| GET | `/dsh-invest/detail-chart/:venue/:ticker` |
| PUT | `/dsh-invest/detail-chart/:venue/:ticker` |
| GET | `/dsh-invest/watchlist` |
| POST | `/dsh-invest/watchlist` |
| PUT | `/dsh-invest/watchlist` |
| GET | `/dsh-invest/watchlist/fields` |
| POST | `/dsh-invest/watchlist/quotes` |

## 执行会话与交易

| 方法 | 路径 |
| --- | --- |
| GET | `/dsh-invest/executor-sessions` |
| POST | `/dsh-invest/executor-sessions` |
| GET | `/dsh-invest/executor-sessions/:id` |
| GET | `/dsh-invest/executor-sessions/:id/accounts/:accountId/summary` |
| GET | `/dsh-invest/executor-sessions/:id/actions` |
| POST | `/dsh-invest/executor-sessions/:id/actions` |
| GET | `/dsh-invest/executor-sessions/:id/api-keys` |
| POST | `/dsh-invest/executor-sessions/:id/api-keys` |
| POST | `/dsh-invest/executor-sessions/:id/approvals/:actionId` |
| POST | `/dsh-invest/executor-sessions/:id/approvals/:actionId/policy` |
| GET | `/dsh-invest/executor-sessions/:id/automations` |
| POST | `/dsh-invest/executor-sessions/:id/automations` |
| GET | `/dsh-invest/executor-sessions/:id/equity` |
| GET | `/dsh-invest/executor-sessions/:id/events` |
| GET | `/dsh-invest/executor-sessions/:id/fills` |
| GET | `/dsh-invest/executor-sessions/:id/history` |
| GET | `/dsh-invest/executor-sessions/:id/inbox` |
| GET | `/dsh-invest/executor-sessions/:id/ledger` |
| POST | `/dsh-invest/executor-sessions/:id/link` |
| GET | `/dsh-invest/executor-sessions/:id/market` |
| GET | `/dsh-invest/executor-sessions/:id/order-form` |
| POST | `/dsh-invest/executor-sessions/:id/order-preview` |
| GET | `/dsh-invest/executor-sessions/:id/orders` |
| POST | `/dsh-invest/executor-sessions/:id/reconcile` |
| POST | `/dsh-invest/executor-sessions/:id/stop` |
| POST | `/dsh-invest/executor-sessions/:id/subscribe` |
| POST | `/dsh-invest/executor-sessions/:id/triggers/:triggerId/webhook` |
| POST | `/dsh-invest/executor-sessions/:id/unlink` |
| POST | `/dsh-invest/executor-sessions/:id/unsubscribe` |
| POST | `/dsh-invest/executor-sessions/backtest` |
| GET | `/dsh-invest/trading` |
| POST | `/dsh-invest/trading/accounts` |
| GET | `/dsh-invest/trading/backtest-engines` |
| POST | `/dsh-invest/trading/backtest/estimate` |
| POST | `/dsh-invest/trading/backtest/run` |
| GET | `/dsh-invest/trading/egress-ip` |
| GET | `/dsh-invest/trading/exchanges` |
| POST | `/dsh-invest/trading/exchanges` |
| DELETE | `/dsh-invest/trading/exchanges/:id` |
| POST | `/dsh-invest/trading/exchanges/:id/refresh` |
| GET | `/dsh-invest/trading/executors` |
| GET | `/dsh-invest/trading/live-session` |
| POST | `/dsh-invest/trading/live-session` |
| GET | `/dsh-invest/trading/portfolios` |
| GET | `/dsh-invest/trading/reconcile-policies` |
| GET | `/dsh-invest/trading/risk-rules` |
| GET | `/dsh-invest/trading/state` |
| POST | `/dsh-invest/trading/strategies` |

## 行情湖

| 方法 | 路径 |
| --- | --- |
| POST | `/dsh-invest/lake/attempts/prune` |
| GET | `/dsh-invest/lake/attempts/stats` |
| POST | `/dsh-invest/lake/backfill` |
| POST | `/dsh-invest/lake/backfill/cancel` |
| GET | `/dsh-invest/lake/calendar` |
| PUT | `/dsh-invest/lake/calendar` |
| POST | `/dsh-invest/lake/compact` |
| GET | `/dsh-invest/lake/coverage` |
| POST | `/dsh-invest/lake/downloads/latest` |
| POST | `/dsh-invest/lake/downloads/static` |
| GET | `/dsh-invest/lake/installations` |
| GET | `/dsh-invest/lake/intents` |
| DELETE | `/dsh-invest/lake/intents/:id` |
| GET | `/dsh-invest/lake/intents/:id` |
| POST | `/dsh-invest/lake/intents/:id/extend` |
| POST | `/dsh-invest/lake/intents/:id/pause` |
| GET | `/dsh-invest/lake/intents/:id/progress` |
| POST | `/dsh-invest/lake/intents/:id/resume` |
| POST | `/dsh-invest/lake/intents/:id/retry` |
| GET | `/dsh-invest/lake/markets` |
| GET | `/dsh-invest/lake/markets/:venue/:marketType/coverage` |
| POST | `/dsh-invest/lake/markets/:venue/:marketType/coverage` |
| GET | `/dsh-invest/lake/markets/:venue/:marketType/symbols` |
| GET | `/dsh-invest/lake/missing-checks` |
| POST | `/dsh-invest/lake/missing-checks` |
| POST | `/dsh-invest/lake/pause` |
| POST | `/dsh-invest/lake/rebuild-cache` |
| POST | `/dsh-invest/lake/reindex` |
| POST | `/dsh-invest/lake/resume` |
| GET | `/dsh-invest/lake/series` |
| GET | `/dsh-invest/lake/status` |
| GET | `/dsh-invest/lake/storage` |
| GET | `/dsh-invest/lake/subscriptions` |
| POST | `/dsh-invest/lake/subscriptions` |
| PUT | `/dsh-invest/lake/subscriptions` |
| GET | `/dsh-invest/lake/suppressions` |
| POST | `/dsh-invest/lake/symbols/:venue/:marketType/:symbol/pause` |
| POST | `/dsh-invest/lake/symbols/:venue/:marketType/:symbol/resume` |
| GET | `/dsh-invest/lake/venues` |

## 数据源与凭据配置

| 方法 | 路径 |
| --- | --- |
| GET | `/dsh-invest/provider-config` |
| GET | `/dsh-invest/provider-config/:id` |
| POST | `/dsh-invest/provider-config/:id` |
| PUT | `/dsh-invest/provider-config/:id` |
| GET | `/dsh-invest/provider-status` |
| GET | `/dsh-invest/sources` |
| GET | `/dsh-invest/sources/:id` |

## 核对版本

**接口与预期不一致时，先在插件页核对安装版本。**

![接口与预期不一致时，先在插件页核对安装版本。](/blume-assets/content/content/_screenshots/21-http-routes.png)
