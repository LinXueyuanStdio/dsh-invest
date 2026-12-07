# 残余标的身份键清理 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把剩余的「拼身份串、下游再拆」清掉：执行器标签、会话 instruments、行情湖序列键、详情图表市场轴与状态键、下单 instrumentId、客户端 target 冗余串、图表控制器冒号切分。

**Architecture:** 身份在边界解析一次，业务层只读 `venue / market / ticker`；持久化与 wire 上的 id 只作不透明键。行情湖的 `seriesId` 只保留为磁盘路径，API 收结构化五元组。

**Tech Stack:** TypeScript、React、Vela、Vitest、pnpm workspace。

**Spec:** [`docs/superpowers/specs/2026-12-05-instrument-identity-parsing-survey.md`](../specs/2026-12-05-instrument-identity-parsing-survey.md)

## Global Constraints

- 从 id 字符串反解结构化身份是禁止项；`parseInstrumentRef` / `parseInstrument` 只出现在用户输入、HTTP/agent 入参、Vela/第三方字符串、provider 上游语法、旧持久化读时迁移这些边界。
- 不保留旧格式兼容。旧 `instrumentId`、旧会话 header、旧图表文档按迁移或直接拒绝处理。
- 直接在 `main` 干活，不开 worktree 或分支。仓库里可能有其它 agent 的未提交改动：只 `git add` 本任务涉及的文件，绝不 revert 别人的改动；如果目标文件正被在途计划占用，先做不冲突的任务。
- 每个任务结束 commit；只跑本任务涉及的测试，不跑全量 `check:all`。
- 注释只写代码与文档都表达不了的约束。

## Review Focus

- 同一 `venue + ticker` 在两个市场（`spot` / `linear-usdt`）下必须得到不同的历史键、图表状态键与下单 id。
- 详情图从结构化 target 拿到 `market` 时，Vela provider 与 bars 请求都带这个市场，不依赖 ticker 前缀。
- 会话 header 里写 `venue:ticker`、`market:ticker` 或裸 ticker 时，订阅的 ticker 与 market 正确，不会把 venue 洗进 ticker。
- 执行器标签在缺结构化字段时不再从 `executorId` 猜 mode/venue。
- 行情湖的 `/coverage`、`/series` 请求用结构化五元组时，不再先拼 `seriesId` 再拆。

---

### Task 1: 执行器标签不再拆 executorId

**Files:**
- Modify: `packages/client/dsh-invest-executor-action-ui/src/describe.ts`
- Test: `packages/client/dsh-invest-executor-action-ui/tests/describe.spec.ts`

**Interfaces:**
- `executorTargetLabel` 保持现有入参；`mode` / `pluginId` / `kindLabel` 只读结构字段，缺失时分别落到「无 mode 文案」/ `executor.action.venueFallback` / 空。
- 删除 `executorId.split(':')` 与 `idMarket.join(':')`。

- [x] **Step 1: 写失败测试**

把「旧事件没有字段时按 id 兜底」改成反向断言：只给 `executorId: 'live:longbridge:stock'`、不给结构化字段时，输出不得包含「实盘」「Longbridge」；给 `{ mode: 'live', pluginId: 'longbridge', kindLabel: 'stock' }` 时输出包含二者。

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-executor-action-ui exec vitest run tests/describe.spec.ts`
Expected: 新断言 FAIL（旧实现仍从 id 推出实盘/Longbridge）。

- [x] **Step 3: 实现**

`describe.ts` 里删掉 `split`，改为：

```ts
const mode = target.mode;
const plugin = target.pluginId ?? '';
const market = target.kindLabel ?? '';
const venue = plugin === '' ? t('executor.action.venueFallback') : plugin.charAt(0).toUpperCase() + plugin.slice(1);
const kind = market === '' ? '' : ` ${KIND_KEY[market] === undefined ? market : t(KIND_KEY[market]!)}`;
const modeText = mode === undefined ? '' : mode === 'live' ? t('executor.action.mode.live') : mode === 'testnet' ? t('executor.action.mode.testnet') : t('executor.action.mode.paper');
return `${venue}${kind}${modeText === '' ? '' : ` · ${modeText}`}`;
```

- [x] **Step 4: 跑测试**

Run: `pnpm --filter dsh-invest-executor-action-ui exec vitest run tests/describe.spec.ts`
Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-action-ui/src/describe.ts packages/client/dsh-invest-executor-action-ui/tests/describe.spec.ts
git commit -m "refactor(executor): 标签不再拆执行器 id"
```

