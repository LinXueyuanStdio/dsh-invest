# dsh-invest-provider-yahoo

Yahoo Finance 的多市场 K 线、批量报价和公司行动数据。18 个行情入口均提供静态搜索目录与自选报价，无需 API Key。

| venue | 市场 | 标的写法 | 时钟 |
|---|---|---|---|
| `yahoo.us` | 美股 | `AAPL` / `BRK-B` | America/New_York |
| `yahoo.hk` | 港股 | `0700.HK`（4 位） | Asia/Hong_Kong |
| `yahoo.cn` | A 股 | `600519.SS` / `000001.SZ` | Asia/Shanghai |
| `yahoo.jp` | 日股 | `7203.JP` / `7203.T` | Asia/Tokyo |
| `yahoo.kr` | 韩股 | `005930.KS` / `005930.KQ` | Asia/Seoul |
| `yahoo.tw` | 台股 | `2330.TW` / `6488.TWO` | Asia/Taipei |
| `yahoo.in` | 印度股 | `INFY.IN` / `INFY.NS` / `500325.BO` | Asia/Kolkata |
| `yahoo.eu` | 欧元区代表股 | `ASML.AS` / `IFX.DE` / `SU.PA` | Europe/Paris |
| `yahoo.index` | 美股指数 | `^GSPC` / `^DJI` / `^IXIC` | America/New_York |
| `yahoo.index.world` | 全球指数 | `N225.JP` / `HSI.HK` / `FTSE.UK` / `GDAXI.DE` / `FCHI.FR` | 后缀分派（JP / HK / UK / DE / FR / US） |
| `yahoo.ca` | 加拿大 | `RY.TO` / `SHOP.TO` | America/Toronto |
| `yahoo.au` | 澳大利亚 | `BHP.AX` / `CBA.AX` | Australia/Sydney |
| `yahoo.uk` | 英国 | `SHEL.L` / `AZN.L` | Europe/London |
| `yahoo.sg` | 新加坡 | `D05.SI` / `O39.SI` | Asia/Singapore |
| `yahoo.br` | 巴西 | `PETR4.SA` / `VALE3.SA` | America/Sao_Paulo |
| `yahoo.ch` | 瑞士 | `NESN.SW` / `NOVN.SW` | Europe/Zurich |
| `yahoo.fx` | 外汇 | `EURUSD=X` / `USDCNY=X` | UTC 工作日近似 |
| `yahoo.crypto` | 加密货币 | `BTC-USD` / `ETH-USD` | 全天 |

周期支持 `1m / 5m / 15m / 30m / 1h / 1d / 1w / 1M`。图表沿用 Yahoo OHLC，不额外复权。
日、周、月线分别用交易所当地日期、周一、月初的 UTC 零点表示。美股盘中查询可传 `session: 'extended'` 包含盘前盘后，默认只读常规时段。
美股指数目录也包含美国国债收益率指数 `^IRX`、`^FVX`、`^TNX`、`^TYX`。

同时接受仓库其它源的写法：`hk00700` → `0700.HK`，`sh600519` → `600519.SS`，
`sz000001` → `000001.SZ`，`7203.JP` → `7203.T`，`INFY.IN` → `INFY.NS`。

## 目录

上游没有可用的目录端点，选择器里的候选来自写死的名单：美股/港股/A 股来自
`src/host/seed.generated.ts`（7061 / 2824 / 5224 行），其余股票市场只列代表股。美股指数与全球指数也各有一份静态种子（`^GSPC`；`N225.JP` / `HSI.HK` 等）。
目录只影响
「能搜到哪些标的」，不影响行情：手写 `VENUE:TICKER` 仍可访问名单之外的标的。名单
更新时重新生成该文件。

全球指数 ticker 必须带地区后缀，后缀同时决定交易时段；Yahoo 符号里的 `^` 由本包
补上（`HSCEI.HK` 映射到 Yahoo 的 `^HSCE`）。

## 数据集

参数使用 Yahoo 原生代码，全球指数传 `^N225` 而非目录里的 `N225.JP`。时间戳均为 Unix 毫秒。

