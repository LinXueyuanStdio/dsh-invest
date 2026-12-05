# 模拟盘维持保证金与强制平仓 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 Binance 永续模拟盘在权益低于维持保证金时强制平仓，并把「合成订单 + 成交 + risk/liquidation + 快照 + 状态」写成一条可重放、可去重的 journal 事实。

**Architecture:** 账户数学留在 provider（`advance` 计算维持保证金、平仓、生成 `TradingEffect`）；核心只负责把 effect 写成事件（适配器）与在 tick 上推进（宿主）。强平不是用户动作，所以用 `source:'external'` + `kind:'liquidation'` 的合成订单/成交记账，用新的一等事件 `risk/liquidation` 解释原因；`effectId` 由持仓的 `openedSeq` 派生，崩溃重放时不变。

**Tech Stack:** TypeScript、vitest、JSONL 执行会话日志（`dsh-invest-executor-session-format`）、Cordis 插件宿主。

**Spec:** `docs/superpowers/specs/2026-12-06-paper-liquidation-design.md`

## Global Constraints

- 直接在 `main` 工作，不开 worktree/分支；只 `git add` 本任务的文件，不丢弃其他 agent 的改动。
- 每个任务结束时只跑**本任务相关**的测试，不跑全量 `check:all`。
- 每个任务结束提交一次；提交信息用 `feat(...)` / `test(...)` / `docs(...)`。
- 不新增 `source` 枚举值：合成订单/成交用 `source:'external'`，用 `kind:'liquidation'` 标记强平。
- 新事件类型只有 `risk/liquidation` 一种；事件目录从 69 变 70。
- COIN-M 的权益、维持保证金、强平费、坏账一律以**币**计；USDⓈ-M 以 USDT 计。
- 强平后 `place` 以封闭码 `rejected` + message `liquidated` 拒绝；不再开新仓。
- 强平同时撤掉所有 open orders；`canceledOrderIds` 随 effect 回传。
- e2e 本轮不作为验收门；用 provider/adapter/host/组件测试钉住。

## Review Focus

- **COIN-M 单位混用**：把 USD 名义的维持保证金直接和币权益比较，永远不会触发（或乱触发）。测试必须断言币计结果。
- **重启/重放重复记账**：崩在 fill 与 `plugin:executor-state` 之间时，下一次重放不能写第二笔成交，但必须把快照/状态补上。测试要覆盖「去重命中仍写 state」。
- **没有挂单时根本不推进**：持仓期间通常没有 open order；宿主现在会跳过 `syncOrders`，强平永远不会发生。测试要覆盖 `orders: []` 仍调 `advance`。
- **强平后残留挂单重新开仓**：强平后 `applyFill`/`orderStatus` 还能让旧挂单成交。测试要覆盖挂单被撤、`place` 被拒。
- **agent 只看到 fill、看不到 risk/liquidation**：两条事件共享 `clientOrderId`，合并规则若让 fill 胜出，强平提示会被吞掉。测试要覆盖 rank。

---

### Task 1: `risk/liquidation` 事件类型与 payload guard

**Files:**
- Modify: `packages/session/dsh-invest-executor-session-format/src/events.ts`
- Modify: `packages/session/dsh-invest-executor-session-format/src/payloads-execution.ts`
- Test: `packages/session/dsh-invest-executor-session-format/tests/events.spec.ts`
- Test: `packages/session/dsh-invest-executor-session-format/tests/payloads-execution.spec.ts`

**Interfaces:**
- Produces: `EXECUTOR_EVENT_TYPES` 含 `'risk/liquidation'`；`assertExecutorEvent` 接受该类型。
- Produces: payload 必填 `executorId/accountId/instrument/currency/side/qty/price/reason/clientOrderId`；可选
  `fee/markPrice/equity/maintenanceMargin/liquidationPrice/badDebt/at`。

- [ ] **Step 1: Write the failing tests**

```ts
// events.spec.ts
test('has 22 groups and 70 exact types', () => {
  expect(EXECUTOR_EVENT_GROUPS).toHaveLength(22);
  expect(EXECUTOR_EVENT_TYPES).toHaveLength(70);
  expect(EXECUTOR_EVENT_TYPES).toContain('risk/liquidation');
});

test('type prefixes cover exactly the declared groups', () => {
  expect(new Set(EXECUTOR_EVENT_TYPES.map(groupOf))).toEqual(new Set(EXECUTOR_EVENT_GROUPS));
  expect(new Set(EXECUTOR_EVENT_TYPES).size).toBe(70);
});
```

