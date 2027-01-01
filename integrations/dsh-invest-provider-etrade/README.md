<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-etrade/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-etrade</h1>

<p align="center"><strong>E*TRADE</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-etrade"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-etrade?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-etrade/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[E*TRADE](https://us.etrade.com/) 的开发者 API 提供账户、持仓和订单服务。本包接入美元现金账户，支持普通美股限价委托。

## 安装与配置

```bash
pnpm add dsh-invest-provider-etrade
```

登录后可[申请 Sandbox Consumer Key](https://us.etrade.com/etx/ris/apikey)。生产环境请按[开发者中心的 Production Key 流程](https://developer.etrade.com/getting-started/)提交用途调查和协议。取得应用密钥后，还要完成账户的 OAuth 1.0 授权。

配置账户的普通 Account ID，以及对应环境的 Consumer key、Consumer secret、[OAuth 1.0 access token 和 token secret](https://apisb.etrade.com/docs/api/authorization/get_access_token.html)。令牌由获准应用自行取得并更新。testnet 使用 apisb，live 使用 api，密钥分开。Individual Key 仅限本人，向多个用户提供应用前需按 [E*TRADE 要求](https://developer.etrade.com/getting-started) 取得 Vendor Key。

连接[活跃现金经纪账户](https://apisb.etrade.com/docs/api/account/api-account-v1.html)，按 [余额](https://apisb.etrade.com/docs/api/account/api-balance-v1.html) 和 [持仓](https://apisb.etrade.com/docs/api/account/api-portfolio-v1.html) 读取美元资金和美股多头。多页持仓、非股票、空头会阻止下单。沙箱样本若不符合上述条件，驱动同样拒绝执行。

[委托](https://apisb.etrade.com/docs/api/order/api-order-v1.html) 只支持整股、常规时段、DAY、GTC、IOC 或 FOK 限价。先预览，核对账户、标的、方向、价格、数量。预览有提示时暂停，须在券商端审核。提交和预览沿用同一客户单号，查单最多读取 10 页近期委托。撤单后回查最终状态。测试只使用离线响应，沙箱不能验证真实撮合。

持仓按券商市值除以股数估值。挂单按 marker 分页核对，包含撤销待确认的委托，最多读取 10 页，分页不完整即停止。
