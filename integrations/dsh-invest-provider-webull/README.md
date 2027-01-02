<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-webull/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-webull</h1>

<p align="center"><strong>Webull US</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-webull"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-webull?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-webull/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[Webull](https://www.webull.com/) 为个人开发者提供 Trading API，也通过 Connect 为获批应用提供用户授权。本包支持美国现金账户的美股交易。

## 安装与配置

```bash
pnpm add dsh-invest-provider-webull
```

个人用户按[申请指南](https://developer.webull.com/apis/docs/authentication/IndividualApplicationAPI/)进入 **Developer Console → Access Credentials → API Keys**，选择 **Apply for API Service**。审核通过后注册应用，生成时保存 App Key 和 App Secret。PaperTrade 需在模拟环境单独申请。

## 连接与授权

接个人 Trading API v3 和获批的 Connect 应用，仅美国单币种现金账户普通股票，整股常规时段 DAY 或 GTC 限价。每个连接填写同一环境的账户 ID，选择下列一种授权。测试与生产使用不同主机。实盘留空确认字段只读，填写 LIVE 才可提交和撤销。订单按账户、环境和本地编号派生的 client_order_id 跟踪。无法核实回执时到券商核对，不自动重试。未做线上验收。

[签名](https://developer.webull.com/apis/docs/authentication/signature/) · [账户](https://developer.webull.com/apis/docs/trade-api/account/) · [股票订单](https://developer.webull.com/apis/docs/trade-api/stock/) · [官方 SDK](https://github.com/webull-inc/webull-openapi-python-sdk) · [官方响应示例](https://github.com/webull-inc/webull-openapi-skills/blob/main/webull_skill/formatters.py)

- 个人应用仅供本人使用。填写 App Key、App Secret，需要二次验证时填写已授权的 2FA 访问令牌。禁止将个人密钥托管至第三方。
- [Connect](https://developer.webull.com/apis/docs/connect-api/about-connect-api/) 合作应用提供获用户授权的 [OAuth access token](https://developer.webull.com/apis/docs/connect-api/authentication/)，不要混填个人密钥。插件使用单独的 Connect 域名，授权码交换、令牌续期与回调由获批应用负责，未内置登录服务。

按最新成交价估值，使用净清算值和现金购买力。[活动订单](https://developer.webull.com/apis/docs/reference/order-open/)按游标最多读取 10 页，拒绝组合委托和归属不符的记录。列表可能延迟，成交和撤销以订单详情为准。