```ts
// payloads-execution.spec.ts — add to the valid/invalid tables
const liquidation = {
  executorId: 'paper:binance:linear-usdt',
  accountId: 'acc-1',
  instrument: 'BTC/USDT:USDT',
  currency: 'USDT',
  side: 'sell',
  qty: 1,
  price: 50_000,
  reason: 'maintenance-margin',
  clientOrderId: 'liq:paper:binance:linear-usdt:es_1:BTC/USDT:USDT:7',
  fee: 6.25,
  equity: -10,
  maintenanceMargin: 250,
  markPrice: 50_000,
  badDebt: 6.25,
  at: 1_700_000_000_000,
};
ok('risk/liquidation', liquidation);
bad('risk/liquidation', { ...liquidation, side: 'long' }, 'side');
bad('risk/liquidation', { ...liquidation, reason: 'margin' }, 'reason');
bad('risk/liquidation', { ...liquidation, fee: -1 }, 'fee');
bad('risk/liquidation', { ...liquidation, surprise: 1 }, 'surprise');
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter dsh-invest-executor-session-format exec vitest run tests/events.spec.ts tests/payloads-execution.spec.ts`
Expected: FAIL（69 vs 70；`risk/liquidation` 不在目录/guard 里）。

- [ ] **Step 3: Implement the event type and payload shape**

- `events.ts`：在 `risk/kill-switch` 后加 `'risk/liquidation'`，注释从 69 改为 70。
- `payloads-execution.ts`：
  - `FieldKind` 增加 `'amount' | 'nonnegative' | 'side' | 'liquidation-reason'`；
  - 对应校验器：`amount` 是有限数（可负），`nonnegative` 是有限且 `>= 0`，`side` 是 `buy|sell`，`liquidation-reason` 是 `maintenance-margin|adl|settlement`；
  - `SHAPES` 加 `'risk/liquidation'`，必填/可选见 Interfaces；
  - `EXECUTION_PAYLOAD_TYPES` 由 `Object.keys(SHAPES)` 自动带出（已如此），不用手改计数。

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter dsh-invest-executor-session-format exec vitest run tests/events.spec.ts tests/payloads-execution.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/session/dsh-invest-executor-session-format/src/events.ts \
  packages/session/dsh-invest-executor-session-format/src/payloads-execution.ts \
  packages/session/dsh-invest-executor-session-format/tests/events.spec.ts \
  packages/session/dsh-invest-executor-session-format/tests/payloads-execution.spec.ts
git commit -m "feat(session-format): add risk/liquidation event"
```

---

### Task 2: 投影与 API 保留 `kind: 'liquidation'`

**Files:**
- Modify: `packages/session/dsh-invest-executor-session-projection/src/types.ts`
- Modify: `packages/session/dsh-invest-executor-session-projection/src/snapshot.ts`
- Modify: `packages/api/dsh-invest-executor-api/src/view.ts`
- Test: `packages/session/dsh-invest-executor-session-projection/tests/projection.spec.ts`
- Test: `packages/api/dsh-invest-executor-api/tests/api.spec.ts`

**Interfaces:**
- Produces: `OrderKind = 'standard' | 'protective' | 'liquidation'`。
- Produces: `OrderView.kind?: OrderKind`（API view）。

- [ ] **Step 1: Write the failing projection test**

```ts
// projection.spec.ts — near the existing order/filled test
const snapshot = projectExecutorSession([
  ev(1, 'order/filled', {
    clientOrderId: 'liq-1', status: 'filled', qty: 1, price: 50_000,
    instrument: 'BTC/USDT:USDT', side: 'sell', source: 'external', kind: 'liquidation',
  }),
]);
expect(snapshot.orders['liq-1']?.kind).toBe('liquidation');
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-projection exec vitest run tests/projection.spec.ts`
Expected: FAIL（`kind` 被 `oneOf(ORDER_KINDS)` 丢弃）。

- [ ] **Step 3: Implement projection kind**

- `types.ts`：`OrderKind` 加 `'liquidation'`。
- `snapshot.ts`：`ORDER_KINDS` 加 `'liquidation'`。

- [ ] **Step 4: Run it to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-projection exec vitest run tests/projection.spec.ts`
Expected: PASS。

- [ ] **Step 5: Write the failing API test and implement**

Test in `api.spec.ts`：用同一条 `order/filled` fixture，断言 `view.orders.find(o => o.clientOrderId === 'liq-1')?.kind === 'liquidation'`。
Run: `pnpm --filter dsh-invest-executor-api exec vitest run tests/api.spec.ts` → FAIL。
在 `view.ts` 的 `OrderView` 加 `readonly kind?: OrderKind`，并在 `orders` map 里 `...(order.kind === undefined ? {} : { kind: order.kind })`；`OrderKind` 从 projection 包 import type。
Run 同命令 → PASS。

