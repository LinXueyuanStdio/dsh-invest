# 06 · 执行面（账户 / 下单 / 持仓）

执行面是**风险最高**的面：它的 bug 不是图表不好看，而是真金白银。
这一页只写「不写下来就会亏钱」的约束；类型见 `packages/dsh-invest/src/index.ts:269-324`。

## 1 · 一份最小执行切面

```ts
const acme: VenueManifest = {
  id: 'acme',
  /* … markets … */
  facets: {
    execution: {
      caps: { modes: ['paper', 'live'], markets: ['stock'], methods: ['createOrder', 'fetchBalance', 'fetchPositions'] },
      credential: [{ key: 'apiKey', label: 'API Key', secret: true }, …],
      adapter: acmeAdapter,                    // ★ 必填
      perMarket: true,                         // 多市场时必须
      createIn: (mode, market, scope) => acmeExecutor(mode, market, scope),
      modesFor: (market) => (market === 'stock' ? ['paper', 'live'] : ['live']),
    },
  },
};
```

市场键由 `marketKey(family, contract)` 生成（`stock`、`linear-usdt`…），
必须与 `manifest.markets` 声明的一致。`credential` 的 `label` 是**普通字符串**
（不是双语 `LocalizedText`，`packages/dsh-invest/src/shared/exchanges.ts:13-21`）。

## 2 · `adapter` 是必填，不是可选装饰

`ExecutionFacet` 的 `adapter?: ExchangeAdapter` 在类型上可选，但**校验期强制**：
缺了它注册就被拒（`packages/dsh-invest/src/shared/invest/validation.ts:281-288`）。理由是
「没有 adapter 就没有凭据面、探针与账户卡，投影出的执行器是能建但没地方连的空壳」。

`ExchangeAdapter`（`packages/dsh-invest/src/host/trading/exchange-registry.ts:82-111`）
是**同一份事实的三种投影**：

| 方法 | 回答什么 |
|---|---|
| `probe(input)` | 这组凭据现在能干什么（能力目录）。失败要折进 `capability`，**不要抛网络错误** |
| `cards(input)` | 把能力折成账户卡 / 数据源卡（纯函数） |
| `venue(source)` | 把一条派生数据源变成 HostFeed 的 `venue`；不认识的返回 `undefined` |
| `executorIds` | 你会创建哪些执行器 —— **V6 闭集**：manifest 会创建的执行器必须都在这里 |
| `credentials?` | 适配器自己的凭据读写面；核心不再保存任何交易所密钥 |

## 3 · caps 与身份

| 字段 | 规则 |
|---|---|
| `modes` | 只能 `paper` / `testnet` / `live`（`shared/trading/types.ts:7`） |
| `markets` | 非空，且是声明市场的子集 |
| `methods` | 非空；`createOrder` `cancelOrder` `fetchBalance` `fetchPositions` `fetchOrders` `fetchMyTrades` `setLeverage` `setMarginMode` |
| `credential` | 字段**描述**（label/secret/placeholder），不是值 |
| `perMarket` | 市场 > 1 时**必须** `true`（否则投影只取第一个市场 = 静默漏市场） |
| `create` / `createIn` | `perMarket` 用 `createIn(mode, market, scope)`，否则 `create(mode, scope)` |
| `modesFor(market)` | 某个市场真正支持的模式；**注册期静态**，不能看设置/探测结果 |
| `executorId(mode, market)` | 覆盖派生 id（旧 id 语法不同的 provider 用）；结果必须在 `adapter.executorIds` 里 |

**把方法说全，别多报**：`methods` 里每一个都该真的能跑。ccxt 的做法是
`caps.methods = 上游 has ∩ 我们实现了的`，空集就**不注册执行面**
（`integrations/dsh-invest-provider-ccxt/src/shared/manifest.ts:374-405`）。

## 4 · 执行器

`TradingExecutor`（`packages/dsh-invest/src/host/trading/executors.ts:35-73`）：
`id`、`modes`/`mode`、`orderTypes?`、`credentialFields?`、`credentials?`、`market?`、
`venue?`、`selectable?`、`place(intent, account)`，以及可选的「查挂单」。

- **`place` 返回 `RestingOrder` 表示「已受理但未完全成交」**，其余返回值按成交处理。
  未成交**不是异常**，挂单是实盘的正常状态。
- 执行器按**工作区**实例化；`ExecutorScope`（`host/trading/executors.ts:208-234`）给你
  `root`、`egress(connectionId?)`、`now()`、`paper?`、`connect?`、`credentialStore()`。
  **出站面是函数**：用户在运行中改代理，必须下次请求就生效 —— 不要在建执行器时把
  `egress` 的结果存下来。
- `paper` 执行器的数据（哪根 bar、哪几条资金费）来自湖；手续费、保证金、资金费入账
  仍然在你这边（`ExecutorScope.paper` 是**数据**不是计算）。

## 5 · 四条硬要求

1. **先落地意图，再发单。** 订单意图必须先可追溯（run 日志 / events），再出网。
   仓库自己的教训写在 `docs/architecture/11-layering.md:70-82`：不要把它做成
   「日志是异步的所以顺序无所谓」。
2. **未知状态要能对账。** 超时、断连、5xx 之后订单**可能已经成立**。`place` 的未知结果
   必须能被后续查询收敛，不能假设「没返回就是没下单」。
3. **测试里永远不下真单。** 用假 adapter / 假执行器；真实凭据只在 e2e 的 opt-in 套件里，
   且只读（`fetchBalance`）。
4. **凭据、账户 id、签名、金额不进日志。** 详情见 [`08`](./08-config-credentials.md) §4。

## 6 · 三个真实实现里值得抄的做法

| 场景 | 做法 | 出处 |
|---|---|---|
| 一个 manifest 三个市场，模式不同 | `modesFor(market)`，COIN-M 没有 paper | `integrations/dsh-invest-provider-binance/src/index.ts:184` |
| 一 venue 多市场，一个切面拆多个执行器 | `perMarket: true` + `createIn` | `integrations/dsh-invest-provider-ccxt/src/shared/manifest.ts:326-334` |
| 上游没有限速，但交易所会踢 | 自己在执行器里串行化 + 30/30s 令牌桶 | `integrations/dsh-invest-provider-longbridge/src/host/throttle.ts:1-11,42-73` |
| 一个源要有测试网身份 | 拆成**两个** manifest（数据不能混），不是两个 mode | `integrations/dsh-invest-provider-binance/src/shared/manifest.ts:2-9` |

## 7 · 注册顺序

```ts
export function apply(ctx: InvestHostCtx): void {
  // 先造凭据存储（adapter/executor 的工厂会用到它）
  const store = (options: CredentialStoreOptions) => ctx.invest.credentialStore(options);
  ctx.effect(() => ctx.invest.provideVenues(acmeManifests(store)), 'acme:venues');
}
```

`credentialStore` 要用 `typeof ctx.invest.credentialStore === 'function'` 探测再传下去 ——
旧核心上没有它，直接调用会 `undefined is not a function`
（`integrations/dsh-invest-provider-binance/src/index.ts:256-262` 的写法）。

## 8 · 风控规则（另一个面，别混）

下单前的硬规则（仓位上限、频率、黑名单）不是执行面的一部分，而是
`ctx.investRiskRules.register(rule)`（`packages/dsh-invest/src/host/trading/risk.ts:73,110-113`）。
见 [`11-engines.md`](./11-engines.md)。