---

### Task 2: 会话 instruments 只解析一次

**Files:**
- Create: `packages/dsh-invest/src/host/trading/session-instrument.ts`
- Modify: `packages/dsh-invest/src/host/trading/executor-session-market.ts`
- Test: `packages/dsh-invest/tests/host/trading/executor-session-market.spec.ts`

**Interfaces:**
- `sessionInstrumentOf(raw: string, venue: string): { venue: string; ticker: string; market?: string } | undefined`
  - 空串 → undefined；`parseInstrumentRef(raw)` 失败 → `{ venue, ticker: raw.trim() }`。
  - 首段是规范市场键（`marketOfKey` 认得出）→ `{ venue, market: 首段, ticker: 余下 }`。
  - 其余 `venue:ticker` → `{ venue, ticker, ...(market) }`；`venue` 始终用账户的 venue。
- `executor-session-market` 的订阅 query、去重键、watch id 都用 `sessionInstrumentOf` 的结果；`seriesOf` 仍返回原始 `instrument` 串。

- [x] **Step 1: 写失败测试**

在 `executor-session-market.spec.ts` 增加一个账户：

```ts
{ ...ACCOUNT, instruments: ['binance:BTCUSDT', 'linear-usdt:ETHUSDT'] }
```

断言 `subscriptions` 为：

```ts
[
  { venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' },
  { venue: 'binance', ticker: 'ETHUSDT', market: 'linear-usdt', timeframe: '1' },
]
```

并断言 `seriesOf` 的 `instrument` 仍是原串。

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-session-market.spec.ts`
Expected: FAIL（现在 `tickerOf` 得到 `BINANCEBTCUSDT` / `LINEARUSD TETHUSDT` 一类）。

- [x] **Step 3: 实现边界解析**

新增 `session-instrument.ts`，按 Interfaces 实现；`executor-session-market.ts` 的 `seriesOfAccounts`、`startLive`、`watchId` 改用它的 `ticker`/`market`。

- [x] **Step 4: 跑测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-session-market.spec.ts`
Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/trading/session-instrument.ts packages/dsh-invest/src/host/trading/executor-session-market.ts packages/dsh-invest/tests/host/trading/executor-session-market.spec.ts
git commit -m "refactor(trading): 会话标的在边界解析一次"
```

---

### Task 3: 行情湖序列键构造器与市场键收口

**Files:**
- Modify: `packages/dsh-invest/src/host/lake/paths.ts`
- Modify: `packages/dsh-invest/src/host/lake/work.ts`
- Modify: `packages/dsh-invest/src/host/lake/health.ts`
- Modify: `packages/dsh-invest/src/host/lake/storage.ts`
- Modify: `packages/dsh-invest/src/host/lake/installations.ts`
- Modify: `packages/dsh-invest/src/host/lake/routes.ts`
- Modify: `packages/dsh-invest/src/host/lake/series.ts`
- Modify: `packages/dsh-invest/src/host/lake/venues/registry.ts`
- Modify: `packages/dsh-invest/src/host/lake/index.ts`
- Test: `packages/dsh-invest/tests/host/lake/paths.spec.ts`

**Interfaces:**
- `seriesKeyOfParts(parts: { venue: string; marketType: string; symbol: string; kind: DataKind; tf: Timeframe }): SeriesKey`：逐段 `assertSegment`，kind/tf 白名单校验，返回对象。
- `marketKeyOf(venue: string, marketType: string): string` 从 `work.ts` 移到 `paths.ts`；`work.ts` 改为从 `paths.ts` import 并 re-export（只保留一个实现）。
- `/lake/coverage` 的结构化分支用 `seriesKeyOfParts`，不再 `[...].join(':')` 后 `parseSeriesId`。

- [x] **Step 1: 写失败测试**

`paths.spec.ts` 增加：

```ts
it('seriesKeyOfParts 与 seriesId 往返一致', () => {
  expect(seriesKeyOfParts(key)).toEqual(key);
  expect(() => seriesKeyOfParts({ ...key, symbol: '../x' })).toThrow(/非法路径段/);
  expect(seriesKeyOfParts({ ...key, marketType: '股票' }).marketType).toBe('股票');
});
```

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/paths.spec.ts`
Expected: FAIL（`seriesKeyOfParts` 未导出）。

