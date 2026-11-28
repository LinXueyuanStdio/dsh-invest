# 01 · 选面

先决定「用哪个面」，再动手。**大多数返工不是写错，是选错。**
契约位置在 [`00-map.md`](./00-map.md)；两个大场景有各自的入口：
[`02-provide-data/README.md`](./02-provide-data/README.md) 与
[`03-provide-ui/README.md`](./03-provide-ui/README.md)。

## 1 · 先问两句

1. **用户最终在哪看见它？** 不是在界面上 → 走数据面（§2）。要在界面上 → 先看 §3 的落点，
   再回来确定数据从哪来（同一个包可以两者都做）。
2. **有标的轴吗？** 有 symbol + 时间轴 → venue；没有 → dataset；别人（应用）定义的槽位 →
   scene binding。

## 2 · 数据面

| 你想让用户/agent 得到 | 面 | 读 | 现实里的先例 |
|---|---|---|---|
| 能画 K 线、能被自选报价 | manifest `history` + `catalog` | [`02-provide-data/bars.md`](./02-provide-data/bars.md) | tencent / fmp / sse / szse |
| 在图表标的选择器里能搜到 | `catalog`（或只给 `symbols` 语法） | [`02-provide-data/venue-manifest.md`](./02-provide-data/venue-manifest.md) | 同上 |
| 历史回填 / 盘后补数据 | manifest `lake`（+ `history` 热读） | [`02-provide-data/bars.md`](./02-provide-data/bars.md) §11 | binance / ccxt |
| 详情页的资讯 / 公告 / 简况 | manifest `detail` | [`02-provide-data/detail-quote-stream.md`](./02-provide-data/detail-quote-stream.md) §1 | cninfo / coindesk / coingecko |
| 详情页的盘口 | manifest `stream` 的 `orderbook` 通道 | [`02-provide-data/detail-quote-stream.md`](./02-provide-data/detail-quote-stream.md) §4 | binance / eastmoney |
| 自选表的现价（一批） | manifest `quote` | [`02-provide-data/detail-quote-stream.md`](./02-provide-data/detail-quote-stream.md) §2 | binance / tencent / eastmoney |
| 自选「添加标的」的候选 | manifest `snapshot` | [`02-provide-data/detail-quote-stream.md`](./02-provide-data/detail-quote-stream.md) §3 | binance / polymarket |
| 实时推送 | manifest `stream` | [`02-provide-data/detail-quote-stream.md`](./02-provide-data/detail-quote-stream.md) §4 | binance / ccxt |
| 账户、下单、持仓、模拟盘 | manifest `execution` + `adapter` | [`02-provide-data/execution.md`](./02-provide-data/execution.md) | binance / longbridge |
| 榜单、资金流、任意 JSON | **dataset** | [`02-provide-data/datasets.md`](./02-provide-data/datasets.md) | ths / sina / eastmoney |
| 给行情页的固定卡片供数 | **dataset + scene binding** | [`02-provide-data/scenes.md`](./02-provide-data/scenes.md) | sina / tencent / eastmoney |
| 用户要填 API Key 或开关 | **providerConfig** | [`05-config-credentials.md`](./05-config-credentials.md) | binance / fmp |
| 你的源要取密钥 | `credentialStore` / `credentials` | [`05-config-credentials.md`](./05-config-credentials.md) §3 | fmp / longbridge |
| 给 agent / CLI 一个可执行动作 | **`investActions`** | [`06-actions.md`](./06-actions.md) | 核心自己的 `detail.*` / `chart.*` |
| 一种脚本语言的指标引擎 | `investIndicatorEngines` | [`07-engines.md`](./07-engines.md) | pine |
| 一种回测执行方式 / 下单前硬规则 | `investBacktestEngines` / `investRiskRules` | [`07-engines.md`](./07-engines.md) | 核心内置 |

## 3 · 界面面

| 你想加什么 | 面 | 读 | 先例 |
|---|---|---|---|
| 首页一个 tab | `dsh-invest-home.tabs` 席位 | [`03-provide-ui/home.md`](./03-provide-ui/home.md) §2 | viben |
| 首页一张发现页卡片 | `investHomeCards` + `.cards` 席位（两半） | [`03-provide-ui/home.md`](./03-provide-ui/home.md) §3 | 东财 / 腾讯 |
| 首页热榜卡片 | 同上 + `board: 'hotboard'` | [`03-provide-ui/home.md`](./03-provide-ui/home.md) §4 | 首页自己 |
| 标的详情页的一块 | `instrumentDetail.slots`（8 个插槽） | [`03-provide-ui/instrument-detail.md`](./03-provide-ui/instrument-detail.md) | market / 东财 |
| 投资面板里的一整页（带返回） | `invest.pages` 页面栈 | [`03-provide-ui/pages.md`](./03-provide-ui/pages.md) §2 | 首页 `home-card` / market |
| 一级页面（换整个工作区） | `invest.nav.register` | [`03-provide-ui/pages.md`](./03-provide-ui/pages.md) §1 | home / market / asset |
| 工作台窗口 / 磁贴 / 数据视图 | `registerWindowType` / `registerWidget` / `registerDataView` | [`03-provide-ui/other-surfaces.md`](./03-provide-ui/other-surfaces.md) §1 | asset / watchlist |
| 自选一列 / 行操作 / 富面板 | `invest.watchlist.register*` | [`03-provide-ui/other-surfaces.md`](./03-provide-ui/other-surfaces.md) §2 | watchlist |
| 图表面板 / 按钮 / 指标 / 图例 | `invest.chart.*`（14 接缝） | [`03-provide-ui/other-surfaces.md`](./03-provide-ui/other-surfaces.md) §3 | pine / ccxt |
| 执行会话一个页签 | `registerExecutorSessionTab` | [`03-provide-ui/other-surfaces.md`](./03-provide-ui/other-surfaces.md) §4 | executor-context |
| 宿主插件页里的一行/一段 | `plugins.*` 席位 + `PROVIDER_CATALOG` | [`03-provide-ui/other-surfaces.md`](./03-provide-ui/other-surfaces.md) §5 | 核心自己 |

