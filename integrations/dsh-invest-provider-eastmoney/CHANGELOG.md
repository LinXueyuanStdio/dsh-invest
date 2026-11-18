# Changelog

## Unreleased

- 新增 `dataset` 面（`ctx.invest.provideDatasets`）：`eastmoney:hot-stocks`（涨幅榜）、
  `eastmoney:hot-sectors`（行业板块）、`eastmoney:limit-up`（涨停池，含连板/封单/封板时间）、
  `eastmoney:capital-flow`（主力净流入榜）。四个共用一个串行闸（≥1.1s），因为东财按 IP 风控；
  `limit-up` 的 `date` 缺省按北京时间取今天。
- 榜单不翻页、不补默认值：`data:null` 折成 `not-covered`（非交易日），`diff` 结构变化折成
  `upstream-error`，空数组就是空数组。

## 0.2.0 - 2026-11-16

- 增加 `locale/en.json` 与 `locale/zh.json`:插件页「包含的组件」里这一行的开关标题与
  说明改成可读文案(缺元数据时 DSH 会回退成包名)。

- 详情面板扩到**场内 ETF**（代码段 5/15/16/18）：
  - `profile` 返回基金资料（基金概况/费率/规模/折溢价），不复用公司 F10；
  - `depth` 返回东财行情快照五档（份为单位，`Asia/Shanghai`）；A 股盘口仍由腾讯
    provider 负责，本 provider 对 A 股的行为不变；
  - ETF 新闻沿用同一个东财搜索端点（按代码检索）。
- 注册 `eastmoney:stock` 详情 provider：A 股个股新闻与 15 段 F10
  （公司概况/发行/板块/题材/财务/预测/观点/股东/分红/主营/评述/公告/简介/
  经营范围/特色指标）；东财请求串行 1s + 抖动，可选段失败降级为 `warnings`。
- 声明 A 股交易时钟（`Asia/Shanghai`，09:30–11:30 / 13:00–15:00）；并声明 2026 年沪深交易所休市日。


## 0.1.0

- 首个版本：注册 venue `eastmoney`（场内 ETF）。
- 目录：`clist` 四个场内基金板块（沪/深 ETF、沪/深 LOF），`type: etf`，
  只收场内基金代码段。
- K 线：东财 `kline/get` 前复权，支持 `1/5/15/30/60/D/W/M`。
- 形状不对的 ticker 在请求前折成 `not-covered`，不打上游。
