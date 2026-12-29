# 金融模型与边界审计

审计起点为 main 上的 a2857bada。行号指该版本，路径省略核心包的
`packages/dsh-invest/src/`。本地没有被忽略的架构编号篇，以下以源码、包内
AGENTS 和行为测试为据。此表记录改前风险，不能用作迁移完成证明。

| 次序 | 真源 | 适配边界与重复实现 | 风险与处理 |
| --- | --- | --- | --- |
| 1 | `shared/market/ids.ts:35–56` 的 InstrumentId、ListingId 是不透明实体与挂牌 id。路由使用 `shared/invest/identity.ts` 的 InstrumentParts、marketKey、instrumentRefKey | `shared/invest/vela-symbol.ts:14` 解析外部输入。图表 `client/chart/host-provider.ts:628,677,838,996` 手拼 Vela 串。脚本 `host/script-market.ts:23,36` 两次写含市场的 Pine tickerid | Vela 只认 provider 和 ticker，市场随文档事实传。Pine 跨品种必须保留 market 和 ticker 内的结算段。统一走各自的现有出口。检查同 ticker 不同市场的缓存隔离。 |
| 1 | `shared/trading/types.ts:429,569` 的订单结构和比较键，`shared/trading/executor-id.ts:36` 的执行器 id | 执行模式、账户与会话从结构字段和账户关联读取。订单比较键会移除标点，行情键保留 ticker 原文 | 比较键不可用于行情、持久实体或反解账户。回测的 session 交易时段也不代表执行会话。不改订单匹配和风控。 |
| 1 | `shared/invest/manifest.ts:48` 的 SymbolRow，`host/catalog/sources.ts:118` 的目录投影，`shared/invest/catalog.ts:452` 的 slot | `client/symbol-catalog.ts` 的 resolveSymbolListing 只有测试引用。行情 `packages/dsh-invest-market/src/shared/board-scenes.ts:53` 行可带 market，新浪 `src/host/datasets.ts:1807` 未保留交易所。行情 instrument-link、ETF hero 和新浪 rankings 各猜场所 | 保留显式市场优先级。目录没有全局挂牌映射，不能把模糊搜索当精确身份。将必要的代码规则集中并限制适用品种，消除无调用者的猜测分支。 |
| 2 | `shared/invest/identity.ts` 的 ContractSpec 与 SeriesKey，`shared/lake/driver.ts:254` 的 InstrumentFile，`packages/core/dsh-invest-executor/src/order-form.ts:48–96,230` 的数量、价格和结算条款 | `host/lake/instrument.ts:41` 验证元数据，`packages/client/dsh-invest-executor-ticket/src/order-form.ts:6` 按方向和乘数算单份名义值。OrderFormTicket.unitOf 另猜币名。图表和 script-market 分别取 tick 倒数并取整 | tick、数量步长、最小申报量、精度和乘数独立。线性每张按基础数量乘价格，反向每张按报价面值，结算币独立。缺价格、方向或乘数不能填 0 或 1，合法零值按字段保留。避免把结算段当计价币、把 2.5 的倒数取整为 0。 |
| 3 | `shared/market/time.ts:34`、`shared/invest/timeframe.ts`、`shared/venue-clock.ts:145,194`、`shared/venue-session.ts:208,293` | `host/catalog/daily.ts:155` 调度与 `host/lake/market.ts:154,258` 覆盖窗口各算当地时间。feed 聚合见 `host/feed/aggregate.ts:40,65`，`host/invest/project.ts:60` 透传 closeTime。图表 previous-close 与 host-provider 重算日线日期，报价 `host/quotes/bar-quotes.ts:173` 说明 UTC 零点日线语义 | 交易日标签与真实盘中瞬间分开。纽约当天 UTC 零点日线会被错当昨天，昨收缓存还漏 market。按 venue clock 选交易场，覆盖休市与开市。湖的显式日历、连续市场和扩展时段不可互换，不重做 #33。 |
| 3 | `host/backtest/index.ts:611` 调用 scriptMarket，`packages/dsh-invest-pine/src/host/provider.ts:19,135` 优先显式 closeTime、按窗口截断次级序列 | 本地文件缺周期时回测用前两根间距；`host/lake/instrument.ts:5` 复权元数据只透传。SeriesKey.adjust 和脚本 ScriptSeries、浏览器 HistoryIdentity 并非一一对应 | 周末跨日不能推出周期。无复权字段不等于已复权。扩展缓存键、文件和公共请求前须明确复权、知识时间及兼容口径，避免重算历史或引入前视。 |

## 身份基线逐项核对

- parsing 5 条。自选 TradingView 为外部导入协议，browser 两条为 IPv6。目录 splitCatalogSymbol 实际取最后一个冒号之后的串，可能把 CCXT 结算币错当 base。票据 FX 从已是源侧 ticker 的字段再次切冒号。
- shape 16 条。paper 两条为 ETF 交收约束，保留。自选一条为北交所展示，另有一份交收词表。核心两条为目录比较和 paper 报价去前后缀。行情八条包括 ETF hero、ETF 跳转、旧成分股函数、三处代码提取、转债两条。东财一条为指数榜，新浪两条为转债跳转。优先使用来源所给交易所和明确的产品类别，保留有依据的市场特例。
- template 0 条。旧判据仅查 instrumentId 赋值，漏掉 tickerid。现有 `tests/build/instrument-identity.spec.ts` 已有部分扫描，未对真实仓库执行完整 CLI。CLI 的 Set 比较漏同文本复制，失效条目只告警，写入命令可直接扩大基线。应把完整检查接入 CI，禁止自动纳入新增项。
