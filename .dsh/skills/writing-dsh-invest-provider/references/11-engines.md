# 11 · 引擎与风控规则

三个「往核心里装一个可执行体」的面：脚本指标引擎、回测引擎、下单前风控。
三个都不需要 venue manifest，走的是**独立服务**。

## 1 · 指标引擎（一种脚本语言一个执行体）

```ts
ctx.inject(['investIndicatorEngines'], (injected) => {
  const registry = injected.get('investIndicatorEngines') as IndicatorEngineRegistry;
  return ctx.effect(() => registry.register({
    language: 'acme',                 // ★ 同时是注册表 id：一种语言只能有一个引擎
    side: 'host',                     // 或 'client'
    capabilities: { /* 见 IndicatorEngineCapabilities */ },
    async run(script, bars, opts) { return { plots, markers, warnings }; },
    velaEngine?() { /* 可选：交给图表适配器，核心不 import Vela */ },
  }), 'acme:engine');
});
```

契约：`packages/dsh-invest/src/shared/indicator/engine.ts:80-98`；
注册表：`packages/dsh-invest/src/shared/indicator/registry.ts:19-35`。

| 规则 | 原因 |
|---|---|
| `language` 就是 id，重复注册**抛错** | 「图上这条线和回测里那条线算得不一样」会变成没人能解释的问题 |
| `run` 收 `(script, bars, { inputs, signal })` | `signal` 要响应：用户切标的时会 abort |
| `velaEngine?` 由核心原样交给 vela-controller | 你不 import Vela，也不调它的 `register*` |
| host 与 client **各有一张表** | host 给自选/回测/信号脚本，client 给图表；同一个字段名、不同的服务实例 |

`list()` 返回的是**投影**（`IndicatorEngineInfo`），`run`/`velaEngine` 不下发
（`shared/indicator/registry.ts:59-66`）。`defaultEngine` 图表接缝用来给某语言指定默认引擎
（[`10`](./10-client.md) §3）。

真实先例：`packages/dsh-invest-pine` 双半注册（`packages/dsh-invest-pine/src/shared/register.ts:107-108`）。

## 2 · 回测引擎（一种执行方式一个引擎）

```ts
{ info: { id, label, sources: ['binance', 'hyperliquid'], assetClasses, capabilities },
  estimate(input) { /* 读本地数据估费用/滑点/资金费；估不出就抛，不要返回 0 */ },
  run(input) { /* 用调用方给的 bars 跑，不联网 */ } }
```

契约：`packages/dsh-invest/src/shared/backtest/engines.ts:83-89`；
注册表：`packages/dsh-invest/src/host/backtest/engines.ts:14-20`（`find(sources)` 按覆盖选引擎）。

⚠️ **`BacktestEngine` / `BacktestEngineInfo` / `BacktestEngineRegistry` 没有从 `dsh-invest`
导出**（`src/index.ts` 里没有），所以第三方引擎只能结构重述类型。这是现状，不是笔误 ——
写之前先去`src/index.ts` 确认一次，别照抄二手文档。

两条硬规则：

- **`estimate` 估不出就抛**，返回 0 会让回测把成本当成零。
- **`run` 不自行联网**：bars 由调用方给，引擎只算。

## 3 · 风控规则（下单前的硬规则）

```ts
ctx.inject(['investRiskRules'], (injected) => {
  const rules = injected.get('investRiskRules') as RiskRuleRegistry;
  return ctx.effect(() => rules.register({
    id: 'acme:max-position',
    label: '单标的上限',
    evaluate(input, config) { return { verdict: 'allow' | 'ask' | 'deny', reason }; },
    resolveAsk?(input, config, context) { /* ask 之后自己收口 */ },
  }), 'acme:risk');
});
```

契约：`packages/dsh-invest/src/host/trading/risk.ts:73-108`；
注册表：同文件 `:110-113`。

| 字段 | 含义 |
|---|---|
| `builtin` | 内置规则不可被插件覆盖；界面会标出来 |
| `timeoutMs` | 单次判定超时；缺省用订单门的 50 ms（问 LLM 的规则要声明更长的预算） |
| `requiresHuman` | 这条规则是否允许无人下单；**缺省 true（fail closed）**，别用 id 猜 |
| `evaluate` | 同步或异步；返回 allow / ask / deny |
| `resolveAsk` | `ask` 之后由规则自己收口；**没有它时 `ask` 一律 fail closed** |

判定依赖 `RiskRuleContext`（`approval` / `approve`）由订单门注入，规则**不直接 import 服务**。

## 4 · 三个面怎么选

| 你想做的事 | 面 |
|---|---|
| 一种新语言的脚本指标（Pine、Lua…） | 指标引擎 |
| 一段策略在历史数据上跑一遍 | 回测引擎 |
| 下单前挡一刀（仓位/频率/黑名单/人批） | 风控规则 |
| 真的把单发到交易所 | **执行面**（[`06`](./06-execution.md)） |
| 只是想读一段脚本的结果 | 指标引擎的 `run`，不要造动作 |

## 5 · 探测与降级

三个服务都是动态注入：老核心上没有 `investBacktestEngines` 时，你的插件应该**少一个能力**，
而不是整页起不来。写法统一：

```ts
ctx.inject(['investBacktestEngines'], (injected) => {
  const service = injected.get('investBacktestEngines') as BacktestEngineRegistry | undefined;
  if (service === undefined) return;                   // 静默缺席
  return ctx.effect(() => service.register(engine), 'acme:backtest');
});
```

`features.includes(...)` 在 host 侧**不覆盖**这三个服务（见 [`00-map.md`](./00-map.md) §5），
所以这里只能用「注入到了没有」判断。
