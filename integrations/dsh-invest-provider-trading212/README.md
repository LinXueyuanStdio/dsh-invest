<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-trading212/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-trading212</h1>

<p align="center"><strong>Trading 212</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-trading212"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-trading212?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-trading212/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[Trading 212](https://www.trading212.com/) 向符合条件的 Invest 和 Stocks ISA 账户开放持仓、账户和订单 API。本包支持美元账户的美股整股限价交易。

## 安装与配置

```bash
pnpm add dsh-invest-provider-trading212
```

在应用中选择 Demo 或 Live，进入 **Settings → API (Beta)**，按[官方密钥生成指南](https://helpcentre.trading212.com/hc/en-us/articles/14584770928157-Trading-212-API-key)选择访问权限，生成并保存同一组 API Key 和 API Secret。

使用 [Trading 212 Public API](https://docs.trading212.com/api) 的 Demo 或 Live 授权。配置账户 ID 和该环境的 API key、API secret。需要账户摘要、持仓、委托、历史订单读取权限，交易另需下单和撤单权限。API 处于 Beta，仅限获准的 Invest 或 Stocks ISA。使用前核对 [API 条款](https://www.trading212.com/legal-documentation/API-Terms_EN.pdf)。

仅支持主币种为美元的账户和美股整股 DAY 或 GTC 限价单。AAPL 对应 AAPL_US_EQ，卖出使用负数量。持仓数量可含碎股，卖出上限取可交易数量。账户摘要限频为每 5 秒一次，同一执行操作只核对一次账户。遇到限流会停止该次请求。

活动委托查不到时回查最多 10 页历史，并按成交量加权核对均价。若记录缺失、滞后或超出窗口，需在券商端核对。未收到委托号时不会自动重试。测试使用离线响应。

只对 API 发起、美股、按股数提交的 DAY 或 GTC 限价单查撤。手机或网页手工委托不在本驱动的管理范围内。

以持仓 currentPrice 估值，按 reservedForOrders 显示委托冻结现金。活动委托清单包括手动提交的同类限价单，只有 API 单可由此驱动查撤。