- [ ] **Step 6: Commit**

```bash
git add packages/session/dsh-invest-executor-session-projection/src/types.ts \
  packages/session/dsh-invest-executor-session-projection/src/snapshot.ts \
  packages/api/dsh-invest-executor-api/src/view.ts \
  packages/session/dsh-invest-executor-session-projection/tests/projection.spec.ts \
  packages/api/dsh-invest-executor-api/tests/api.spec.ts
git commit -m "feat(executor-api): carry liquidation order kind"
```

---

### Task 3: provider 维持保证金与 `liquidationPrice`

**Files:**
- Modify: `integrations/dsh-invest-provider-binance/src/host/binance-usdm-paper.ts`
- Modify: `integrations/dsh-invest-provider-binance/src/host/binance-coinm-paper.ts`
- Test: `integrations/dsh-invest-provider-binance/tests/binance-usdm-paper.spec.ts`
- Test: `integrations/dsh-invest-provider-binance/tests/binance-coinm-paper.spec.ts`

**Interfaces:**
- Produces（构造参数）：
  - `BinanceUsdmPaperOptions.maintenanceMarginBps?: number`（默认 `50`）
  - `BinanceUsdmPaperOptions.liquidationFeeBps?: number`（默认 `125`）
  - `BinanceCoinmPaperOptions` 同名两个字段。
- Produces（快照）：`snapshot.positions[0].liquidationPrice` 只在**恰好一个**持仓时给值。

- [ ] **Step 1: Write the failing USDⓈ-M test**

```ts
it('单持仓给出强平价；多持仓不给聚合值', async () => {
  const ex = createBinanceUsdmPaperExecutor({
    scope: scope({ bars: { BTCUSDT: bar(60_000) } }),
    id: 'paper:binance:linear-usdt', venue: 'binance', now: () => T0,
    fundingCheckMs: 0, maintenanceMarginBps: 50, fees: { takerBps: 0, makerBps: 0 },
  });
  await ex.place(intent({ qty: 1, leverage: 10 }), account({ balance: 10_000 }));
  const one = await ex.snapshotExecutorSession(account({ balance: 10_000 }), 'r1');
  // 无手续费：(1×60000 − 10000) / (1×(1−0.005)) = 50251.256…
  expect(one.positions[0]?.liquidationPrice).toBeCloseTo(50_251.256, 3);

  // 另起一本账放两个仓位：多持仓时不给单仓强平价。
  const twoEx = createBinanceUsdmPaperExecutor({
    scope: scope({ bars: { BTCUSDT: bar(60_000) } }),
    id: 'paper:binance:linear-usdt', venue: 'binance', now: () => T0,
    fundingCheckMs: 0, maintenanceMarginBps: 50, fees: { takerBps: 0, makerBps: 0 },
  });
  await twoEx.place(intent({ qty: 1, leverage: 10 }), account({ balance: 20_000 }));
  await twoEx.place(intent({ clientOrderId: 'c2', instrumentId: 'ETH/USDT:USDT', qty: 1, leverage: 10 }), account({ balance: 20_000 }));
  const two = await twoEx.snapshotExecutorSession(account({ balance: 20_000 }), 'r1');
  expect(two.positions).toHaveLength(2);
  expect(two.positions.every((p) => p.liquidationPrice === undefined)).toBe(true);
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm --filter dsh-invest-provider-binance exec vitest run tests/binance-usdm-paper.spec.ts -t "单持仓给出强平价"`
Expected: FAIL（`liquidationPrice` undefined）。

- [ ] **Step 3: Implement USDⓈ-M `liquidationPrice`**

- 构造参数加两个 `??` 默认值，存进闭包 `maintenanceMarginBps`/`liquidationFeeBps`。
- `snapshotOfBook`：先算出 `equity` 与每个持仓的 `mark`；若 `positions.length === 1`，按
  `p = (qty×avg − cash) / (qty×(1−mmr))`（`qty>0`）或 `(qty×avg − cash) / (qty×(1+mmr))`（`qty<0`）算；
  `p<=0` 或分母 0 时省略。
- 把 `liquidationPrice` 放进 `HoldingView`。

- [ ] **Step 4: Run it to verify it passes**

Run: `pnpm --filter dsh-invest-provider-binance exec vitest run tests/binance-usdm-paper.spec.ts`
Expected: PASS。

- [ ] **Step 5: Write the failing COIN-M test**

