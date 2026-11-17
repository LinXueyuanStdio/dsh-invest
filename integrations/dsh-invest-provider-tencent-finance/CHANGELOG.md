# Changelog

> **历史迁移说明**：下文提到的五个旧注册面（`investSources` / `investExecutors` / `investExchanges` / `investLakeVenues` / `investDetails`）**已删除**（M5），现为 `ctx.invest.provideVenues` + manifest 切面；条目保留以记录当时版本。

## Unreleased

- **日线主备回退**：腾讯 WAF 在 `ifzq.gtimg.cn` / `web.ifzq.gtimg.cn` 之间来回切
  （11-16 与 11-17 正好相反），日线固定写一台就会整条链路 501。现在按主/备回退、
  记住可用主机，501/403/网络错误换另一台，429/4xx 照旧按原样报错。
- **目录声明 `caps.names`**：排行榜每行都有中文简称；有行情湖的源在湖里只有代码时，
  据此改走目录切面，选标的与自选不再显示纯代码。
- **湖的 `instrument.json` 带上中文简称**（`name`），目录与 K 线同一份来源。

## 0.2.0 - 2026-11-16

- 修复新股 / 次新股的日线图只剩 1 根 K 线：图表回溯分页请求上市日之前的窗口时，
  腾讯返回合法包络 + 空 K 线数组，此前被当成 `upstream-error`（502），把已画出的
  整批 K 线一起丢掉。现在用同一包络里的 `qt.<symbol>` 区分「代码不存在」（仍是
  可读错误）与「该区间没有交易日」（正常的空结果）。

- 增加 `locale/en.json` 与 `locale/zh.json`:插件页「包含的组件」里这一行的开关标题与
  说明改成可读文案(缺元数据时 DSH 会回退成包名)。

- 向 `investDetails`（已删除） 注册 `tencent:depth`：A 股五档盘口 + 快照统计；
  首次用 `fqkline` 取 UTF-8 名称与第一屏，轮询 `qt.gtimg.cn`；科创板量按股、
  其余按手归一。数据只在面板可见时轮询。
- 声明 A 股交易时钟（`Asia/Shanghai`，09:30–11:30 / 13:00–15:00）；并声明 2026 年沪深交易所休市日。


## 0.1.0

- 首个版本：向核心 `investSources`（已删除） 注册 venue `tencent`。
- A 股 / 指数日、周、月 K 线（前复权），分钟线 `m1/m5/m15/m30/m60`。
- 标的归一化：`600519` → `sh600519`、`000001` → `sz000001`、`430047` → `bj430047`；
  显式 `sh000001` 保留为上证指数。
- 形状不对的 ticker 在请求前折成 `not-covered`，不打上游。
- 标的目录：`Venue.symbols` 分页读取腾讯 `getBoardRankList`（约 5500 只 A 股），
  图表「搜索全部标的」能搜到中文名；股票用裸 6 位代码，指数保留前缀。
- 行情湖：注册 `investLakeVenues`（已删除） 驱动 `tencent/stock`，只回填日线 `1d`，
  当天 15:00 CST 收盘后即可入库。
