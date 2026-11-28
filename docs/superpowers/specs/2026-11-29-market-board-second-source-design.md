# 行情页单源板：第二家谁能接得住

Status: implemented（2026-11-29 落地；东财侧待真机复核）
核实时点：2026-11-29，`main` @ `05e660d3`，`integrations/` 43 个 provider、行情页 5 个场景。

## 0 · 结论

四类单源板（全球指数 / 港美股 / ETF / 可转债，港美算两块）**都不需要新建 provider**：
第二家全部落在**既有包**里。但**现有 dataset 一个都不能直接当候选**——每家都要先加一个
dataset，再加场景绑定。顺序不能反：单候选场景只是多一层选择。

| 板 | 现在（唯一源） | 第二家 | 新增 dataset | 场景 id | 参数 | 实测状态 |
|---|---|---|---|---|---|---|
| 全球指数 9 格 | `sina:world-indices` | `eastmoney` | `eastmoney:world-indices` | `market:world-indices` | `{}` | 未实测（本机到 push2 被 502） |
| 港股 15 行 | `sina:hk` | `tencent` | `tencent:hk-snapshot` | `market:hk-quotes` | `{}` | 端点已实测，解析器未写 |
| 美股 15 行 | `sina:us` | `tencent` | `tencent:us-snapshot` | `market:us-quotes` | `{}` | 端点已实测，解析器未写 |
| ETF 三榜 | `eastmoney:etf-quotes` | `sina` | `sina:etf-quotes` | `market:etf-ranking` | `{limit, sort}` | 已实测（1743 条） |
| 可转债三榜 | `sina:convertibles` | `eastmoney` | `eastmoney:convertible-quotes` | `market:convertible-ranking` | `{limit, sort}` | 未实测（fs 码待定） |

一句话选型：**新浪与东财互为第二家，腾讯补港美；每家只加一个 dataset，不建新包。**

