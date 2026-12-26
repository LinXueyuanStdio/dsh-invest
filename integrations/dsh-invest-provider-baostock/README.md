# BaoStock 沪深 A 股

工作台内置，也可单独安装 `dsh-invest-provider-baostock`。需要带 TCP 出站能力的
`dsh-invest` 核心，无需 Python、API Key 或本机网关。

在图表的数据源中选择 **BaoStock·沪市股票** 或 **BaoStock·深市股票**，
分别可用 `600000`、`000001` 试读。也接受 `sh.600000`、`600000.SH` 和 `sz000001`。
数据盘后更新，不提供实时行情和实盘交易。

| 入口 | 内容 |
| --- | --- |
| `baostock.sh.stock`、`baostock.sz.stock` | 在市 A 股目录、历史行情和模拟盘 |
| `baostock:stock-basic` | `{"ticker":"sh.600000"}` 查询单股，省略 ticker 读取所有沪深 A 股，含退市股票。每行有 code、name、ipoDate、outDate、listed |
| `baostock:trade-dates` | `{"start":"2025-01-01","end":"2025-01-31"}` 查询自然日和开市标志，起止日均包含，最多十年 |

两份数据集都返回 `{ rows: [...] }`。日历的每行含 `date` 和 `trading`，日期格式为 YYYY-MM-DD。

## 行情口径

支持 5、15、30、60 分钟以及日、周、月线。默认不复权，历史切面也接受
`qfq` 和 `hfq`。量按手、额按元。分钟线按上海时间换算到开盘时刻，
日线对齐 UTC 零点，周、月线对齐周一和当月一日。日线跳过停牌记录。

## 连接与限制

连接官方公开服务 `public-api.baostock.com:10030`，使用明文 TCP 匿名会话。
宿主在本地解析公网 IPv4，启用工作区 HTTP 代理时通过 CONNECT 建立隧道。
连接失败时可检查该端口和代理的 CONNECT 权限。

[官方访问规则](https://www.baostock.com/blacklist) 限制同一出口的并发和每日访问量。
插件内部串行读取，同一工作区的相同目录或行情窗口复用五分钟。
收到 10001011 或 10001005 后暂停请求一小时。若出口受限，请按官方页面说明处理。

[历史行情](https://www.baostock.com/mainContent?file=stockKData.md) ·
[证券资料](https://www.baostock.com/mainContent?file=stockBasic.md) ·
[交易日历](https://www.baostock.com/mainContent?file=pythonAPI.md)
