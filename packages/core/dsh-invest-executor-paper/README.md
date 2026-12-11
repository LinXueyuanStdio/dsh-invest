# dsh-invest-executor-paper

现金账户（股票 / ETF / 港股）模拟盘的通用撮合与账本，按 `TradingExecutor` 契约实现。
provider 通过 `CashPaperRules` 注入交易所规则，通过 `instrumentOf` / `barOf` / `metaOf`
注入自己的标的解析与行情读取；本包不 value-import 核心。
