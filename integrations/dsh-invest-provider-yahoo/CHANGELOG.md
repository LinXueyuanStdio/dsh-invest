# Changelog

## Unreleased

- 三个 venue 各补一份静态蓝筹 catalog（美股 63 / 港股 49 / A 股 74 行），标的可在选择器里搜到；不是全市场，种子之外的标的仍需手写 `VENUE:TICKER`。

## 0.1.0

- 新增美股 / 港股 / A 股三个 history venue（`yahoo.us` / `yahoo.hk` / `yahoo.cn`）。
- 周期：`1m / 5m / 15m / 30m / 60m / 1d`；不复权。
- 免 Key；上游保留期：`1m` 7 天、`5m–60m` 60 天。
