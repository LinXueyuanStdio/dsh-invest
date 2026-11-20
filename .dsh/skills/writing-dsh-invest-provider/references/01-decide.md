# 01 · 选面

先决定「用哪个面」，再动手。**大多数返工不是写错，是选错。**
每个面的契约位置在 [`00-map.md`](./00-map.md)。

## 1 · 一张决策表

| 你想让用户/agent 得到 | 面 | 读 | 现实里的先例 |
|---|---|---|---|
| 能画 K 线、能被自选报价 | manifest `history` + `catalog` | [`03`](./03-venue.md) [`04`](./04-bars.md) | tencent / fmp / sse / szse / polymarket |
| 在图表标的选择器里能搜到标的 | `catalog`（或只给 `symbols` 语法） | [`03`](./03-venue.md) | 同上 |
| 历史回填 / 盘后补数据 | manifest `lake`（+ `history` 热读） | [`04`](./04-bars.md) | binance / ccxt / fmp / tencent |
| 详情页的资讯 / 公告 / 简况 / 盘口 | manifest `detail` | [`05`](./05-detail-snapshot-stream.md) | cninfo（公告）/ coindesk、theblock（资讯）/ coingecko（简况）/ eastmoney（盘口） |
| 自选表的 24h 涨跌幅与成交额 | manifest `snapshot` | [`05`](./05-detail-snapshot-stream.md) | binance / polymarket |
| 实时推送（不轮询） | manifest `stream` | [`05`](./05-detail-snapshot-stream.md) | binance / ccxt(Hyperliquid) |
| 账户、下单、持仓、模拟盘 | manifest `execution` + `adapter` | [`06`](./06-execution.md) | binance / ccxt / longbridge |
| 榜单、资金流、任意 JSON 横截面 | **dataset** | [`07`](./07-dataset.md) | ths（热榜/北向/涨停）/ sina（全球快照）/ eastmoney |
| 用户要填 API Key 或开关 | **providerConfig** | [`08`](./08-config-credentials.md) | binance / ccxt / longbridge |
| 你的源要按工作区取密钥 | `requiresApiKey` + `q.credentials`，或 `credentialStore` | [`08`](./08-config-credentials.md) | fmp / binance |
| 给 agent / CLI 一个可执行动作 | **`investActions`** | [`09`](./09-actions.md) | 核心自己（`detail.*`、`chart.*`、`trade.*`） |
| 界面里一个窗口 / 磁贴 / 表格 | 浏览器半 `registerWindowType`/`registerWidget`/`registerDataView` | [`10`](./10-client.md) | watchlist / asset / home |
| 图表里加面板/按钮/指标/图例 | 浏览器半 `chart.*`（14 个接缝） | [`10`](./10-client.md) | ccxt（周期表）/ longbridge（周期表） |
| 自选页加一列 / 一个行操作 / 一个 tab | 浏览器半 `watchlist.*` | [`10`](./10-client.md) | watchlist |
| 投资 tab 里的一个一级页面 | 浏览器半 `nav.register` | [`10`](./10-client.md) | home / asset |
| 详情页里的一个区块 | 浏览器半 `instrumentDetail.slots` | [`10`](./10-client.md) | watchlist（桥接）/ viben |
| 一种新脚本语言的指标引擎 | host+client `investIndicatorEngines` | [`11`](./11-engines.md) | pine |
| 一种回测执行方式 | host `investBacktestEngines` | [`11`](./11-engines.md) | 核心内置 |
| 下单前的硬规则（仓位/频率/黑名单） | host `investRiskRules` | [`11`](./11-engines.md) | 核心内置 |

**一个包可以同时是好几类**，这不是例外而是常态：binance = venue（7 切面）+ 执行器 +
providerConfig + credentialStore；eastmoney = venue + dataset + 首页卡片；viben = 一个 venue
都没有（宿主路由 + 首页 tab + 客户端半）。

## 2 · 不该用的面（都是真实踩过的）

