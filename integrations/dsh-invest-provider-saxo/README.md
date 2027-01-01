<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-saxo/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-saxo</h1>

<p align="center"><strong>Saxo OpenAPI</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-saxo"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-saxo?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-saxo/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[Saxo](https://www.home.saxo/) 通过 OpenAPI 提供多资产账户和交易服务。本包接入美元非保证金账户，使用 OAuth 访问令牌和账户标识 `AccountKey`。

## 安装与配置

```bash
pnpm add dsh-invest-provider-saxo
```

模拟环境可登录[开发者门户获取 SIM 令牌](https://www.developer.saxo/openapi/token)。生产应用按[官方流程申请访问](https://www.developer.saxo/openapi/learn/request-app-access)并完成 OAuth 授权。`AccountKey` 用于选择账户，不能代替访问令牌。

选择 [SIM 或 LIVE](https://www.developer.saxo/openapi/learn/environments)，提供此环境的 OAuth access token 和 [AccountKey](https://www.developer.saxo/openapi/referencedocs/port/v1/accounts/get__port__me)。需要账户、持仓、标的和委托活动读取权限，交易需额外授权。LIVE 和[第三方应用](https://www.developer.saxo/openapi/learn/request-app-access) 需分别确认资格。令牌过期需自行更新。

限已启用的美元非保证金账户。代码栏填写 [Stock 的数字 UIC](https://www.developer.saxo/openapi/referencedocs/ref/v1/instruments/get__ref__details_uic_assettype)。下单前核对 UIC、可交易标志和币种。只发整股 [DayOrder 或 GoodTillCancel 限价单](https://www.developer.saxo/openapi/referencedocs/trade/v2/orders/post__trade)，标记为自动委托。净持仓跨页时停止，不提交部分结果。

按账户、订单号查询[最新委托活动](https://www.developer.saxo/openapi/referencedocs/cs/v1/audit-orderactivities/get__cs_audit_orderactivities)。成交数量或均价不明确时需到券商端核对。仅在确认撤销后报告已撤。测试使用离线响应。

撤单前必须在委托活动中核实下单时的 ExternalReference。缺失或不匹配时请到券商处核对。

使用净持仓 CurrentPrice 估值，报价可能延迟。[挂单](https://www.developer.saxo/openapi/referencedocs/port/v1/orders/get__port)按账户查询全部状态，以实际返回条数翻页，最多 10 页。

[原生改价](https://www.developer.saxo/openapi/referencedocs/trade/v2/orders/patch__trade)仅用于本连接的独立限价单。保留原单数量和期限，以最新委托活动复核同一订单的新价及累计成交。若记录滞后，须到券商端核实，不自动再次修改。
