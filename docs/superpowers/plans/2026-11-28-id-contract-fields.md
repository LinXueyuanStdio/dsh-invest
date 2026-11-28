# 「补契约字段、消灭 id 反解」实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 按审计 §7 的 CF 清单，用「补字段 + 单一构造/解析」替换散落的 id 反解，直到每类 id（executor / instrument / series / 卡片）只有一处解析且生产者都发结构。

**Architecture:** 先落 `shared/` 的唯一解析器与字段（双半可 import），再改 host 的生产端（把已有知识写进 wire/磁盘），最后删客户端的兜底解析。所有新增字段可选、只增不改；删解析留到字段落地后的同一任务内，用「字段优先、旧解析兜底」的写法过渡，测试同时覆盖两条路。

**Tech Stack:** TypeScript（严格）、vitest（core 分 node/jsdom 两项目）、pnpm workspace、SQLite（`node:sqlite`）、Playwright（e2e 不在本计划内）。

**Spec:** [`docs/superpowers/specs/2026-11-28-id-roundtrip-audit.md`](../specs/2026-11-28-id-roundtrip-audit.md) §7（CF-1…CF-25）、§2（D1…D6）

## Global Constraints

- **只跑定向测试**（`AGENTS.md`）：`pnpm --filter <pkg> exec vitest run <path>`；不跑全量 `test` / `check:all`（留给 push 前）。
- **只提交自己改的文件**：`git add <paths>` 逐条列，禁止 `git add -A`；别人未提交的 WIP 原地不动。
- 新增字段一律**可选**（`?:`）；同一任务内的「删解析」必须保留一条对旧数据的兜底，并在测试里钉住兜底路径。
- 解析失败**不得产出 `'unknown'`**：要么缺省（字段不出现、界面显示 `label`），要么让操作失败。
- 注释只写「为什么」，不写「做什么」；中文，与现有文件一致。
- 每个任务一个 commit，提交信息用 `refactor(...)` / `feat(...)` / `test(...)` 前缀。

## Review Focus

1. **已卸载插件的账户/执行器**（`runtime.executors.get(id) === undefined`）：界面必须退到 `label`，不能显示 `'unknown'`，不能因缺字段抛错。
2. **四段 id** `paper:binance:spot:1d` / `paper:fmp:us-stock:1d`：任何新解析器与 `kind` 推导都必须仍得到 `spot` / `stock`。
3. **自带 `:` 的 ticker / marketType**（`BTC/USDT:USDT`、`linear-pusd`）：走结构化字段后不得被二次切分。
4. **旧磁盘数据**：`accounts.json` 无 `venue`、`watchlist.json` 无 `ticker`、layout 旧 `{id}` 行 —— 读出来仍可用。
5. **第三方旧契约**：`ExecutorFactory` 无 `marketType`、`HomeCardProps.local` 缺省、`quote(ids)` 旧签名 —— 不能直接崩。

---

## Task 1: `shared/trading/executor-id.ts` —— 唯一构造器与解析器

**Files:**
- Create: `packages/dsh-invest/src/shared/trading/executor-id.ts`
- Test: `packages/dsh-invest/tests/shared/trading/executor-id.spec.ts`
- Modify: `packages/dsh-invest/src/host/trading/executors.ts:18-34`（改为 re-export）

**Interfaces:**
- Produces:
  - `parseExecutorId(id: string): { mode?: ExecutionMode; venue: string; marketType?: string }`
  - `executorIdOf(mode: ExecutionMode, venue: string, marketType: string): string`
  - `modeOfExecutorId(id: string): ExecutionMode | undefined`
  - `isExecutionMode(value: string): value is ExecutionMode`
- 语义：已知模式 + ≥3 段 → `{mode, venue: parts[1], marketType: parts.slice(2).join(':')}`；已知模式 + 2 段 → `{mode, venue: parts[1]}`；其余 → `{venue: 整串}`（旧裸 venue / 账户 id 都不误判）。

- [ ] **Step 1: 写失败测试**

