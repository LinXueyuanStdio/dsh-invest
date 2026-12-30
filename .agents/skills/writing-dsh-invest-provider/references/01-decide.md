# 01 · 选面

先决定「用哪个面」，再动手。**大多数返工源于选错面。**
契约总表在 `<skill_dir>/references/00-map.md`；两个大场景有各自的入口：
`<skill_dir>/references/02-provide-data/README.md` 与
`<skill_dir>/references/03-provide-ui/README.md`。

## 1 · 先问两句

1. **用户最终在哪看见它？** 不是在界面上 → 走数据面（§2）。要在界面上 → 先看 §3 的落点，
   再回来确定数据从哪来（同一个包可以两者都做）。
2. **有标的轴吗？** 有 symbol + 时间轴 → venue；没有 → dataset；别人（应用）定义的槽位 →
   scene binding。

## 2 · 数据面

| 你想让用户/agent 得到 | 面 | 读 | 现实里的先例 |
|---|---|---|---|
| 能画 K 线、能被自选报价 | manifest `history` + `catalog` | `<skill_dir>/references/02-provide-data/bars.md` | tencent / fmp / sse / szse |
| 在图表标的选择器里能搜到 | `catalog`（或只给 `symbols` 语法） | `<skill_dir>/references/02-provide-data/venue-manifest.md` | 同上 |
| 历史回填 / 盘后补数据 | manifest `lake`（+ `history` 热读） | `<skill_dir>/references/02-provide-data/bars.md` §11 | binance / ccxt |
| 详情页的资讯 / 公告 / 简况 | manifest `detail` | `<skill_dir>/references/02-provide-data/detail-quote-stream.md` §1 | cninfo / coindesk / coingecko |
| 详情页的盘口 | manifest `stream` 的 `orderbook` 通道 | `<skill_dir>/references/02-provide-data/detail-quote-stream.md` §4 | binance / eastmoney |
| 自选表的现价（一批） | manifest `quote` | `<skill_dir>/references/02-provide-data/detail-quote-stream.md` §2 | binance / tencent / eastmoney |
| 自选「添加标的」的候选 | manifest `snapshot` | `<skill_dir>/references/02-provide-data/detail-quote-stream.md` §3 | binance / polymarket |
| 实时推送 | manifest `stream` | `<skill_dir>/references/02-provide-data/detail-quote-stream.md` §4 | binance / ccxt |
| 账户、下单、持仓、模拟盘 | manifest `execution` + `adapter` | `<skill_dir>/references/02-provide-data/execution.md` | binance / longbridge |
| 榜单、资金流、任意 JSON | **dataset，业务页面经 scene 消费** | [全链路规范](02-provide-data/dataset-chain.md) | ths / sina / eastmoney |
| 给行情页的固定卡片供数 | **dataset + scene binding** | `<skill_dir>/references/02-provide-data/scenes.md` | sina / tencent / eastmoney |
| 用户要填 API Key 或开关 | **providerConfig** | `<skill_dir>/references/05-config-credentials.md` | binance / fmp |
| 你的源要取密钥 | `credentialStore` / `credentials` | `<skill_dir>/references/05-config-credentials.md` §3 | fmp / longbridge |
| 给 agent / CLI 一个可执行动作 | **`investActions`** | `<skill_dir>/references/06-actions.md` | 核心自己的 `detail.*` / `chart.*` |
| 一种脚本语言的指标引擎 | `investIndicatorEngines` | `<skill_dir>/references/07-engines.md` | pine |
| 一种回测执行方式 / 下单前硬规则 | `investBacktestEngines` / `investRiskRules` | `<skill_dir>/references/07-engines.md` | 核心内置 |

## 3 · 界面面

| 你想加什么 | 面 | 读 | 先例 |
|---|---|---|---|
| 首页一个 tab | `dsh-invest-home.tabs` 席位 | `<skill_dir>/references/03-provide-ui/home.md` §2 | viben |
| 首页一张发现页卡片 | `investHomeCards` + `.cards` 席位（两半） | `<skill_dir>/references/03-provide-ui/home.md` §3 | 东财 / 腾讯 |
| 首页热榜卡片 | 同上 + `board: 'hotboard'` | `<skill_dir>/references/03-provide-ui/home.md` §4 | 首页自己 |
| 标的详情页的一块 | `instrumentDetail.slots`（8 个插槽） | `<skill_dir>/references/03-provide-ui/instrument-detail.md` | market / 东财 |
| 投资面板里的一整页（带返回） | `invest.pages` 页面栈 | `<skill_dir>/references/03-provide-ui/pages.md` §2 | 首页 `home-card` / market |
| 一级页面（换整个工作区） | `invest.nav.register` | `<skill_dir>/references/03-provide-ui/pages.md` §1 | home / market / asset |
| 工作台窗口 / 磁贴 / 数据视图 | `registerWindowType` / `registerWidget` / `registerDataView` | `<skill_dir>/references/03-provide-ui/other-surfaces.md` §1 | asset / watchlist |
| 自选一列 / 行操作 / 富面板 | `invest.watchlist.register*` | `<skill_dir>/references/03-provide-ui/other-surfaces.md` §2 | watchlist |
| 图表面板 / 按钮 / 指标 / 图例 | `invest.chart.*`（16 接缝） | `<skill_dir>/references/03-provide-ui/other-surfaces.md` §3 | pine / ccxt |
| 宿主插件页里的一行/一段 | 由核心的插件目录维护 | `<skill_dir>/references/03-provide-ui/other-surfaces.md` §5 | 核心自己 |

