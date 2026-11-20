# 标的详情 tab 目录

所有 tab 由 `dsh-invest-market` 通过 `detail-tabs/*` 注册；provider 只提供 dataset。
每个 tab 的渲染统一走 `DetailTabFrame`（loading / ready / empty / error+retry），
数据统一走 `useDetailSources`（按顺序回退，`empty` 是合法终态）。

## 已实现

| tab id | 模板 | dataset | 回退顺序 | 说明 |
|---|---|---|---|---|
| `market:constituents` | `index` / `market:board` | `eastmoney:index-constituents` / `board-members` / `cnindex:csi|cni` / `sina:index-constituents` | 东财 → 中证 → 国证 → 新浪（新版 JSON 一次全量，HTML 分页仅回退） | 默认 200 行 + 更多；有权重列；点行切标的 |
| `market:index-valuation` | `index` | `cnindex:index-valuation` | 单源（中证） | PE1/PE2 + 股息率 |
| `market:related-etfs` | `index` | `eastmoney:related-etfs` | 单源（Lixinger tracking-fund） | 只保留 ETF；需要 `LIXINGER_TOKEN`；点行开 ETF |
| `market:sectors` | `stock` / `etf` | `eastmoney:stock-sectors` | 单源 | 所属行业/概念；点行开板块 |
| `market:fund-flow` | `stock` / `etf` | `eastmoney:stock-fund-flow` | 单源 | 日频主力/超大/大单 |
| `market:research` | `stock` | `eastmoney:stock-research` | 单源 | 标题外链 + 机构/评级/日期 |
| `market:ownership` | `stock` | `eastmoney:stock-ownership` | 单源，五段并行 | 龙虎榜/两融/股东户数/分红/大宗；单段失败保留其它段 |
| `market:etf-holdings` | `etf` | `eastmoney:etf-holdings` / `fmp:etf-holdings` | 按 venue | A 股 ETF 走天天基金 F10，美股 ETF 走 FMP |
| `market:options` | `etf` | `sina:option-chain` | 单源 | 50/300/500/科创50ETF 近月 call/put |
| `market:global-quote` | `market:quote` | `sina:global` | 单源 | 全球资产只读报价，不画 K 线 |

## 未实现

| 项 | 原因 |
|---|---|
| 交易所直连成分 | 直连端点未探通；上证/沪深300/中证500/科创综指等由 **CSI 官方文件**覆盖，深成/创业板由 **CNI 官方文件**覆盖，同花顺不再必要。 |
| 期权全月份 / 希腊字母 | 当前只取近月 T 型报价；希腊字母端点存在，但每合约一次请求，未纳入首版。 |

## 规则

- 一条 tab 抛错只让它自己缺席；不阻断导航页与其它 tab。
- 数据缓存复用 detail 的 `DatasetCache`；provider 载荷形状变化要 bump `MARKET_CACHE_VERSION`。
- 只对同标的来源回退；绝不把 `000001` 的指数结果回退成平安银行。
- 空态与 `not-covered` 分开：前者是合法结果，后者让回退继续。
