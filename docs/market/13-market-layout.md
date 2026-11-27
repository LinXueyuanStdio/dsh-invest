# 13 · 行情页的分类版式

> 行情页从「一条长页」改成了「页头 + 粘滞分类条 + 翻页轨道 + 十个分类页」。
> 这份文档记录**版式不变量**、**分类与数据源的覆盖矩阵**，以及**为什么有些分类
> 是空的**。它不重复组件代码能自证的事。

## 1. 版式从哪来

与 `dsh-invest-home` 同源（`components/home-page.tsx` / `tab-strip.tsx` / `pager.tsx` /
`scroll.ts`）：子插件之间不横向依赖，所以这一套是**复制**过来的，类名换成
`.dsh-invest-market-*`，变量换成 `--market-scroll` / `--market-fade`。两边手势判定
应当逐行一致；改一边时另一边的单测会提醒你。

结构（`components/market-surface.tsx`）：

```
main.dsh-invest-market-root        ← 唯一纵向滚动容器，container-type: inline-size
├─ header.hero                     ← 页头：标题 + A 股时段 + 更新于 + 刷新
│   └─ .hero-inner                 ← 0.35x 位移 + 淡出（光晕 ::before 是 0.18x）
├─ div.stick[role=tablist]         ← 十个分类，粘在顶部，可横滑
└─ div.pager-viewport              ← touch-action: pan-y，指针/触控板手势
    └─ div.pager                   ← transform 位移；面板 = 10 × 100% 宽
        └─ div.panel[role=tabpanel] × 10
```

四条不变量（`tests/client/styles.spec.ts` 钉住）：

1. **只有一个纵向滚动容器**：根节点。翻页器只 `touch-action: pan-y`，不许出现
   `overflow-x: auto`（那会变成第二个纵向滚动容器）。
2. **粘滞的是分类条，不是页头**：页头随滚动位移并淡出（视差），分类条 `top: 0`；
   `data-scrolled='true'` 时加下边线与阴影。
3. **面板是一整页宽**：`box-sizing: border-box` + `flex: 0 0 100%`，内边距不会把页
   撑出视口。
4. **减少动效时没有位移过渡**（`prefers-reduced-motion`）。

## 2. 懒挂载与焦点

- 面板外壳永远渲染（track 位移、`aria-controls`、tabindex 都靠它）。
- 内容只在「**已访问 ∪ 相邻**」时挂载：相邻为了拖动时看得见下一屏，已访问为了切回来
  不丢状态（也意味着访问过的页会一直订阅自己的 dataset）。
- 非当前页 `inert` + `aria-hidden` + `tabIndex=-1`；焦点与读屏都不会落进去。
- 切页把根节点 `scrollTop` 归零，并同步写一次滚动变量（否则粘滞态会停在旧位置）。
- 页头「更新于」取**当前分类页**上报的最新一帧（`useReportDataTime`）；没有数据的
  分类（缺口页、全部分类）显示「等待数据」。

## 3. 分类与覆盖矩阵

十个 tab 的顺序由 `category-meta.ts` 的 `MARKET_CATEGORY_IDS` 决定：