这些板之外：资讯（`eastmoney:headlines/flash`）唯一候选是已在计划里的
`sina:news-roll`（[23-stock-market-migration.md:75](../architecture/23-stock-market-migration.md#L75)）；
期货/贵金属（`sina:futures`/`metals`）没有合规第二家，要等新 provider。其余单源项见 §3。

## 1 · 一个板要能换源，缺的不是「再写一次取数」

场景机制的四个约束决定了第二家的形状：

1. **候选身份是 dataset id，不是包名**；场景的订阅参数原样传给 dataset
   （[scenes.md §4](../../../.dsh/skills/writing-dsh-invest-provider/references/02-provide-data/scenes.md)）。
   行情页对这些板的订阅参数是 `{}`（港美/全球指数）或 `{limit, sort}`（ETF/可转债）
   （[dataset-params.ts:26-33](../../../packages/dsh-invest-market/src/client/dataset-params.ts#L26-L33)）。
   所以**通用批量 dataset 当不了候选**：`tencent:quotes` 必须带 `symbols`，场景订阅不会给它。
2. **载荷归应用所有**。新浪的 id 是 `00700`，腾讯是 `hk00700`，东财是 `116.00700`；
   场景载荷必须按应用自己的固定 id 表归一（`GlobalAssetId` 就是范例，
   [scenes.ts:26](../../../packages/dsh-invest-market/src/shared/scenes.ts#L26)）。映射写在 provider 里。
3. **第二家不必全覆盖**。载荷的 `unavailable` 就是为「这次没取到」留的；校验只验形状
   （`validateGlobal` 只遍历 `quotes`），不要求 15/9 行齐全。所以 5/9 也能当候选，
   但必须在文档里写明缺哪几格，不能让它静默变成空白。
4. **都过准入**。第二家都是给**既有包**加面，2026-11-28 的「只接官方公开接口」判据
   只作用于**新增包**；新建 provider 接新闻/期货就得按那条判。

顺带说清为什么现在不建场景：`scenes.ts:7-8` 已经写了「等第二个源出现再迁」。
并行进行中的 **cnindex 接 `market:index-valuation`** 就是模板：先有候选 dataset，再进 `order`，
不新开场景。

## 2 · 逐板

### 2.1 全球指数（9 格）

现状：`sina:world-indices` 九行，三种上游形状（`int_`/`b_`/`rt_hk`），
[sina/shared/datasets.ts:184](../../../integrations/dsh-invest-provider-sina/src/shared/datasets.ts#L184)。
九格是 `hsi hscei nikkei ftse dax cac dji nasdaq sp500`。

候选：

- **腾讯 5/9**：`TENCENT_GLOBAL_INDEX` 只有 hsi/hscei/sp500/nasdaq/dji
  （[instrument-link.ts:31-38](../../../packages/dsh-invest-market/src/client/instrument-link.ts#L31-L38)）；
  日经/富时/DAX/CAC 取不到（`sina:global` 的注释实测过）。缺的正好是欧洲+日经四格，否决。
- **东财**：`EASTMONEY_WORLD_INDEX` 只接了 nikkei/ftse/dax/cac 四个
  （[instrument-link.ts:46-51](../../../packages/dsh-invest-market/src/client/instrument-link.ts#L46-L51)），
  但东财本来有全球指数中心，`ulist` 的 `100.*` 大概率能覆盖恒生/道指/纳指/标普。
  **这是唯一可能 9/9 的第二家**，但要先实测 9 个 secid。
- yahoo / futu / infoway / longbridge：history-only 或要凭据/本地网关，做不了 5s 批量快照。

做法：新增 `eastmoney:world-indices`，一次 `ulist`，`fields=f2,f3,f4,f12,f13,f14,f18` 够填
price/previousClose/change/changePct；拿不到的进 `unavailable`。

**口径风险**：`nasdaq` 在新浪是综合指数（`int_nasdaq`），东财 `100.NDX` 是纳指 100；
`sp500` 对应 `100.SPX`。第二家必须按**指数全名**对齐，不能按 id 对齐——否则换源后
数字看着对、标的换了。

### 2.2 港股 / 美股

现状：`sina:hk` / `sina:us`，各 15 行固定标的
（[sina/shared/datasets.ts:141-182](../../../integrations/dsh-invest-provider-sina/src/shared/datasets.ts#L141-L182)）。
美股 id 是小写（`aapl` / `ixic` / `spx`）。

候选：

- **腾讯**：`qt.gtimg.cn/q=hk00700,usAAPL` 实测有完整行（price/prevClose/open/high/low/
  change/changePct/time）；包内已有港股目录 `host/hk-catalog.ts`。免 Key、同端点、代码形状最近。
- **东财**：`116.` / `105.` secid 有 K 线（`overseas-manifest`），`ulist` 批量报价大概率可用；
  但它现在是 history-only venue，没有报价面。可当第三家，不是首选。
- yahoo/futu/longbridge/infoway/alpaca/polygon/tiingo/twelvedata/fmp：history-only、要凭据、
  或只美股 —— 都不适合这张板。

做法：新增 `tencent:hk-snapshot` / `tencent:us-snapshot`，固定表、零参。
**不能直接复用 `tencent:quotes`**：它只收 `sh/sz/bj`（[datasets.ts:456-466](../../../integrations/dsh-invest-provider-tencent-finance/src/host/datasets.ts#L456-L466)），
而且 `parseQuoteFields` 的成交额按 A 股写死（`fields[35].split('/')[2]`、`fields[37]×1e4`；
[datasets.ts:154](../../../integrations/dsh-invest-provider-tencent-finance/src/host/datasets.ts#L154)）。
港股的 35 是价格、37 已是元；美股的 35 是币种、37 已是美元。**价格/涨跌/时间的列序三家相同，
只有成交额与 PE/PB 那几格不同**，所以是「复用端点 + 按市场分派字段」。

细节：美股代码 `AAPL → usAAPL`，上游回 `AAPL.OQ`；载荷 id 仍用新浪那套（`aapl`）。
两家的 `marketTime` 时区口径要核对（腾讯美股实测回美东时间 `13:00:01`），
换源前先统一换算，或者干脆不画这一格——不能把两个时区的字符串混在一张卡里。

### 2.3 ETF

现状：`eastmoney:etf-quotes`，三种 sort，`fs=b:MK0021,b:MK0023`（沪深 ETF 池），
一次 `clist`（[eastmoney/host/datasets.ts:216](../../../integrations/dsh-invest-provider-eastmoney/src/host/datasets.ts#L216)、`:3215`）。

候选：

- **新浪**：`Market_Center.getHQNodeDataSimple?node=etf_hq_fund&sort=amount|changepercent`
  **实测可用**，返回 `symbol/name/trade/pricechange/changepercent/amount`
  （1743 条；2026-11-29 实测）。它与 `sina:convertibles` 是同一端点、同一解析
  （[sina/host/datasets.ts:1227-1233](../../../integrations/dsh-invest-provider-sina/src/host/datasets.ts#L1227-L1233)），
  增量 ≈ 换 node + 换字段映射。**首选**。
- 腾讯：有 ETF 目录，但算一次全市场榜要发 10–17 批（1743/100），5s 刷新会打爆上游，
  违反本仓库的限流纪律（先看上游配额再定参数）。否决。
- sse/szse：只有日线与目录，没有盘中报价。否决。

**口径差异要写明**：新浪 `etf_hq_fund` 返回 1743 条（比沪深 ETF 池多，含其他场内基金），
东财是沪深 ETF 池；
两边「成交额 Top10」可能不是同一批标的（货币 ETF 511xxx 两边都有，但尾部不同）。
载荷只承诺 `code/name/price/changePct/amount`，**不承诺同一集合**。

### 2.4 可转债

现状：`sina:convertibles`，`node=hskzz_z`（322 只），一次取 TopN，
[host/datasets.ts:1227](../../../integrations/dsh-invest-provider-sina/src/host/datasets.ts#L1227)。

候选：

- **东财**：现有 `eastmoney:convertible-bonds` **不能当候选**——它是条款表
  （转股价/转股价值/溢价率/评级），排序键是发行日，没有 `changePct`/成交额，
  缓存 600s（[datasets.ts:989](../../../integrations/dsh-invest-provider-eastmoney/src/shared/datasets.ts#L989)、
  `:3622`）。要新增 `eastmoney:convertible-quotes`（`clist` + 可转债板块 fs，
  字段 `f2,f3,f6,f12,f13,f14`，与 ETF 榜同形）。
- ths / lixinger：没有可转债行情。无第三家。

做法：新增 dataset；`fs` 码（`b:MK0354` / `b:MK0355`）实现时先实测。
**优先级最高**：新浪列表端点是全仓库单点风险（30s 轮询、322 只），东财这头一次 `clist` 就能替。

## 3 · 这些板之外（用户点到的其余单源项）

| dataset | 现状 | 第二家 | 判断 |
|---|---|---|---|
| `eastmoney:headlines` / `flash` | 东财 7×24，无第二家 | `sina:news-roll`（`feed.mix.sina.com.cn`，计划已写、未实现） | 唯一候选；新建包接财联社/见闻会撞准入判据，所以只能落在新浪包 |
| `tencent:turnover` | 腾讯两条指数日线相加 | 东财两条指数日线 `amount` 相加 | 便宜、非板，顺手可做 |
| `tencent:quotes` | A 股通用批量 | 东财 `ulist.np`（现有 quote facet） | 通用支持面，没有板要换源；不做场景 |
| `eastmoney:movers` | 涨跌+资金四榜 | 新浪 `node=hs_a`（实测可用） | 只能给 gainers/losers，资金两榜没有 → 部分候选，用 `unavailable` 表达 |
| `eastmoney:trends` | 四指数分时 | 腾讯 1m（`tencent.index` history） | 可做；均价字段口径要对齐，低优先 |
| `sina:futures` / `metals` | 新浪单源 | 无（腾讯只部分外盘、交易所只有日线） | 要双源只能新建 provider，暂缓 |
| `lixinger:*` | Token 源 | index-valuation 已有 3 家（lixinger/tushare/cnindex）；其余不是板 | 不动 |
| `cnindex:*` | 官方文件 | 它本身就是 `market:index-valuation` 的候选；成分可对东财/理杏仁 | 不动 |

## 4 · 实施顺序（按 provider 逐个接）

1. `sina`：`sina:etf-quotes`（最小，端点已实测）→ 自荐 `market:etf-ranking`
2. `tencent`：港美字段分派 + `hk-snapshot` / `us-snapshot` → 自荐两个场景
3. `eastmoney`：`eastmoney:convertible-quotes` → 自荐 `market:convertible-ranking`
4. `eastmoney`：`eastmoney:world-indices`（先实测 secid）→ 自荐 `market:world-indices`
5. `dsh-invest-market`：声明五个场景（载荷类型进 `shared/scenes.ts`）+ 三个 tab / global-tab
   从 `sina:*` / `eastmoney:*` 切到场景 id

上面按改动成本排序；按风险优先级，可转债最该先补（§2.4），其次港美。
每步验收：包内 conformance → `pnpm --filter <pkg> run check:all` → 真实 e2e
（断言 `rows.length > 0` 与具体字段，不只断言 200）。场景声明与绑定的顺序是
「dataset 先上、绑定后上」——绑定先上会以 `not-covered` 记一次失败样本。

## 5 · 未复核项

- 本机（2026-11-29）到 `push2.eastmoney.com` / `push2his` 的探测回 502 或空响应，
  **东财侧的 secid / fs 全部是代码推断**，实现时先 curl 实测（带 UA/Referer）。
- 腾讯港美的成交额/PE 字段偏移按实测报文推出，未逐只核对（港股 00700、美股 AAPL 各一条）。
- 东财 vs 新浪的 ETF / 可转债集合口径只确认了条数差（1743 vs 沪深 ETF 池），
  没有逐只比对；换源后 Top10 会变，需要产品确认可接受。
- `market:global`（7 个资产）仍是单源：腾讯取不到 KOSPI/日经；东财能否补 KOSPI/布伦特/纽约金
  未验证。若 `eastmoney:world-indices` 落地，可顺手评估它能否也自荐 `market:global`。

## 6 · 落地结果（2026-11-29）

| 项 | 落点 |
|---|---|
| `sina:etf-quotes` | `integrations/...-sina/src/host/datasets.ts`；与 `sina:convertibles` 共用列表端点与行解析，只换 `node=etf_hq_fund` |
| `tencent:hk-snapshot` / `us-snapshot` | `integrations/...-tencent-finance/src/host/datasets.ts`；固定 15 行、零参，`parseOverseasQuoteFields` 按港美列序读，不复用 A 股成交额口径 |
| `eastmoney:convertible-quotes` | `integrations/...-eastmoney/src/host/datasets.ts`；与 ETF 榜共用 `rankParamsOf` / `rankQuery`，只换 `fs` |
| `eastmoney:world-indices` | 同包；一次 `ulist` 取九个 `100.*`，缺格进 `unavailable` |
| 五个场景 | `packages/dsh-invest-market/src/shared/board-scenes.ts`，由 `scenes.ts` 展开进 `MARKET_SCENES` |
| 页面切换 | global-tab / quote-tab / etf-tab / convertible-tab 改订阅场景 id，并显式 `scene: true` |

**实测**：`sina:etf-quotes`、`tencent:hk-snapshot`、`tencent:us-snapshot` 在 2026-11-29 用真实上游
跑通（ETF 1743 条里取前三、港美各 15 行有价有涨跌）；`e2e/market` 的全球九格场景在隔离 DSH 里
通过。东财两条仍**未在真机跑通**：本机到 push2 一律 502/连接失败，`eastmoney:world-indices` /
`convertible-quotes` 只有 fixture 测试。

**一条教训**：场景的 `order` 只是**先验顺序**，列在里面的 dataset 还必须由 provider 自己
`provideSceneBinding`。只写 `order` 不写绑定，那个候选根本不存在——本轮第一版就漏了
sina 对港美/全球/可转债的绑定，全球九格直接落到唯一候选东财并报错（e2e 抓到的）。

**e2e（隔离 DSH，2026-11-29）**：`e2e/market` 16 passed / 3 skipped / 2 failed。两条失败都不在本轮
改动路径上：`全球指数详情：恒生有 K 线，日经只有报价` 断言日经没有 K 线，而 `worldIndexTargetOf`
自 11-24 起就把日经指到 `eastmoney.world`（有图模板）；`ETF 榜单点行打开 ETF 详情` 期望「持仓」
默认选中，实际东财的 Intraday tab 排在它前面。两条都只在 ETF/指数榜有行时才会跑到，之前
因上游不可达被 skip，属于既有断言的过期。