**核心私有面不在外部插件的能力范围**：执行会话页签的注册包没有发布到 npm，外部包装不上；
需要时只能向上游提交贡献，或用一级页面/工作台窗口展示自己的视图。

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
| 想让首页卡片出现 | 只注册 dataset | 动态卡片还要场景绑定、`investHomeCards.register` + 客户端组件（两半） |
| 想给行情页/资产页加一块 | 找它们的注册面 | 没有。给已有卡片供数，或新开一级页面 |
| 想动态改周期/市场 | 改 manifest 对象再指望生效 | manifest 是快照；用 `handle.replace(m)`，且只在 caps 真变了时 |
| 在 caps 里读设置 | 闭包 settings 进 `caps` | caps 是注册期数据；运行时可变的值放进 facet 内部读 |
| 想拿别人的密钥 | `providerConfigs()` 里读 | 那是别人的实时后端；读自己的 `credentialStore` |
| 想让图标可点击 | `chart.icon` | `icon` 只注册命名 SVG；点击是 `chart.action` |
| 需要某个核心类型但没导出 | 从 `dsh-invest` 值导入 | `import type` 能拿到就结构重述或本地转换（`VenueDriver` / `BacktestEngine` 就是这种） |
| 要存用户数据 | 宿主 domain / 自己发明的缓存层 | 工作区 `.dsh/invest/` 或全局 `ctx.invest.homeDir`；行情缓存归宿主 |
| 想给浏览器一条自己的 WS | 在插件里起 WebSocket 服务 | 浏览器只有一条 `/dsh-invest/mux`；你只写 `connect(init)` 连上游 |
| 想让 agent 干活 | 自己写一个工具 | 注册 `investActions`；agent 只看得到 `invest_action` |
| 自己请求 `/dsh-invest/data/...` | 在客户端 `fetch` 核心内部路由 | 没有稳定契约；用 `MarketApi` 或自己的 host 路由 |

## 5 · 命名先定死（后面所有面都依赖它）

| 东西 | 规则 | 校验 / 说明 |
|---|---|---|
| 包名 | `dsh-invest-provider-<slug>` | 全部 provider |
| venue id | `/^[a-z][a-z0-9_.-]{0,31}$/`；**图表可见时只用 `[a-z0-9_.]`** —— Vela 的 provider 段只认 `[A-Za-z0-9_.]+` | 注册期校验 |
| 聚合器 | 用点命名空间（`ccxt.coinbase`）—— 冒号已被 `VENUE:TICKER` 用掉 | 同上 |
| dataset id / scene 候选 | `<plugin>:<local>`，两段都小写 | 注册期校验 |
| 贡献 id（图表/列/页面/详情 tab） | `<plugin>:<local>` | 各注册表校验 |
| 首页 tab id | **没有命名空间校验**；建议 `<plugin>:<local>` 防撞名 | `<skill_dir>/references/03-provide-ui/home.md` §2 |
| 页面 kind | 核心用裸名（`instrument` / `executor-session`）；插件用 `<plugin>:<local>` | `<skill_dir>/references/03-provide-ui/pages.md` §2 |
| catalog `ticker` | **用户会敲的那个字符串**：股票裸 6 位（`600519`），美股裸代码（`AAPL`） | `<skill_dir>/references/02-provide-data/venue-manifest.md` §10 |
| patch 行 | `id` === `name` === 包名 | 插件的 `cordis.patch.yml` |

## 6 · 新增 provider 的准入

先确认数据所有者和发布渠道，再选实现。按仓库 `AGENTS.md` 的准入规则判断。

- 数据所有者的公开 API、官网数据文件、官网查询接口（含表单 POST 后端）和官方发布页里的结构化数据都可接入。例如交易所的每日统计文件、央行公告中的数据表。
- 不抓取第三方转载内容，不接需要逆向签名的 App 接口。官方付费或受限源先确认合同、授权和凭据。
- 这条规则只约束新增包。维护已有转口源时保留真实来源标注，不把转口商写成原始发布者。
