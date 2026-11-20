# Changelog

## 2026-11-20

- **行情页按内容重排版式**：全球市场是一条横向报价带；分时面积图并入 A 股指数卡
  （不再单独占一个分区）；涨跌家数与成交额共用脉搏区（比例条 vs 日频柱）；个股排行
  按方向色分成四种榜单，板块热点用行内热度带（开方压缩，别让一个异常值压平其余）；
  资讯头条导语化、快讯改成时间轴。六个分区各带 `data-section`，容器查询按
  7/4/3 格、4/2/1 列收窄。
- **点开标的详情改走核心页面栈**（与首页卡片详情同一条路）：详情留在投资面板里、
  带返回键与 Esc 退出，对话区与侧栏都还在；旧宿主没有 `pages` 时退回窗口级浮层。
  新增 `market:instrument` 页，把卡上已有的报价 hint 带进详情首屏。
- 全球资产 quote-only 详情补日内区间条与「只有报价、没有 K 线」的说明。
- 新增：详情页指数成分多来源回退（东财/中证/国证/新浪）、指数估值、个股所属板块、
  资金流、研报、资金与股东、ETF 持仓、ETF 期权链、全球资产 quote-only。
- 新增：指数/板块/全球资产可点；板块与全球资产使用 `market:board` / `market:quote`
  模板；指数卡改开 `eastmoney.index`，图表走 `push2his`。
- 新增：详情 tab 统一四态外壳与多来源回退原语；大名单默认 200 行。

# Changelog

## Unreleased

- 行情页可点进标的详情：指数卡走 `index` 模板、个股榜行走 `stock` 模板；详情页新增
  「成分股」tab（`ctx.invest.instrumentDetail.slots` + `eastmoney:index-constituents`），
  点成分股在同一个详情实例里切标的。沪深指数会藏掉核心的资讯/简况/盘口 tab，避免
  把 `sh000001` 当成个股 000001；全球资产/板块热点/资讯仍不可点。
- **重开页面不再空白/加载中**：九个分区的每一帧都落进宿主 SQLite
  （`$DSH_HOME/invest/market/datasets.sqlite`，`GET/PUT /dsh-invest-market/cache`），
  并用 `localStorage` 同步镜像在第一次渲染就画出来；WS 新帧到了就地更新。
- 空态与失败也作为终态缓存：重开时直接画「暂无数据 / 可重试的失败」，不重新空等 12 秒。
- **补齐每个分区的状态面**：`cached`（上次数据）/ `stale`（旧数据，保留画面 + 重试）/
  `empty`（暂无数据 + 解释）/ `closed`（休市、午间休市、未开盘）/ `unavailable`
  （单个标的缺失；全球资产按当地日期判断休市）/ `loading` / `error`。
- 分区标题旁的状态条与重试入口；休市时数据照常显示并说明「最近一次数据」。
- 分组渲染对缓存里的旧形状失败开放：缺 `quotes`/`series`/`points` 等字段按空态画。

## 0.1.0 - 2026-11-18

0.1.0 从未发布到 registry；这里合并了原 `Unreleased` 的成交额口径迁移，发布任务按
这一版直接落日期即可，不需要再升版本。

- **两市成交额改读日频序列**：`tencent:turnover` 的载荷现在只有
  `{ points: [{ date, amount }] }`。脉搏区从最后两个交易日自己算变化，标签改成
  「最新交易日 / 上一交易日」，去掉「今日累计 / 上一交易日同期 / 同一分钟」的旧口径；
  空序列画「暂无数据」而不是 `0.00`，并写明盘中最后一根是部分成交额。
- 首个版本：投资 tab 里的「行情」一级页面（`ctx.invest.nav`，不是第二个右侧栏 tab）。
- 数据全部来自 dataset 推送：`sina:global`、`tencent:index-quotes`、`tencent:turnover`、
  `eastmoney:breadth` / `movers` / `hotspots` / `trends` / `headlines` / `flash`。
- 每个分区独立 loading / empty / error / retry；页面头部一键重订阅全部 dataset。
- 双语字典、`.dsh-invest-market-*` 作用域样式、容器查询（窄栏自动收成单列）。
