<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-vbkr/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-vbkr</h1>

<p align="center"><strong>华盛证券 OpenAPI Gateway</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-vbkr"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-vbkr?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-vbkr/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

仅支持实盘港股网关的只读查询。按[官方说明](https://quant-open.hstong.com/api-docs/quick-start/command-line-download.html)配置单独的正式环境网关，仅监听 127.0.0.1:11111，启用证书校验，并在官方程序完成交易登录。将市场填为 HK。请仅在可信单用户主机上使用，同一时间只运行一个固定账户的网关，切换登录前先断开连接。

[官方 HTTP 接口](https://quant-open.hstong.com/api-docs/quick-start/http-request.html)查询当前会话的[可用现金和总资产](https://quant-open.hstong.com/api-docs/trade-interface/assets-and-positions/get-account-funds.html)、[持仓](https://quant-open.hstong.com/api-docs/trade-interface/assets-and-positions/get-positions.html)和[当日订单](https://quant-open.hstong.com/api-docs/trade-interface/orders/get-open-orders.html)。现金按可用金额显示，冻结资金单列。当日挂单按游标翻页。官方将持仓最新价标为不可靠，插件不将该字段用于估值。该协议无法从这些响应独立核实资金账号和环境，切换网关登录会改变所读账户。插件禁止下单和撤销，不接收网关密码。只做过离线测试。

复核[官方 SDK 下载页](https://quant-open.hstong.com/api-docs/quick-start/openapi-sdk-download.html)的 Python、Java 和 C++ 2.3.0 以及 Protobuf 2.2.0 后，未发现可在首单前验证资金账号和环境的接口。[交易登录](https://quant-open.hstong.com/api-docs/trade-interface/trade-login/trading-login.html)只能确认是否成功。[委托状态推送](https://quant-open.hstong.com/api-docs/trade-interface/trade-push/orders-push-message-description.html)包含 fundAccount 和 clientId，但到达时委托可能已经生效。