- [x] **Step 3: 实现并替换**

`seriesIdOf` / `parseSeriesId` 都走 `seriesKeyOfParts`；把 8 个文件里的 `${venue}:${marketType}` 换成 `marketKeyOf(venue, marketType)`。

- [x] **Step 4: 跑测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/paths.spec.ts tests/host/lake/registry.spec.ts`
Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/lake/paths.ts packages/dsh-invest/src/host/lake/work.ts packages/dsh-invest/src/host/lake/health.ts packages/dsh-invest/src/host/lake/storage.ts packages/dsh-invest/src/host/lake/installations.ts packages/dsh-invest/src/host/lake/routes.ts packages/dsh-invest/src/host/lake/series.ts packages/dsh-invest/src/host/lake/venues/registry.ts packages/dsh-invest/src/host/lake/index.ts packages/dsh-invest/tests/host/lake/paths.spec.ts
git commit -m "refactor(lake): 序列键用构造函数，市场键收口"
```

---

### Task 4: 行情湖 API 收结构化序列键

**Files:**
- Modify: `packages/dsh-invest/src/host/lake/routes.ts`
- Modify: `packages/dsh-invest/src/client/downloads-api.ts`
- Modify: `packages/dsh-invest/tests/host/lake/routes.spec.ts`
- Modify: `packages/dsh-invest/tests/client/downloads-api.spec.ts`

**Interfaces:**
- `getCoverage(key: { venue: string; marketType: string; symbol: string; kind: DataKind; tf: Timeframe })`：请求 `/coverage?venue=&marketType=&symbol=&kind=&tf=`，不再发 `seriesId`。
- 批量重试 body 用 `series: SeriesKeyInput[]`，删除 `seriesIds`。
- `reindex` 的 `seriesId` 查询参数删除，改收五段结构化参数。
- `SeriesView.seriesId` 保留为展示/日志的不透明值，客户端不再拿它发请求。

- [x] **Step 1: 写失败测试**

`downloads-api.spec.ts` 断言 `getCoverage` 请求的 query 含五段、不含 `seriesId`；`routes.spec.ts` 断言只给 `seriesId` 时 400，给五段时 200。

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/downloads-api.spec.ts tests/host/lake/routes.spec.ts`
Expected: FAIL。

- [x] **Step 3: 实现**

host 与 client 同时改；`parseSeriesId` 只保留给旧磁盘行/日志。

- [x] **Step 4: 跑测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/downloads-api.spec.ts tests/host/lake/routes.spec.ts`
Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/lake/routes.ts packages/dsh-invest/src/client/downloads-api.ts packages/dsh-invest/tests/host/lake/routes.spec.ts packages/dsh-invest/tests/client/downloads-api.spec.ts
git commit -m "refactor(lake): 序列 API 收结构化键"
```

---

### Task 5: 详情图表状态键带市场

**Files:**
- Modify: `packages/dsh-invest/src/index.ts`
- Modify: `packages/dsh-invest/src/host/detail-chart-store.ts`
- Modify: `packages/dsh-invest/src/client/detail-chart-state.ts`
- Modify: `packages/dsh-invest/src/client/components/instrument-detail-chart.tsx`
- Test: `packages/dsh-invest/tests/client/detail-chart-state.spec.ts`
- Test: `packages/dsh-invest/tests/host/detail-chart-store.spec.ts`

**Interfaces:**
- store key：`venue` 或 `venue:market`，再接 `:ticker`；`market` 为空时保持两段。
- 路由：`/detail-chart/:venue/:ticker?market=`，`market` 进 key。
- client：`load(venue, ticker, market?)` / `save(venue, ticker, market?, state)`。

- [x] **Step 1: 写失败测试**

同一 `venue + ticker`、不同 `market` 的 `save` 后分别 `load` 得到各自 state；只给两段时仍按两段键。

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/detail-chart-state.spec.ts tests/host/detail-chart-store.spec.ts`
Expected: FAIL。

- [x] **Step 3: 实现**

store 增加 `market?: string` 入参；HTTP 路由读 query；client 三个调用点传 `target.market`。