| tab | id | 覆盖 | 页面组件 | 数据源 |
|---|---|---|---|---|
| 全球 | `global` | 完整 | `tabs/global-tab.tsx` | `sina:world-indices` + `sina:futures`（股指期货）+ `eastmoney:us-movers` / `hk-movers`（外盘异动）+ 要闻/快讯 |
| A 股 | `a-share` | 完整 | `tabs/a-share-tab.tsx` | 三段：大盘（指数/分时/涨跌家数/成交额/估值/资金流）· 板块（热点/热门板块）· 个股（涨停池/排行） |
| 港股 | `hk` | 部分 | `tabs/market-pages.tsx`（`sina:hk`） | 恒生/国企/恒生科技 + 7 只蓝筹 + 5 只港股科技 + 东财港股涨跌榜；指数走腾讯 K 线、个股走 `eastmoney.hk.stock`；有 Token 时加恒生/恒生科技估值 |
| 美股 | `us` | 部分 | `tabs/market-pages.tsx`（`sina:us`） | 道指/纳指/标普 500 + 7 只科技龙头 + 5 只中概股 + 东财美股涨跌榜；指数走腾讯 K 线、个股走 `eastmoney.us.stock`（105/106/107 自动探测）；有 Token 时加标普/纳指估值 |
| 加密货币 | `crypto` | 完整 | `tabs/crypto-tab.tsx` | `coingecko:top-coins` 的 市值 / 成交额 / 24h 涨跌 四榜 + `coingecko:global-stats` 总览；点行开 Binance 详情（K 线） |
| ETF | `etf` | 部分 | `tabs/etf-tab.tsx` | `eastmoney:etf-quotes` 的 成交额 / 涨幅 / 跌幅 三榜，排成一张行情板（窄栏分段切换、宽栏三列并排）；有 Token 时加「ETF 概况」（理杏仁 fund-profile + 最新净值） |
| 期货 | `futures` | 部分 | `tabs/quote-tab.tsx`（`sina:futures`） | 股指 8 + 国债 4 + 国内商品主连 8 + 外盘 4；点格开 `sina.futures:<id>`，日线 + 周/月聚合 |
| 黄金 | `gold` | 完整 | `tabs/quote-tab.tsx`（`sina:metals`） | 伦敦金银现货 + 纽约金银期货 + 上海金银主连 + 黄金/白银 ETF |
| 可转债 | `convertible` | 部分 | `tabs/convertible-tab.tsx` | `sina:convertibles` 的 成交额 / 涨幅 / 跌幅 三榜；点行开 `market:bond`（东财股票 venue 的日线） |
| 全部分类 | `all` | — | `tabs/all-categories-tab.tsx` | 无订阅（索引） |

**覆盖度是诚实度，不是规划**：只有 provider 真的供数才写 `full` / `partial`；
十个分类现在都有真实数据，`none` 只留给将来的新分类。部分覆盖的页面必须在页脚
回答「数据来自哪里、覆盖到哪」—— 港股/美股点名长桥凭据与 FMP Key，ETF/可转债
点名榜单口径；这些说明在 `quotes.note.*` / `etf.note` / `convertible.note`，
不是一句泛泛的「更多数据待接入」。

**K 线不是另一条 dataset**：指数/期货/转债的日线走 venue（`tencent.index` /
`tencent.index.world` / `eastmoney.world` / `sina.futures` / 东财股票 venue），详情页的模板只决定
「报价 + 图」还是「只有报价」。九个全球指数、港美股指数与个股、期货与贵金属、
可转债现在都有图；剩下的 quote-only 是首页 `sina-global` 那七条全球资产
（它们没有对应的个股 venue）。

「多榜」不是多条 dataset：ETF/转债/币都只有一个 dataset id，靠 `sort` 参数订阅多次；
币的涨跌榜在 provider 里对市值前 100 本地排序（CoinGecko 的 `order` 不认涨跌幅），
成交额榜直接用上游的 `order=volume_desc`。币页另订阅 `coingecko:global-stats` 画一条
总市值 / 24h 成交额 / BTC 占比 / 24h 变动的总览。
ETF 的三张榜共用一张行情板：每条榜各自带数据态与重试，一条失败不影响另外两条；
转债/币仍是三张卡。ETF 的价格按场内基金口径保留 3 位小数，四列网格（名次 /
基金 / 涨跌 / 成交额）让金额与涨跌幅在各行之间对齐。

**ETF 概况也是可选增强**：理杏仁的基金端点按代码逐只查，且**没有规模/跟踪指数字段**
（只有类型、场内场外、成立日），所以这里固定取沪深300 / 科创50 / 黄金三只 ETF 的
类型、成立日与最新净值，不编「规模」。没有 Token 时整段隐藏。

