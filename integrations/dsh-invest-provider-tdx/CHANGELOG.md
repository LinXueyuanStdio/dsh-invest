# Changelog

## 0.1.0

- 首个版本：一个 dataset —— `tdx:daily-package`。
- 上游是通达信官网每日盘后包（`/products/data/data/g4day/YYYYMMDD.zip`），
  静态 zip、无鉴权；解压用 `node:zlib` 的 `inflateRawSync`，不引第三方依赖。
- 支持沪深京三市；2022-05-06 起才有京市，之后缺 `bj` 文件按 `upstream-error` 处理。
- 非交易日 / 未发布（404）报 `not-covered`，不返回空表。
- `close <= 0` 的行跳过；每市设最低有价行数，低于下限按包残缺报 `upstream-error`。
- 参数：`date`（缺省北京时间今天）、`market`、`limit`（缺省 200、上限 6000）、
  `order`（`amount` / `code`）。