- [x] **Step 4: 跑测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/detail-chart-state.spec.ts tests/host/detail-chart-store.spec.ts`
Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/index.ts packages/dsh-invest/src/host/detail-chart-store.ts packages/dsh-invest/src/client/detail-chart-state.ts packages/dsh-invest/src/client/components/instrument-detail-chart.tsx packages/dsh-invest/tests/client/detail-chart-state.spec.ts packages/dsh-invest/tests/host/detail-chart-store.spec.ts
git commit -m "fix(detail): 图表状态键带市场轴"
```

---

### Task 6: 详情图把市场轴带到底

**Files:**
- Modify: `packages/dsh-invest/src/client/instrument/builtin/chart.tsx`
- Modify: `packages/dsh-invest/src/client/components/instrument-detail-chart.tsx`
- Modify: `packages/dsh-invest/src/client/detail-bars.ts`
- Modify: `packages/dsh-invest/src/client/history/types.ts`
- Test: `packages/dsh-invest/tests/client/instrument-detail-chart.spec.tsx`
- Test: `packages/dsh-invest/tests/client/instrument-detail-bars.spec.ts`
- Test: `packages/dsh-invest/tests/client/history/types.spec.ts`

**Interfaces:**
- `DetailChartOptions.market?: string` 实际参与 `chartProviderOf` 与 `loadDetailBars`。
- `chartProviderOf(venue: string, market?: string)`：`getBars` / `subscribe` 把 market 交给 `loadDetailBars` 与 `noteSymbolFacts`。
- `HistoryIdentity` 增加 `market?: string`；`historyKeyOf` 的键变成 `venue|market|ticker|timeframe[|session]`，空 market 保持旧四段。

- [x] **Step 1: 写失败测试**

target `{ venue: 'binance', ticker: 'BTCUSDT', market: 'linear-usdt' }` 时，`loadDetailBars` 收到的 query 含 `market: 'linear-usdt'`；`historyKeyOf` 对 spot/linear 给出不同键；`createVelaChart` 的 provider 收到 market。

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/instrument-detail-chart.spec.tsx tests/client/instrument-detail-bars.spec.ts tests/client/history/types.spec.ts`
Expected: FAIL。

- [x] **Step 3: 实现**

`CoreChart` 传 `market`；`chartProviderOf` 接收并下传；`detail-bars` 的 `identity` 带 market；`historyKeyOf` 兼容空 market 的四段键（仅空 market 走旧形状）。

- [x] **Step 4: 跑测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/instrument-detail-chart.spec.tsx tests/client/instrument-detail-bars.spec.ts tests/client/history/types.spec.ts`
Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/client/instrument/builtin/chart.tsx packages/dsh-invest/src/client/components/instrument-detail-chart.tsx packages/dsh-invest/src/client/detail-bars.ts packages/dsh-invest/src/client/history/types.ts packages/dsh-invest/tests/client/instrument-detail-chart.spec.tsx packages/dsh-invest/tests/client/instrument-detail-bars.spec.ts packages/dsh-invest/tests/client/history/types.spec.ts
git commit -m "fix(detail): 详情图带市场轴"
```

---

### Task 7: 下单 instrumentId 从结构字段来

**Files:**
- Modify: `packages/dsh-invest/src/host/trading/executor-adapter.ts`
- Modify: `packages/dsh-invest/src/index.ts`
- Test: `packages/dsh-invest/tests/host/trading/executor-adapter.spec.ts`

**Interfaces:**
- `instrumentIdOf` 改为 `(instrument: OrderInstrumentRef) => string`；adapter 传 `instrumentRef`，不传原始串。
- `index.ts` 的闭包把执行器的 `marketType` 一并传给 provider 的 `instrumentIdOf(venue, ticker, market)`。
- `intent.instrumentId` 由 `instrumentRef` 计算；`intent.instrument` 缺失仍是 bad-args。

- [x] **Step 1: 写失败测试**

`placeOrder` 的 `instrument` 是 `BTCUSDT`、市场为 `linear-usdt` 时，写入的 `instrumentId` 是 `BTC/USDT:USDT`，不是现货 `BTC/USDT`。

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-adapter.spec.ts`
Expected: FAIL。

- [x] **Step 3: 实现**

