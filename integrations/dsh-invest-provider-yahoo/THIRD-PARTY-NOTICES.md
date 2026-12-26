# 第三方声明 / Third-Party Notices

本包**不包含**任何第三方代码：`lib/index.js` 是自包含 ESM，`dsh-invest` 只有 `import type`。

## 数据来源

数据来自 Yahoo Finance 的图表接口 `query1.finance.yahoo.com/v8/finance/chart/{symbol}` 与批量行情接口 `query1.finance.yahoo.com/v7/finance/spark`。
财报使用同域名的 `/ws/fundamentals-timeseries/v1/finance/timeseries/{symbol}`，热门榜使用 `/v1/finance/trending/{region}`。
最新价推送来自 `wss://streamer.finance.yahoo.com/?version=2`，字段参考 [PricingData 消息定义](https://github.com/ranaroussi/yfinance/blob/main/yfinance/pricing.proto)，本包自行解码。
这些端点没有公开的开发者契约与 SLA。匿名请求可用不代表获得采集、商业使用或再分发授权。

本包与 Yahoo **没有**隶属或合作关系，也不代表 Yahoo 认可本项目。

请查阅 [Yahoo 服务条款](https://legal.yahoo.com/us/en/yahoo/terms/otos/) 与 [Yahoo Finance 数据来源和分发限制](https://help.yahoo.com/kb/finance/SLN2310.html)。

可选的 Yahoo股市 RSS 依照[专项条款](https://tw.stock.yahoo.com/rss-help)仅供私人非商业阅读，请保留 Yahoo股市署名、原始标题、合作媒体来源及原文链接。
