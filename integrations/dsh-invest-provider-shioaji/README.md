<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-shioaji/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-shioaji</h1>

<p align="center"><strong>永豐金證券 Shioaji</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-shioaji"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-shioaji?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-shioaji/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[永丰金证券](https://www.sinotrade.com.tw/) 的 Shioaji 是面向程序化交易的 API。本包通过本机 Python 网关连接台股现股账户，登录需要 API Key 和 Secret Key。

## 安装与配置

```bash
pnpm add dsh-invest-provider-shioaji
```

登录理财网，在 [API 管理页面](https://www.sinotrade.com.tw/newweb/PythonAPIKey/)申请密钥。根据[密钥与凭证指南](https://sinotrade.github.io/zh/tutor/prepare/token/)设置权限，交易还需下载签名凭证。券商密钥由网关读取，工作台填写本机网关密钥。

## 账户与网关

只接入台股证券实盘账户，四位非零开头的上市、上柜股票，新台币整张交易。按股输入，1,000 股一张，网关提交普通现股 ROD 限价单。按[官方要求](https://sinotrade.github.io/zh/tutor/prepare/terms/)完成签署和模拟测试报告，另行安装支持 `sj.StockOrder`、`api.contracts.get` 的 Shioaji Python SDK（1.7.6 起的接口）。[模拟环境](https://sinotrade.github.io/zh/tutor/simulation/)未列出银行余额接口，插件不展示模拟交易账户。

- 按[授权说明](https://sinotrade.github.io/zh/tutor/prepare/token/)在独立本机进程设置 `SJ_API_KEY` 和 `SJ_SEC_KEY`。写入还需要 `SJ_CA_PATH`、`SJ_CA_PASSWD` 和 `BROKER_TRADING=1`，并在插件填写 LIVE。默认只读。
- 设置 `BROKER_MODE=live`、`BROKER_ACCOUNT`（分公司代码-账号，例如 9A00-1234567）、`BROKER_INSTANCE`（固定实例名）、`BROKER_PORT`（独占本机端口）和 `BROKER_SECRET`（32 字节随机密钥的小写十六进制串）。运行 `python3 gateway/sinopac.py`，在插件填入同一账号、实例名、端口和密钥。网关只监听回环地址。
- 现金取[交割银行余额](https://sinotrade.github.io/zh/tutor/accounting/account_balance/)，不代表扣除全部未交割款后的购买力。持仓按股读取。若有信用、空头或不支持的持仓，停止探测。委托经[官方证券接口](https://sinotrade.github.io/zh/tutor/order/Stock/)提交，按[逐笔成交](https://sinotrade.github.io/zh/tutor/order/UpdateStatus/)计算加权均价并核对累计股数。撤单需复查，未确认时先到官方终端核对。保留本机去重记录。

仅做过离线 SDK 替身测试。凭证和 SDK 不随插件分发。

同一系统用户下，同一协议、账户和环境的多个终端共享客户单号去重记录。查单和撤单需使用下单时的实例。撤单超时后重复请求只核对状态，不再次发起撤单。请保留本机 `.dsh-invest-broker` 目录，并在券商端核对未确认的委托。

## 挂单与估值

调用 [update_status](https://sinotrade.github.io/zh/tutor/order/UpdateStatus/) 后核对委托缓存健康状态，再筛选所选现股账户。整张委托扣除取消张数后统一换算为股数。估值取[持仓](https://sinotrade.github.io/zh/tutor/accounting/position/)的 last_price。

只读模式可查询挂单。遇到无法识别的未完成委托或重复订单号时，整次查询失败。网关仅保存客户单号的摘要，因此列表只返回券商单号，不能据此直接撤销其他来源的订单。更新插件后需同步更新并重启本机网关。

## 原单改价

使用 [update_order](https://sinotrade.github.io/zh/tutor/order/Stock/)，核对交易日、原委托 ID、委托书号、缓存健康状态及 modified_price。仅处理本机已登记、仍可交易的限价单。改价前后均核对账户、订单、证券、方向、数量与价格。每个订单的同一组旧价和新价只发送一次。超时、拒绝或回查未确认时，该单停止后续改价，即使重启也不会重发。请在券商端核对实际委托。
