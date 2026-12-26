# 华盛证券 OpenAPI Gateway

仅支持实盘港股网关的只读查询。按[官方说明](https://quant-open.hstong.com/api-docs/quick-start/command-line-download.html)配置单独的正式环境网关，仅监听 127.0.0.1:11111，启用证书校验，并在官方程序完成交易登录。将市场填为 HK。请仅在可信单用户主机上使用，同一时间只运行一个固定账户的网关，切换登录前先断开连接。

[官方 HTTP 接口](https://quant-open.hstong.com/api-docs/quick-start/http-request.html)查询当前会话的[可用现金和总资产](https://quant-open.hstong.com/api-docs/trade-interface/assets-and-positions/get-account-funds.html)、[持仓](https://quant-open.hstong.com/api-docs/trade-interface/assets-and-positions/get-positions.html)和[当日订单](https://quant-open.hstong.com/api-docs/trade-interface/orders/get-open-orders.html)。现金按可用金额显示，不含冻结资金。该协议无法从这些响应独立核实资金账号和环境，切换网关登录会改变所读账户。插件禁止下单和撤销，不接收网关密码。只做过离线测试。