**指数估值是可选增强**：`lixinger:index-fundamental` 需要理杏仁 Token。三条（A 股）或
两条（港股/美股）都失败时整段隐藏，不在页面上摆「数据源暂时不可用」；有 Token 时先进
loading 再出数。分位点画成 0–100 的细条（≤30 accent、≥70 warn），比写「贵/便宜」客观。

港股/美股/期货/黄金共用 `quote-tab.tsx`：只有 dataset、分组、标签与页脚说明不同，
所以是一份带配置的页面（`HK_QUOTE_CONFIG` 等），不是四份复制。报价板本身
（`modules/quote-board.tsx`）与全球指数同一种格：名字 / 价格 / 涨跌药丸，缺格画
「暂不可用」而不是 0。

全球指数是同一块报价板的另一种排法（`layout="regions"`）：每组只有三格，所以默认
按组内格数一行三格（默认的 4 列会让每组空出一列、九格只用到 3/4 宽）。容器 ≥900px
时三块区域并成三栏、栏内改成「名字左 / 价格与涨跌右」的横排，九格收成一块表。
手机（≤420px）仍三格一行——一格三样正好是组数；只有窄到 300px 以下的 dock 才退两列。

## 4. 数据态

沿用 `useDataset` 的五态，且每个状态都有可断言文本：

| 状态 | 界面 |
|---|---|
| loading | 骨架 + sr-only「正在加载」；只在该页从未有过数据时出现 |
| ready | 数据；`cached` / `stale` 在分区标题旁挂状态条 |
| empty | 「暂无数据」+ 解释；整页都空时换成一张 `EmptyCard`（带引导入口） |
| closed | A 股非交易时段：**整页只说一次**（页内 `phase-note`），不是每个分区挂一条 |
| unavailable | 单个标的这一帧不在载荷里；已有报价不抹掉，只标灰 + 「暂不可用」 |
| error | 「加载失败」+ 原因 + 重试；只在该页还没有任何数据时出现 |

A 股页按参考截图分成**三段**（大盘 / 板块 / 个股），段内顺序也与截图一致：大盘是
指数 → 脉搏 → 主力资金；板块是板块热点 → 热门板块；个股是涨停池 → 排行。三段**只切
内容、不改外层分类**，同一时刻只渲染一段的分区（页面不会被九块内容拉成长条）；但数据
仍在本页的 hooks 里一次全订阅 —— 段与段之间只差渲染，切回来不用等网络。
两块新数据的口径要注意：`eastmoney:capital-flow` 是**个股级**的净流入榜（不是「大盘资金
净流入」那一个数），所以只写「主力净流入」，不拿榜单合计冒充全市场；`eastmoney:limit-up`
的 `count` 是当日涨停总只数（可能大于本次返回的行数），行里带连板数、封板时间与原因。

「全球指数」是按**区域**读的：亚太（恒生/国企/日经）、欧洲（富时/DAX/CAC）、
美洲（道指/纳指/标普）。

## 4.1 详情页：指数与 ETF

- **A 股指数**：`tencent.index:sh000001`（腾讯 `fqkline`），日/周/月与分钟线都可用；
  东财 `push2his` 在部分网络下 socket hang up，指数页会停在 Loading candles。
  `indexCodeOfInstrument` 认 `sh0\d{5}` / `sz399\d{3}`，所以详情页的成分股 / 估值 /
  相关 ETF 三张 tab 不变。
- **指数 facts**：指数没有 depth section，核心 facts 行是空的；`market:index-facts`
  用 `tencent:index-quotes` 补今开 / 最高 / 最低 / 昨收 / 成交额。
- **全球指数**：`tencent.index.world` 的 `hkHSI` / `hkHSCEI` / `hkHSTECH` / `usINX` /
  `usIXIC` / `usDJI` 有 K 线（仅日 / 周 / 月），走 `market:index` 模板；日经 / 富时 / DAX / CAC 走
  东财 `eastmoney.world`（`100.N225` / `100.FTSE` / `100.GDAXI` / `100.FCHI`），
  同样是 `market:index`。`market:world-quote` tab 读 `sina:world-indices`，写明
  「快照来自新浪、K 线来自腾讯或东财」。
