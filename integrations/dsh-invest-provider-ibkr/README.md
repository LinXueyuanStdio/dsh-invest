<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-ibkr/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-ibkr</h1>

<p align="center"><strong>IBKR Client Portal Gateway</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-ibkr"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-ibkr?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-ibkr/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

仅支持[个人本机网关](https://www.interactivebrokers.com/campus/ibkr-api-page/web-api-trading/)。在同一机器运行官方 Client Portal Gateway，使用 Node 信任且适用于 localhost 的 TLS 证书，在浏览器自行登录并选好账户。插件固定直连 `https://localhost:5000/v1/api`，仅填写 Account ID。不保存券商密码，不代为登录、切换账户或确认警告。[会话到期](https://www.interactivebrokers.com/docs/web-api/authentication/faq)或登录冲突须手工处理。

使用 [isPaper 和 selectedAccount](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/accounts/receive-brokerage-accounts) 区分模拟和实盘，要求非层级美元现金账户，tradingType 明确返回 CASH。仅支持美元账簿、[普通股票持仓](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/portfolio/positions-new)、SMART 路由和常规交易时段。代码填写数字 conid。按[合约详情](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/contract/contract-information-by-contract-id)检查 STK、USD 和 SMART。

[整股 DAY 或 GTC 限价委托](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/orders/place-order)遇到需要回复的警告即停止，须在券商处核对后再操作。[单笔委托查询](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/order-monitoring/order-status)可能无法取得上一会话的已结订单。只撤单个正整数单号，并用委托状态确认。测试只使用离线模拟响应。账户准入、纸面交易资格及第三方分发须单独取得 IBKR 授权。

撤单还会对照[活动委托](https://www.interactivebrokers.com/docs/web-api/v1/endpoints/order-monitoring/live-orders)回传的账户和客户单号。找不到对应记录、客户单号不符或已在等待撤销时，不再发出撤单请求。

按网关持仓的市场价估值。活动委托必须返回完整快照和[结构化限价](https://www.interactivebrokers.com/api/doc.json)，条数达到 1000 或状态不明时不返回部分列表。

[原生改价](https://www.interactivebrokers.com/docs/web-api/api-reference/trading/trading-orders/modify-open-order)只支持当前账户中本驱动提交、尚未成交的 SMART 股票限价单。沿用券商返回的 DAY 或 GTC，改后必须在相同单号下确认新价。若遇警告、网关限流或快照滞后，请在网关核实，驱动不会自动确认或重发。
