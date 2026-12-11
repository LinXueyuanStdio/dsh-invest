# Changelog

## 0.4.0

- 新增 `stk_mins` 分钟线：`1m / 5m / 15m / 30m / 60m`（需单独开通「A股历史分钟」权限）。
- 分钟线不复权；`vol` 按股、`amount` 按元解析。


## 0.1.0

- 首个版本：**按交易所三份 venue** —— `tushare.sh.stock` / `tushare.sz.stock` /
  `tushare.bj.stock`（与东财的 `eastmoney.<exchange>.stock` 同构）。交易所进 venue id，
  上游的 `600519.SH` 由 venue 直接拼出，不靠号段猜；号段只用来拒绝「不属于这个 venue」的票。
  - `catalog`：每个 venue 只拉自己那一家（`stock_basic` 的 `exchange=SSE|SZSE|BSE`），ticker 用**裸 6 位代码**
    （与腾讯/东财/交易所源一致），交易所只在发请求时由号段折成上游的 `600519.SH`；
    粘上游写法也认，但目录只产出裸码。
  - `history`：日 / 周 / 月三个**原生**上游端点；前复权（默认）与后复权，按 `adj_factor` 自算，
    前复权的基期是该股票最新因子（跨页同一基期，不会在图中间跳一下）。
- 八个只读 dataset：`daily-basic`（估值）、`financials`（三表，按 `statement` 选表）、
  `fina-indicator`、`moneyflow`、`top-list`、`holder-number`、`dividend`、
  `index-valuation`（`index_dailybasic` 归一成 `market:index-valuation` 的载荷，
  与理杏仁共同自荐该场景；两个都缺 Token 时估值卡默认隐藏）。参数名统一是
  `ticker`（`tsCode` / `ts_code` 作别名），与其它 provider 的 dataset 同名。
- 配置卡片：一个 secret 字段，引用名 `TUSHARE_TOKEN`；读写走官方凭据域，空值写入表示不改。
- 错误面：HTTP 200 + `code !== 0` 折成可读错误（权限说清 2000 积分门槛，「每分钟」措辞折成
  `rate-limited`），缺 Token 时给一条可操作的说明。
