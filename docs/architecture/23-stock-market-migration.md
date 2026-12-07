# 23 · 把 dsh-stock-market 迁进 dsh-invest

> **结论先说**：参考插件 [dsh-stock-market](../../references/dsh-stock-market) 的 4 个上游、
> 57 个接口、9 个 agent 工具，迁进本仓库后不是「再建 4 个 provider」。
> 按本仓库的面来拆：**行情进 venue，横截面进 `dataset`，agent 工具进 action，
> 右侧栏进一个纯客户端插件**。真正需要新建的数据 provider 只有
> `dsh-invest-provider-sina` 一个；东财、腾讯是扩展。
>
> **2026-11-27 状态**：数据面与行情页都已落地（sina / 东财 / 腾讯 / 巨潮 / 同花顺），
> **9 个 agent 工具与那个「读别人的 dataset」的核心接缝仍未做** —— 这是本计划剩下的主体
> （§4.2 / §5）。下面按「已落 / 未落」逐条标。
>
> 前置阅读：[17 数据源插件](./17-data-source-plugins.md)、
> [22 A 股数据覆盖路线图](./22-data-coverage-roadmap.md)、
> [provider 协议](../../.dsh/skills/writing-dsh-invest-provider/references/04-package.md)。
>
> 核实时点：2026-11-18 初稿；2026-11-27 按当前代码对账（26 个 provider、69 个 dataset）。

---

## 1 · 参考插件有什么

| 块 | 内容 | 证据 |
|---|---|---|
| 右侧「行情」侧栏 | 4 个 A 股指数、7 个全球资产、两市成交额同比、涨跌家数、分时、4 张个股排行、行业/概念热点、要闻/快讯；5–60s 轮询 | `references/dsh-stock-market/src/rpc-contract.ts`、`src/client/StockMarketView.tsx` |
| 数据服务 | 4 个源、57 个接口（东财 36 / 腾讯 6 / 新浪 13 / 同花顺 2），固定 Host、参数白名单、限流、重试、取消、8 MiB 上限 | `src/stock-api/catalog.ts`、`src/stock-api/public-service.ts`、`src/stock-api/request-control.ts` |
| 9 个 agent 工具 | `stock_quote` / `stock_chart` / `stock_ranking` / `stock_money_flow` / `stock_fundamentals` / `stock_events` / `stock_research` / `stock_news` / `stock_capabilities`，`source=auto` 跨源降级 + `degraded` 标记 | `src/stock-tools.ts`、`src/stock-agent-service.ts` |
| 设置与开关 | 数据源/接口目录、主开关、会话级股票工具开关 | `src/client/StockMarketConfigCard.tsx`、`src/stock-tool-access.ts` |

**57 个接口不要 1:1 搬成 57 个 dataset。** 参考插件自己就把它们收成 9 个业务工具；
迁移后应按「一张卡 / 一个动作」分组，大约 12–15 个 dataset + 9 个 action。

---

## 2 · 落到本仓库的哪个面

| 参考功能 | 本仓库的面 | 落点 | 现状 |
|---|---|---|---|
| A 股 K 线 / 目录 | `history` / `catalog` / `lake` | 腾讯 `tencent`；东财 `eastmoney.sh.stock` / `.sz.stock` / `.bj.stock`；TuShare 三份 venue | ✅ 已接（东财 A 股 venue 也已落地，见 §3.2） |
| 实时行情快照（4 指数、7 全球、个股批量） | `dataset` | `tencent:index-quotes` / `tencent:quotes`、`sina:global` / `world-indices`、`eastmoney:index-quotes` | ✅ 已接；`eastmoney:quotes` 未接（批量报价由 `tencent:quotes` 与 quote 切面承担） |
| 两市成交额、涨跌家数、排行、热点、分时 | `dataset` | `tencent:turnover`、`eastmoney:breadth` / `movers` / `hotspots` / `trends` | ✅ 均已接（见 §10） |
| 财经资讯（要闻/快讯） | `dataset` | `eastmoney:headlines` / `eastmoney:flash` | ✅ 已接（首页「今天炒什么」卡） |
| 个股新闻 / F10 | `detail` 的 `news` / `profile` | 东财 detail（manifest 挂在 `eastmoney.sh.stock`；`accepts` 认 8 家 CN venue：`tencent` / 东财五个 / `sse` / `szse`） | ✅ 已接 |
| 盘口 | `stream` 的 `orderbook` / `trades`（header 报价走 `ticker`） | 腾讯/东财轮询、Binance/CCXT/长桥/Polymarket 推送 | ✅ 已接（盘口 tab 只订阅，不占 detail section） |
| 公告 | `detail.announcements` | 巨潮 `dsh-invest-provider-cninfo` | ✅ 已接 |
| 研报 / 财务 / 股东 / 估值 / 资金流 | `dataset`（`detail` 只有 3 个 section） | 东财 `stock-research` / `stock-ownership` / `stock-fund-flow` / `etf-holdings`；TuShare 8 个；理杏仁 15 个 | ✅ 已接（按 dataset，不往 `profile` 硬塞） |
| 事件（业绩预告/调研/增减持/回购/新股） | `dataset` | 尚未有 | ⏳ 未接（已有：并购重组 `eastmoney:ma`、质押/股本/分红） |
| 9 个 agent 工具 | `ctx.investActions` | `stock.*` 动作 | ⏳ **未接**（仓库里没有 `stock.*` 动作） |
| 右侧栏 | 客户端插件 | `ctx.invest.nav` 一级页面（`market`） | ✅ 已落为 nav 页，不是第二个右侧栏 tab（§4.1） |
| 会话级工具开关 | — | **不迁**（本仓库没有按会话过滤动作的面） | — |