```ts
it('COIN-M 强平价以币计', async () => {
  const ex = createBinanceCoinmPaperExecutor({
    scope: scope({ bars: { BTCUSD_PERP: bar(50_000) } }),
    id: 'paper:binance:inverse-btc', venue: 'binance', now: () => T0, fundingCheckMs: 0,
    maintenanceMarginBps: 50, fees: { takerBps: 0, makerBps: 0 },
  });
  await ex.place(intent({ qty: 10, leverage: 5 }), account({ balance: 0.01 }));
  const one = await ex.snapshotExecutorSession(account({ balance: 0.01 }), 'r1');
  // p = C×(q + |q|×mmr) / (cash + q×C/avg) = 100×10.05 / (0.01 + 10×100/50000) = 33,500
  expect(one.positions[0]?.liquidationPrice).toBeCloseTo(33_500, 3);
});
```

- [ ] **Step 6: Run it to verify it fails, then implement COIN-M**

- 同上的构造参数与单持仓条件。
- 公式：`p = contractSize×(qty + |qty|×mmr/10000) / (cash + qty×contractSize/avg)`；
  `p<=0` 或分母 0 时省略。
Run: `pnpm --filter dsh-invest-provider-binance exec vitest run tests/binance-coinm-paper.spec.ts`
Expected: PASS。

- [ ] **Step 7: Commit**

```bash
git add integrations/dsh-invest-provider-binance/src/host/binance-usdm-paper.ts \
  integrations/dsh-invest-provider-binance/src/host/binance-coinm-paper.ts \
  integrations/dsh-invest-provider-binance/tests/binance-usdm-paper.spec.ts \
  integrations/dsh-invest-provider-binance/tests/binance-coinm-paper.spec.ts
git commit -m "feat(binance): publish paper liquidation price"
```

---

### Task 4: `TradingExecutor.advance` + USDⓈ-M 强制平仓

**Files:**
- Modify: `packages/dsh-invest/src/host/trading/executors.ts`
- Modify: `packages/dsh-invest/src/index.ts`（导出 `TradingEffect` 类型）
- Modify: `integrations/dsh-invest-provider-binance/src/host/binance-usdm-paper.ts`
- Modify: `integrations/dsh-invest-provider-binance/src/host/execution-error.ts`（`liquidated` → `rejected`）
- Test: `integrations/dsh-invest-provider-binance/tests/binance-usdm-paper.spec.ts`

**Interfaces:**
- Produces: `TradingEffect`（见 spec §5.2）与
  `TradingExecutor.advance?(account, executorSessionId, input: { acknowledged: readonly string[] }): Promise<readonly TradingEffect[]>`。
- Produces: provider 账本字段 `liquidated`、`badDebt`、`pendingEffects`；持仓 `openedSeq`。
- Consumes: Task 3 的 `maintenanceMarginBps`/`liquidationFeeBps`。

- [ ] **Step 1: Write the failing tests**

```ts
it('权益低于维持保证金时强制平仓，并返回可去重的 effect', async () => {
  let price = 60_000;
  const ex = createBinanceUsdmPaperExecutor({
    scope: { ...scope({ bars: { BTCUSDT: bar(price) } }), paper: {
      async instrument() { return undefined; },
      async bar() { return bar(price); },
      async funding() { return []; },
    } },
    id: 'paper:binance:linear-usdt', venue: 'binance', now: () => T0,
    fundingCheckMs: 0, maintenanceMarginBps: 50, liquidationFeeBps: 125,
  });
  await ex.place(intent({ qty: 1, leverage: 10 }), account({ balance: 10_000 }));
  // 挂一张不会被触发的单，强平应把它撤掉。
  await ex.place(intent({ clientOrderId: 'rest', type: 'limit', limitPrice: 40_000 }), account({ balance: 10_000 }));

  price = 50_000;
  const effects = await ex.advance(account({ balance: 10_000 }), 'r1', { acknowledged: [] });
  expect(effects).toHaveLength(1);
  expect(effects[0]).toMatchObject({
    kind: 'liquidation', instrumentId: 'BTC/USDT:USDT', side: 'sell', qty: 1, price: 50_000,
    currency: 'USDT', reason: 'maintenance-margin', canceledOrderIds: ['rest'],
  });
  expect(await ex.openOrders(account({ balance: 10_000 }))).toEqual([]);
  const snapshot = await ex.snapshotExecutorSession(account({ balance: 10_000 }), 'r1');
  expect(snapshot.positions).toEqual([]);
  expect(snapshot.cash).toBe(0);
  // 重复调用 + ack 后不再返回。
  expect(await ex.advance(account({ balance: 10_000 }), 'r1', { acknowledged: [effects[0]!.effectId] })).toEqual([]);
  await expectExecutionFailure(ex.place(intent({ clientOrderId: 'after', qty: 1 }), account({ balance: 10_000 })), 'rejected', 'liquidated');
});
```