```ts
// tests/shared/trading/executor-id.spec.ts
import { expect, it } from 'vitest';
import { parseExecutorId } from '../../../src/shared/trading/executor-id.ts';

it('拆三段与四段 id，marketType 保留内部冒号', () => {
  expect(parseExecutorId('live:binance:spot')).toEqual({ mode: 'live', venue: 'binance', marketType: 'spot' });
  expect(parseExecutorId('paper:binance:spot:1d')).toEqual({ mode: 'paper', venue: 'binance', marketType: 'spot:1d' });
  expect(parseExecutorId('paper:ccxt.okx:linear-usdt')).toEqual({ mode: 'paper', venue: 'ccxt.okx', marketType: 'linear-usdt' });
});

it('不把账户 id 与裸 venue 当执行器 id', () => {
  expect(parseExecutorId('paper:es_abc123')).toEqual({ mode: 'paper', venue: 'es_abc123' });
  expect(parseExecutorId('paper:es_abc123:live:binance:spot')).toEqual(
    { mode: 'paper', venue: 'es_abc123', marketType: 'live:binance:spot' },
  );
  expect(parseExecutorId('binance')).toEqual({ venue: 'binance' });
  expect(parseExecutorId(' quote:binance ')).toEqual({ venue: 'quote:binance' });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/shared/trading/executor-id.spec.ts`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现模块并让 `executors.ts` re-export**

`parseExecutorId` 按 Interfaces 的三条分支实现；`venue` 取 trim 后的段，空串保持空串（调用方自行处理）。`executorIdOf` 保留现有校验（空段、`::` 抛 `TypeError`），注释写清「`marketType` 允许含 `:`，所以只有模式前缀能判段」。

`executors.ts` 删除本地定义，改为：
```ts
export { executorIdOf, modeOfExecutorId } from '../../shared/trading/executor-id.ts';
```

- [ ] **Step 4: 跑新测试 + 既有调用方测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/shared/trading/executor-id.spec.ts tests/host/trading/executor-host.spec.ts`
Expected: PASS

- [ ] **Step 5: typecheck**

Run: `pnpm --filter dsh-invest run typecheck`
Expected: 无错误

- [ ] **Step 6: Commit**

```bash
git add packages/dsh-invest/src/shared/trading/executor-id.ts \
        packages/dsh-invest/src/host/trading/executors.ts \
        packages/dsh-invest/tests/shared/trading/executor-id.spec.ts
git commit -m "refactor(trading): executor id 收敛为 shared 的唯一构造/解析"
```

---

## Task 2: `ExecutorFactory.marketType` —— 工厂自带市场，`kind` 不再猜

**Files:**
- Modify: `packages/dsh-invest/src/host/trading/executors.ts:290-298`（接口加字段）
- Modify: `packages/dsh-invest/src/host/invest/execution.ts:26-42`（生产端填 `marketType` / `timeframe`）
- Modify: `packages/dsh-invest/src/host/trading/executor-host.ts:14-30`
- Modify: `packages/dsh-invest/src/host/trading/execution-kind.ts`（加 `kindOfExecutor`，现有函数标注 legacy）
- Test: `packages/dsh-invest/tests/host/trading/executor-host.spec.ts`、`tests/host/trading/execution-kind.spec.ts`
- Test: `packages/dsh-invest/tests/host/invest/execution.spec.ts`（若不存在则新建）

**Interfaces:**
- Consumes: `parseExecutorId`（Task 1）
- Produces:
  - `ExecutorFactory.marketType?: string`、`ExecutorFactory.timeframe?: string`
  - `kindOfExecutor(executor: { readonly marketType?: string; readonly venue?: string }): string`
  - `marketSegmentOf(executorId: string): string | undefined` 保留，但只服务「工厂未声明 marketType」的旧插件

- [ ] **Step 1: 写失败测试**

```ts
// tests/host/trading/executor-host.spec.ts 追加
it('工厂自带 marketType 时不再从 id 拆市场', () => {
  const factory: ExecutorFactory = {
    id: 'paper:binance:custom-shape',
    venue: 'binance',
    mode: 'paper',
    marketType: 'linear-usdt',
    create: () => ({ id: 'paper:binance:custom-shape' } as TradingExecutor),
  };
  expect(kindOfExecution(factory, rules)).toBe('perp');
});

