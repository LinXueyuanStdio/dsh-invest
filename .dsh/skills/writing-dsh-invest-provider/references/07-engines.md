# 07 · 引擎与风控规则

> 引用都是仓库根相对路径 + 行号，核实于 2026-11-27。行号会随代码漂移，它只回答「去哪找」。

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
注册表：`packages/dsh-invest/src/shared/indicator/registry.ts:20-30`。

| 规则 | 原因 |
|---|---|
| `language` 就是 id，重复注册**抛错**（同 id 纪律见 `packages/dsh-invest/src/shared/registry.ts:71-74`） | 「图上这条线和回测里那条线算得不一样」会变成没人能解释的问题 |
| `run` 收 `(script, bars, { inputs, signal })`（`packages/dsh-invest/src/shared/indicator/engine.ts:91-95`） | `signal` 要响应：用户切标的时会 abort |
| `velaEngine?` 由核心原样交给 vela-controller（`packages/dsh-invest/src/shared/indicator/engine.ts:96-97`） | 你不 import Vela，也不调它的 `register*` |
| host 与 client **各有一张表** | host 给自选/回测/信号脚本，client 给图表；同一个字段名、不同的服务实例 |

`list()` 返回的是**投影**：只留 `language` / `side` / `incremental`，`run` 与 `velaEngine` 不下发
（`packages/dsh-invest/src/shared/indicator/registry.ts:55-63`）。`defaultEngine` 图表接缝用来给某
语言指定默认引擎（[`03-provide-ui/other-surfaces.md`](./03-provide-ui/other-surfaces.md) §3）。

⚠️ **`IndicatorEngineRegistry` 没有从 `dsh-invest` 导出**：`packages/dsh-invest/src/index.ts:272-281` 只导出引擎
侧的 `IndicatorEngine` / `IndicatorEngineInfo` / bar·plot·marker 等类型。注册表那一面只能结构
重述，先例是 `packages/dsh-invest-pine/src/shared/register.ts:24-26`。

真实先例：`packages/dsh-invest-pine` 双半注册（`packages/dsh-invest-pine/src/shared/register.ts:107-114`；
两个调用点是 `packages/dsh-invest-pine/src/index.ts:22` 与 `packages/dsh-invest-pine/src/client/index.ts:77`）。

## 2 · 回测引擎（一种执行方式一个引擎）

```ts
{ info: { id, label, sources: ['binance', 'hyperliquid'], assetClasses, capabilities },
  estimate(input) { /* 读本地数据估费用/滑点/资金费；估不出就抛，不要返回 0 */ },
  run(input) { /* 用调用方给的 bars 跑，不联网 */ } }
```

契约：`packages/dsh-invest/src/shared/backtest/engines.ts:83-89`；
注册表：`packages/dsh-invest/src/host/backtest/engines.ts:14-20`（`find(sources)` 按覆盖选引擎，
`:35-37`）。

三条容易写错的形状：

- `run` 的入参 / 出参叫 `BacktestExecutorSessionInput` / `BacktestExecutorSessionResult`
  （`packages/dsh-invest/src/shared/backtest/engines.ts:56-59`、`:71-80`），不是 `BacktestRun*` —— 照老名字写结构
  类型编译不过。
- `engineCovers` 要求请求的每个源都在 `info.sources` 里，且请求不能为空
  （`packages/dsh-invest/src/shared/backtest/engines.ts:92-93`）；内置引擎的 `sources` 是 **getter**，每次读都问一遍
  当前已注册的 venue（`packages/dsh-invest/src/host/backtest/engines.ts:69-82`），所以它在 `find()` 里看到的是**当下**
  的覆盖表。`find()` 取第一个覆盖的引擎（`:35-37`）。
- `info.id` 就是注册表 key，同 id 注册**抛**（`packages/dsh-invest/src/shared/registry.ts:71-74`）；
  `<plugin>:` 前缀是约定不是校验（内置那个叫 `builtin:simple`，`packages/dsh-invest/src/host/backtest/engines.ts:80`）。

⚠️ **`BacktestEngine` / `BacktestEngineInfo` / `BacktestEngineRegistry` 没有从 `dsh-invest`
导出**（`packages/dsh-invest/src/index.ts` 里没有），`BacktestCostInput` / `BacktestCostEstimate` /
上面那两个 session 类型也一样。所以第三方引擎只能结构重述类型。这是现状，不是笔误 ——
写之前先去 `packages/dsh-invest/src/index.ts` 确认一次，别照抄二手文档。