`detail` 的 section 闭集是 `news | announcements | profile`
（[`shared/detail.ts:21`](../../packages/dsh-invest/src/shared/detail.ts#L21)）；`profile`
是**合并**（段落拼接），`news` / `announcements` 同一 section 多 provider 是回退链。
盘口不在 detail 里，走 `stream`。所以研报/财务/事件不要往 `profile` 里硬塞；
要么进 `dataset`，要么先扩 section（后者要改契约、宿主、面板与测试）。

---

## 3 · 包清单

### 3.1 新建：`dsh-invest-provider-sina`

**现状**：已落地，且比原计划多一个 venue —— 9 个 `dataset` + 1 份
history-only venue `sina.futures`（期货/贵金属日/周/月，给详情页画 K 线）+ 行情页
`market:global` 的场景自荐。快照类仍然只注册 `dataset`（没有标的与周期轴）。

| dataset | 内容 | 为什么 | 状态 |
|---|---|---|---|
| `sina:global` | 7 个全球资产：上证、恒生、纳指、韩综、日经、布伦特、纽约金 | 腾讯的 `qt.gtimg.cn` 实测只有恒生/纳指/道指/布伦特/纽约金，**KOSPI/日经取不到**；新浪的 `b_KOSPI` / `b_NKY` 有。**整张卡只用一个源**，避免同一张卡里两个数字口径不一致 | ✅ 已落 |
| `sina:hk` / `sina:us` / `sina:world-indices` / `sina:futures` / `sina:metals` | 港股 / 美股 / 全球指数九格 / 期货 / 贵金属快照 | 行情页各分区各订阅一份；与 `sina:global` 不是同一份 | ✅ 已落 |
| `sina:convertibles` | 可转债列表（成交额/涨幅/跌幅排序） | 没有 `convertible` 家族，先用 dataset 兜住（[22 §4 D 档](./22-data-coverage-roadmap.md)） | ✅ 已落 |
| `sina:index-constituents` | 指数成分（GBK HTML 回退源） | 东财/中证之外的第二源 | ✅ 已落 |
| `sina:option-chain` | ETF 期权近月 T 型报价 | 原计划是 `provider-sina-option`；实际落在 dataset，不建 option 身份 | ✅ 已落 |
| `sina:news-roll` | 财经滚动新闻 | `feed.mix.sina.com.cn` 是 UTF-8 JSON；作为东财资讯的兜底/第二源 | ⏳ 待接 |
| `sina:quotes` | A 股批量报价兜底 | 批量报价已由 `tencent:quotes` 与 quote 切面承担 | ⏳ 不做 |

**GBK 边界（已解）**：`hq.sinajs.cn` 与 `newSinaHy.php` 是 GBK，但出站面现在能拿原始
字节（`fetchJson(..., { binary: true })`），provider 自己 `new TextDecoder('gbk')`
（`sina/src/host/datasets.ts:380`、`:580`）。所以 `sina:global` 只回
`id + 数值 + marketTime` 是**产品选择**（标签由界面写，参考插件的
`STOCK_MARKET_GLOBAL_ASSETS` 也是这么做的），不再是端口限制。

### 3.2 扩展：`dsh-invest-provider-eastmoney`

**现状**：已扩成 10 份 venue —— 5 份「交易所 × 品种」（`eastmoney.sh.etf` / `.sh.stock` /
`.sz.etf` / `.sz.stock` / `.bj.stock`）+ `.index` / `.board` / `.world` / `.hk.stock` /
`.us.stock`。代码段按 venue 判（[`symbol.ts`](../../integrations/dsh-invest-provider-eastmoney/src/host/symbol.ts)
的 `segmentsOf`：ETF `5`/`15`/`16`/`18`、沪股 `6`/`11`、北交所 `4`/`8`/`920`、
深股 `0`/`2`/`3`/`12`/`13`），**不再跨市场猜**。

| 加什么 | 面 | 说明 | 状态 |
|---|---|---|---|
| A 股 venue | `catalog` + `history` | 实际 id 是 `eastmoney.sh.stock` / `.sz.stock` / `.bj.stock`；周期 `1m`~`60m` + `1d`/`1w`/`1M`，`adjust: ['qfq']`（`none` 仍未声明） | ✅ |
| `eastmoney:breadth` | `dataset` | 指数 `f104/f105/f106` 一次请求拿到涨/平/跌家数 | ✅ |
| `eastmoney:a-share-movers` | `dataset` | 涨幅/跌幅/净流入/净流出四张榜，缺一张回 `unavailable` | ✅ |
| `eastmoney:hotspots` | `dataset` | 行业/概念两组 | ✅ |
| `eastmoney:headlines` / `flash` | `dataset` | 要闻 / 7×24 快讯；60s 级轮询 | ✅ |
| `eastmoney:capital-flow` | `dataset` | host dataset + 首页「主力资金」卡 | ✅ |
| `eastmoney:calendar` | `dataset` | 首页「财经日历」；上游是华尔街见闻的公开宏观日历（公布值/预期/前值），不是东财主机 | ✅ |
| `eastmoney:ma` | `dataset` | 首页「并购重组」；上游 `RPTA_WEB_BGCZMX`（披露日期降序；交易标的/买方/进展/金额，金额只认人民币交易） | ✅ |
| `eastmoney:data-center` | 静态卡（无 `dataset`） | 首页卡；body 画公告/研报/数据/资讯四个入口，整卡与入口都用 `target.kind === 'page'` 切到行情页（nav id `market`） | ✅ |
| `eastmoney:stock-research` / `stock-ownership` / `stock-fund-flow` / `etf-holdings` / `etf-quotes` | `dataset` | 研报；龙虎榜/两融/股东户数/分红/大宗（分段返回，单段失败不影响其它段）；个股日频资金流；ETF 持仓与榜单 | ✅ |
| `eastmoney:index-constituents` / `board-members` / `stock-sectors` / `index-quotes` / `trends` / `hk-movers` / `us-movers` | `dataset` | 成分、板块成员、个股所属板块、指数快照、4 指数分时、港美榜单 | ✅ |
| `eastmoney:quotes` | `dataset` | 批量报价（`stock_quote` 的数据源） | ⏳ 未接（批量报价由 `tencent:quotes` 与 quote 切面承担） |

**限流**：`EgressPort` 只有全局退避/并发闸，没有「同一上游 1 请求/秒」。
参考插件的 `StartIntervalGate` 形状已经落在包内（串行/最小间隔），
避免侧栏 6–8 个 dataset 同时 5s 轮询顶穿东财。

### 3.3 扩展：`dsh-invest-provider-tencent-finance`

| 加什么 | 说明 | 状态 |
|---|---|---|
| `tencent:turnover` | 两市成交额逐日趋势（`newfqkline` 日线、沪 `sh000001` + 深 `sz399001` 按日相加）+ 首页「成交趋势」卡 | ✅ |
| `tencent:index-quotes` | 上证/深成/创业板/科创综指；5s（收盘 60s） | ✅ |
| `tencent:quotes` | 个股批量报价（最多 100 只一页） | ✅ |
| `tencent:trends` | 4 个指数的分时 | ⏳ **未接**（分时由 `eastmoney:trends` 承担） |

`catalog` / `history` / `lake` 不动；盘口已改走 `stream` 的 `orderbook`。

### 3.4 暂缓：`dsh-invest-provider-tonghuashun`

同花顺的 K 线/分时是 GBK 页面，且腾讯+东财已经覆盖；只做兜底不值得。
同花顺目前只落了 UTF-8 的三个 dataset（`dsh-invest-provider-ths` 的
`hot-list` / `northbound` / `limit-up`），K 线仍未接。

### 3.5 不新建

- **公告**：`cninfo` 已占 `detail.announcements`，不要再拿东财公告挤同一 section。
- **个股新闻 / F10**：东财 `detail` 已有；`stock_fundamentals.profile`
  与 `stock_news.stock_news` 迁移时直接复用 `detail.read`，不要重复造。
- **盘口**：走 `stream` 的 `orderbook` / `trades` 通道；不要再给 `detail` 加 depth section。
- **自选 / 首页**：已有 `dsh-invest-watchlist` / `dsh-invest-home`。

---

## 4 · 不是 provider 的两块

### 4.1 右侧栏：`dsh-invest-market`（纯客户端）

**现状**：已落地为 **`ctx.invest.nav` 一级页面**（id `market`，order 10），
**没有**开第二个右侧栏 tab。理由：右侧栏 `invest` tab 里已经有一套导航组，
子插件再加 tab 会多出一层 tab 条，且切走之后没有常驻入口；自选/资产同形。

参考插件的私有 `/stock-market` RPC **不迁**，改为：

- 数据：`ctx.invest.data.subscribe(id, params, …)` —— WS 推送、5s 地板、
  refcount 合并、页面隐藏暂停都已在
  [`client/data-api.ts`](../../packages/dsh-invest/src/client/data-api.ts)；
  行情页还接了两个**场景**（`market:global`、`market:a-share-indices`）与
  `market:breadth`：场景声明在应用包里、provider 用 `SceneBinding` 自荐换源
  （`packages/dsh-invest-market/src/shared/scenes.ts`）。
- 界面落法（当时两选一）：右侧栏 tab，或 nav 一级页面。**选了后者**；
  右侧栏那条的席位与二次挂载守卫仍记在 `AGENTS.md`，将来要做时照它。
- 刷新节奏照参考：指数 5s（收盘 60s）、全球 10s、成交额 10s、
  涨跌家数/分时/排行 30s、热点/资讯 60s。**不要全部设 5s**；实际上限由各 dataset
  自己声明的 `minIntervalMs` 决定（核心有 5s 地板）。
- 语言/样式：zh/en 字典、`.dsh-invest-market-*` 作用域样式、容器查询（4→2→1 列）、
  触屏 40px 目标，都已落地。
- 设置：数据源列表用现有 preferences dialog；参考的「57 接口目录」没有对应面，
  行情页目前是**模块开关**（`module-prefs.ts`），不是接口目录。

### 4.2 agent 工具：`dsh-invest-stock-tools`（host 动作包）

**现状：未落地。** 仓库里没有任何 `stock.*` 动作；这一节是设计。

```
stock.quote / stock.kline / stock.intraday / stock.ranking
stock.money_flow / stock.fundamentals / stock.events
stock.research / stock.news
```

- `stock_capabilities` **消失**：`list_actions` 就是能力发现。
- `source=auto` 的两条路：
  - **快路**：每个 provider 自己注册 `eastmoney.*` / `tencent.*` / `sina.*` 动作，
    agent 自己选源，没有自动降级；
  - **推荐**：加一个很窄的宿主读接缝，让动作包按 `eastmoney → tencent → sina`
    顺序读 dataset 并标记 `degraded`。
- 结果里的 `unavailable` / `degraded` / `warnings` 必须保留；
  北向缺失要明说，不要静默当 0。

---

## 5 · 核心要补的东西（2026-11-27 对账）

| # | 要补 | 位置 | 为什么 | 状态 |
|---|---|---|---|---|
| 1 | action 结果预算可配 | [`host/actions/tool.ts:350`](../../packages/dsh-invest/src/host/actions/tool.ts#L350) 的 `MAX_RESULT_CHARS = 4000` | 300 根 K 线 / 50 行财务表会被截成 20–30 行；数据类动作永远只能回摘要 | ⏳ 未做 |
| 2 | 宿主侧 dataset 读接缝 | [`host/invest/runtime.ts`](../../packages/dsh-invest/src/host/invest/runtime.ts) 的 `InvestSeam` 只有 `datasets()` 元数据，没有读 | 聚合动作无法跨源读别人的 dataset；现在只有 HTTP `/datasets/:id` 与 WS Hub 能读。建议加 `readDataset(id, params, {workspace, signal})`，走同一个 reader | ⏳ 未做（**做 9 个工具前必须补**） |
| 3a | GBK 解码 | `host/feed/index.ts` | 已由 `binary: true` + provider 自己 `TextDecoder('gbk')` 解决（`sina` 是活样本） | ✅ 已解 |
| 3b | 出站响应字节上限 | 同上 | `fetchJson` 会把整段响应读进内存；dataset 侧另有载荷上限（512 KiB 默认 / provider `maxBytes`），但不是上游字节 | ⏳ 未做 |
| 4 | 每源最小请求间隔 | provider 内 | 参考插件有 `StartIntervalGate`；本仓库没有统一面，**各包自己串行**（东财/同花顺/腾讯都已限流） | ✅ 包内已做 |
| 5 | 批量报价面 | `manifest.ts` 的 `quote` 切面 | 自选的批量报价不再每只标的 2 次上游 | ✅ 已落地（`QuoteFacet`：`eastmoney` / `tencent` / `polymarket` / `binance` / `ccxt` 等） |
| 6 | 详情新 section | [`shared/detail.ts:21`](../../packages/dsh-invest/src/shared/detail.ts#L21) | 研报/财务/事件要成为详情 tab 才需要；走 dataset 就不用改 | 部分：`announcements` 已加；`research` 未加 |
| 7 | 会话级动作分组 | 核心动作面 | 参考的「输入框关掉股票工具」依赖按会话过滤工具目录；本仓库只有一个 `invest_action` | **不迁** |
| 8 | 客户端 dataset 目录 | [`client/data-api.ts`](../../packages/dsh-invest/src/client/data-api.ts) | 只有 `subscribe/refresh/peek/status`，没有 `list()`；「接口目录」页没数据源 | ⏳ 未做 |

另外两条小补充（都仍成立）：

- **动作描述只有 `title`**：`InvestActionInfo` 没有 `description`
  （[`shared/actions.ts:119`](../../packages/dsh-invest/src/shared/actions.ts#L119)）。
  参考的 9 个工具带长段模型指引；迁移后要么把 title 写长，要么给 action 加可选
  `description`。
- **`list_actions` 有 32k 预算**（`MAX_MANIFEST_CHARS = 32_000`）：再加 20–30 个动作后
  清单会压缩，agent 要用 `query=stock` 窄化。这是设计好的。

---

## 6 · 打包与接线

新增包按 [provider 协议](../../.dsh/skills/writing-dsh-invest-provider/references/04-package.md)
补齐：`package.json`（`peerDependencies` 用 `workspace:`，不能有运行时 `dependencies`）、
`cordis.patch.yml`、`locale/{zh,en}.json`、README/CHANGELOG/LICENSE/THIRD-PARTY-NOTICES、
`tsconfig*.json`、`vitest.config.ts`、`scripts/build.mjs`、`scripts/verify-pack.mjs`。

接线三处，缺一处 `verify` 会失败：

1. 根 `build:all` / `check:all` 的 filter 列表（[`package.json`](../../package.json)）；
2. [`apps/dsh-invest-workbench/package.json`](../../apps/dsh-invest-workbench/package.json)
   的 `dependencies`；
3. [`apps/dsh-invest-workbench/cordis.patch.yml`](../../apps/dsh-invest-workbench/cordis.patch.yml)
   的插入行。

许可证：参考是 BSD-3-Clause，本仓库是 MIT。移植解析代码（尤其东财列序）要保留
版权声明，并在新包的 THIRD-PARTY-NOTICES 里写清来源。

---

## 7 · 批次

| 批次 | 内容 | 状态 |
|---|---|---|
| **0** | `sina:global`；`tencent:turnover/index-quotes`；`eastmoney:breadth/movers/hotspots/capital-flow/headlines/flash/trends`；首页 seed 的 `tencent:global → sina:global` | ✅ 数据面已完成（见 §10）；首页卡由 Batch 2 Task 7 交付，dataset 指向 `sina:global` 且不带参数 |
| **1** | `dsh-invest-market` 客户端插件（右侧栏或 nav 页）+ i18n/styles | ✅ 作为 **nav 一级页面**落地（见 §10）；没开第二个右侧栏 tab |
| **2** | 核心 P0：action 结果预算 + `readDataset` 接缝；`stock.quote` / `stock.kline` / `stock.intraday` | ⏳ **未开始**（P0 两条都还没做，见 §5 #1/#2） |
| **3** | 东财 A 股 venue（`none` 复权/分钟线）+ `quotes` / `intraday` dataset；`stock.ranking` / `stock.money_flow` / `stock.news` | 数据面 ✅（东财 A 股 venue、`trends`、`movers` 等）；**动作 ⏳**；`eastmoney:quotes` 未接 |
| **4** | `f10` / `events` / `research` dataset + 对应动作 | 数据面 ✅ 大部分（`stock-research` / `stock-ownership` / `stock-fund-flow` / TuShare 8 个 / 理杏仁 15 个）；**动作 ⏳**；事件类（业绩预告/调研/增减持/回购/新股）未接 |
| **5（可选）** | 同花顺兜底、guba/HTML 页面、Sina 板块兜底、批量 `quotes` facet、详情新 section | 部分：批量 `quotes` facet ✅、`announcements` section ✅、同花顺三 dataset ✅；HTML 页与 Sina 板块兜底 ⏳ |

---

## 8 · 明确不迁 / 降级

- **私有 `/stock-market` RPC**：不迁，由 dataset/WS 取代。
- **`stock_capabilities` 工具**：不迁，`list_actions` 取代。
- **会话级股票工具开关**：不迁（核心没有动作分组）。
- **侧栏宽度/会话状态、投资人名言 footer、输入框工具行按钮**：不迁
  （宿主侧栏/窗口管理器/对话输入区各自的职责）。
- **57 个 endpoint id**：不暴露给 agent，也不 1:1 建 dataset；按卡片/动作分组。
- **`source=auto` 的语义降级**：只有做了读接缝 + 聚合动作才保留；否则退化成
  「agent 选源」。
- **Sina 的 HTML 页（个股新闻/公告/龙虎榜）和同花顺 K 线**：已有替代（东财 / 巨潮 /
  腾讯），先跳过。GBK 已能解（`binary` + `TextDecoder('gbk')`），所以这条是**范围选择**，
  不是端口限制。

---

## 9 · 核实边界

| 判断 | 依据 | 等级 |
|---|---|---|
| 参考插件 4 源 57 接口 / 9 工具 / 侧栏资源 | 读 `catalog.generated.ts`、`researched-catalog.ts`、`stock-tools.ts`、`rpc-contract.ts` | **代码** |
| 腾讯能取恒生/纳指/道指/布伦特/纽约金，取不到 KOSPI/日经 | 2026-11-18 实测 `qt.gtimg.cn`，KOSPI/日经返回 `pv_none_match` | **实测** |
| 新浪能取全部 7 个全球资产 | 2026-11-18 实测 `hq.sinajs.cn` | **实测** |
| 新浪 `hq.sinajs.cn` / `newSinaHy.php` 是 GBK | 2026-11-18 实测 UTF-8 解码后中文名乱码 | **实测** |
| 东财 `dataset` 已落地 **23** 张（`eastmoneyDatasetProviders()` 的返回数组） | 读 `integrations/dsh-invest-provider-eastmoney/src/host/datasets.ts` | **代码** |
| 首页 seed 10 张卡 + Viben 追加 1 张 = 默认布局 11 张 | 读 `packages/dsh-invest-home/src/shared/catalog.ts` 与 `src/host/catalog.ts` 的 `defaults()` | **代码** |
| 动作结果 4000 字符截断 | 读 `packages/dsh-invest/src/host/actions/tool.ts:350` | **代码** |
| 自选报价每只 2 次上游（1m + 日线） | 读 `packages/dsh-invest/src/host/quotes/bar-quotes.ts`（quote 切面存在，但自选仍走 bar 读） | **代码** |

未核实：参考插件的公开接口当前可用性（它的验证日期在 2026-09~10）、
各源的许可与 ToS。接入前按 [17 §2](./17-data-source-plugins.md) 的三道闸自己过一遍。

---

## 10 · 落地记录

**2026-11-27 · 状态对账**

- 数据面：`integrations/` 26 个 provider、69 个已注册 dataset；本计划涉及的四家
  （sina / 东财 / 腾讯 / 巨潮 / 同花顺）全部落地（§3.1–§3.4）。
- 界面：`dsh-invest-market` 作为 nav 一级页（id `market`）在册，九条 dataset 订阅 +
  三个场景（`market:global` / `market:a-share-indices` / `market:breadth`）。
- 核心：`quote` 切面与 `announcements` section 已落地；`MAX_RESULT_CHARS = 4000`、
  `InvestSeam` 的 dataset 读接缝、响应体上限**仍未做**。
- 工具：`stock.*` 动作一个都没有 —— §4.2 仍是计划。
- 参考插件的 4 源 / 57 接口 / 9 工具的判断没有重做（§9 的「代码」等级仍指当时的读法）。

**2026-11-19 · `viben:today`（首页「今天炒什么」）**

- dataset 在 [`integrations/dsh-invest-provider-viben`](../../integrations/dsh-invest-provider-viben) 的
  `src/host/datasets.ts`：复用包内已有的 feed 客户端读
  `api/moments/feed?feed_type=latest`，没有新增网络源；60s 轮询/缓存。
- 载荷 `{ rows: [{ id, title, summary?, tickers?, author?, heat?, createdAt?, href? }] }`：
  `title` 是正文第一行（Viben 的动态没有独立标题，没有正文时退到附件标题），
  `summary` 是其余行，`tickers` 只收话题标签里的 6 位 A 股代码，`heat` 是点赞数（0 不出现）。
- 429 折 `rate-limited`、空流是 `{ rows: [] }`、5xx/网络层折 `upstream-error`；
  `limit` 夹 1–100（缺省 20），单页请求按上游上限夹到 50。
- 卡片与详情在同一个包的浏览器半（`src/client/cards/today.tsx`）：最多 8 行，代码 chip
  调 `openInstrument('eastmoney.sh.stock:<code>')`/`eastmoney.sz.stock:<code>`，整卡开详情；宿主元数据经 `ctx.investHomeCards`。
- 这是首页第 1 张（目录顺序）真卡，全在 Viben 包里；`tencent:turnover` 已在
  Batch 2 Task 6 交付，`tencent:global` 随后由 Batch 2 Task 7 交付。

**2026-11-19 · `tencent:turnover`（成交趋势）**

- `integrations/dsh-invest-provider-tencent-finance` 变成**双半**插件：host 半新增
  `ctx.investHomeCards` 注册（id `tencent:turnover`、跨度 2、`target: detail`），
  浏览器半向 `dsh-invest-home.cards` / `dsh-invest-home.card-details` 注册卡片与详情。
- 载荷改成 `{ points: [{ date, amount }] }`（元、升序）：近 N 个交易日两市成交额 =
  沪 `sh000001` + 深 `sz399001` 的**日成交额**相加；`limit` 1–100、缺省 30、60s。
  数据走 `newfqkline/get`（`fqkline` 的日线行没有成交额；`newfqkline` 下标 8 是
  万元），两个市场各一次请求，按交易日取交集。
- 旧字段（`todayAmount` / `previousAmount` / `changePct` / `series` / `unavailable` …）
  **已移除**（review fix）：`dsh-invest-market` 的脉搏区改成读 `points`，标签改成
  「最新交易日 / 上一交易日」，空序列画「暂无数据」而不是 `0.00`，并写明盘中最后
  一根是部分成交额。日频数据不再造「同一分钟」的字段。
- 宿主卡片注册加了 logger 诊断与逐张撤销（Task 7 的第二张卡不会被第一张的失败带走）。
- 卡片：最新成交额/日期 + 相对前一交易日 + 30 根柱状走势；详情：放大图 + 逐日列表。
  五态 + 重试；空态带一句下一步；样式全部在 `.dsh-invest-tencent-*`。
- e2e：`tencent:turnover` 从占位移入 `REAL`（Task 7 后首页为 10 真 + 0 占位）。

**2026-11-19 · `tencent:global`（首页「全球机会」，数据来自新浪）**

- 首页第 10 张真卡，`PLACEHOLDERS` 清零。卡片 id 保留 seed 的 `tencent:global`
  （改 id 会让已有布局里的位置变成残留行），宿主元数据在腾讯包的
  `tencentCardRegistrations()`，**dataset 指向 `sina:global` 而不是 `tencent:global`**。
- **参数对账**：seed 写的是 `{ limit: 20 }`，但 `sina:global` 拒绝任何 `params`
  （`bad-args`）。注册的 dataset 换了 id 且不声明参数；首页的 `mergeDataset` 在
  dataset id 不同时不会继承 seed 的参数，所以卡片订阅的是无参数的新浪快照。
- 客户端半 `src/client/cards/global.tsx`：七个资产（上证/恒生/纳指/韩综/日经/布伦特/
  纽约金）按 id 从中英文字典取标签，画最新价 + 涨跌额/涨跌幅 + `asOf`，底部标注
  「数据来源：新浪财经」；详情是八列表（多出今开/最高/最低/行情时间）。
  `unavailable` 画灰行「暂无行情」；**没有标的行**（整卡点击进详情）。
- 五态与重试抽到 `cards/common.tsx`，与「成交趋势」共用；样式仍在
  `.dsh-invest-tencent-*` 命名空间，响应式走容器查询。
- e2e：`tencent:global` 移入 `REAL`、`PLACEHOLDERS` 置空（10 真 + 0 占位）；
  `scripts/e2e.mjs` 早已注册新浪包，本任务补上它的 remove 行保持隔离 profile 可重复。

**2026-11-18 · `sina:global`**

- 新包 [`integrations/dsh-invest-provider-sina`](../../integrations/dsh-invest-provider-sina)：
  `apply` 只注册 `ctx.invest.provideDatasets([sina:global])`，没有 venue、没有浏览器半。
- 载荷：`{ quotes: [{ id, price, previousClose, open, high, low, change, changePct, marketTime? }], unavailable }`；
  `previousClose/open/high/low` 缺格给 `null`，不补 0。
- 四种上游行格式分别映射（A 股指数 / 港股美股指数 / 韩日指数 / 国际期货），
  不按「第几列是收盘」猜；fixture 是 2026-11-18 的真实响应。
- 部分资产坏行进 `unavailable`；**全部**坏行折 `upstream-error`；没有 `hq_str_` 行也折
  `upstream-error`；带任何 `params` 折 `bad-args`。
- 已接入根 `build:all` / `check:all`、workbench 的 `dependencies` 与 `cordis.patch.yml`。

**2026-11-18 · 批次 0 数据面**

- `tencent:index-quotes`：4 个指数快照 + `marketStatus`（`preopen/auction/trading/break/closed`），5s；
- `tencent:turnover`：今日累计、上一交易日**同一分钟**的累计、近 5 日总额；历史取不到时
  保留今日累计并标 `unavailable`，不拿收盘额冒充同期；10s；（2026-11-19 起改为
  逐日 `points` 趋势，见上面的 Batch 2 Task 6 记录；旧的分钟口径字段已移除）；
- `eastmoney:breadth`（涨跌家数）、`movers`（四张个股榜）、`hotspots`（行业/概念）、
  `capital-flow`（主力资金，首页「暗盘资金」卡）、`headlines` / `flash`（解 `var ajaxResult`）、
  `trends`（4 指数分时，取上游 `f58` 均价，不自己用成交量额算）；
- 全部接入根 `build:all` / `check:all` 与 workbench 的 `dependencies` + `cordis.patch.yml`；
  `release:order` 已把 `dsh-invest-provider-sina@0.1.0` 排进第 15 位。
- 每包只跑自己的 `check:all`：sina 15、tencent 140、eastmoney 119 项用例通过。
- **未做**（当时）：首页 seed 的 `tencent:global → sina:global`。理由同上：卡片组件
  还没有，换 id 只会把「待安装数据源」换成「组件未加载」。2026-11-19 由 Batch 2
  Task 7 完成，见下面的落地记录。

**2026-11-18 · 批次 1 `dsh-invest-market`**

- 新包 [`packages/dsh-invest-market`](../../packages/dsh-invest-market)：投资 tab 的「行情」一级页面
  （`ctx.invest.nav.register`，id `market`，order 10），**不是**第二个右侧栏 tab。
  理由与核心注释一致：右侧栏 `invest` tab 里已经有一套导航组，子插件再加 tab 会多出一层
  tab 条，且切走之后没有常驻入口；自选/资产同形。
- 九条 dataset 订阅，每个分区独立 loading / empty / error / retry：
  `sina:global`、`tencent:index-quotes`、`eastmoney:breadth`、`tencent:turnover`、
  `eastmoney:trends` / `movers` / `hotspots` / `headlines` / `flash`。
- 双语字典、`.dsh-invest-market-*` 作用域样式、容器查询（4 列 → 2 列 → 1 列）、
  触屏 40px 目标、分时 SVG（价格 + 均价 + 昨收基线）。
- 验收：包内 `check:all` 通过（41 项用例）；真实 e2e 故事 `e2e/packages/market/01-market.spec.ts`
  与截图（`market-overview.png` / `market-lower.png` / `market-narrow.png`）——见套件 README。
  e2e 还发现并修了一个核心缺口：dataset **读失败**原先只写日志、不投给 sink，界面只能
  在 12s 后报「没有发出第一帧」；现在 `TopicSink.error` / `BroadcastPool.publishError`
  把失败作为 `{op:'error'}` 帧投给这一条订阅（成功帧到达后自动恢复）。
- 首页 seed 的 `tencent:global → sina:global` 当时仍未改：首页卡片的**客户端组件**
  还缺，换 id 只会把「待安装数据源」换成「组件未加载」。2026-11-19 由 Batch 2 Task 7
  完成，见下面的落地记录。
