<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-usmart/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-usmart</h1>

<p align="center"><strong>uSMART Singapore</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-usmart"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-usmart?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-usmart/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[盈立证券新加坡站](https://www.usmart.sg/) 的 Open API 提供账户、行情和交易接口。本包仅接入该站的美股实盘现金账户。

## 安装与配置

```bash
pnpm add dsh-invest-provider-usmart
```

通过 [Open API 服务页](https://www.usmart.sg/open-api)申请权限，按[官方接入说明](https://api-doc.usmart.sg/zh-cn/)完成渠道及签名配置。除签名私钥外，连接还需要授权登录返回的凭据。

仅接入新加坡站的美股现金账户，美元计价，实盘模式。按[官方开通说明和示例](https://api-doc.usmart.sg/zh-cn/demo.html)获取渠道号、签名私钥（PEM）及登录返回的 UUID 和授权令牌。令牌需先在官方流程解锁交易，失效后自行更新。插件不接收登录或交易密码。启用 LIVE 前请先核对账户。未开放 UAT 环境。

按[账户与交易接口](https://api-doc.usmart.sg/zh-cn/trade.html)查询可用现金、冻结资金、总资产及持仓最新价。若持仓有 enableAmount 则提供可卖数。挂单按今日委托列表逐页读取，校验总数、页码和重复委托号。可提交美股整股常规时段限价单，采用接口默认的当日有效期。对账按今日委托分页查找原始下单流水号及委托 ID。仅支持尚未成交的常规限价单原地改价，按原流水号和委托 ID 回查新价。撤单受理后再查当日状态。接口概述写 Safe Base64，官方 Python 交易示例使用普通 Base64，本包遵循该交易示例。签名需要运行环境允许券商规定的 MD5withRSA。只做过离线测试，若有未确认订单请先到券商终端核对。
