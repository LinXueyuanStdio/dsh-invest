# 金融模型与边界审计

审计起点为 main 上的 a2857bada。行号指该版本，路径省略核心包的
`packages/dsh-invest/src/`。本地 checkout 缺少 Git 忽略的 docs/architecture 编号篇，以下以源码、包内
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

## 本次已落地

| 范围 | 现在的真源和消费入口 | 保留的边界 |
| --- | --- | --- |
| 标的与挂牌 | `shared/invest/identity.ts` 管理市场键与结构化引用。`shared/invest/vela-symbol.ts` 解析 Vela 输入。图表 getSymbolInfo、getBars、subscribe 共用当前挂牌事实，`host/script-market.ts` 的 Pine tickerid 保留市场和结算段。 | 实体 InstrumentId 不从行情键生成。Vela 原生串没有市场轴，须另传市场。搜索打分、账户、执行器和会话 id 均不能反解为挂牌。 |
| 股票与基金 | `shared/market/ashare.ts` 经纯入口 dsh-invest/identity 供行情详情、自选、模拟盘及相关 provider 共用。删除 ETF、转债、交收词表和成分股跳转中的重复规则。东财指数从榜单声明取交易所。 | 仅在已知产品类型下使用规则。股票 92 段归京，11 和 12 开头的转债分别按沪、深处理。交收沿用模拟盘原有保守判据，159 段需有名称证据。商品、指数与同号股票不能通用。 |
| 合约 | CCXT 的 `src/host/venue.ts` 读取上游方向与结算币，市场键交给 marketKeyOf，反解走 marketOfKey。`shared/lake/market-type.ts` 统一驱动声明匹配、取数守卫与湖检索。小数行权价按序列化结果原样往返。 | 粗市场声明仍用于湖目录和覆盖，不能当完整条款。unknown 仅表示未知。CCXT 仍不注册缺合约信息的交割及期权市场。 |
| 数量与精度 | 现有 InstrumentFile 约束驱动输出，`host/lake/instrument.ts` 负责文件解码。删除 CCXT、币安两个本地解码副本。CCXT 的 instrumentSpecOf 区分小数位与实际步长，供湖、模拟盘和执行器使用。币安 `src/host/parse.ts` 的 exchangeIncrements 给行情及湖读普通委托过滤器。 | minQty、stepSize、tickSize、精度和 contractSize 独立。币安 MARKET_LOT_SIZE 等执行限制留在执行面。规格未知时沿用 OrderForm 的 minQty / step 为 0 的约定。非有限价格、无效乘数和未知方向不用于票据估值。 |
| 币种与展示 | `shared/invest/catalog.ts` 的 symbolAssetsOf 优先结构字段，只补明确的交易对。图表与脚本共用 velaSymbolFacts，只有能精确还原 mintick 才写 minmove/pricescale。CCXT 读取计价币失败时不生成表单。 | SQLite 搜索列可回填 ticker，不能据此设置基础币。图标保留 CDN 文件名后缀处理。票据缺基础币名时显示“币”或“基础货币”。结算币与计价币独立。 |
| 交易日 | `shared/venue-session.ts` 的 recentSessions 决定交易场，`shared/invest/intraday.ts` 统一日线标签和昨收查找。纽约 UTC 零点按交易日标签读取，盘中时刻按当地时区读取。图表逐标的时钟按市场隔离。 | 图表休市时展示最近一场，昨收再往前一场。模拟盘按分钟所属日期找前一场。已声明 24x7 的模拟盘按相邻自然日读取，未声明时钟的连续市场维持原路径。未改 #33 的日历数据。 |

### 自动检查和验证

- `.github/workflows/ci.yml` 在插件检查中执行 `node scripts/gates/identity-parsing.mjs`，比较 PR 基点或 push 前提交的三份基线。parsing 从 5 降到 3，shape 从 16 降到 0，template 维持 0。剩余是 TradingView 导入和两条 IPv6 解析，原因写在基线中。原有两处未经登记的 Pine 串出口合并为一处明确边界。
- 门禁检查源码行和调用白名单，不能证明任意动态拼接不存在。上游协议、行情图标文件名、测试契约的独立期望键各有自己的边界。新增规则覆盖重复例外、市场键切分、常见合约模板和 A 股规则复制。
- `tests/host/catalog/search.spec.ts` 离线写入 SQLite 并从 venueSymbolsOf 验证沪股、ETF、港美股、加密现货、线性和反向永续。`tests/host/script-market.spec.ts`、`tests/client/chart/host-provider.spec.ts` 验证跨品种和价格比例。`tests/client/chart/previous-close.spec.ts`、`tests/host/trading/paper-online.spec.ts` 验证正常场、缺失日线、休市和跨市场隔离。provider 用例使用合成的 exchangeInfo 和 CCXT 市场表。

### 仍需决定的语义

1. **缺交易规格时怎么办**。币安 `src/host/binance-coinm-paper.ts` 的 DEFAULT_CONTRACT_SIZE 仍为 100，CCXT `src/host/paper.ts` 的 riskNotional 有线性乘数 1 的回退，`packages/core/dsh-invest-executor-paper/src/cash-paper.ts` 的价格笼子有 0.01 回退。新委托是否在规格缺失时拒绝，以及已有持仓是否只读并继续使用存档值，需要一起裁定。未改这些风控、结算和存档策略。
2. **历史序列的可重现性**。`host/backtest/index.ts` 对无周期文件仍从前两根间距推断周期。应决定是否拒绝缺周期的文件、未声明复权时采用何种口径，以及 adjust 和数据可知时点是否同时进入脚本请求、历史键和文件元数据。旧数据缺这些字段时如何读取或重建也需明确。本次未重写历史。
3. **后续验证范围**。`packages/dsh-invest-pine/src/host/provider.ts` 仍有 contract replay 的 tick/currency 覆盖、缺量补零以及 closeTime 缺失时的推算。catalog 调度、湖覆盖、长短交易日和扩展时段的窗口算法尚未合并。其他 provider 的交易协议、订单比较键与全部 UI 搜索别名仍需按实际入口逐项核查。