**一个包可以同时是好几类**，这是常态而不是例外：binance = venue（多切面）+ 私有流 +
执行器 + providerConfig；eastmoney = venue + dataset + 首页卡片 + 详情 tab；
viben = 没有 venue（宿主路由 + 首页 tab + 客户端半）。

## 4 · 不该用的面

| 想做的事 | 错误做法 | 为什么错 / 该怎么办 |
|---|---|---|
| 只有资讯 | 造一个假 venue 塞 `markets` | 用 `markets: []` + 只有 `detail` 的 manifest（校验专门放行这一种） |
| 详情页要盘口 | 给 detail 加一个 section | detail 只有 `news` / `announcements` / `profile`；盘口走 `stream` 的 `orderbook` |
| 自选要一批报价 | 给每只标的开一份 dataset | 注册 `quote` 切面（一次一批），未覆盖的放 `missing` |
| 只有一张榜单 | 造一个假 venue 塞 `catalog` | 用 dataset —— 榜单没有 symbol/timeframe 轴 |
| 想让行情页的卡片用你的数据 | 只注册 dataset | 卡片读的是 scene；还要 `provideSceneBinding` |
| 想让首页卡片出现 | 只注册 dataset | 还要 `investHomeCards.register` + 客户端组件（两半） |
| 想给行情页/资产页加一块 | 找它们的注册面 | 没有。给已有卡片供数，或新开一级页面 |
| 想动态改周期/市场 | 改 manifest 对象再指望生效 | manifest 是快照；用 `handle.replace(m)`，且只在 caps 真变了时 |
| 在 caps 里读设置 | 闭包 settings 进 `caps` | caps 是注册期数据；运行时可变的值放进 facet 内部读 |
| 想拿别人的密钥 | `providerConfigs()` 里读 | 那是别人的实时后端；读自己的 `credentialStore` |
| 想让图标可点击 | `chart.icon` | `icon` 只注册命名 SVG；点击是 `chart.action` |
| 需要某个核心类型但没导出 | `import { … } from 'dsh-invest'`（值导入） | 结构重述（`VenueDriver` / `BacktestEngine` 就是这种） |
| 要存用户数据 | 宿主 domain / 自己发明的缓存层 | 工作区 `.dsh/invest/` 或全局 `ctx.invest.homeDir`；行情缓存归宿主 |
| 想给浏览器一条自己的 WS | 在插件里起 WebSocket 服务 | 浏览器只有一条 `/dsh-invest/mux`；你只写 `connect(init)` 连上游 |
| 想让 agent 干活 | 自己写一个工具 | 注册 `investActions`；agent 只看得到 `invest_action` |
| 自己请求 `/dsh-invest/data/...` | 在客户端 `fetch` 核心内部路由 | 没有稳定契约；用 `MarketApi` 或自己的 host 路由 |

## 5 · 命名先定死（后面所有面都依赖它）

| 东西 | 规则 | 出处 |
|---|---|---|
| 包名 | `dsh-invest-provider-<slug>` | 全部 provider |
| venue id | `/^[a-z][a-z0-9_.-]{0,31}$/`；**图表可见时只用 `[a-z0-9_.]`** —— Vela 的 provider 段只认 `[A-Za-z0-9_.]+` | `packages/dsh-invest/src/shared/invest/identity.ts:30` |
| 聚合器 | 用点命名空间（`ccxt.coinbase`）—— 冒号已被 `VENUE:TICKER` 用掉 | 同上 |
| dataset id / scene 候选 | `<plugin>:<local>`，两段都小写 | `packages/dsh-invest/src/shared/invest/dataset.ts:34-43` |
| 贡献 id（图表/列/页面/详情 tab） | `<plugin>:<local>` | 各注册表校验 |
| 首页 tab id | **没有命名空间校验**；建议 `<plugin>:<local>` 防撞名 | [`03-provide-ui/home.md`](./03-provide-ui/home.md) §2 |
| 页面 kind | 核心用裸名（`instrument` / `executor-session`）；插件用 `<plugin>:<local>` | [`03-provide-ui/pages.md`](./03-provide-ui/pages.md) §2 |
| catalog `ticker` | **用户会敲的那个字符串**：股票裸 6 位（`600519`），美股裸代码（`AAPL`） | [`02-provide-data/venue-manifest.md`](./02-provide-data/venue-manifest.md) §10 |
| patch 行 | `id` === `name` === 包名 | `apps/dsh-invest-workbench/scripts/verify.mjs` |

## 6 · 新增 provider 的准入

**只接官方公开接口**：上游必须是发布方自己的、公开可访问的接口（有文档的 API，或官网
数据栏目直链、无鉴权、按期发布的静态文件）。不做网页抓取，也不用从网页/App 里反推出来的
无文档接口。判据只作用于新增包；既有包原地保留。逐源判定口径见
`docs/superpowers/specs/2026-11-28-cn-macro-futures-misc-source-survey.md` §12。
