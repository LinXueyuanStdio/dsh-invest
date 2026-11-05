# Changelog

## Unreleased

- 声明加密标的图标模板 `{base}`。
- **标的详情盘口**:向 `investDetails` 注册 `binance:depth`,提供现货 / USDⓈ-M
  永续 / 测试网的 `/depth` 五档与 `/ticker/24hr` 快照(`timezone: 'UTC'`)。
  只实现 `depth`;加密没有公司 F10,`news`/`profile` 保持空态。请求串行 +
  250ms 最小间隔,429/418 后冷却 30s,不补 0 档、不编造盘口。


## 0.1.1

- **执行器工厂注册修正**:`investExecutors` 改用 `registerFactory`;误用 `register`
  会让 `/executors` 里只有 id、没有 modes,交易账户页看不到 Binance 提供商。

## 0.1.0

- 从核心拆出 Binance 实现:公开 K 线 venue、WebSocket 推送、交易执行器、
  交易所适配器与行情湖驱动,全部改由本包向核心的四张注册表注册。