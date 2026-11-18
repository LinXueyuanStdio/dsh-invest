# 05 · 执行面

适用：任何带 `facets.execution` 的包。这个清单的 P0 项**每一条都可能亏钱**。

先读 [`../06-execution.md`](../06-execution.md)。

---

## 1 · 注册期（不通过就装不上）

- [ ] **P0** `adapter` 存在（**必填**，`shared/invest/validation.ts:281-288`）。
- [ ] **P0** `caps.markets` 非空、是声明市场的子集。
- [ ] **P0** 市场 > 1 → `perMarket: true`，且实现了 `createIn`；否则 `create`。
- [ ] **P0** `caps.modes` / `caps.methods` 非空；`methods` 里每一项都**真的实现了**。
- [ ] **P0** `credential` 是字段**描述**数组（`key`/`label`/`secret?`/`required?`/`env?`），
  不是值。`label` 是普通字符串，不是双语。
- [ ] **P0** **V6 闭集**：manifest 会创建的每个执行器 id 都在 `adapter.executorIds` 里。
- [ ] **P1** 多市场模式不同时用 `modesFor(market)`（静态集合，不看设置）。
- [ ] **P1** 旧 id 语法才用 `executorId(mode, market)`；不要用它隐藏市场。

## 2 · 执行器

- [ ] **P0** `place(intent, account)` 的返回值分两种：`RestingOrder` = 已受理未成交，
  其余按成交处理。**未成交不是异常**。
- [ ] **P0** 未知结果（超时/断连/5xx）**必须能对账**；不能假设「没返回 = 没下单」。
- [ ] **P0** 先落地订单意图（run 日志 / events）再出网；不要依赖异步日志的顺序。
- [ ] **P0** 出站用 `scope.egress(connectionId?)`，**每次请求重新取**（用户在线改代理要生效）。
- [ ] **P1** `selectable: false` 只从“可新建”列表隐藏，不删注册表（历史 Run 还要能找到它）。
- [ ] **P1** paper 执行器的 bar/资金费来自 `scope.paper`；手续费/保证金/资金费入账仍在你这边。

## 3 · 凭据

- [ ] **P0** 密钥走 `credentialStore` / `adapter.credentials`；**不进 manifest、日志、错误、测试夹具**。
- [ ] **P0** `read` 不缓存（改 Key 下一次操作就生效）。
- [ ] **P0** 写空字符串 = 保留原值；清空用 `remove`。
- [ ] **P1** `typeof ctx.invest.credentialStore === 'function'` 探测后再传进工厂（老核心没有它）。

## 4 · 测试

- [ ] **P0** 测试里**永远不下真单**：用假 adapter / 假执行器。
- [ ] **P0** 一条「`place` 抛错 → 不产生成交」的用例。
- [ ] **P0** 一条「未知结果 → 对账能收敛」的用例。
- [ ] **P1** 一条「凭据缺失 → 明确的失败说明，不是崩溃」的用例。
- [ ] **P1** e2e 里真实凭据只跑**只读**方法（`fetchBalance`），且用 opt-in 环境变量。

## 5 · 风控（另一个面）

- [ ] **P1** 需要下单前硬规则时注册 `investRiskRules`（[`../11-engines.md`](../11-engines.md) §3）。
- [ ] **P1** `requiresHuman` 缺省 true（fail closed）；`ask` 没有 `resolveAsk` 等于拒绝。
- [ ] **P1** `timeoutMs` 缺省 50 ms —— 要问人或问 LLM 必须显式调大。

## 6 · 症状速查

| 症状 | 先查 |
|---|---|
| 注册被拒：缺 adapter | §1 第一条 |
| 注册被拒：market 多但没 perMarket | §1 第三条 |
| 注册被拒：executor 不在闭集 | §1 第六条（V6） |
| 账户页没有连接入口 | adapter 的 `probe`/`cards` 没给账户卡 |
| 下单成功但界面不显示 | `place` 返回形状；`RestingOrder` 的语义 |
| 改了代理不生效 | 缓存了 `scope.egress()` 的结果 |
