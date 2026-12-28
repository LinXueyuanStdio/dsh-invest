<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-fubon/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-fubon</h1>

<p align="center"><strong>富邦證券 Fubon Neo</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-fubon"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-fubon?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-fubon/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

仅限台股现股、四位非零开头代码、新台币。按股输入数量，每 1,000 股一张。限价、整张、当日有效。报价仍须符合交易所档位。只使用[官方 Python SDK](https://www.fbs.com.tw/TradeAPI/docs/trading/quickstart/) 和本机认证网关，SDK 和凭证不随包分发。

1. 在本机按[官方流程](https://www.fbs.com.tw/TradeAPI/docs/welcome/)安装 SDK。用独立环境运行。正式环境设置 `FUBON_LIVE_ID`、`FUBON_LIVE_PASSWORD`、`FUBON_LIVE_CERT_PATH`、`FUBON_LIVE_CERT_PASSWORD`。测试环境用对应的 `FUBON_TEST_` 前缀，仅使用券商说明包中的测试身份。测试环境账务数据可能不准确。
2. 设置 `BROKER_MODE` 为 `live` 或 `testnet`，`BROKER_ACCOUNT` 为分公司代码和账号（例如 6460-28），`BROKER_INSTANCE` 为固定实例名，`BROKER_PORT` 为独占本机端口，`BROKER_SECRET` 为 32 字节随机密钥的小写十六进制串。运行 `python3 gateway/fubon.py`，在插件填写对应的模式、账号、实例名、端口和密钥。签名网关仅绑定回环地址。
3. 默认只读。写入还需网关环境变量 `BROKER_TRADING=1`，实盘在插件填写 LIVE。遇到未确认订单时先核对官方终端，保留本机去重记录。

[交割银行余额](https://www.fbs.com.tw/TradeAPI/docs/trading/library/python/accountManagement/Balance/)仅覆盖台北富邦银行和 LINE Bank。无法查询余额、存在融资融券持仓或不支持的代码时停止探测。成本和股数来自[未实现损益](https://www.fbs.com.tw/TradeAPI/docs/trading/library/python/accountManagement/UnrealizedPnLDetail/)。[当日订单](https://www.fbs.com.tw/TradeAPI/docs/trading/library/python/trade/GetOrderResults/)使用交易日加流水号核对，撤单后复查。测试仅使用离线 SDK 替身。

同一系统用户下，同一协议、账户和环境的多个终端共享客户单号去重记录。查单和撤单需使用下单时的实例。撤单超时后重复请求只核对状态，不再次发起撤单。请保留本机 `.dsh-invest-broker` 目录，并在券商端核对未确认的委托。

## 挂单与估值

查询所选账户的[当日委托](https://www.fbs.com.tw/TradeAPI/docs/trading/library/python/trade/GetOrderResults/)，按改量后的 after_qty 与改价后的 after_price 展示挂单。交割银行余额不能反推出冻结资金。

只读模式可查询挂单。遇到无法识别的未完成委托或重复订单号时，整次查询失败。网关仅保存客户单号的摘要，因此列表只返回券商单号，不能据此直接撤销其他来源的订单。更新插件后需同步更新并重启本机网关。

## 原单改价

使用 [make_modify_price_obj 与 modify_price](https://www.fbs.com.tw/TradeAPI/docs/trading/library/python/trade/ModifyPrice/)，同时核对交易日、流水号和委托书号。仅处理本机已登记、仍可交易的限价单。改价前后均核对账户、订单、证券、方向、数量与价格。每个订单的同一组旧价和新价只发送一次。超时、拒绝或回查未确认时，该单停止后续改价，即使重启也不会重发。请在券商端核对实际委托。
