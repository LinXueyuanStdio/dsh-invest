# TradeStation

在 [SIM 或 LIVE](https://api.tradestation.com/docs/fundamentals/sim-vs-live/) 使用对应的 Account ID 和已取得的 [OAuth 访问令牌](https://api.tradestation.com/docs/fundamentals/authentication/auth-overview/)。需有账户读取及交易权限，过期后须自行更新。个人授权限获准账户，公开应用须先取得合作授权。

支持活跃的美元 Cash 账户、普通美股字母代码和整股 DAY 限价委托。按 [官方 v3 规范](https://api.tradestation.com/docs/specification/) 查询账户、持仓和近期订单，单号与账户匹配后才允许撤单。跨日移出近期查询窗口的订单请在券商端核对。SIM 会模拟即时成交。本包的部分成交、撤单等验证使用离线响应。
