# Changelog

## Unreleased

- 增加 `locale/en.json` 与 `locale/zh.json`:插件页「包含的组件」里这一行的开关标题与
  说明改成可读文案(缺元数据时 DSH 会回退成包名)。

- 声明加密标的图标模板 `{base}`。
- **标的详情**:向 `investDetails` 注册 `binance:market`,提供现货 / USDⓈ-M
  永续 / 测试网的 `/depth` 五档与 `/ticker/24hr` 快照(`timezone: 'UTC'`)。
  新增 `profile`(Binance 资产目录：全名/标签/上线时间/介绍链接 + 24h 行情)
  与 `news`(Binance CMS 公告按资产代码/全名过滤)。`profile` 是币种资料，不是
  公司 F10；`news` 是币安公告，不是通用币圈新闻。另实现 `live`：
  盘口订阅 Binance `depth5@100ms`，宿主优先用 WS，失败才回退 5 分钟 REST。
  请求串行 + 250ms 最小间隔,429/418 后冷却 30s,不补 0 档、不编造盘口。


## 0.1.1

- **执行器工厂注册修正**:`investExecutors` 改用 `registerFactory`;误用 `register`
  会让 `/executors` 里只有 id、没有 modes,交易账户页看不到 Binance 提供商。

## 0.1.0

- 从核心拆出 Binance 实现:公开 K 线 venue、WebSocket 推送、交易执行器、
  交易所适配器与行情湖驱动,全部改由本包向核心的四张注册表注册。