```ts
it('effect 随 checkpoint 往返，重放用同一个 id', async () => {
  // 用同样的 price 触发一次 → state = readState('r1')
  // 新实例 restoreState('r1', state) → advance(..., { acknowledged: [] })
  // 断言返回的 effectId 与第一次相同
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter dsh-invest-provider-binance exec vitest run tests/binance-usdm-paper.spec.ts -t "强制平仓"`
Expected: FAIL（`advance` 不存在）。

- [ ] **Step 3: Implement the contract**

- `executors.ts`：按 spec §5.2 定义 `TradingEffect`，在 `TradingExecutor` 加可选 `advance`。
- `index.ts`：`export type { TradingEffect } ...`（只导出类型）。
- `execution-error.ts`：`PAPER_ERROR_CODES` 加 `'liquidated': 'rejected'`。

- [ ] **Step 4: Implement USDⓈ-M liquidation**

- 持仓状态加 `openedSeq`：建仓/加仓首次出现仓时 `= book.seq`；反手时 `= book.seq`；同一方向加仓不改。
- 账本加 `liquidated: boolean`、`badDebt: number`、`pendingEffects: TradingEffect[]`。
- `advance`：
  1. `settleFunding(book, now())`；
  2. `book.pendingEffects = book.pendingEffects.filter(e => !acknowledged.includes(e.effectId))`；
  3. `if (book.liquidated) return [...book.pendingEffects]`；
  4. 计算 `equity`/`maintenance`；`equity > maintenance` → 返回 `[]`；
  5. 对每个持仓生成一条 effect（`effectId = liq:${id}:${session}:${instrumentId}:${openedSeq}`，`side` 与持仓相反，`price=mark`）；
  6. 全平：累计 realized/fee，`cash = max(0, equity - fee)`，`badDebt = max(0, fee - equity)`；
  7. 撤掉所有 open orders（`paperCloseOrder(..., 'canceled')`），把 id 放进 `canceledOrderIds`；
  8. `book.liquidated = true`；把 effects 推进 `pendingEffects`；返回。
- `place` 开头：`if (book.liquidated) throw paperExecutionError('liquidated')`。
- `readState`/`parseState` 持久化 `liquidated`/`badDebt`/`pendingEffects`/`openedSeq`；旧 checkpoint 缺字段时默认
  `false`/`0`/`[]`/`book.seq`。

- [ ] **Step 5: Run tests to verify they pass**

Run: `pnpm --filter dsh-invest-provider-binance exec vitest run tests/binance-usdm-paper.spec.ts`
Expected: PASS（包括既有用例）。

- [ ] **Step 6: Commit**

```bash
git add packages/dsh-invest/src/host/trading/executors.ts packages/dsh-invest/src/index.ts \
  integrations/dsh-invest-provider-binance/src/host/binance-usdm-paper.ts \
  integrations/dsh-invest-provider-binance/src/host/execution-error.ts \
  integrations/dsh-invest-provider-binance/tests/binance-usdm-paper.spec.ts
git commit -m "feat(binance): liquidate underwater USDM paper accounts"
```

---

### Task 5: COIN-M 强制平仓

**Files:**
- Modify: `integrations/dsh-invest-provider-binance/src/host/binance-coinm-paper.ts`
- Test: `integrations/dsh-invest-provider-binance/tests/binance-coinm-paper.spec.ts`

**Interfaces:**
- Consumes: Task 4 的 `TradingEffect`/`advance` 与 `liquidated` 约定。
- Produces: COIN-M 的 `advance`；`currency: 'BTC'`。

- [ ] **Step 1: Write the failing COIN-M test**

```ts
it('反向合约按币强平：maintenance、fee、badDebt 都以币计', async () => {
  let price = 50_000;
  const ex = createBinanceCoinmPaperExecutor({
    scope: { ...scope({ bars: { BTCUSD_PERP: bar(price) } }), paper: {
      async instrument() { return { contractSize: 100 }; },
      async bar() { return bar(price); },
      async funding() { return undefined; },
    } },
    id: 'paper:binance:inverse-btc', venue: 'binance', now: () => T0,
    fundingCheckMs: 0, maintenanceMarginBps: 50, liquidationFeeBps: 125,
  });
  await ex.place(intent({ qty: 10, leverage: 5 }), account({ balance: 0.01 }));
  price = 20_000;
  const effects = await ex.advance(account({ balance: 0.01 }), 'r1', { acknowledged: [] });
  expect(effects[0]).toMatchObject({ kind: 'liquidation', currency: 'BTC', side: 'sell', qty: 10, price: 20_000 });
  expect(effects[0]!.feeNotional).toBeGreaterThan(0);
  const snapshot = await ex.snapshotExecutorSession(account({ balance: 0.01 }), 'r1');
  expect(snapshot.positions).toEqual([]);
  expect(snapshot.cash).toBe(0);
});
```

