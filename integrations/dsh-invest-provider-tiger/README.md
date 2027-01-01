<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-tiger/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-tiger</h1>

<p align="center"><strong>老虎证券 Tiger Brokers</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-tiger"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-tiger?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-tiger/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[老虎证券](https://www.itiger.com/) 的 OpenAPI 使用 Tiger ID 和密钥对识别开发者。本包可连接个人模拟账户和符合条件的实盘现金账户。

## 安装与配置

```bash
pnpm add dsh-invest-provider-tiger
```

在[开发者中心](https://developer.itigerup.com/profile)登记开发者身份并开通权限，点击「生成密钥」。按[官方常见问题](https://docs.itigerup.com/docs/faq)取得 Tiger ID、账号及 PEM 格式的私钥。请勿将下载的配置文件提交到仓库。

面向已获 OpenAPI 权限的个人账户。按[账户说明](https://docs.itigerup.com/docs/accounts)配置 Tiger ID、资金账号和签名 RSA 私钥（完整 PEM），按账户要求补充 Authorization 令牌。模拟账户使用 17 位数字账号，实盘使用 5 到 10 位综合账号，仅现金账户可显式启用 LIVE 写入。两个环境使用同一官方网关。未支持环球账户、机构密钥或 OAuth 登录。

按[官方 TypeScript SDK](https://github.com/tigerfintech/openapi-typescript-sdk)签名，通过宿主出站通道查询证券分段下的美元现金和美股持仓。[交易接口](https://docs.itigerup.com/docs/contracts-orders-ts)仅提交美股整股盘中限价单，精度限制到美分。默认当日有效，也可指定 GTC。持仓读取最新价，证券分段以美元计价时读取该分段的净清算值。挂单从 active_orders 获取，若有后续页标志或达到 100 条请求上限，拒绝返回不完整结果。按原限价单的有效期原地改价，须回查同一全局订单 ID、新价格和 REPLACED 状态。以全局订单 ID 对账，撤销以查询结果为准。若下单结果不明，请先在终端核对，不要重复提交。仅做过离线测试。
