# 永豐金證券 Shioaji

只接入台股证券实盘账户，四位非零开头的上市、上柜股票，新台币整张交易。按股输入，1,000 股一张，网关提交普通现股 ROD 限价单。按[官方要求](https://sinotrade.github.io/zh/tutor/prepare/terms/)完成签署和模拟测试报告，另行安装支持 `sj.StockOrder`、`api.contracts.get` 的 Shioaji Python SDK（1.7.6 起的接口）。[模拟环境](https://sinotrade.github.io/zh/tutor/simulation/)未列出银行余额接口，插件不展示模拟交易账户。

- 按[授权说明](https://sinotrade.github.io/zh/tutor/prepare/token/)在独立本机进程设置 `SJ_API_KEY` 和 `SJ_SEC_KEY`。写入还需要 `SJ_CA_PATH`、`SJ_CA_PASSWD` 和 `BROKER_TRADING=1`，并在插件填写 LIVE。默认只读。
- 设置 `BROKER_MODE=live`、`BROKER_ACCOUNT`（分公司代码-账号，例如 9A00-1234567）、`BROKER_INSTANCE`（固定实例名）、`BROKER_PORT`（独占本机端口）和 `BROKER_SECRET`（32 字节随机密钥的小写十六进制串）。运行 `python3 gateway/sinopac.py`，在插件填入同一账号、实例名、端口和密钥。网关只监听回环地址。
- 现金取[交割银行余额](https://sinotrade.github.io/zh/tutor/accounting/account_balance/)，不代表扣除全部未交割款后的购买力。持仓按股读取。若有信用、空头或不支持的持仓，停止探测。委托经[官方证券接口](https://sinotrade.github.io/zh/tutor/order/Stock/)提交，按[逐笔成交](https://sinotrade.github.io/zh/tutor/order/UpdateStatus/)计算加权均价并核对累计股数。撤单需复查，未确认时先到官方终端核对。保留本机去重记录。

仅做过离线 SDK 替身测试。凭证和 SDK 不随插件分发。

同一系统用户下，同一协议、账户和环境的多个终端共享客户单号去重记录。查单和撤单需使用下单时的实例。撤单超时后重复请求只核对状态，不再次发起撤单。请保留本机 `.dsh-invest-broker` 目录，并在券商端核对未确认的委托。
