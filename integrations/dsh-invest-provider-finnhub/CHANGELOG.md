# Changelog

## 0.1.0

- 新增美股 venue `finnhub`：全量目录、分钟 / 日线（周 / 月由日线聚合）、批量报价、
  个股新闻与公司简况。
- 新增四个 dataset：`finnhub:earnings-surprises`、`finnhub:recommendation`、
  `finnhub:insider-transactions`、`finnhub:company-metrics`。
- 需要 `FINNHUB_API_KEY`；包内令牌闸按免费档 60 次/分钟。K 线需要付费档。
