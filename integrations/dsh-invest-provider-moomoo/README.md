# moomoo US

[OpenD](https://openapi.moomoo.com/moomoo-api-doc/en/intro/intro.html) + [Python SDK](https://openapi.moomoo.com/moomoo-api-doc/en/quick/env.html) 10.14.7408。仅支持美国 CASH 股票账户和美股 STOCK 模拟账户，整股当日限价。仅做过离线测试。

1. 在获准的本机环境运行并登录 OpenD，按官方说明安装 moomoo-api。源码用户先运行 pnpm run build。
2. 设置 MOOMOO_OPEND_PORT，MOOMOO_INSTANCE 与 BROKER_INSTANCE 填相同的终端名，BROKER_ACCOUNT 指定完整账户编号，BROKER_MODE 选择 testnet 或 live。BROKER_PORT 为本机未占用端口，BROKER_SECRET 是独立随机生成的 64 个十六进制小写字符。
3. 执行 python3 gateway/moomoo_broker.py。工作台填写对应账户、实例、端口和密钥。默认只读。启用写入须在启动网关前设 BROKER_TRADING=1，实盘另需在 OpenD 手动解锁，在工作台确认字段填 LIVE。
4. 用[账户列表](https://openapi.moomoo.com/moomoo-api-doc/en/trade/get-acc-list.html)核对身份。按[当日委托](https://openapi.moomoo.com/moomoo-api-doc/en/trade/get-order-list.html)及订单备注核对，跨日或未知结果需在券商端复核，勿重报。

同一系统用户下，同一协议、账户和环境的多个终端共享客户单号去重记录。查单和撤单需使用下单时的实例。撤单超时后重复请求只核对状态，不再次发起撤单。请保留本机 `.dsh-invest-broker` 目录，并在券商端核对未确认的委托。
