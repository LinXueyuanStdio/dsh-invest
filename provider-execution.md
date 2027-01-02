---
title: 模拟与实盘执行器
description: 从单市场模拟盘开始实现交易执行器，声明订单和账户能力。接入多市场、测试网或实盘时，核对凭据、连接探测、执行器标识及订单超时处理。
---

## 目标

本地模拟 先用模拟资金验证订单校验、撮合和账本。提供 K 线的来源不一定支持下单。

需要账户连接 支持测试网或实盘时，再实现交易所适配器和账户连接。

## 要改哪些文件

- `src/shared/manifest.ts`　声明 `facets.execution`，定义模式、市场和执行器工厂。
- `src/host/`　实现 `TradingExecutor`、交易规则和错误转换。模拟盘可参考 [<img class="package-icon" src="/blume-assets/content/_/7845d0fb2d122ee3.svg" alt="" width="20" height="20" />腾讯行情](https://github.com/LinXueyuanStdio/dsh-invest/tree/main/integrations/dsh-invest-provider-tencent-finance)的 [`src/host/tencent-paper.ts`](https://github.com/LinXueyuanStdio/dsh-invest/blob/main/integrations/dsh-invest-provider-tencent-finance/src/host/tencent-paper.ts)。
- `tests/`　使用固定行情和时钟测试委托、余额、持仓与撤单。联网执行器还需要模拟上游的拒单、超时和重复回报。

## 契约

### 单市场模拟盘

以下函数接收包里实现的执行器工厂，返回一份股票模拟盘的能力声明。`credential` 即使为空也要提供。

```ts
import type { ExecutionFacet } from 'dsh-invest';

export function paperExecution(
  create: NonNullable<ExecutionFacet['create']>,
): ExecutionFacet {
  return {
    caps: {
      modes: ['paper'],
      markets: ['stock'],
      methods: ['createOrder', 'cancelOrder', 'fetchBalance', 'fetchPositions'],
    },
    credential: [],
    create,
  };
}
```

工厂接收 `mode` 和 `ExecutorScope`。用 `scope.paper` 获取模拟撮合所需的行情和品种信息，使用 `scope.now` 读取时间。模拟流程不应请求真实交易凭据或发送真实委托。

### 多市场与交易所连接

| 情况 | 需要实现 |
| --- | --- |
| 多个市场 | 设置 `perMarket: true`，实现 `createIn(mode, market, scope)` |
| 不同市场支持不同模式 | 用 `modesFor(market)` 收窄可用模式 |
| 包含 `live` 或 `testnet` | 提供 `adapter`，声明凭据字段、连接探测和执行器 ID |
| 自定义执行器 ID | 用 `executorId(mode, market)` 生成，核对 `adapter.executorIds` 覆盖全部结果 |

交易所请求通过 `scope.egress` 发送。提供商负责管理凭据，界面只需要已配置状态和掩码。不要在账户文件、会话事件或错误消息中写入密钥。

## 失败与重试

参数不合法或不支持的模式应在发出请求前拒绝。上游明确拒单和提交后响应超时要分别处理。超时时保留客户端订单标识和已知回报，通过查单、成交与对账确认状态。即使上游支持幂等键，也不能直接生成新标识重复发单。

## 验证

```bash
pnpm --filter dsh-invest-provider-tencent-finance exec vitest run tests/tencent-paper.spec.ts
```

示例覆盖整手数量、费用和当日买入限制。为自己的市场替换对应规则，并让模拟端口在误读实盘凭据或访问交易所时立即报错。最后在[本地模拟盘](/trading#paper)核对订单、成交和余额，无需实盘试单。

**查看界面示例 · 交易账户中的连接管理**

![交易账户中的连接管理](/blume-assets/content/content/_screenshots/12-provider-execution.png)
