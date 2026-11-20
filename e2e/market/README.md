# e2e/market —— 行情页

| 故事 | 用户轨迹 | 关键断言 | 截图 |
|---|---|---|---|
| US-17 | 打开投资 tab → 点导航「行情」 | 十个分类 tab、默认「全球」；三个区域指数与至少一条真实报价；已挂载页都离开 loading；`data-scrolled=false` | `market-global.png`、`market-news.png` |
| US-17（A 股） | 点「A 股」→ 依次点「大盘/板块/个股」 | 三段各有自己的分区：大盘（指数/脉搏/资金）、板块（热点/热门板块）、个股（涨停池/排行）；指数价有数字；三段各截一张 | `market-a-share.png`、`market-capital.png`、`market-sectors.png`、`market-limit-up.png`、`market-movers.png` |
| US-17（手势） | 在翻页区拖拽 / 触控板横滑 / 键盘 Home | 三种手势都能切 tab；触控板一次手势只翻一页 | — |
| US-17（粘滞视差） | 520px 矮视口 → A 股「个股」段滚动 | 分类条贴根顶（≤1px）；`data-scrolled=true`；页头 `transform≠none` 且 `opacity<0.2` | `market-scrolled.png` |
| US-17b | 点港股 / 期货 / 黄金 | 只画现有资产（1/2/1 条）；缺口说明可见（长桥凭据 / 内盘期货 / 贵金属） | `market-hk.png`、`market-futures.png`、`market-gold.png` |
| US-17b | 点加密货币 / ETF / 可转债 | 缺口页有可断言的「没有数据源」与 provider 名；不转圈、不报错 | `market-crypto.png` 等 |
| US-17b | 点「全部分类」 | 九行索引、三档覆盖度徽标；点一行切过去 | `market-all.png` |
| US-17c | A 股点指数卡 → 详情 → 返回 | 详情是面板内整页（无窗口级 overlay）；返回仍停在 A 股 | `market-index-detail.png` |
| US-17c | 整页刷新后再开 A 股 | 第一帧先画缓存（无骨架），指数价立刻有数字 | `market-reload.png` |
| US-17c | 相关 ETF（需要 `LIXINGER_TOKEN`） | 真实 Lixinger 返回 ETF 列表；无 token 跳过 | `market-related-etfs.png` |
| US-17d | 深色主题 | 全球页与 A 股页都还分得清 | `market-dark-global.png`、`market-dark-a-share.png`、`market-dark-pulse.png` |
| US-17d | 720px / 390px | 分类条横滑（390 时 `scrollWidth>clientWidth`）；页面不被撑宽；刷新按钮在视口内 | `market-narrow.png`、`market-phone.png` |

真实数据来自腾讯（A 股指数/成交额）、新浪（全球七资产）、东财（横截面/资讯）。东财
`push2` 在部分网络下会失败，所以断言只看「页面与至少一条行情」；失败分区显示可重试
说明，这是正常降级。

版式不变量（粘滞/视差/只有一根纵向滚动条）与分类覆盖矩阵见
[`docs/market/13-market-layout.md`](../../docs/market/13-market-layout.md)。
