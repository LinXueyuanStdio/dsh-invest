# 04 · 自选与标的目录：让新市场出现在表格、筛选和分组里

> 自选不是“另一个行情入口”。它读的是同一份 `HostFeed`，身份是 `venue:TICKER`。
> 新增市场时，自选层最容易漏的是**目录/资产类别/交易所列表**，而不是报价本身。

## 1. 自选身份与行情链路

文件：`host/watchlist/feed-quotes.ts`

- 文档里的 `BINANCE.HOST:BTCUSDT`、自选里的 `binance:BTCUSDT` 都经
  `parseInstrument(raw)` 折成 `{ venue, ticker }`：
  - venue 小写、去掉 `.host`；
  - ticker 原样（上游语义）；
  - **裸 `BTCUSDT` 不合法**：端点必须由标的携带，没有全局默认源可以补。
- 行情读取走 `runtime.feed.bars`（HostFeed），不是浏览器 fetch。
- 读 1m + D；D 必须给显式窗口 `[today-DAY, today+DAY]`、`limit:3`，用来拿
  今日 OHLC/volume 与 D-1 前收。
- `amount` 优先用 `quoteVolume`；没有才 `volume × price`（近似），并在语义上标清。
- 失败/过期 → `stale/status`，不编价格。

**新增市场自检**：

- [ ] 新 venue 至少支持 `1` 与 `D`（或明确不声明并在 UI 说明）
- [ ] 日线窗口/limit 语义与上游一致
- [ ] D-1 前收能取到；取不到时 `pct` 不伪造 0
- [ ] `quoteVolume` 币种与 `$` 展示一致
- [ ] `venue:TICKER` 在 `parseInstrument` 下能还原

## 2. symbol 目录 / “+” 批量加入

文件：`packages/dsh-invest-watchlist/src/client/components/add-symbol-dialog.tsx`

当前实现（真实、但**只针对 Binance**）：

- 打开时请求 `https://data-api.binance.vision/api/v3/exchangeInfo`，筛
  `status === 'TRADING' && quoteAsset === 'USDT'`；
- 标的身份固定 `binance:${ticker}`；
- 右侧 venue 行硬编码：
  - `binance:${ticker}`（BINANCE SPOT）
  - `coinbase:${base}-USD`（只对 majors）
  - `hyperliquid:${base}`（只对 majors）
- 资产类别 tab 目前只有 crypto 有数据；股票/CME/外汇/大宗商品是真实空列表。
- `watchlistIds` / `existingIds` 用于已加入勾选/禁用。

新增市场必须做的选择：

### A. 如果只是“把该市场已有标的加进自选”

最少改：

1. 目录来源：把 exchangeInfo 的 Binance 固定请求改成**按 provider 的目录**；
   如果暂时没有统一目录，至少保留“手动输入代码”并可加 `venue:ticker`。
2. `venuesOf(symbol)` 增加新市场的 instrument 映射（ticker 规则见 03）。
3. `existingIds`/`watchlistIds` 的 id 规则与新 venue 一致。
4. 右侧 venue 行显示 `VENUE` + `SPOT/PERP`，不要复用 Binance 行情给别的 venue；
   没有 quote 的 venue 显示 `—`（当前已按这个原则）。
5. 资产类别 tab 的计数/空态：不要伪造股票数据。

### B. 如果要像参考图一样“全市场多资产”

需要先有：

- 一个**统一 symbol 目录服务**（host 路由或 provider plugin），返回
  `{ venue, ticker, assetClass, name, base, quote }`；
- 每个市场的 ticker 映射；
- 分页/搜索/限速；
- 资产类别与交易所筛选的元数据。

当前没有这个服务；不要在客户端硬编码几十个股票代码来“看起来有”。

## 3. 筛选 / 分组 / 资产类别

文件：

- `packages/dsh-invest-watchlist/src/client/grouping.ts` 的 `CRYPTO_VENUES`、
  `assetOf`、`marketOf`；
- `watchlist-surface.tsx` 的 `assetOf/marketOf/venueOf` 过滤；
- 自选工具栏筛选菜单的资产类别/交易所/市场类型。

当前规则（硬编码）：

```ts
CRYPTO_VENUES = { binance, coinbase, hyperliquid }
assetOf: crypto venues → crypto; fx → fx; 其余 → stocks
marketOf: hyperliquid → perp; 其余 → spot
```

新增市场：

- 如果它是 crypto/spot/perp：把 venue 加进 `CRYPTO_VENUES`，并明确 market type。
- 如果是股票/期货/外汇：**不要**让它默认落进 `stocks`；需要扩展
  `assetOf` 的判据（最好改成 provider 元数据/目录字段，而不是再加一个 if）。
- 自选筛选菜单目前从 `document.items` 动态列 venue，所以新 venue 会自动出现；
  但资产类别 tab 需要正确分类。
- 行模式/Group（`groupby`）也复用同一套 `assetOf/marketOf`；改了这里，
  分组标题和筛选一起生效。

**建议**：把 `assetClass`/`marketType` 变成 instrument 元数据（provider 目录或
listing 字段），而不是在 `grouping.ts` 里维护第二套 venue 列表。当前为了快速
交付用了硬编码，新市场至少要在 `grouping.ts` 的同一处集中加。

## 4. 表格列与详情

- 价格/涨跌/24H 成交额/走势/状态都来自 `WatchlistQuote`，新市场只要 quote 正确，
  表格自动显示。
- 详情面板的 `quoteStatusOf`/`asOf` 决定“实时/延迟/过期”；新市场如果只有日线，
  不能标实时（`stale`）。
- 图标：`watchlist-surface` / `add-symbol-dialog` 的 AssetMark 是本地 SVG/首字母，
  不依赖外部 CDN。新市场如需真实 logo，放本地资源/内联 SVG，不要引 CDN。
- 列“24H 成交额”用 `amount`；如果新市场的 `amount` 不是 24h（例如日线），
  列名/语义要改或隐藏，不能假装。

## 5. 长列表 / 虚拟化

新增市场不应改变行数模型。自选支持 0/1/1234/10k；新增 venue 只影响每行的 quote
读取（可见窗口批量取），不要为“新市场”单独拉全量/轮询。检查：

- `setQuotesVisible` 仍只取可见窗口；
- 10k 行 DOM 仍 < 60；
- 新市场失败不会阻塞其它行的 quote（按 instrument 隔离）。

## 6. 自选层验收

- [ ] 能通过 `venue:TICKER` 加入，表格出现；重复添加被拒/提示
- [ ] 1m/D 读取与 stale 状态正确；不伪造前收/成交额
- [ ] 点行 → 图表 `.HOST` 切换（独立 tab 与投资侧栏都验证）
- [ ] 筛选：资产类别/交易所/市场类型/仅置顶对新 venue 正确
- [ ] 分组：Venue/Asset/Market 的 section 标题正确；聚合不误合并不同资产
- [ ] 批量加入：目录/venue 映射/已存在勾选正确
- [ ] 10k 长列表不回归
- [ ] e2e 覆盖“加入 → 有价 → 点行切图”（真实 provider）
