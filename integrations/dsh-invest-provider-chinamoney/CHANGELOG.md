# Changelog

## 0.1.0

- 首个版本：一个 dataset —— `chinamoney:repo-fixing`。
- 上游是中国货币网数据栏目按日发布的静态 CSV（`frr-chrt.csv` / `fdr-chrt.csv`），
  UTF-8、无鉴权、无表头，一行一个交易日。
- 参数 `kind`（FR / FDR，缺省 FR）与 `limit`（缺省 250、上限 2000）；
  载荷按日期升序，`limit` 取最近的 N 个交易日。
- 字段数、占位列、利率空值 / 非数值、日期重复都折成 `upstream-error`：
  上游格式变了要报错，不能错列。