- [ ] **Step 2: Run it to verify it fails, then implement**

Run: `pnpm --filter dsh-invest-provider-binance exec vitest run tests/binance-coinm-paper.spec.ts -t "反向合约按币强平"`
Expected: FAIL（`advance` 不存在）。

实现同 Task 4，但：
- `maintenance = Σ |qty|×contractSize×mmr/10000/mark`（币）；
- `equity = cash + Σ qty×contractSize×(1/avg − 1/mark)`（币）；
- `fee = Σ |qty|×contractSize×feeBps/10000/mark`（币）；
- `notional` 仍是 USD（`abs(qty)×contractSize`）；
- effect 的 `currency: 'BTC'`。

Run 同命令 → PASS。

- [ ] **Step 3: Commit**

```bash
git add integrations/dsh-invest-provider-binance/src/host/binance-coinm-paper.ts \
  integrations/dsh-invest-provider-binance/tests/binance-coinm-paper.spec.ts
git commit -m "feat(binance): liquidate underwater COIN-M paper accounts"
```

---

### Task 6: 适配器写强平事件 + 宿主空挂单也推进

**Files:**
- Modify: `packages/core/dsh-invest-executor/src/contract.ts`
- Modify: `packages/core/dsh-invest-executor/src/executor-inbox.ts`
- Modify: `packages/dsh-invest/src/host/trading/executor-adapter.ts`
- Modify: `packages/dsh-invest/src/host/trading/executor-session-host.ts`
- Test: `packages/dsh-invest/tests/host/trading/executor-adapter.spec.ts`
- Test: `packages/dsh-invest/tests/host/trading/executor-session-host.spec.ts`

**Interfaces:**
- `Executor.syncOrders` input 增加 `readonly knownOrderIds?: readonly string[]`，只用于 effect 去重。
- `TradingExecutor.advance` 由 Task 4 提供。
- Produces: `order/filled`（`source:'external'`、`kind:'liquidation'`）→ `fill/fill` →
  `risk/liquidation` → `order/canceled`×N → `book/snapshot` → `plugin:executor-state`。

- [ ] **Step 1: Write the failing adapter test**

```ts
test('周期同步先同步挂单再 advance，并按顺序写强平事件', async () => {
  const { append, events } = collector();
  const executor = adapt(legacy({
    async advance() {
      return [{
        kind: 'liquidation', effectId: 'liq-1', accountId: 'acc-1',
        instrumentId: 'BTC/USDT:USDT', side: 'sell', qty: 1, price: 50_000,
        notional: 50_000, currency: 'USDT', feeNotional: 6.25, at: NOW,
        reason: 'maintenance-margin', canceledOrderIds: ['rest'],
        detail: { markPrice: 50_000, equity: -10, maintenanceMargin: 250, badDebt: 6.25 },
      }];
    },
    async snapshotExecutorSession() { return { cash: 0, positions: [] }; },
    readState: () => ({}),
  }), { append });

  await executor.syncOrders?.({ orders: [], knownOrderIds: [] });
  expect(typesOf(events)).toEqual([
    'order/filled', 'fill/fill', 'risk/liquidation', 'order/canceled',
    'book/snapshot', 'plugin:executor-state',
  ]);
  expect(events[0]?.data).toMatchObject({ clientOrderId: 'liq-1', kind: 'liquidation', source: 'external' });
  expect(events[2]?.data).toMatchObject({ currency: 'USDT', maintenanceMargin: 250, badDebt: 6.25 });
});

test('去重命中不写成交，但仍写快照与状态', async () => { /* knownOrderIds: ['liq-1'] */ });
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-adapter.spec.ts -t "周期同步"`
Expected: FAIL（`syncOrders` 还在 `orderStatus` 缺失时提前 return，且不写 effect）。

- [ ] **Step 3: Implement adapter + core contract**

- `contract.ts`/`executor-inbox.ts`：`syncOrders` input 加 `knownOrderIds?`；透传。
- `executor-adapter.ts`：
  - `syncOrders` 不再因 `orderStatus` 缺失提前 return；
  - 先跑现有 open orders 循环，再调 `advance`（若存在），参数
    `{ acknowledged: [...writtenEffectIds, ...(sync.knownOrderIds ?? [])] }`；
  - `writeOrder` 的 `extra` 加 `source?: 'session'|'external'|'reconciled'` 与 `kind?: 'liquidation'`；
  - `writeFill` 加 `source?`；
  - 对每个 effect：若 `effectId` 不在 `knownOrderIds`，写 `order/filled`/`fill/fill`/`risk/liquidation`；
    对 `canceledOrderIds` 写 `order/canceled`；**无论是否去重都**写 `book/snapshot`（它内部会 `writeState`）；
  - `writtenEffectIds.add(effect.effectId)`。