it('四段 id 的工厂在未声明 marketType 时仍跳过周期段', () => {
  const factory: ExecutorFactory = { id: 'paper:fmp:us-stock:1d', venue: 'fmp', mode: 'paper', create: () => ({}) as TradingExecutor };
  expect(kindOfExecution(factory, [])).toBe('stock');
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-host.spec.ts`
Expected: 第一个用例 FAIL（`custom-shape` 被当成 kind）

- [ ] **Step 3: 实现**

`execution.ts` 的两个分支在 `create` 里同时写 `marketType: market` / `marketType: suffix`，并给工厂加 `timeframe`（`facet.executorId` 覆盖成 `:1d` 形态时，由 provider 传 `timeframe`；没有就不写）。

`executor-host.ts`：
```ts
function marketTypeOf(factory: ExecutorFactory): string | undefined {
  return factory.marketType ?? parseExecutorId(factory.id).marketType;
}
export function kindOfExecution(factory: ExecutorFactory, rules: readonly ExecutionKindRule[]): string {
  const market = marketTypeOf(factory);
  return kindOfMarket(market, factory.venue ?? parseExecutorId(factory.id).venue) ... // 规则表优先，回退 kindOfMarket
}
```
（保持 `rules` 优先的现有语义；只在「无规则」分支改为用显式 `marketType`。）

`execution-kind.ts` 增加 `kindOfExecutor({marketType, venue})`，内部只调 `kindOfMarket`；`kindOfExecutorId` 保留但注释改成「旧插件：工厂没声明 marketType」。

- [ ] **Step 4: 跑定向测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-host.spec.ts tests/host/trading/execution-kind.spec.ts tests/host/invest`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/trading/executors.ts \
        packages/dsh-invest/src/host/invest/execution.ts \
        packages/dsh-invest/src/host/trading/executor-host.ts \
        packages/dsh-invest/src/host/trading/execution-kind.ts \
        packages/dsh-invest/tests/host/trading/executor-host.spec.ts
git commit -m "feat(trading): ExecutorFactory 自带 marketType，kind 不再从 id 推"
```

---

## Task 3: host 侧调用点收敛到 `parseExecutorId`

**Files:**
- Modify: `packages/dsh-invest/src/host/trading/routes.ts:512-524,574-605`
- Modify: `packages/dsh-invest/src/index.ts:4103-4110, 5060-5070`
- Test: `packages/dsh-invest/tests/host/trading/executors-route.spec.ts`（若不存在：新建，直接调 `handleTradingRoute` 的现有 helper 方式见 `tests/host/trading/exchanges.spec.ts`）

**Interfaces:**
- Consumes: Task 1 的 `parseExecutorId`、Task 2 的 `kindOfExecutor`
- Produces: `/executors[].kind` 由显式 `marketType` 算出；`infoOf` 不再有第二份 `split(':')[1]`

- [ ] **Step 1: 写失败测试**

断言：一个 `marketType: 'linear-usdt'` 但 id 段不是市场的执行器（`paper:mystery:thing`）在 `/executors` 里的 `kind` 是 `perp`；`venue` 来自注册表而不是 id。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executors-route.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`keysOf` 改：
```ts
const identityOf = (executor: TradingExecutor) => {
  const parsed = parseExecutorId(executor.id);
  return {
    venue: executor.venue ?? parsed.venue,
    marketType: executor.marketType,
    mode: executor.mode ?? parsed.mode,
  };
};
```
`kind: kindOfExecutor({ marketType: executor.marketType, venue: identityOf(executor).venue })`，工厂/执行器都没 `marketType` 时才 `kindOfExecutorId`。

`index.ts` 的 `infoOf` 同样：`trading?.venue ?? parseExecutorId(executorId).venue`，`kind` 走 `executor?.marketType` / `kindOfExecutor`。

- [ ] **Step 4: 跑定向测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/trading/routes.ts \
        packages/dsh-invest/src/index.ts \
        packages/dsh-invest/tests/host/trading/executors-route.spec.ts
git commit -m "refactor(trading): /executors 与 session 创建只用显式字段，解析降为兜底"
```

---

## Task 4: `TradingAccount.venue` —— 账户不再从 executorId 反推 venue

**Files:**
- Modify: `packages/dsh-invest/src/shared/trading/types.ts:185-218`
- Modify: `packages/dsh-invest/src/host/trading/routes.ts:697-705`（`/state` 附加 venue）
- Modify: `packages/dsh-invest/src/client/chart/order-panel.ts:93-111`
- Modify: `packages/dsh-invest/src/client/chart/executor-ticket.tsx:51-59,106`
- Modify: `packages/dsh-invest/src/client/components/session-launcher.tsx:352-380`
- Test: `packages/dsh-invest/tests/client/chart/order-panel.spec.ts`（若无则新建）、`tests/host/trading/executor-session-header.spec.ts`

**Interfaces:**
- Produces: `TradingAccount.venue?: string`（「派生视图字段：`/trading/state` 按注册表填」）；`accountVenueOf(account: TradingAccount): string` 从 `client/chart/order-panel.ts` 导出，内部 `account.venue ?? parseExecutorId(account.executorId).venue`

- [ ] **Step 1: 写失败测试**

`defaultAccountFor`：两个账户 id 都是 `live:mystery:spot`，只靠显式 `venue` 区分 `binance` / `okx`，断言选中 binance。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/chart/order-panel.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

`/state` 里对 `visibleAccounts.items` 与 `paperAccounts` 逐个 `{ ...account, venue: account.venue ?? runtime.executors.get(account.executorId)?.venue }`（拿不到就不写字段）；`paperAccounts` 用 `execution.accounts[].venue`（Task 5 落的字段）。

客户端所有「账户 → venue」改调 `accountVenueOf`；`ExecutorInfo` 路径（`executor-ticket`、`session-launcher` 的 target 分支）直接删 `?? id.split(':')[1]`。

- [ ] **Step 4: 跑定向测试 + typecheck**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/chart tests/host/trading/executor-session-header.spec.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/shared/trading/types.ts \
        packages/dsh-invest/src/host/trading/routes.ts \
        packages/dsh-invest/src/client/chart/order-panel.ts \
        packages/dsh-invest/src/client/chart/executor-ticket.tsx \
        packages/dsh-invest/src/client/components/session-launcher.tsx \
        packages/dsh-invest/tests/client/chart/order-panel.spec.ts
git commit -m "feat(trading): 账户带上 venue，客户端不再拆 executorId"
```

---

## Task 5: 会话 header 保留浏览器已发的 `venue/kind/pluginId`

**Files:**
- Modify: `packages/dsh-invest/src/shared/trading/types.ts:49-60`
- Modify: `packages/dsh-invest/src/shared/trading/schema.ts:278-297`
- Modify: `packages/dsh-invest/src/index.ts:4103-4115`
- Test: `packages/dsh-invest/tests/host/trading/executor-session-header.spec.ts`

**Interfaces:**
- Produces: paper 账户条目 `{ executorId, initialCash, leverage?, venue?, kind?, pluginId? }`；header 优先用它们，缺失才查注册表，查不到**报错**而不是写 `'unknown'`

- [ ] **Step 1: 写失败测试**

```ts
it('创建会话时保留浏览器给的 venue/kind', () => {
  const parsed = parseExecutionInput({ kind: 'paper', accounts: [
    { executorId: 'paper:binance:spot', initialCash: 1000, venue: 'binance', kind: 'spot' },
  ] });
  expect(parsed.ok && parsed.value.kind === 'paper' && parsed.value.accounts[0]).toMatchObject({ venue: 'binance', kind: 'spot' });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-session-header.spec.ts`
Expected: FAIL（字段被丢）

- [ ] **Step 3: 实现**

类型加三个可选字段；`parseExecutionInput` 用 `text(row.venue)` 等保留；`createNewExecutorSession` 里 `pluginId = account.pluginId ?? trading?.venue ?? ''`，空串时 `throw new Error('executor not registered: ...')`（不要 `'unknown'`）。

- [ ] **Step 4: 跑定向测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-session-header.spec.ts tests/host/trading/executor-session-runtime.spec.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/shared/trading/types.ts \
        packages/dsh-invest/src/shared/trading/schema.ts \
        packages/dsh-invest/src/index.ts \
        packages/dsh-invest/tests/host/trading/executor-session-header.spec.ts
git commit -m "feat(trading): header 保留已上线的 venue/kind，缺失即失败"
```

---

## Task 6: `InstrumentDetailTarget` 带 `venue/ticker`，`openInstrument` 收结构

**Files:**
- Modify: `packages/dsh-invest/src/client/instrument/types.ts:21-32`
- Modify: `packages/dsh-invest/src/client/detail-model.ts:36-45`
- Modify: `packages/dsh-invest/src/client/instrument/resolution.ts:46,108,189,206-209`
- Modify: `packages/dsh-invest/src/client/detail-bars.ts:52-66`
- Modify: `packages/dsh-invest/src/client/invest/types.ts:292`、`packages/dsh-invest/src/client/invest/service.ts:399`
- Modify: `packages/dsh-invest-home/src/shared/cards.ts:219`
- Test: `packages/dsh-invest/tests/client/instrument-page.spec.tsx`、`tests/client/instrument-instance.spec.tsx`

**Interfaces:**
- Produces: `InstrumentDetailTarget.venue?: string`、`ticker?: string`；`detailIdentityOf(target): { venue: string; ticker: string }`（`ticker` 优先取字段，`venue` 取 `target.venue ?? parseInstrument(...)`）；`openInstrument(target: string | { instrumentId: string; venue?: string; ticker?: string; market?: string; name?: string }, template?: string, name?: string): boolean`

- [ ] **Step 1: 写失败测试**

`detailIdentityOf({ instrumentId: 'BINANCE:linear-usdt:BTC/USDT:USDT' })` → `{ venue: 'binance', ticker: 'linear-usdt:BTC/USDT:USDT' }`；带 `venue/ticker` 字段时**不看** `instrumentId`。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/instrument-instance.spec.tsx`
Expected: FAIL

- [ ] **Step 3: 实现**

`parseDetailSymbol` 保留（旧调用方），新增 `detailIdentityOf` 并在 4 个文件里改用它；`resolution.ts:209` 的 `catalog.symbol(venue, ticker)` 先 `marketOfTicker` 剥市场前缀（照 `instance.tsx:129-141`）。

`openInstrument` 归一化入参：`typeof target === 'string' ? { instrumentId: target } : target`，`name` 取 `target.name ?? name`。

- [ ] **Step 4: 跑定向测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/instrument`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/client/instrument/types.ts \
        packages/dsh-invest/src/client/detail-model.ts \
        packages/dsh-invest/src/client/instrument/resolution.ts \
        packages/dsh-invest/src/client/detail-bars.ts \
        packages/dsh-invest/src/client/invest/types.ts \
        packages/dsh-invest/src/client/invest/service.ts \
        packages/dsh-invest-home/src/shared/cards.ts \
        packages/dsh-invest/tests/client/instrument-instance.spec.tsx
git commit -m "feat(instrument): 详情目标带 venue/ticker，openInstrument 收结构"
```

---

## Task 7: `WatchlistItem.ticker` + 修 D1（自选点开错标的）

**Files:**
- Modify: `packages/dsh-invest/src/shared/watchlist.ts:153-172`
- Modify: `packages/dsh-invest-watchlist/src/host/*`（加入成员时写 `ticker`；读取时对旧行用 `parseInstrument` 兜底）
- Modify: `packages/dsh-invest-watchlist/src/client/index.tsx:512-519`
- Modify: `packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx:1472-1487`
- Modify: `packages/dsh-invest-watchlist/src/client/grouping.ts:83-92`
- Test: `packages/dsh-invest-watchlist/tests/*` 里对应 grouping/surface 用例

**Interfaces:**
- Consumes: Task 6 的 `openInstrument` 结构入参
- Produces: `WatchlistItem.ticker?: string`；`onSelectInstrument(target: { instrumentId: string; provider?: string; ticker?: string; market?: string }) => void`

- [ ] **Step 1: 写失败测试**

`ccxt.bybit:BTC/USDT:USDT` 点击后 `onSelectSymbol` 收到的串**原样**是 `ccxt.bybit:BTC/USDT:USDT`（不再大写重组、不再截断）。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client`
Expected: FAIL（当前得到 `CCXT.BYBIT:BTC/USDT`）

- [ ] **Step 3: 实现**

`onSelectInstrument(item)` 传结构；watchlist 侧 `onSelectSymbol` 直接收 `instrumentId` 原串；`grouping.tickerKeyOf` 用 `item.ticker ?? parseInstrument(item.instrumentId)?.symbol ?? ''`。

host 写成员时补 `ticker`（目录行已有）；旧行读取时若缺 `ticker`，由 `instrumentId` 解析一次并在下一次写回。

- [ ] **Step 4: 跑定向测试**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client tests/host`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/shared/watchlist.ts \
        packages/dsh-invest-watchlist/src \
        packages/dsh-invest-watchlist/tests
git commit -m "feat(watchlist): 成员自带 ticker，点开标的原样透传（修 D1）"
```

---

## Task 8: `HistoryRequest` 收结构，去掉 feed-facade 的拼串往返

**Files:**
- Modify: `packages/dsh-invest/src/host/invest/router.ts:77-100`（加 `venue?/ticker?/market?`）
- Modify: `packages/dsh-invest/src/host/invest/router.ts` 的 `history()` 入口（结构化优先）
- Modify: `packages/dsh-invest/src/host/invest/feed-facade.ts:52-57,93`
- Test: `packages/dsh-invest/tests/host/invest/feed-facade.spec.ts`（若无：新建）

**Interfaces:**
- Produces: `HistoryRequest = { instrument?: string; venue?: string; ticker?: string; market?: string; timeframe: string; ... }`；`instrument` 仍必填一条校验：「`instrument` 与 `venue+ticker` 至少给一组」

- [ ] **Step 1: 写失败测试**

facade 收到 `{ venue: 'BINANCE', ticker: 'BTCUSDT', market: 'linear-usdt' }` 时，router 的 `history` 只被调用一次且入参**不含**拼好的 `instrument`（用 spy 断言），结果与拼串路径一致。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/invest/feed-facade.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

facade 去掉 `instrumentOf`，改传三个字段；router 内部 `const ref = q.venue !== undefined && q.ticker !== undefined ? { venue: q.venue, ticker: q.ticker, market: q.market } : parseInstrumentRefOf(q.instrument)`。

- [ ] **Step 4: 跑定向测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/invest tests/host/lake`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/invest/router.ts \
        packages/dsh-invest/src/host/invest/feed-facade.ts \
        packages/dsh-invest/tests/host/invest/feed-facade.spec.ts
git commit -m "refactor(invest): history 收结构化标的，去掉进程内字符串往返"
```

---

## Task 9: `QuoteFacet.quote(targets)` —— provider 不再剥 venue

**Files:**
- Modify: `packages/dsh-invest/src/shared/invest/quote.ts`（加 `QuoteTarget`）
- Modify: `packages/dsh-invest/src/shared/invest/manifest.ts:417-425`
- Modify: `packages/dsh-invest/src/host/quotes/service.ts:237`
- Modify: `integrations/dsh-invest-provider-ccxt/src/shared/manifest.ts:493`
- Modify: `integrations/dsh-invest-provider-binance/src/shared/manifest.ts:323`
- Modify: `integrations/dsh-invest-provider-polymarket/src/shared/manifest.ts:65`
- Modify: `integrations/dsh-invest-provider-kalshi/src/host/ticker.ts:50`
- Test: 各 provider 的 `tests/quote.spec.ts`（polymarket 用 `tests/manifest.spec.ts`）、`packages/dsh-invest/tests/host/quotes/*`

**Interfaces:**
- Produces: `QuoteTarget { readonly instrumentId: string; readonly ticker: string; readonly market?: MarketKey }`；`quote(targets: readonly QuoteTarget[], port, options?)`

- [ ] **Step 1: 写失败测试**

core：`service` 传给 facet 的目标含 `ticker` 且**不含** venue 前缀；provider：`quote([{ instrumentId: 'ccxt.bybit:BTC/USDT:USDT', ticker: 'BTC/USDT:USDT' }], ...)` 直接取 ticker，id 里带 `:` 不影响。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/quotes`
Expected: FAIL

- [ ] **Step 3: 实现**

service 的 `groupRows` 结果里带 `{ instrumentId, ticker }`（`ticker` 由 `item.ticker` 或一次解析得到）；4 个 provider 用 `targets.map((t) => t.ticker)`，删除 `slice(indexOf(':')+1)`。

- [ ] **Step 4: 跑定向测试**

Run:
```
pnpm --filter dsh-invest exec vitest run tests/host/quotes
pnpm --filter dsh-invest-provider-binance exec vitest run tests/quote.spec.ts
pnpm --filter dsh-invest-provider-ccxt exec vitest run tests/quote.spec.ts
pnpm --filter dsh-invest-provider-kalshi exec vitest run tests/quote.spec.ts
pnpm --filter dsh-invest-provider-polymarket exec vitest run tests/manifest.spec.ts
```
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/shared/invest/quote.ts \
        packages/dsh-invest/src/shared/invest/manifest.ts \
        packages/dsh-invest/src/host/quotes/service.ts \
        integrations/dsh-invest-provider-ccxt/src/shared/manifest.ts \
        integrations/dsh-invest-provider-binance/src/shared/manifest.ts \
        integrations/dsh-invest-provider-polymarket/src/shared/manifest.ts \
        integrations/dsh-invest-provider-kalshi/src/host/ticker.ts \
        integrations/dsh-invest-provider-*/tests \
        packages/dsh-invest/tests/host/quotes
git commit -m "feat(quote): 批量报价传结构化目标，provider 不再剥 venue"
```

---

## Task 10: `series_state` 加 5 列，湖的派生读不再解析

**Files:**
- Modify: `packages/dsh-invest/src/host/lake/cache.ts:36-43`（DDL + `ensureColumns` 回填）
- Modify: `packages/dsh-invest/src/host/lake/types.ts:210-216`（`SeriesState` 加 5 字段）
- Modify: `packages/dsh-invest/src/host/lake/storage.ts:112-165`、`series.ts:474-493`、`reconcile.ts:105-118`、`installations.ts:76-93`、`routes.ts:1347-1410`、`host/trading/routes.ts:552-572`、`index.ts:3350-3365`
- Test: `packages/dsh-invest/tests/host/lake/cache.spec.ts`、`tests/host/lake/storage.spec.ts`

**Interfaces:**
- Produces: `SeriesState` 带 `venue/marketType/symbol/kind/tf`；`storageRows()` 同；`SeriesSummary` 在 Task 11 跟进

- [ ] **Step 1: 写失败测试**

打开一个旧 schema（只有 `series_id`）的库，写入一行后重开：`state.venue/marketType/symbol/kind/tf` 可用且与 `seriesIdOf(key)` 一致。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/cache.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

DDL 加 5 列（TEXT NOT NULL DEFAULT ''），`ensureColumns` 检测缺列就 `ALTER TABLE`；打开时对 `symbol = ''` 的行批量 `parseSeriesId` 回填一次（每行只做一次，之后无解析）。7 个读点改成读字段。

- [ ] **Step 4: 跑定向测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/lake packages/dsh-invest/src/host/trading/routes.ts \
        packages/dsh-invest/src/index.ts packages/dsh-invest/tests/host/lake
git commit -m "feat(lake): series_state 存身份列，派生读不再反解"
```

---

## Task 11: `SeriesSummary` / `knownSeries` / `AttemptRecord` 带结构

**Files:**
- Modify: `packages/dsh-invest/src/host/lake/types.ts:219-226`
- Modify: `packages/dsh-invest/src/host/lake/reconcile.ts:100-120`
- Modify: `packages/dsh-invest/src/host/lake/storage.ts:24-29,148-160`
- Modify: `packages/dsh-invest/src/host/lake/routes.ts:684`
- Modify: `packages/dsh-invest/src/host/lake/attempts.ts:44-54`、`scheduler.ts:510`
- Modify: `packages/dsh-invest/src/host/lake/health.ts:185-200`
- Test: `tests/host/lake/reconcile.spec.ts`、`tests/host/lake/attempts.spec.ts`、`tests/host/lake/health.spec.ts`

**Interfaces:**
- Produces: `SeriesSummary` 加 5 字段；`StorageDeps.knownSeries?: readonly SeriesKey[]`；`AttemptRecord.venue?/marketType?`

- [ ] **Step 1: 写失败测试**

`listSeries()` 返回的每一项带 `venue/marketType/symbol/kind/tf`；`knownSeries` 传 `SeriesKey[]` 时 `storageSummary` 不再调 `parseSeriesId`（spy 断言 0 次）。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/reconcile.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

三处字段回填；`health.ts` 优先 `event.venue/marketType`，旧行才解析。

- [ ] **Step 4: 跑定向测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/lake packages/dsh-invest/tests/host/lake
git commit -m "feat(lake): 摘要/意图/尝试事件带结构化身份"
```

---

## Task 12: 自选列 `category` —— 不再按 id 后缀猜分类

**Files:**
- Modify: `packages/dsh-invest/src/client/invest/watchlist.ts:51-66`
- Modify: `packages/dsh-invest-watchlist/src/client/components/table-settings.tsx:128-137,194`
- Test: `packages/dsh-invest-watchlist/tests/client/table-settings.spec.tsx`（若无则新建）

- [ ] **Step 1: 写失败测试**

`tencent:open`（`data: ['open']`）落在 `price` 分类；`dsh-invest-watchlist:field.amount` 落在 `volume`；显式 `category: 'trend'` 覆盖一切。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/table-settings.spec.tsx`
Expected: FAIL

- [ ] **Step 3: 实现**

契约加 `category?`；`categoryOf` = `column.contribution.category ?? categoryOfData(contribution.data)`；映射表写在函数上方，**不读 `id`**。

- [ ] **Step 4: 跑定向测试**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/client/invest/watchlist.ts \
        packages/dsh-invest-watchlist/src/client/components/table-settings.tsx \
        packages/dsh-invest-watchlist/tests
git commit -m "feat(watchlist): 列分类显式声明，按 data 兜底"
```

---

## Task 13: `HomeCardProps.local` 必填 + 清掉残留反解

**Files:**
- Modify: `packages/dsh-invest-home/src/shared/cards.ts:205-215`
- Modify: `integrations/dsh-invest-provider-eastmoney/src/client/cards/signal-lists.tsx:655-663`
- Modify: `integrations/dsh-invest-provider-ccxt/src/client/executor-ui.tsx:37-39`
- Test: `integrations/dsh-invest-provider-eastmoney/tests/client-ui.spec.tsx`

- [ ] **Step 1: 写失败测试**

`SignalCard` 只凭 `local` 分派：传 `local: 'anomaly'` 且 `id` 为任意串时渲染 anomaly 台账；删除 `id` 反解后仍通过。

- [ ] **Step 2: 跑测试确认失败**（当前实现靠 id 兜底，`local` 缺省时才走 id；改成必填后 typecheck 失败）

Run: `pnpm --filter dsh-invest-provider-eastmoney exec vitest run tests/client-ui.spec.tsx`
Expected: PASS；随后 `typecheck` 在改类型后先 FAIL

- [ ] **Step 3: 实现**

`local` 改必填并更新 CHANGELOG（破坏性，minor）；`SignalCard` 删回退；ccxt `exchangeOf` 改调 `exchangeIdOfVenue(id) ?? id`。

- [ ] **Step 4: 跑定向测试 + typecheck**

Run:
```
pnpm --filter dsh-invest-home run typecheck
pnpm --filter dsh-invest-provider-eastmoney run typecheck
pnpm --filter dsh-invest-provider-ccxt run typecheck
```
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest-home/src/shared/cards.ts \
        integrations/dsh-invest-provider-eastmoney/src/client/cards/signal-lists.tsx \
        integrations/dsh-invest-provider-ccxt/src/client/executor-ui.tsx \
        packages/dsh-invest-home/CHANGELOG.md
git commit -m "refactor(home): 卡片 local 必填，删掉 id 反解与第二份 venue 解析"
```

---

## Task 14: 展示名与审批卡用已有字段

**Files:**
- Modify: `packages/dsh-invest/src/client/components/session-workspace.tsx:120-135,791-800`
- Modify: `packages/client/dsh-invest-executor-action-ui/src/describe.ts:50-65`
- Test: `packages/client/dsh-invest-executor-action-ui/tests/*`、`packages/dsh-invest/tests/client/executor-session-surface.spec.tsx`

- [ ] **Step 1: 写失败测试**

`describeAction` 收 `{ mode: 'testnet', kind: 'perp', pluginId: 'binance' }` 时显示 testnet（现在显示 paper）；`accountVenue(t, { venue: 'ccxt.okx' })` 走 label 而不是把整条 id 拼进 i18n key。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-executor-action-ui exec vitest run`
Expected: FAIL

- [ ] **Step 3: 实现**

`describe.ts` 改签名收 `InboxView` 的字段；`session-workspace` 的 `accountVenue` 收 `{ executorId, venue?, label? }`，优先 `label`。

- [ ] **Step 4: 跑定向测试**

Run:
```
pnpm --filter dsh-invest-executor-action-ui exec vitest run
pnpm --filter dsh-invest exec vitest run tests/client/executor-session-surface.spec.tsx
```
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/client/components/session-workspace.tsx \
        packages/client/dsh-invest-executor-action-ui/src/describe.ts \
        packages/client/dsh-invest-executor-action-ui/tests
git commit -m "refactor(trading): 展示名与审批卡用结构化字段"
```

---

## Task 15: 台账原样写 `instrumentId`（去掉有损 compact/expand）

**Files:**
- Modify: `packages/dsh-invest/src/host/trading/order-ledger.ts:128-150,300-310`
- Test: `packages/dsh-invest/tests/host/trading/order-ledger.spec.ts`

- [ ] **Step 1: 写失败测试**

写 `BTC/USD:BTC` 再读回，`instrumentId` 与写入值**逐字相等**（当前读回 `BTCUSD:BTC`）。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/order-ledger.spec.ts`
Expected: FAIL

- [ ] **Step 3: 实现**

写侧直接写 `instrumentId`；读侧只在「无 `/` 且无 `:`」时保留一次旧 `expand` 兼容，其余原样。

- [ ] **Step 4: 跑定向测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/order-ledger.spec.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/trading/order-ledger.ts \
        packages/dsh-invest/tests/host/trading/order-ledger.spec.ts
git commit -m "fix(trading): 台账原样保存 instrumentId"
```

---

## Self-Review

- **Spec 覆盖**：CF-1→T2、CF-2→T4、CF-3→T4/T6 尾部、CF-4→T2/T3、CF-5→T5、CF-6→T4（`account.market`）、CF-7→T1/T2、CF-8/9→T6、CF-10→T7、CF-11→T8、CF-12→T9、CF-13→未排（候选 `provider` 字段，P4 后续）、CF-14→T6/T7 的消费侧、CF-16/17/18/19→T10/T11、CF-20→T15、CF-21→T12、CF-22→T13、CF-23/24→T14、CF-25→未排（dataset `official`，低优先）。**缺口**：CF-13、CF-25 明确留到后续，不阻塞。
- **类型一致性**：`parseExecutorId` 的返回在 T1 定义，T2/T3/T4 只按 `{ mode?, venue, marketType? }` 使用；`QuoteTarget` 字段名 `instrumentId` 在 T9 全链一致（`QuoteRow.instrumentId` 已有）。
- **Review Focus 落点**：①T4 的 `venue` 缺省断言；②T2 的四段 id 用例；③T9 的带 `:` ticker 用例；④T10 的旧库回填、T7 的旧自选行；⑤T9/T13 的兼容路径。
- **比例**：任务数 15，每个 5 步以内；没有把实现体写进计划。
