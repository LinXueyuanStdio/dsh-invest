<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-moomoo/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-moomoo</h1>

<p align="center"><strong>moomoo US</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-moomoo"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-moomoo?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-moomoo/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[OpenD](https://openapi.moomoo.com/moomoo-api-doc/en/intro/intro.html) + [Python SDK](https://openapi.moomoo.com/moomoo-api-doc/en/quick/env.html) 10.14.7408。仅支持美国 CASH 股票账户和美股 STOCK 模拟账户，整股当日限价。仅做过离线测试。

1. 在获准的本机环境运行并登录 OpenD，按官方说明安装 moomoo-api。源码用户先运行 pnpm run build。
2. 设置 MOOMOO_OPEND_PORT，MOOMOO_INSTANCE 与 BROKER_INSTANCE 填相同的终端名，BROKER_ACCOUNT 指定完整账户编号，BROKER_MODE 选择 testnet 或 live。BROKER_PORT 为本机未占用端口，BROKER_SECRET 是独立随机生成的 64 个十六进制小写字符。
3. 执行 python3 gateway/moomoo_broker.py。工作台填写对应账户、实例、端口和密钥。默认只读。启用写入须在启动网关前设 BROKER_TRADING=1，实盘另需在 OpenD 手动解锁，在工作台确认字段填 LIVE。
4. 用[账户列表](https://openapi.moomoo.com/moomoo-api-doc/en/trade/get-acc-list.html)核对身份。按[当日委托](https://openapi.moomoo.com/moomoo-api-doc/en/trade/get-order-list.html)及订单备注核对，跨日或未知结果需在券商端复核，勿重报。

同一系统用户下，同一协议、账户和环境的多个终端共享客户单号去重记录。查单和撤单需使用下单时的实例。撤单超时后重复请求只核对状态，不再次发起撤单。请保留本机 `.dsh-invest-broker` 目录，并在券商端核对未确认的委托。

## 挂单与估值

查询所选美股账户的[委托列表](https://openapi.moomoo.com/moomoo-api-doc/en/trade/get-order-list.html)时要求 OpenD 刷新缓存。持仓估值取[持仓列表](https://openapi.moomoo.com/moomoo-api-doc/en/trade/get-position-list.html)中的 nominal_price。

只读模式可查询挂单。遇到无法识别的未完成委托或重复订单号时，整次查询失败。网关仅保存客户单号的摘要，因此列表只返回券商单号，不能据此直接撤销其他来源的订单。更新插件后需同步更新并重启本机网关。

## 原单改价

使用 [modify_order](https://openapi.moomoo.com/moomoo-api-doc/en/trade/modify-order.html) 的 NORMAL 操作，传入原股数并关闭自动调价，同时核对订单备注与交易环境。仅处理本机已登记、仍可交易的限价单。改价前后均核对账户、订单、证券、方向、数量与价格。每个订单的同一组旧价和新价只发送一次。超时、拒绝或回查未确认时，该单停止后续改价，即使重启也不会重发。请在券商端核对实际委托。
