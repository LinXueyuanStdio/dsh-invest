# Changelog

## 0.1.0

- 首个版本：注册 dataset `ths:hot-list`（同花顺人气热榜 + 题材归因）。
- 只接**一个 UTF-8 JSON 端点**：K 线 / 一致预期 / F10 是 GBK 页面，而宿主出站口
  按 UTF-8 解码，中文必然乱码 —— 按列位猜解析规则不是本包愿意背的债。
- 解析以 2026-11-18 的真实响应为 fixture：`status_code`、`stock_list`、
  `order/rate/rise_and_fall/hot_rank_chg/tag.concept_tag/analyse_title`；
  缺代码/名称/排名的行跳过，`status_code != 0` 或字段缺失折 `upstream-error`。
