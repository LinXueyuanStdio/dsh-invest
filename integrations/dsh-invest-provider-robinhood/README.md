<p align="center">
  <img src="https://raw.githubusercontent.com/LinXueyuanStdio/dsh-invest/main/integrations/dsh-invest-provider-robinhood/icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">dsh-invest-provider-robinhood</h1>

<p align="center"><strong>Robinhood Trading MCP · 实验性只读</strong></p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-invest-provider-robinhood"><img alt="npm" src="https://img.shields.io/npm/v/dsh-invest-provider-robinhood?label=npm&amp;color=4d6bfe"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/LinXueyuanStdio/dsh-invest/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-robinhood/LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-2f6f4f.svg"></a>
</p>

[Robinhood](https://robinhood.com/) 为获授权的外部智能体提供 Trading MCP。本包只读账户和股票持仓，使用 OAuth 访问令牌，无需填写 API Key。

## 安装与配置

```bash
pnpm add dsh-invest-provider-robinhood
```

按[外部智能体接入指南](https://robinhood.com/us/en/support/articles/agentic-trading-overview/)确认账户资格和授权流程。授权成功后，在券商连接中填入对应账户的访问令牌。

仅供获授权的外部智能体账户使用。提供[专用 OAuth 客户端](https://robinhood.com/us/en/careers/tech-blog/the-day-we-let-agents-trade/)颁发、用于 [Trading MCP](https://robinhood.com/us/en/support/articles/agentic-trading-overview/) 的令牌。授权、续期在插件外完成。不要填写密码、浏览器 Cookie 或其他客户端的令牌。

按 [MCP Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) 建立会话，发现[官方账户工具](https://robinhood.com/us/en/support/articles/trading-with-your-agent/)，仅调用 get_portfolio 和 get_equity_positions。两者必须能显式指定同一账户，返回带账户标识的 JSON。要求美元账户、明确的现金余额和完整持仓总数。

公开说明没有给出授权后返回的字段。连接时在 mapping 填入经确认的路径 JSON。以下为本地测试样例，不能假设与线上一致。前四项相对组合，随后三项相对持仓响应，最后三项相对单行持仓。请勿将购买力映射为现金。

```json
{
  "portfolioAccount": "id", "cash": "ledger.cash", "currency": "currency", "equity": "equity",
  "positionsAccount": "id", "positions": "positions", "totalCount": "count",
  "ticker": "symbol", "quantity": "qty", "averagePrice": "price"
}
```

若账户返回可核实的可用现金或冻结金额，可在 mapping 中补充 availableCash 和 frozenCash，路径相对组合。若持仓行返回现价或可卖股数，可补充 markPrice 和 availableQty，路径相对单行持仓。配置后缺失任一对应字段就会拒绝快照。公开文档将 get_equity_orders 描述为订单状态历史，未公布完整的活动委托响应或分页约定，暂不提供挂单列表。

令牌过期、工具不能显式选账户、有下一页或缺少必填字段时，连接失败。仅验证了离线协议与映射，未验证获授权账户的真实 schema，不提供报撤单。
