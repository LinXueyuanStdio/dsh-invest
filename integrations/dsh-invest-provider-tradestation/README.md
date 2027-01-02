<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-tradestation/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-tradestation</h1>

<p align="center"><strong>TradeStation</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-tradestation"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-tradestation?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-tradestation/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[TradeStation](https://www.tradestation.com/) 提供用于查询账户、持仓和管理订单的 Web API。本包支持模拟及实盘环境，插件使用 OAuth 访问令牌。

## 安装与配置

```bash
pnpm add dsh-invest-provider-tradestation
```

自行开发授权应用时，请按[官方 API Key 申请说明](https://api.tradestation.com/docs/faq/)向 TradeStation 申请 WebAPI Key。用获批应用完成 OAuth 授权后，将访问令牌填入插件，应用密钥保留在授权应用中。

在 [SIM 或 LIVE](https://api.tradestation.com/docs/fundamentals/sim-vs-live/) 使用对应的 Account ID 和已取得的 [OAuth 访问令牌](https://api.tradestation.com/docs/fundamentals/authentication/auth-overview/)。需有账户读取及交易权限，过期后须自行更新。个人授权限获准账户，公开应用须先取得合作授权。

支持活跃的美元 Cash 账户、普通美股字母代码和整股 DAY、GTC、IOC 或 FOK 限价委托（可用期限取决于路由和标的）。按 [官方 v3 规范](https://api.tradestation.com/docs/specification/) 查询账户、持仓和近期订单，单号与账户匹配后才允许撤单。跨日移出近期查询窗口的订单请在券商端核对。SIM 会模拟即时成交。本包的部分成交、撤单等验证使用离线响应。

持仓按 Last 估值。按账户查询 Open 状态并跟随 NextToken，最多 10 页。遇到不支持的订单、分页异常或跨账户记录时中止读取。
