# 标的详情 tab 目录

所有 tab 由 `dsh-invest-market` 通过 `detail-tabs/*` 注册；provider 只提供 dataset。
每个 tab 的渲染统一走 `DetailTabFrame`（loading / ready / empty / error+retry），
数据统一走 `useDetailSources`（按顺序回退，`empty` 是合法终态）。

## 已实现

| tab id | 模板 | dataset | 回退顺序 | 说明 |
|---|---|---|---|---|
| `market:constituents` | `index` / `market:board` | `eastmoney:index-constituents` / `board-members` / `cnindex:csi|cni` / `sina:index-constituents` | 东财 → 中证 → 国证 → 新浪（新版 JSON 一次全量，HTML 分页仅回退） | 滚动加载（初始 100 行 + 底部预取）；权重 + 可见块行情；点行压进标的详情页 |
| `market:index-valuation` | `index` | `cnindex:index-valuation` | 单源（中证） | PE1/PE2 + 股息率 |
| `market:related-etfs` | `index` | `eastmoney:related-etfs` | 单源（Lixinger tracking-fund） | 只保留 ETF；需要 `LIXINGER_TOKEN`；点行开 ETF |
| `market:sectors` | `stock` / `etf` | `eastmoney:stock-sectors` | 单源 | 所属行业/概念；点行开板块 |
| `market:fund-flow` | `stock` / `etf` | `eastmoney:stock-fund-flow` | 单源 | 日频主力/超大/大单 |
| `market:research` | `stock` | `eastmoney:stock-research` | 单源 | 标题外链 + 机构/评级/日期 |
| `market:ownership` | `stock` | `eastmoney:stock-ownership` | 单源，五段并行 | 龙虎榜/两融/股东户数/分红/大宗；单段失败保留其它段 |
| `market:etf-holdings` | `etf` | `eastmoney:etf-holdings` / `fmp:etf-holdings` | 按 venue | A 股 ETF 走天天基金 F10（叠 `tencent:quotes`），美股 ETF 走 FMP（无报价列）；与成分股共用名单 |
| `market:options` | `etf` | `sina:option-chain` | 单源 | 50/300/500/科创50ETF 近月 call/put |
| `market:global-quote` | `market:quote` | `sina:global` | 单源 | 全球资产只读报价，不画 K 线 |

## 名单版式（成分股 / ETF 持仓）

两个 tab 共用 `detail-tabs/constituent-list.tsx`，版式取自自选列表：

- **两行身份**：名称（12.5px / 500）在上，代码 + 市场短名（10px 等宽）在下；
  名次在最左，权重（数值 + 相对最大权重的 2px 条）与可见块行情在右，行尾箭头表示可点。
- **可见块行情**：A 股名单在权重之后叠「现价 + 涨跌幅」（成交额进 `title`），
  颜色沿用红涨绿跌。数据来自 `tencent:quotes`，**当前可见的一块最多 100 只、一次请求、5s 轮询**；
  不是逐行请求，也不是整份名单一次请求。美股 ETF 持仓暂时没有批量报价源，不画这一列
  （宁可少一列，不摆一屏 `—`）。
- **搜索**：行数 ≥ 30 才出现（十只持仓配搜索框只是噪音），按名称/代码过滤，
  过滤后仍显示原始名次；空结果有可断言文案。
- **滚动加载**：初始 100 行；底部哨兵进入「距底 800px」就预取下一块，一直往下能
  看完整个名单。底部保留「加载更多」按钮，给没有 `IntersectionObserver` 的宿主、
  键盘与读屏用户一个显式入口。`empty` 是合法终态，不再请求下一个来源。

名单本身仍走 `useDataset` + `DatasetCache`：第一次拉到整份载荷后写进宿主
`$DSH_HOME/invest/market/datasets.sqlite`（浏览器另有一份 localStorage 同步镜像），
重开页面先吃缓存、再等推送。滚动加载是**客户端**在这份整帧上切片，不是服务端分页 ——
2233 行的东财载荷约 130KB，低于缓存单条 256KB 的上限；真正需要再打一次网络的只有
当前可见块的批量报价。

点击行为按详情变体分：

| 变体 | 行为 |
|---|---|
| `page`（整页详情） | `deps.openInstrument` 压进页面栈；返回回到指数/ETF 页 |
| `pane` / `dock`（浮层、自选详情） | 没有栈可压，退回 `ctx.openSymbol` 原地换标的 |

身份映射：A 股成员 → `tencent:sh|sz|bj<code>`（北交所不再被推成深市）；
美股 ETF 持仓 → `fmp:<TICKER>`（没有 FMP Key 时详情页自己说不可用）。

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