- 不需要改 `writeSnapshot`，它已经调用 `writeState`。

- [ ] **Step 4: Run it to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-adapter.spec.ts`
Expected: PASS。

- [ ] **Step 5: Write the failing host test**

```ts
test('tick 在没有 open order 时也推进 paper 账户', async () => {
  const synced: { orders: string[]; known: string[] }[] = [];
  const { host, persistence } = await rig({
    build: () => [fakeExecutor({
      syncOrders: async ({ orders, knownOrderIds }) => {
        synced.push({ orders: orders.map((o) => o.clientOrderId), known: [...(knownOrderIds ?? [])] });
      },
    }).executor],
  });
  await host.create(header('exs_liquidate'), 'human:lxy');
  await logOf(persistence, 'exs_liquidate', 3);
  expect(host.onBar('exs_liquidate', BAR)).toBe(true);
  for (let i = 0; i < 200 && synced.length === 0; i += 1) await flush();
  expect(synced[0]).toEqual({ orders: [], known: [] });
});
```

- [ ] **Step 6: Run it, implement host, run again**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-session-host.spec.ts -t "没有 open order"`
Expected: FAIL（当前 `if (orders.length === 0) continue`）。
改 `evaluateTick`：paper 账户无条件调用 `syncOrders`，传 `orders: recoveryOrdersOf(...)` 与
`knownOrderIds: Object.keys(snapshot.orders)`；删掉 `orders.length === 0` 的跳过。
Run 同命令 → PASS，再跑整个文件确认既有用例。

- [ ] **Step 7: Commit**

```bash
git add packages/core/dsh-invest-executor/src/contract.ts \
  packages/core/dsh-invest-executor/src/executor-inbox.ts \
  packages/dsh-invest/src/host/trading/executor-adapter.ts \
  packages/dsh-invest/src/host/trading/executor-session-host.ts \
  packages/dsh-invest/tests/host/trading/executor-adapter.spec.ts \
  packages/dsh-invest/tests/host/trading/executor-session-host.spec.ts
git commit -m "feat(executor): write liquidation effects on the paper tick"
```

---

### Task 7: agent 提示包含强平并压过 fill

**Files:**
- Modify: `packages/dsh-invest/src/shared/invest/execution-events.ts`
- Modify: `packages/dsh-invest/src/host/trading/execution-events.ts`
- Test: `packages/dsh-invest/tests/host/trading/executor-datasets.spec.ts`

**Interfaces:**
- `SESSION_EXECUTION_EVENT_TYPES` 增加 `'risk/liquidation'`。
- `hintOf` 对 `risk/liquidation` 返回 `status:'liquidated'`。
- `rank('risk/liquidation') > rank('fill/fill')`。

- [ ] **Step 1: Write the failing test**

```ts
test('强平提示压过合成成交', () => {
  const fill = hintOf(event(1, 'fill/fill', {
    fillId: 'f1', orderId: 'liq-1', clientOrderId: 'liq-1', qty: 1, price: 50_000, source: 'external',
  }));
  const liquidation = hintOf(event(2, 'risk/liquidation', {
    executorId: 'e', accountId: 'a', instrument: 'BTC/USDT:USDT',
    currency: 'USDT', side: 'sell', qty: 1, price: 50_000,
    reason: 'maintenance-margin', clientOrderId: 'liq-1',
  }));
  expect(liquidation).toMatchObject({ eventType: 'risk/liquidation', status: 'liquidated', clientOrderId: 'liq-1' });
  expect(mergeHints(fill!, liquidation!).eventType).toBe('risk/liquidation');
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-datasets.spec.ts`
Expected: FAIL（`hintOf` 返回 undefined 或 status 被 slice 成 `quidation`）。

- [ ] **Step 3: Implement**

- `SESSION_EXECUTION_EVENT_TYPES` 加 `'risk/liquidation'`。
- `hintOf`：在 `fill/fill` 分支前加 `risk/liquidation` 分支，返回 `status:'liquidated'`。
- `rank`：`if (eventType === 'risk/liquidation') return 4;`（放在 fill 之前）。

- [ ] **Step 4: Run it to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-datasets.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/shared/invest/execution-events.ts \
  packages/dsh-invest/src/host/trading/execution-events.ts \
  packages/dsh-invest/tests/host/trading/executor-datasets.spec.ts