adapter 的 `instrumentIdOf` 接 `{ venue, ticker, market }`；`index.ts` 的闭包从 `opened.trading.marketType` 取市场。

- [x] **Step 4: 跑测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/trading/executor-adapter.spec.ts`
Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/trading/executor-adapter.ts packages/dsh-invest/src/index.ts packages/dsh-invest/tests/host/trading/executor-adapter.spec.ts
git commit -m "fix(trading): 下单 instrumentId 带市场"
```

---

### Task 8: 客户端 target 去掉冗余 instrumentId

**Status:** 已完成（2026-12-07）。市场页 `OpenInstrumentTarget`、首页 `HomeCardTarget` 与核心详情 target 都不再带 `instrumentId`。

**Files:**
- Modify: `packages/dsh-invest-home/src/client/instrument-link.ts`
- Modify: `packages/dsh-invest-home/src/client/discover/search.ts`
- Modify: `packages/dsh-invest-market/src/client/instrument-target.ts`
- Modify: `packages/dsh-invest-market/src/client/tabs/market-pages.tsx`
- Modify: `packages/dsh-invest-market/src/client/tabs/global-tab.tsx`
- Modify: `packages/dsh-invest-market/src/client/tabs/a-share-tab.tsx`
- Modify: `packages/dsh-invest-market/src/client/types.ts`
- Test: `packages/dsh-invest-home/tests/client/discover/hot-card.spec.tsx`
- Test: `packages/dsh-invest-market/tests/client/instrument-target.spec.ts`

**Interfaces:**
- `OpenInstrumentTarget` 删除 `instrumentId`；页面栈键与展示名由 `venue + ticker` 生成。
- `HomeOpenTarget` 同上；搜索结果的 `id` 仍可作为 React key，由 `venue/ticker/market` 拼一次，不进入详情入参。

- [x] **Step 1: 写失败测试**

调用方只给 `{ venue, ticker, market }` 时详情仍能打开；目标对象里没有 `instrumentId` 字段。

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-market exec vitest run tests/client/instrument-target.spec.ts`
Expected: FAIL（类型/断言要求 `instrumentId`）。

- [x] **Step 3: 实现**

删除各 `instrumentId:` 构造；展示名用 `name ?? ticker`；页面标题用 `venue:ticker` 现拼。

- [x] **Step 4: 跑测试**

Run: `pnpm --filter dsh-invest-market exec vitest run tests/client/instrument-target.spec.ts`
Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add packages/dsh-invest-home/src/client/instrument-link.ts packages/dsh-invest-home/src/client/discover/search.ts packages/dsh-invest-market/src/client/instrument-target.ts packages/dsh-invest-market/src/client/tabs/market-pages.tsx packages/dsh-invest-market/src/client/tabs/global-tab.tsx packages/dsh-invest-market/src/client/tabs/a-share-tab.tsx packages/dsh-invest-market/src/client/types.ts packages/dsh-invest-home/tests/client/discover/hot-card.spec.tsx packages/dsh-invest-market/tests/client/instrument-target.spec.ts
git commit -m "refactor(client): 目标不再自带 instrumentId"
```

---

### Task 9: 图表控制器与市场助手不再自己切冒号

**Files:**
- Modify: `packages/dsh-invest/src/client/chart/vela-controller.ts`
- Modify: `packages/dsh-invest/src/client/chart/venue-market.ts`
- Test: `packages/dsh-invest/tests/client/chart/vela-controller.spec.ts`
- Test: `packages/dsh-invest/tests/client/chart/venue-market.spec.ts`

**Interfaces:**
- `vela-controller` 的 `barKeysFor` / `historyKeysFor` 用 `cellInstruments` / `knownInstruments` 或 `providerOfSymbol`，不再 `symbol.indexOf(':')` + slice。
- `venue-market` 的 `marketIdentityOfTicker` / `tickerWithoutMarket` / `bareTickerOf` 委托 `splitTickerMarket`（新增一个接受全局词表的公开版本）。

- [x] **Step 1: 写失败测试**

`BINANCE:linear-usdt:BTC/USDT:USDT` 的缓存键与结构化身份一致；`bareTickerOf` 不把 `linear-usdt` 当成 ticker。