- **港美股个股**：`eastmoney.hk.stock:<5 位>` 与 `eastmoney.us.stock:<TICKER>`
  （美股按 `105/106/107` 自动探测交易所）；港股/美股页的个股与涨跌榜都走这两个
  venue + `market:index`。
- **期货 / 贵金属**：`sina.futures:<id>`（中金所与国内商品走 Inner，外盘走 Global；
  周/月由 provider 从日线聚合），`market:index`。
- **可转债**：`eastmoney.sh.stock` / `eastmoney.sz.stock`（沪 `11xxxx`、深 `12xxxx`），
  `market:bond`（报价 + 图，不挂正股专属 tab）。
- **ETF**：`etfInstrumentOf` 折成 `tencent:sh510300` / `tencent:sz159915`（K 线走腾讯），
  模板 `market:etf`；持仓 tab 用 `etfHoldingsOf` 折回东财 ETF dataset，资金流/板块按
  `eastmoneyStockOf`（5/6/9 沪、0/1/2/3 深、4/8 与 92 北）。
- **与个股详情页的差距**：同一套 StandardLayout（header / 价格 / facts / 图表 / tab 条 /
  body / 页面栈返回）；指数没有 depth/news/announcements/profile（没有盘口/公告），换成
  成分股 / 估值 / 相关 ETF 或 World index；facts 已补齐；没有交易面板。

## 4.2 行情设置

- 入口是 hero 右上角齿轮（`data-testid="market-settings"`）；只有配置了 `PAGE_MODULES`
  的分类才出现（期货/黄金/「全部」不出现）。
- 模型在 `module-prefs.ts`：A 股按 `a-share/{market,sectors,stocks}` 三页存，其余按分类；
  存储键 `dsh-invest-market:modules:v1`，坏 JSON / 未知 id 按默认表合并（新模块落末尾、
  默认显示），不会把页面弄空。
- 顺序用 `ModuleSlot` 的 flex `order`（页面根是 flex column），隐藏时整个槽不挂载；
  隐藏模块的 `useDataset` 以 `enabled: false` **不订阅、不读缓存**。
- 面板 portal 到 `document.body`（页根的 container-type 会裁 fixed 后代），主题变量同时
  声明在面板与遮罩上。

## 5. 验收

```bash
pnpm --filter dsh-invest-market exec vitest run          # 单测（layouts / tabs / modules）
DSH_E2E_PATH=e2e/market pnpm run e2e:run                 # 真实 DSH 页面 + 截图
```

e2e 覆盖：十个 tab 与默认落点、全球三区域、A 股三段、港股/美股/期货/黄金四个报价板、
ETF/可转债/加密货币三个榜单、拖拽/触控板/键盘翻页、粘滞与
视差几何、部分覆盖页的缺口说明、缺口页不转圈、全部分类索引与切换、详情返回停在
A 股、指数详情（腾讯 K 线 + facts）、全球指数（有图 / quote-only）、行情设置的隐藏与恢复、
ETF 详情（`market:etf` + 腾讯 K 线 + 持仓）、深色主题、720px/390px 窄栏，
以及全球指数的宽度分档（侧栏与手机三格一行、全屏三区域并排、中宽上下叠）。截图逐张人工看一遍，不只看断言通过。

## 6. P2（本轮不做）

- A 股二级 tab（大盘 / 板块 / 个股）与截图里的快捷入口（选股/打新/ETF基金/热榜）：
  依赖不存在的一级页或 dataset。
- 资金流向 / 涨停池 / 北向模块：dataset 已有（`eastmoney:capital-flow`、
  `eastmoney:limit-up`、`ths:northbound`），但 A 股页已经四块，塞进去需要重新编排。
- `useDataset(active)` 隐藏页暂停：现在只有 6 个真实页、共享 `sina:global` 一条 key，
  订阅规模与旧单页相当；等某个分类接上重 dataset 再加。