两条硬规则：

- **`estimate` 估不出就抛**，返回 0 会让回测把成本当成零。
- **`run` 不自行联网**：bars 由调用方给，引擎只算。

报错语义：宿主动作里抛出的错误由代理翻译 —— 带合法 `code` 的保留，没有码才归 `script-error`
（`packages/dsh-invest/src/host/actions/broker.ts:770-773`）。引擎本身可以只抛普通 `Error`。

## 3 · 风控规则（下单前的硬规则）

```ts
ctx.inject(['investRiskRules'], (injected) => {
  const rules = injected.get('investRiskRules') as RiskRuleRegistry;
  return ctx.effect(() => rules.register({
    id: 'acme:max-position',
    label: '单标的上限',
    evaluate(input, config) { return { decision: 'allow', code: 'ok', detail: 'within limits' }; },
    resolveAsk?(input, config, context) { /* ask 之后自己收口 */ },
  }), 'acme:risk');
});
```

契约：`packages/dsh-invest/src/host/trading/risk.ts:72-106`；
注册表：同文件 `:110-113`（实现 `:297-315`）。

| 字段 | 含义 |
|---|---|
| `builtin` | 内置规则的标记，会随清单下发（`packages/dsh-invest/src/client/trading-api.ts:115`）；同 id 注册一律抛（`risk.ts:301-303`），谁都不能覆盖谁 |
| `timeoutMs` | 单次判定超时；缺省用订单门的 50 ms（`risk.ts:283`，问 LLM 的规则要声明更长的预算） |
| `requiresHuman` | 这条规则是否允许无人下单；**缺省 true（fail closed）**，别用 id 猜（`risk.ts:83-87`） |
| `evaluate` | 同步或异步；返回 allow / ask / deny |
| `resolveAsk` | `ask` 之后由规则自己收口；没有它时退回订单门自带的 approval 通道（见下） |

没有 `resolveAsk` 的 `ask` **不是**一律 fail closed：订单门退回 `input.approval`，拿到
`allowed-once` 就放行，否则回 `approval-unavailable` / `approval-rejected`
（`packages/dsh-invest/src/host/trading/order-gate.ts:229-239`；那段注释还写着「fail closed」，
以代码为准）。

`id` 只要求非空且唯一（`risk.ts:301-303`）：`acme:` 前缀是约定，不是校验。

判定依赖 `RiskRuleContext`（`approval` / `approve`，`risk.ts:100-106`）由订单门注入，规则
**不直接 import 服务**。

⚠️ **`RiskRule` / `RiskRuleRegistry` / `RiskInput` / `RiskVerdict` / `RiskRuleContext` 都没有从
`dsh-invest` 导出**（`packages/dsh-invest/src/index.ts` 里没有），和回测那边一样只能结构重述。

## 4 · 三个面怎么选

| 你想做的事 | 面 |
|---|---|
| 一种新语言的脚本指标（Pine、Lua…） | 指标引擎 |
| 一段策略在历史数据上跑一遍 | 回测引擎 |
| 下单前挡一刀（仓位/频率/黑名单/人批） | 风控规则 |
| 真的把单发到交易所 | **执行面**（[`execution.md`](./02-provide-data/execution.md)） |
| 只是想读一段脚本的结果 | 指标引擎的 `run`，不要造动作 |

## 5 · 探测与降级

三个服务都是动态注入：老核心上没有 `investBacktestEngines` 时，你的插件应该**少一个能力**，
而不是整页起不来。写法统一：

```ts
// 这两个 *Like 就是 §2 / §3 说的「按代码重述」的类型（核心不导出注册表）。
type BacktestEnginesLike = { register(engine: BacktestEngineLike): () => void };

ctx.inject(['investBacktestEngines'], (injected) => {
  const service = injected.get('investBacktestEngines') as BacktestEnginesLike | undefined;
  if (service === undefined || typeof service.register !== 'function') return;  // 静默缺席
  return ctx.effect(() => service.register(engine), 'acme:backtest');
});
```

`features.includes(...)` 在 host 侧**不覆盖**这三个服务（清单里没有引擎/风控项，
`packages/dsh-invest/src/host/invest/runtime.ts:422-435`；见 [`00-map.md`](./00-map.md) §5），
所以这里只能用「注入到了没有」判断。