- [x] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/chart/vela-controller.spec.ts tests/client/chart/venue-market.spec.ts`
Expected: FAIL。

- [x] **Step 3: 实现**

把 `splitGlobalMarket` 公开为 `splitTickerMarketGlobal(ticker)`，两处调用；控制器优先读 `cellInstruments`。

- [x] **Step 4: 跑测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/chart/vela-controller.spec.ts tests/client/chart/venue-market.spec.ts`
Expected: PASS。

- [x] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/client/chart/vela-controller.ts packages/dsh-invest/src/client/chart/venue-market.ts packages/dsh-invest/src/shared/invest/identity.ts packages/dsh-invest/tests/client/chart/vela-controller.spec.ts packages/dsh-invest/tests/client/chart/venue-market.spec.ts
git commit -m "refactor(chart): 复用规范解析，不再手切冒号"
```

---

### Task 10: 收口门禁

**Files:**
- Modify: `scripts/identity-parsing-baseline.json`
- Modify: `scripts/identity-shape-baseline.json`
- Modify: `packages/dsh-invest/tests/build/instrument-identity.spec.ts`

- [x] **Step 1: 跑扫描**

Run: `node scripts/identity-parsing.mjs --json`
Expected: 只剩允许的边界。

- [x] **Step 2: 重写基线**

Run: `node scripts/identity-parsing.mjs --write`

- [x] **Step 3: 跑门禁**

Run: `pnpm --filter dsh-invest exec vitest run tests/build/instrument-identity.spec.ts`
Expected: PASS。

- [x] **Step 4: 跑相关测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/chart tests/client/instrument tests/host/invest tests/host/trading tests/shared tests/host/lake`
Expected: PASS（存量红项单独记录）。

- [x] **Step 5: Commit**

```bash
git add scripts/identity-parsing-baseline.json scripts/identity-shape-baseline.json packages/dsh-invest/tests/build/instrument-identity.spec.ts
git commit -m "chore(identity): 收紧残余解析门禁"
```

---

## 2026-12-07 追加：持久化直接存结构

- [x] 会话 header 升到 `v: 4`：`accounts[].instruments` 从 `string[]` 改为 `{ venue, ticker, market? }[]`，订阅不再解析 `venue:` / `market:` 前缀。
- [x] 回测创建入参从 `instrumentId: string` 改为 `instrument: SessionInstrument`；执行器结果事件同形。
- [x] manifest / `/sources` 的 `defaultInstrument` 从串改为 `{ ticker, market? }`；图表启动不再解析源声明的串。
- [x] 核心详情 target 删除 `instrumentId`；展示/遥测串只在 `detailSymbolOf` 出口生成。
- [x] 报价 Map 统一由 `useQuoteBatch().quoteOf(target)` 取行；东方财富卡片的 `venue:ticker` 取键 bug 修复。
- [x] 搜索候选的 `instrumentId` 带市场轴，`spot` / `linear-usdt` 同名 ticker 不再合并。
- [x] 下单迷你图只剥执行器自己的 venue 前缀，不再用通用身份解析。
- [x] 历史缓存包装层复用数据面的 `resolveIdentity`，不再按全局市场词表另拆一次。
- [x] 门禁扩展：模板拼身份与 `startsWith('<venue>:')` 也纳入扫描。
- [x] 行情缓存的 mark 收结构化 `{ source, symbol }`；NAV 与盯盘不再把组合键拆成 ticker。
- [x] 湖的读路径只信五段身份列；索引时先落身份，`seriesKeyOf` 不再回退解析 `seriesId`。
- [x] provider 写湖的 `instrumentId` 统一走 `instrumentSymbolOf`，删掉 fmp 的 `instrumentIdOf`。
- [x] 叠加键不再从 ticker 剥市场前缀；paper 账本不再拆组合键兜底。
- [x] 执行器 kind/venue 只读显式字段，`executorId` 不再被反解成市场；湖回填 API 收五段结构。

## 最终验收

- `rg "parseInstrumentRef|parseInstrument" packages integrations apps` 只剩允许的边界文件。
- `rg "\\$\\{venue\\}:\\$\\{ticker\\}|\\$\\{venue\\}:\\$\\{market\\}"` 在业务层没有新增。
- 详情图、会话订阅、湖 coverage、下单 id 都按结构字段工作。
- `node scripts/identity-parsing.mjs` 退出码 0。
