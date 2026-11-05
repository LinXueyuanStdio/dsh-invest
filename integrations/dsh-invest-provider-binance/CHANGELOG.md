# Changelog

## Unreleased

- 声明加密标的图标模板 `{base}`。


## 0.1.1

- **执行器工厂注册修正**:`investExecutors` 改用 `registerFactory`;误用 `register`
  会让 `/executors` 里只有 id、没有 modes,交易账户页看不到 Binance 提供商。

## 0.1.0

- 从核心拆出 Binance 实现:公开 K 线 venue、WebSocket 推送、交易执行器、
  交易所适配器与行情湖驱动,全部改由本包向核心的四张注册表注册。