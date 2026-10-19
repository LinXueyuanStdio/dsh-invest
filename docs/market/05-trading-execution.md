# 05 · 交易与执行：行情市场 ≠ 可交易通道

> 先判断：你要的是“能看这个市场的行情”，还是“能在这个市场下单”？
> 两者可以同时做，但**不是同一个契约**。把行情接通并不自动获得交易能力；
> 把交易所的 API key 塞进行情 provider 是错误的分层。

## 1. 只做行情/图表/自选（推荐先做）

完成 [`02`](./02-host-feed-venue.md)、[`03`](./03-settings-and-client-wiring.md)、
[`04`](./04-watchlist-and-catalog.md) 即可。交易侧**不需要改**。

此时：

- `feed` 只读公开行情；不需要凭据；
- 设置里的 provider 只有 baseUrl/代理；
- 不碰 `host/trading/**`、`trading-accounts.tsx`、账户/密钥；
- e2e 只验证读行情/切图/自选。

## 2. 要做交易时，先分清 4 个概念

| 概念 | 代码/落点 | 说明 |
|---|---|---|
| **executor** | `host/trading/*`、`ExecutorInfo` | 具体交易通道（paper/binance…） |
| **account** | `TradingAccount`、`trading-accounts.tsx` | 归属某个 executor + mode + 凭据引用 |
| **mode** | `paper/testnet/live` | 同一账户的执行环境 |
| **risk/order gate** | `order-gate.ts`、`risk.ts` | 限额、白名单、人工审批、run 绑定 |

行情 `Venue` 与 executor **不是一对一**：一个交易所可能既有公开行情，又有私有交易 API；
但代码路径必须分开：

- 行情：`HostFeed` → `/dsh-invest/data/:venue/bars`，无凭据；
- 交易：executor → 私有 REST/WebSocket，凭据只在 executor 调用点解析。

## 3. 新增一个可交易市场的最小步骤

> 当前仓库只实现了 paper 与 Binance；新增交易通道是**大工程**，不要把它当作
> “加一个 venue 配置”。

### 3.1 先做只读账户/连接探测

1. `host/trading/<venue>.ts`：实现 `Executor` 的接口（参考 `binance.ts`）；
2. 账户连接/测试/读取余额/持仓；
3. 不实现下单，先在 `trading-accounts` 显示连接状态、错误可读；
4. 凭据走 host 凭据缝/`credentials.json` 的现有模式（参考 Binance），
   **不把明文写进账户文件/日志/journal**；
5. 测试：连接成功/失败、错误码、密钥不回显、不写日志。

### 3.2 再做订单

- 下单前必须经过 `order-gate`：
  - run/account/intent 一致性；
  - 限额（单笔/日/持仓/滑点/白名单）；
  - `live` 默认 `human-approval`；
- 订单状态机/idempotency/对账；
- 失败可重试且不重复下单；
- 审计：只记 accountId/字段名/时间，不记密钥；
- 测试：限价/市价、拒单、部分成交、超时、重复请求、断线恢复。

### 3.3 账户 UI

- 新建账户时 **account-id 随 account-name 自动生成**（slug），并校验合法性；
- 编辑账户保留 id 不变；
- 模式切换（paper/testnet/live）要重置凭据、live 默认人工审批；
- 移除账户前检查是否有 active run（`run-active`）。

## 4. 需要新市场特有规则的场景

- **股票/期货**：交易日历、集合竞价、涨跌停、合约乘数、结算/交收、复权。
  这些规则必须同时被行情、风控、下单消费；不要只在下单层实现。
- **外汇**：T+0/杠杆/点差/展期；账户币种与报价币种不同，金额必须带币种。
- **期权**：到期、行权价、call/put、保证金模型；`DerivativeAxes` 已有字段，
  但交易/结算实现需要单独设计。
- **加密永续**：资金费率、逐仓/全仓、强平；Hyperliquid 已有 perp 行情，
  但交易通道尚未接。

如果新市场需要上述规则，先补
[`01-domain-model.md`](./01-domain-model.md) §3 的 `MarketRules`，再谈交易。

## 5. 凭据与安全（硬约束）

参考 `docs/architecture/07-trust-and-roadmap.md`、`16-storage-evidence.md`：

- 核心**不持有**明文；只存引用/标记；
- 浏览器不接收密钥；设置页只显示“已配置/未配置”；
- 日志/journal/audit 不写 key/secret；
- 文件权限 0600；部署文档必须说“无法向同一 OS 用户的 agent 隔离机密”；
- 不把“凭据服务”宣传成安全边界。

## 6. 交易层验收

- [ ] 行情与交易两条路径分开；行情不需要凭据
- [ ] executor 有连接测试/错误码/超时
- [ ] account id 自动生成 + 合法性校验；编辑不改 id
- [ ] live 默认人工审批；限额外置
- [ ] 密钥不回显、不入日志、不入账户文件
- [ ] 订单幂等/对账/断线恢复测试
- [ ] 新市场规则（session/contract/settlement）只有一份
- [ ] 未完成前，UI 明确“只读/不可交易”，不放假按钮
