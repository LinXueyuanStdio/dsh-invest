# Tradier

用对应环境的 Account ID 和 Access token 连接 [Tradier Brokerage API](https://docs.tradier.com/brokerage-api/trading)。testnet 走 Sandbox，live 走生产。仅支持美元现金账户、普通美股字母代码、整股当日限价买卖。账户含期权、空头或不支持的代码时拒绝快照。沙箱行情有延迟。

按 [账户余额](https://docs.tradier.com/brokerage-api/account-details/get-account-balance) 和 [持仓](https://docs.tradier.com/brokerage-api/positions/get-account-positions) 核对账户，按 [委托详情](https://docs.tradier.com/brokerage-api/account-details/get-single-order) 确认累计成交和最终撤销。未收到单号时请到券商核对，避免重复下单。

仅用于已获授权的本人账户。代其他用户接入前须按 [Tradier 的授权说明](https://docs.tradier.com/brokerage-api/overview/faq) 确认 Partner 资格。测试使用离线响应。

撤单前会通过 `includeTags=true` 核对下单时提交的客户标记。标记缺失、不符或撤单已在处理中时，不发送撤单。
