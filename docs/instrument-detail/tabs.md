# 标的详情 tab 目录

所有 tab 由 `dsh-invest-market` 通过 `detail-tabs/*` 注册；provider 只提供 dataset。
每个 tab 的渲染统一走 `DetailTabFrame`（loading / ready / empty / error+retry），
数据统一走 `useDetailSources`（按顺序回退，`empty` 是合法终态）。

## 现有

| tab id | 模板 | dataset | 回退顺序 | 说明 |
|---|---|---|---|---|
| `market:constituents` | `index` | `eastmoney:index-constituents` | 目前只有东财；Task 9 扩为多来源 | 指数成分；点一行在同一个详情实例切标的 |

## 规划（按计划 Task）

| tab id | 模板 | dataset | 回退顺序 |
|---|---|---|---|
| `market:constituents` | `index` / `market:board` | `eastmoney:index-constituents` / `board-members` / `cnindex:*` / `sse/szse/sina` | 按 Task 9 |
| `market:sectors` | `stock` / `etf` | `eastmoney:stock-sectors` | 单源 |
| `market:fund-flow` | `stock` / `etf` | `eastmoney:stock-fund-flow` | 单源 |
| `market:research` | `stock` | `eastmoney:research` | 单源 |
| `market:ownership` | `stock` | `eastmoney:stock-ownership` | 单源（内部 allSettled） |
| `market:etf-holdings` | `etf` | `sse/szse/fmp:etf-holdings` | 按 venue |
| `market:index-valuation` | `index` | `cnindex:index-valuation` | 单源（CSI） |
| `market:related-etfs` | `index` / `stock` | `eastmoney:related-etfs` | 单源 |
| `market:options` | `etf` | `sina:option-chain` | 单源 |
| `market:global-quote` | `market:quote` | `sina:global` | 单源（按 id 选一条） |

## 规则

- 一条 tab 抛错只让它自己缺席；不阻断导航页与其它 tab。
- 数据缓存复用 detail 的 `DatasetCache`；provider 载荷形状变化要 bump `MARKET_CACHE_VERSION`。
- 只对同标的来源回退；绝不把 `000001` 的指数结果回退成平安银行。
- 空态与 `not-covered` 分开：前者是合法结果，后者让回退继续。