| 想做的事 | 错误做法 | 为什么错 / 该怎么办 |
|---|---|---|
| 只有资讯 | 造一个假 venue 塞 `markets` | 用 `markets: []` + 只有 `detail` 的 manifest；校验专门放行这一种组合 |
| 只有一张榜单 | 造一个假 venue 塞 `catalog` | 用 dataset。榜单没有 symbol/timeframe 轴，硬塞会让选择器里出现点不动的标的 |
| 想让自选多一列数据 | 再注册一个自选数据服务 | 核心已有 `dsh-invest:feed`（走同一份 settings/缓存），或 `investWatchlists.registerQuoteSource` |
| 想动态改周期/市场 | 改 manifest 对象再指望生效 | manifest 是**快照**；用 `handle.replace(m)`，且只在 caps 真变了时 |
| 想在 caps 里读设置 | 在 `caps` 里闭包 settings | caps 是注册期数据；运行时可变的值放进 facet 内部读 |
| 想拿别人的密钥 | `ctx.invest.providerConfigs()` 里读 | 那是**别人的实时后端**，且不经脱敏。读自己的 `credentialStore` |
| 想让图标可点击 | `chart.icon` | `icon` 只注册命名 SVG；点击是 `chart.action` |
| 需要某个核心类型但没导出 | `import { … } from 'dsh-invest'`（值导入） | 结构重述（`VenueDriver`/`BacktestEngine` 就是这种）；不要为了类型把核心打进产物 |
| 要存用户数据 | 宿主 domain / 自己发明的缓存层 | 工作区 `.dsh-invest/` 或全局 `ctx.invest.homeDir`；行情缓存归宿主 |
| 想让 agent 干活 | 自己写一个工具 | 注册 `investActions`；agent 只看得见唯一的 `invest_action`（`packages/dsh-invest/src/host/actions/tool.ts:104`） |

## 3 · 先回答五个问题

写第一行之前：

1. **有 venue 吗？** 有 symbol 与 K 线 → venue。没有（榜单/资讯/页面）→ dataset 或纯客户端。
2. **上游的目录能枚举吗？** 能 → `catalog`；不能但有可靠语法 → `symbols.matches`；都没有 →
   只能手写 `VENUE:TICKER`（这是设计，不是 bug）。
3. **一页多少根？** 上游的真实上限（`pageSize`），不是路由的 5000。
4. **有凭据吗？** 有 → `requiresApiKey` + 配置面（[`08`](./08-config-credentials.md)）。
5. **要浏览器半吗？** 只有「要在界面里加东西」才要；纯数据源不需要，图表靠 `/sources` 自动发现。

## 4 · 命名先定死（后面所有面都依赖它）

| 东西 | 规则 | 出处 |
|---|---|---|
| 包名 | `dsh-invest-provider-<slug>` | 全部 provider |
| venue id | 核心 `/^[a-z][a-z0-9_.-]{0,31}$/`；**图表可见时只用 `[a-z0-9_.]`** —— Vela 的 provider 段是 `[A-Za-z0-9_.]+`，只有 `-` 会解析错 | `packages/dsh-invest/src/shared/invest/identity.ts:30` |
| 聚合器 | 用**点**命名空间，不要冒号（`ccxt.coinbase`）—— 冒号已被 `VENUE:TICKER` 用掉 | `shared/invest/identity.ts:24-30` |
| dataset id | `<plugin>:<local>`，两段都小写 | `packages/dsh-invest/src/shared/invest/dataset.ts:34` |
| 贡献 id（图表/列/页面/动作） | `<plugin>:<local>` | 各注册表校验 |
| catalog `ticker` | **用户会敲的那个字符串**：股票裸 6 位（`600519`），美股裸代码（`AAPL`）；上游身份（`600519.SH`）只在发请求时用 | [`03`](./03-venue.md) §10 |
| patch 行 | `id` === `name` === 包名（两者不同会让「同 id 后写赢」的去重失效） | `apps/dsh-invest-workbench/scripts/verify.mjs:139` |

manifest 的完整字段与校验在 [`03-venue.md`](./03-venue.md)。