git commit -m "feat(executor): wake agents on forced liquidation"
```

---

### Task 8: Binance 订单卡显示强平徽标

**Files:**
- Modify: `integrations/dsh-invest-provider-binance/src/client/index.tsx`
- Test: `integrations/dsh-invest-provider-binance/tests/client-ui.spec.tsx`

**Interfaces:**
- Consumes: `OrderView.kind`（Task 2）。
- Produces: `order.kind === 'liquidation'` 时渲染 `data-order-liquidation` 徽标，中文「强平」/英文「Liquidation」。

- [ ] **Step 1: Write the failing component test**

```tsx
it('订单 kind=liquidation 时画强平徽标', () => {
  const view = render(<BinanceOrderCard order={{ ...orderView, kind: 'liquidation' }} ... />);
  expect(view.query('[data-order-liquidation]')?.textContent).toMatch(/强平|Liquidation/);
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pnpm --filter dsh-invest-provider-binance exec vitest run tests/client-ui.spec.tsx`
Expected: FAIL（没有徽标）。

- [ ] **Step 3: Implement**

- `BinanceCopy` 加 `liquidation: string`（zh「强平」，en「Liquidation」）。
- `BinanceOrderCard`：`props.order.kind === 'liquidation'` 时在 `OrderCardFrame` 外套一个带
  `data-order-liquidation` 的小徽标（复用文件里已有的 `row`/`strong` 样式或最小内联样式）。

- [ ] **Step 4: Run it to verify it passes**

Run: `pnpm --filter dsh-invest-provider-binance exec vitest run tests/client-ui.spec.tsx`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-binance/src/client/index.tsx \
  integrations/dsh-invest-provider-binance/tests/client-ui.spec.tsx
git commit -m "feat(binance): badge liquidation orders"
```

---

### Task 9: 文档与 changelog

**Files:**
- Modify: `integrations/dsh-invest-provider-binance/README.md`
- Modify: `integrations/dsh-invest-provider-binance/CHANGELOG.md`
- Modify: `docs/architecture/25-executor-ui-plugin-contract.md`（如果它列了事件/订单 kind）

**Interfaces:**
- 无代码接口。

- [ ] **Step 1: 更新 README 的模拟盘段落**

写清：维持保证金 0.5%（默认）、强平费 1.25%（默认）、`equity <= maintenance` 全平、
COIN-M 以币计、强平后 `liquidated` 拒绝新单、强平事件 `risk/liquidation` 与合成订单
`kind:'liquidation'`、journal 事件顺序。

- [ ] **Step 2: 更新 CHANGELOG 的 Unreleased**

一条 `feat(binance): paper maintenance margin and forced liquidation`，列出行为与事件。

- [ ] **Step 3: 跑文档相关检查（只跑相关的）**

Run: `pnpm --filter dsh-invest-provider-binance run build && node --check lib/index.js`
Expected: 构建通过。

- [ ] **Step 4: Commit**

```bash
git add integrations/dsh-invest-provider-binance/README.md \
  integrations/dsh-invest-provider-binance/CHANGELOG.md
git commit -m "docs(binance): document paper liquidation"
```

---

## Self-Review

**Spec coverage**

| 设计 § | 任务 |
|---|---|
| 5.1 `risk/liquidation` 事件 | Task 1 |
| 5.1 合成 order/fill、`kind`、`source:'external'` | Task 2、Task 6 |
| 5.2 `advance`/`TradingEffect`/去重 | Task 4 |
| 5.3 适配器事件顺序、`knownOrderIds`、空 orders | Task 6 |
| 5.4 维持保证金/强平/币本位/`liquidationPrice` | Task 3、Task 4、Task 5 |
| 5.5 投影/API/UI/agent 提示 | Task 2、Task 7、Task 8 |
| 5.6 兼容（旧 checkpoint） | Task 4、Task 5（parseState 默认值） |
| §6 测试矩阵 | 每个任务的测试步骤 |
| §7 代拍 | Task 3/4/5/9 与全局约束 |
| e2e 后置 | 不在计划内（设计 §6 已写明） |

**Type consistency**

- `TradingEffect.effectId` / `canceledOrderIds` / `currency` 在 Task 4 定义，Task 5/6 使用同名。
- `Executor.syncOrders.knownOrderIds` 在 Task 6 定义；Task 6 的 host 调用使用同名。
- `OrderKind`/`OrderView.kind` 在 Task 2 定义；Task 8 使用。
- `advance` 的参数 `{ acknowledged }` 在 Task 4/5/6 一致。
- 事件字段 `currency`/`reason`/`maintenanceMargin`/`badDebt` 在 Task 1/6 一致。

**Open questions**

- 无：设计 §7 已把费率默认值、锁会话、单持仓强平价、`source`、e2e 后置都写成可推翻的代拍。