| dataset | 参数示例 | 结果 |
|---|---|---|
| `yahoo:global-quotes` | `{"symbols":"AAPL,^GSPC,EURUSD=X,BTC-USD,GC=F"}` | `quotes` 含价格、涨跌幅、币种、时间及最近一个月收盘价，缺失项在 `unavailable` |
| `yahoo:corporate-actions` | `{"symbol":"NVDA","range":"5y","type":"all"}` | `actions` 按时间升序，含当地日期、每股分配金额或拆股后的股数与原股数之比 |
| `yahoo:adjusted-closes` | `{"symbol":"AAPL","range":"1y"}` | `prices` 对齐 `eventTime`、`close` 和 `adjustedClose`，缺失配对的日期跳过 |
| `yahoo:market-info` | `{"symbol":"0700.HK"}` | 名称、交易所、币种、时区、最新常规时段报价、52 周高低及本期交易时段 |
| `yahoo:extended-hours` | `{"symbol":"AAPL"}` | 近五个交易日盘前和盘后的 5 分钟 `bars`，按上游逐日时段标记 `phase` 为 `pre` 或 `post` |

公司行动和复权收盘价缓存一小时。`range` 可选 `1mo / 3mo / 6mo / 1y / 2y / 5y / 10y`，默认 `1y`。
公司行动的 `type` 可选 `all / dividend / split / capitalGain`，默认全部。顶层币种指报价币种，分配币种仅在上游明确给出时随事件返回。
期货代码（如 `GC=F`）可用于报价，不提供独立合约目录、换月或交易。
自选报价每批最多 16 个目标。

`yahoo:global-quotes` 接收逗号分隔的 Yahoo 代码 `symbols`（去重后最多 80 个），串行分批读取 Spark 快照和近一个月日线。每行有原币种、交易所当地时间和涨跌幅；盘中当天最后一个日线点可能未收盘。上游缺行会列入 `unavailable`。部分批次失败仍保留成功的标的，限流时停止后续读取。由宿主缓存 60 秒。

### 可选的 Yahoo股市 RSS

仅供符合[官方使用说明](https://tw.stock.yahoo.com/rss-help)的个人或非营利组织私人、非商业阅读。
默认不注册。在宿主启动环境设置 `DSH_INVEST_YAHOO_PRIVATE_RSS=1` 后重新加载插件，可使用 `yahoo:finance-news`。
只读取订阅源提供的标题、链接及发布时间，显示时请保留每条的 `source`（Yahoo股市）、原始标题及原文链接。不得据此抓取全文或转售。

- 分类示例为 `{"category":"tw-market"}`，支持 `news`（默认）、`tw-market`、`intl-markets`、`funds-news`、`personal-finance`、`column`、`research`。
- 也可将[官方订阅页](https://tw.stock.yahoo.com/rss-index/)生成的 `https://tw.stock.yahoo.com/rss?…` 个股或关键词链接作为 `feed` 传入，和 `category` 二选一。
- 按链接去重、发布时间倒序，最短刷新间隔 5 分钟。

## 限制

- **非官方接口**：`query1.finance.yahoo.com/v8/finance/chart` 和 `/v7/finance/spark` 没有公开文档与 SLA，按 IP 限流。遇到 HTTP 429 会返回限流错误。使用前请自行确认其条款。
- **保留期**：`1m` 约 7 天，`5m–1h` 约 60 天，日线不限。超出保留期的窗口返回空页，不会报错。
- **没有详情/盘口**：没有详情页数据与盘口。
- **不支持北交所**（`920xxx` 会得到 `not-covered`）。
- **股票时钟**仅美股和 A 股带假期表。其他市场未覆盖假日及提前收盘，巴西使用 [B3 自 2026 年 11 月起的常规时段](https://b3.com.br/pt_br/noticias/b3-ajusta-horarios-de-negociacao-de-acoes-e-derivativos-acompanhando-fim-do-horario-de-verao-nos-eua.htm)，暂不随美国夏令时切换。
- 数据可能有延迟，不适合高频决策。
