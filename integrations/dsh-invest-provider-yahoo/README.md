<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-yahoo/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-yahoo</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-yahoo"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-yahoo?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-yahoo/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

Yahoo Finance 的多市场 K 线、批量报价和公司行动数据。18 个行情入口均提供静态搜索目录、自选报价和 ticker 推送。支持财报主要科目及地区热门榜，无需配置 API Key。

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

## 最新价推送

所有入口均通过宿主的 WebSocket 端口订阅 Yahoo `ticker`。同一工作区、同一 venue 的多个标的共用连接，同一代码仅订阅一次。
最后一个订阅者离开时退订。仅保留每个订阅待发的最新报价，不提供逐笔成交、盘口或 K 线推送。
股票默认只投递常规时段，`session: 'extended'` 包含盘前盘后。推送的 `timestamp` 是上游报价时间。连接成功只说明已发订阅，休市、延迟或无覆盖时可能没有消息。

## 数据集

参数使用 Yahoo 原生代码，全球指数传 `^N225` 而非目录里的 `N225.JP`。时间戳均为 Unix 毫秒。

| dataset | 参数示例 | 结果 |
|---|---|---|
| `yahoo:global-quotes` | `{"symbols":"AAPL,^GSPC,EURUSD=X,BTC-USD,GC=F"}` | `quotes` 含价格、涨跌幅、币种、时间及最近一个月收盘价，缺失项在 `unavailable` |
| `yahoo:corporate-actions` | `{"symbol":"NVDA","range":"5y","type":"all"}` | `actions` 按时间升序，含当地日期、每股分配金额或拆股后的股数与原股数之比 |
| `yahoo:adjusted-closes` | `{"symbol":"AAPL","range":"1y"}` | `prices` 对齐 `eventTime`、`close` 和 `adjustedClose`，缺失配对的日期跳过 |
| `yahoo:market-info` | `{"symbol":"0700.HK"}` | 名称、交易所、币种、时区、最新常规时段报价、52 周高低及本期交易时段 |
| `yahoo:extended-hours` | `{"symbol":"AAPL"}` | 近五个交易日盘前和盘后的 5 分钟 `bars`，按上游逐日时段标记 `phase` 为 `pre` 或 `post` |
| `yahoo:financials` | `{"symbol":"AAPL","period":"quarterly","statement":"all"}` | `reports` 按报告期倒序，按币种分行，`values` 保留 Yahoo 原始数值 |
| `yahoo:trending` | `{"region":"US","count":20}` | `items` 含原始名次 `rank` 和 Yahoo 代码 `symbol`，无搜索量 |

财报取近六年窗口内上游可用的主要科目，缓存一小时。年度、季度及滚动十二个月分别使用 `annual`（默认）、`quarterly` 和 `trailing`。
`statement` 支持 `all`（默认）、`income`、`balance` 和 `cashflow`。滚动口径不含资产负债表。
`asOfDate` 是报告期末，不能当作当时已公开的日期。上游可能只提供部分科目和期间。
`unavailable` 列出整个窗口都未返回的科目。缺失字段不补零，也不会用 `OperatingRevenue` 替代 `TotalRevenue`。

热门榜默认取美国前 20 名，`region` 为两个英文字母，`count` 为 1 到 50 的整数。实际覆盖取决于地区和时段。
上游未提供榜单生成时间时 `generatedAt` 为 `null`，不能用读取时间推断榜单新鲜度。缓存五分钟。

公司行动和复权收盘价缓存一小时。`range` 可选 `1mo / 3mo / 6mo / 1y / 2y / 5y / 10y`，默认 `1y`。
公司行动的 `type` 可选 `all / dividend / split / capitalGain`，默认全部。顶层币种指报价币种，分配币种仅在上游明确给出时随事件返回。
期货代码（如 `GC=F`）可用于报价，不提供独立合约目录、换月或交易。
自选报价每批最多 16 个目标。

全球页的 `yahoo:world-extra`、`yahoo:world-fx` 和 `yahoo:world-contracts` 分别批量读取主要指数、外汇及期货，每组 60 秒刷新一次。报价可能延迟。铜价统一为美分/磅，谷物以美分报价。历史图表与批量报价使用相同的 provider 客户端标识，遇到 HTTP 429 仍按限流上报。

`yahoo:global-quotes` 接收逗号分隔的 Yahoo 代码 `symbols`（去重后最多 80 个），串行分批读取 Spark 快照和近一个月日线。每行有原币种、交易所当地时间和涨跌幅；盘中当天最后一个日线点可能未收盘。上游缺行会列入 `unavailable`。部分批次失败仍保留成功的标的，限流时停止后续读取。由宿主缓存 60 秒。

### 可选的 Yahoo股市 RSS

仅供符合[官方使用说明](https://tw.stock.yahoo.com/rss-help)的个人或非营利组织私人、非商业阅读。
默认不注册。在宿主启动环境设置 `DSH_INVEST_YAHOO_PRIVATE_RSS=1` 后重新加载插件，可使用 `yahoo:finance-news`。
只读取订阅源提供的标题、链接及发布时间，显示时请保留每条的 `source`（Yahoo股市）、原始标题及原文链接。不得据此抓取全文或转售。

- 分类示例为 `{"category":"tw-market"}`，支持 `news`（默认）、`tw-market`、`intl-markets`、`funds-news`、`personal-finance`、`column`、`research`。
- 也可将[官方订阅页](https://tw.stock.yahoo.com/rss-index/)生成的 `https://tw.stock.yahoo.com/rss?…` 个股或关键词链接作为 `feed` 传入，和 `category` 二选一。
- 按链接去重、发布时间倒序，最短刷新间隔 5 分钟。

## 限制

- **非官方接口**。图表、批量行情、财报、热门榜和推送没有公开的开发者契约或 SLA。匿名可连接不代表获得自动采集或再分发许可，使用前请核对[服务条款与数据来源](./THIRD-PARTY-NOTICES.md)。
- 未提供期权链。`/v7/finance/options` 及 `/v10/finance/quoteSummary` 在匿名实测时返回 HTTP 401。财报使用可读取的时间序列接口。
- **保留期**：`1m` 约 7 天，`5m–1h` 约 60 天，日线不限。超出保留期的窗口返回空页，不会报错。
- **没有详情/盘口**：没有详情页数据与盘口。
- **不支持北交所**（`920xxx` 会得到 `not-covered`）。
- **股票时钟**的美股假期表覆盖 2024–2029 年，港股和 A 股覆盖 2024–2027 年，日股、韩股、台股、印度股和新加坡股票覆盖 2026–2027 年。加拿大、澳大利亚、英国、欧元区、巴西和瑞士股票已列入 2027 年全天休市日。提前收盘和周末特别交易需另核实。巴西使用 [B3 自 2026 年 11 月起的常规时段](https://b3.com.br/pt_br/noticias/b3-ajusta-horarios-de-negociacao-de-acoes-e-derivativos-acompanhando-fim-do-horario-de-verao-nos-eua.htm)，暂不随美国夏令时切换。
- 数据可能有延迟，不适合高频决策。
