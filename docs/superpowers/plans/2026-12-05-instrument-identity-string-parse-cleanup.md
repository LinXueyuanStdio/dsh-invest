# 标的身份串解析收尾 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把第九轮复扫里剩下的 5 条「结构在边界被压回字符串」的链路改成结构化直传，并把静态门禁补到能拦住新出现的解析。

**Architecture:** 仍然只有四个合法边界解析标的串：用户/agent 手输、Vela/第三方字符串、旧持久化读时迁移、provider 自己的上游符号语法。核心与客户端之间只传 `venue / ticker / market / assetClass`，不再传 `VENUE[:MARKET]:TICKER` 再拆。语法实现仍然只有 `packages/dsh-invest/src/shared/invest/identity.ts`。

**Tech Stack:** TypeScript、Node.js、Vitest、pnpm workspace。

**Spec:** [`docs/superpowers/specs/2026-12-05-instrument-identity-parsing-survey.md`](../specs/2026-12-05-instrument-identity-parsing-survey.md)（§「第九轮复扫」是本计划的逐条证据；上一轮计划是 `2026-12-05-instrument-identity-structured-flow.md`）

## Global Constraints

- 直接在 `main` 干活，不开 worktree 或分支；仓库里可能有其它 agent 的改动，**只提交自己的文件**，不 revert 别人的改动。
- 每个任务结束必须 commit；提交前只跑本任务涉及的测试文件，**不跑全量 `check:all` / `pnpm run test`**。
- 每个任务开始前重读目标文件：HEAD 会在任务之间被其它 agent 推进，行号只作参考。
- 不新增 `dsh-invest` 的运行时依赖；不把核心 value-import 进子插件（它们只能用 `import type` + 核心投影/wire 的结构）。
- 保留的解析必须写清理由：用户输入、Vela 字符串、旧文档读时迁移、provider 上游语法、复合键（路由/卡/列/executor id）。
- 已经裁定保留的边界**不要**顺手删：`shared/invest/identity.ts`、`client/chart/venue-market.ts` 的市场前缀收口、`host/lake/paths.ts`、`shared/mux/wire.ts`、`shared/chart-contributions/ids.ts`、`client/chart/vela-controller.ts` 的 Vela 缓存键、`client/executor-depth.ts` 里「ticker 前缀优先于执行器 marketType」的现有顺序。

## Review Focus

- `sse:linear-usdt:BTCUSDT` 走到报价兜底时，ticker 仍是 `BTCUSDT`，不会被当成 `linear-usdt:BTCUSDT`。（Task 1）
- 只有 `{ id }`、没有 `venue/ticker` 的旧 wire 行仍能取到报价，行为与今天一致。（Task 1/2）
- `BINANCE:BTC/USDT:USDT` 的 `:USDT` 是结算段，任何一层都不能把它当市场键剥掉。（Task 1）
- Vela 交回的完整串 `BINANCE:spot:ETHUSDT` 在换标的时保留原始大小写，不被小写成 `binance:...` 后再去查 provider。（Task 3）
- 旧 `instrumentId` 事件（没有 `intent.instrument`）经过 provider 时行为不变。（Task 4）

---

### Task 1: 报价兜底不再从 id 重拆

**Files:**
- Modify: `packages/dsh-invest/src/host/quotes/ticker-aggregator.ts:16-57`（`TickerTarget`、`TickerAggregator.read`、删 `targetOf`）
- Modify: `packages/dsh-invest/src/host/quotes/service.ts:220-295`（兜底传结构化目标）
- Test: `packages/dsh-invest/tests/host/quotes/ticker-aggregator.spec.ts`
- Test: `packages/dsh-invest/tests/host/quotes/service.spec.ts`

**Interfaces:**
- Consumes: `QuoteReadRow`（`{ id, venue, ticker, market? }`）来自 `shared/invest/quote.ts` 的 `quoteRowOf`。
- Produces: `TickerAggregator.read(targets: readonly TickerTarget[], options?: TickerReadOptions): Promise<QuoteBatch>`；`TickerTarget = { instrumentId: string; venue: string; ticker: string; market?: string; family?: 'spot'|'stock'|'perp'|'future'|'option'|'fx' }`；不再导出 `targetOf`。

- [ ] **Step 1: 写失败测试**

在 `packages/dsh-invest/tests/host/quotes/service.spec.ts` 末尾（`describe('QuoteTarget 的 ticker 只信 id 尾巴', …)` 之后）加：

```ts
test('兜底用行自己的 ticker，不把 id 的市场段算进去', async () => {
  const read = vi.fn(async () => ({ rows: [], asOf: 1 }));
  const service = createQuoteService({
    facetOf: () => undefined,
    aggregator: { read } as unknown as TickerAggregator,
    portFor: async () => port,
    now: () => 5,
  });
  await service.readRows([{ id: 'sse:linear-usdt:BTCUSDT', venue: 'sse', ticker: 'BTCUSDT', market: 'linear-usdt' }]);
  expect(read).toHaveBeenCalledWith(
    [{ instrumentId: 'sse:linear-usdt:BTCUSDT', venue: 'sse', ticker: 'BTCUSDT', market: 'linear-usdt' }],
    expect.any(Object),
  );
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/quotes/service.spec.ts -t "兜底用行自己的 ticker"`
Expected: FAIL —— 实际调用是 `read(['sse:linear-usdt:BTCUSDT'])`，没有结构化目标。

- [ ] **Step 3: 改聚合器契约**

`ticker-aggregator.ts`：

```ts
export interface TickerTarget {
  readonly instrumentId: string;
  readonly venue: string;
  readonly ticker: string;
  /** 规范市场键；给了就不再问 `marketOf`。 */
  readonly market?: string;
  readonly family?: 'spot' | 'stock' | 'perp' | 'future' | 'option' | 'fx';
}

export interface TickerAggregator {
  read(targets: readonly TickerTarget[], options?: TickerReadOptions): Promise<QuoteBatch>;
}
```

`read` 的实现：`async read(targets, readOptions = {})`，把内部的 `one(id: string)` 改成 `one(target: TickerTarget)`，循环从 `Promise.all(ids.map((id) => one(id)))` 改成 `Promise.all(targets.map((target) => one(target)))`。`one` 里 `const id = target.instrumentId;`，开头加：

```ts
if (target.venue === '' || target.ticker === '') {
  missing.push(id);
  return Promise.resolve();
}
```

市场身份改为：

```ts
const market = target.market ?? options.marketOf?.(target.venue, target.ticker);
const parsed = market === undefined ? undefined : marketOfKey(market);
```

删掉 `targetOf` 与它的导入（`parseInstrument` 若不再用到也删）。`barsFallback` 仍按 `instrumentId` 判，调用处传 `target.instrumentId`。

- [ ] **Step 4: 改报价服务**

`service.ts` 的 `if (pending.size > 0)` 分支：

```ts
const targets = unique
  .filter((row) => pending.has(row.id))
  .map((row) => ({
    instrumentId: row.id,
    venue: row.venue,
    ticker: row.ticker,
    ...(row.market === undefined ? {} : { market: row.market }),
  }));
const fallback = await options.aggregator.read(targets, {
  ...(workspace === undefined ? {} : { workspace }),
  ...(noFallback.size === 0 ? {} : { barsFallback: (id: string) => !noFallback.has(id) }),
});
```

- [ ] **Step 5: 更新聚合器自己的测试**

`ticker-aggregator.spec.ts` 里所有 `aggregator.read(['a:1'])` 改成结构化目标，例如：

```ts
const batch = await aggregator.read([
  { instrumentId: 'binance:BTCUSDT', venue: 'binance', ticker: 'BTCUSDT' },
]);
```

把 `坏 id 直接 missing` 改成：

```ts
test('空 venue/ticker 直接 missing', async () => {
  const aggregator = createTickerAggregator({ hub: hubOf(), timeoutMs: 20 });
  const batch = await aggregator.read([
    { instrumentId: 'bad', venue: '', ticker: '' },
  ]);
  expect(batch.missing).toEqual(['bad']);
});
```

再加一条覆盖市场轴与结算段的用例：

```ts
test('市场轴进 family，结算段留在 ticker 里', async () => {
  const requests: unknown[] = [];
  const hub = {
    async subscribe(_venue: string, request: unknown, sink: { push(payload: unknown): boolean; status(): void; error(): void }) {
      requests.push(request);
      sink.push({ last: 10, timestamp: 1 });
      return { key: 'k', stop: () => {} };
    },
  } as unknown as Pick<InvestHub, 'subscribe'>;
  const aggregator = createTickerAggregator({ hub });
  await aggregator.read([{
    instrumentId: 'BINANCE:linear-usdt:BTC/USDT:USDT',
    venue: 'BINANCE',
    ticker: 'BTC/USDT:USDT',
    market: 'linear-usdt',
  }]);
  const request = requests[0] as { series: { symbol: string; family: string; contract?: unknown } };
  expect(request.series).toMatchObject({
    symbol: 'BTC/USDT:USDT',
    family: 'perp',
    contract: { margin: 'linear', settle: 'USDT' },
  });
});
```

- [ ] **Step 6: 跑两个测试文件**

Run:
```
pnpm --filter dsh-invest exec vitest run tests/host/quotes/ticker-aggregator.spec.ts tests/host/quotes/service.spec.ts
```
Expected: PASS。

- [ ] **Step 7: Commit**

```bash
git add packages/dsh-invest/src/host/quotes/ticker-aggregator.ts \
  packages/dsh-invest/src/host/quotes/service.ts \
  packages/dsh-invest/tests/host/quotes/ticker-aggregator.spec.ts \
  packages/dsh-invest/tests/host/quotes/service.spec.ts
git commit -m "refactor(quotes): pass structured targets to the ticker fallback"
```

---

### Task 2: `/router/quote` 与 `/router/coverage` 收结构化字段

**Files:**
- Modify: `packages/dsh-invest/src/host/invest/router.ts:269-287`（`CoverageRequest`、`QuoteRequest`）、`:970-1075`（`coverage` / `quote` 实现）
- Modify: `packages/dsh-invest/src/host/invest/directory.ts:30-101`（`InvestDirectory` 加 `resolveQuoteRef`）、`:270-300`（实现）
- Modify: `packages/dsh-invest/src/host/invest/routes.ts:89-103`、`:200-275`（不再拼串）
- Test: `packages/dsh-invest/tests/host/invest/router.spec.ts`
- Test: `packages/dsh-invest/tests/host/invest/routes.spec.ts`

**Interfaces:**
- Consumes: `StructuredRef = { venue; ticker; market?; type? }`（`directory.ts:31-37`）。
- Produces:
  - `CoverageRequest = { instrument?: string; venue?: string; ticker?: string; market?: string; timeframe: string; from: number; to: number }`
  - `QuoteRequest = { instrument?: string; venue?: string; ticker?: string; market?: string }`
  - `InvestDirectory.resolveQuoteRef?(ref: StructuredRef): QuoteResolution`（可选：旧测试替身没有它时 Router 回落 `resolveQuote`）

- [ ] **Step 1: 写失败测试**

`router.spec.ts` 的 `describe('router.quote')` 里加：

```ts
it('结构化报价：venue/ticker/market 不拼回串', async () => {
  const router = createInvestRouter({
    directory: directoryFor(['D'], () => true, ['spot']),
    feed: quoteFeed(async () => ({ tickers: [ticker], asOf: 5 })),
  });
  expect(await router.quote({ venue: 'sse', ticker: 'BTCUSDT', market: 'spot' })).toEqual({
    ok: true, data: { venue: 'sse', ticker }, asOf: 5,
  });
});
```

`describe('router.coverage')` 里加：

```ts
it('结构化覆盖度：venue/ticker/market 直传 feed', async () => {
  const coverage = vi.fn(async () => ({ complete: true, bars: 1, gaps: [] }));
  const { feed } = seriesFeed(async () => ({ bars: [BAR], asOf: 1 }), coverage as never);
  const router = createInvestRouter({ directory: directoryFor(['D'], () => true, ['stock']), feed });
  await router.coverage({ venue: 'sse', ticker: '600519', market: 'stock', timeframe: '1d', from: 0, to: DAY });
  expect(coverage).toHaveBeenCalledWith({
    venue: 'sse', ticker: '600519', market: 'stock', timeframe: 'D', from: 0, to: DAY,
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/invest/router.spec.ts -t "结构化"`
Expected: FAIL —— `quote` 在 `instrument` 缺省时走到 `parseInstrument(undefined)`；`coverage` 仍按串选源。

- [ ] **Step 3: 实现目录的结构化报价选源**

`directory.ts` 的接口里加：

```ts
/** 结构化报价选源；旧测试替身没有它时 Router 回落串入口。 */
resolveQuoteRef?(ref: StructuredRef): QuoteResolution;
```

实现（与 `resolveQuote` 同一条判据，只是不再拆串）：

```ts
resolveQuoteRef(ref) {
  const candidates = allVenues().filter((venue) => venue.id === ref.venue);
  const match = candidates.find((venue) => {
    const split = ref.market === undefined
      ? splitDeclaredMarket(venue, ref.ticker)
      : { ticker: ref.ticker, market: ref.market };
    if (!(venue.accepts?.(split.ticker) ?? true)) return false;
    const caps = venue.caps as VenueCaps | undefined;
    if (caps === undefined) return true;
    const market = split.market ?? marketOfRead(venue, split.ticker);
    return market !== undefined && supports(caps, { kind: 'snapshot', market });
  });
  return match === undefined ? { kind: 'no-venue' } : { kind: 'ok', venue: match };
},
```

- [ ] **Step 4: 让 Router 用结构化字段**

`router.ts` 的类型与实现：

```ts
export interface QuoteRequest {
  readonly instrument?: string;
  readonly venue?: string;
  readonly ticker?: string;
  readonly market?: string;
}

export interface CoverageRequest {
  readonly instrument?: string;
  readonly venue?: string;
  readonly ticker?: string;
  readonly market?: string;
  readonly timeframe: string;
  readonly from: number;
  readonly to: number;
}
```

`quote(q)`：用已有的 `structuredRefOf(q)` 得到 `ref`。有 `ref` 时 `const resolution = directory.resolveQuoteRef?.(ref) ?? directory.resolveQuote(symbolOfInstrument(ref));`，否则 `directory.resolveQuote(q.instrument ?? '')`。`symbol` 在结构化路径上直接取 `ref.ticker`，只有串路径才 `parseInstrument(...)?.symbol` + `splitMarketPrefix`。`symbolOfInstrument` 需要补进 import。

`coverage(q)`：把 `resolveSeriesOf(directory, feed, { instrument: q.instrument }, q.timeframe)` 改成直接把 `q` 传进去（`resolveSeriesOf` 已经认 `venue/ticker/market`）。

- [ ] **Step 5: 让 HTTP 路由直传**

`routes.ts` 的 `/router/quote`：

```ts
const params = url.searchParams;
const instrument = stringParam(params, 'instrument');
const venue = stringParam(params, 'venue');
const ticker = stringParam(params, 'ticker');
const market = stringParam(params, 'market');
if (instrument === undefined && (venue === undefined || ticker === undefined)) {
  // 400 …
}
writeResult(req, res, await router.quote({
  ...(instrument === undefined ? {} : { instrument }),
  ...(venue === undefined ? {} : { venue }),
  ...(ticker === undefined ? {} : { ticker }),
  ...(market === undefined ? {} : { market }),
}));
```

`/router/coverage` 直接把 `series`（`ParsedSeries`）的字段传进 `router.coverage`，删掉 `instrumentOf` 在两条路由上的调用。`instrumentOf` 若只剩别处使用就保留，没有使用就删。

- [ ] **Step 6: 更新 routes.spec 的断言**

`routes.spec.ts` 的 `quote/coverage: 结构化 venue/ticker/market 优先，市场段不丢` 改成断言结构化对象：

```ts
expect(q).toEqual({ venue: 'sse', ticker: '510050', market: 'etf' });
// …
expect(q).toEqual({ venue: 'eastmoney', ticker: '600519', market: 'stock', timeframe: '1d', from: 1, to: 2 });
```

- [ ] **Step 7: 跑测试**

Run:
```
pnpm --filter dsh-invest exec vitest run tests/host/invest/router.spec.ts tests/host/invest/routes.spec.ts
```
Expected: PASS（旧串入口的用例保持绿）。

- [ ] **Step 8: Commit**

```bash
git add packages/dsh-invest/src/host/invest/router.ts \
  packages/dsh-invest/src/host/invest/directory.ts \
  packages/dsh-invest/src/host/invest/routes.ts \
  packages/dsh-invest/tests/host/invest/router.spec.ts \
  packages/dsh-invest/tests/host/invest/routes.spec.ts
git commit -m "refactor(router): accept structured identity on quote and coverage"
```

---

### Task 3: 详情图与 `openSymbol` 结构直传

**Files:**
- Modify: `packages/dsh-invest/src/client/instrument/types.ts:281`（`openSymbol` 接受串或结构）
- Modify: `packages/dsh-invest/src/client/instrument/controller.ts:338`（转交 `setTarget`）
- Modify: `packages/dsh-invest/src/client/instrument/builtin/chart.tsx:24-37`、`:49-53`
- Modify: `packages/dsh-invest/src/client/components/instrument-detail-chart.tsx:760-776`（有 target 时不解析）
- Test: `packages/dsh-invest/tests/client/instrument-builtin.spec.tsx`

**Interfaces:**
- Consumes: `InstrumentDetailTarget`（`instrument/types.ts:21-47`）。
- Produces:
  - `DetailContext.openSymbol(target: string | InstrumentDetailTarget): void`
  - `nextSymbolFor(target: InstrumentDetailTarget, symbol: string): InstrumentDetailTarget`
  - `InstrumentDetailChartProps.onSymbolChange?: (symbol: string) => Promise<void>`（不变）

- [ ] **Step 1: 写失败测试**

`instrument-builtin.spec.tsx`：

1. 把 mock 的 chart 替身扩展成能触发换标的：

```tsx
vi.mock('../../src/client/components/instrument-detail-chart.tsx', async () => {
  const { createElement: h } = await import('react');
  return {
    InstrumentDetailChart: (props: {
      symbol: string;
      onPort?: (port: unknown) => void;
      onSymbolChange?: (symbol: string) => Promise<void>;
    }) => {
      props.onPort?.({ fake: true });
      return h('div', null,
        h('div', { 'data-testid': 'fake-chart' }, props.symbol),
        h('button', { 'data-testid': 'fake-change', onClick: () => { void props.onSymbolChange?.('ETHUSDT'); } }, 'change'),
      );
    },
  };
});
```

2. 改 `nextSymbolFor` 的断言为结构化目标，并加 `openSymbol` 用例：

```tsx
test('换 ticker 时保持目标的 venue/market，交回结构化目标', () => {
  expect(nextSymbolFor({
    instrumentId: 'binance:spot:BTCUSDT', venue: 'binance', ticker: 'BTCUSDT', market: 'spot',
  }, 'ETHUSDT')).toEqual({ instrumentId: 'binance:spot:ETHUSDT', venue: 'binance', ticker: 'ETHUSDT', market: 'spot' });
  expect(nextSymbolFor({ instrumentId: 'binance:BTCUSDT' }, 'BINANCE:spot:ETHUSDT'))
    .toEqual({ instrumentId: 'BINANCE:spot:ETHUSDT', venue: 'binance', ticker: 'ETHUSDT', market: 'spot' });
  expect(nextSymbolFor({ instrumentId: 'binance:BTCUSDT' }, 'ETHUSDT'))
    .toEqual({ instrumentId: 'binance:ETHUSDT', venue: 'binance', ticker: 'ETHUSDT' });
});

test('图换标的时把结构交给 openSymbol', () => {
  const ctx = context({
    target: { instrumentId: 'binance:spot:BTCUSDT', venue: 'binance', ticker: 'BTCUSDT', market: 'spot' },
  });
  const view = mount(createElement('div', null, CoreChart(ctx)));
  (view.query('[data-testid="fake-change"]') as HTMLElement).click();
  expect(ctx.openSymbol).toHaveBeenCalledWith({
    instrumentId: 'binance:spot:ETHUSDT', venue: 'binance', ticker: 'ETHUSDT', market: 'spot',
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/instrument-builtin.spec.tsx -t "换 ticker"`
Expected: FAIL —— `nextSymbolFor` 返回的是字符串。

- [ ] **Step 3: 实现 `nextSymbolFor`**

`builtin/chart.tsx`：

```ts
export function nextSymbolFor(target: InstrumentDetailTarget, symbol: string): InstrumentDetailTarget {
  const ref = parseInstrumentRef(symbol);
  if (ref !== undefined) {
    return {
      instrumentId: symbol,
      venue: ref.venue,
      ticker: ref.ticker,
      ...(ref.market === undefined ? {} : { market: ref.market }),
    };
  }
  const venue = target.venue ?? parseInstrumentRef(target.instrumentId)?.venue ?? '';
  if (venue === '') return { instrumentId: symbol };
  return {
    instrumentId: symbolOfInstrument({ venue, ticker: symbol, ...(target.market === undefined ? {} : { market: target.market }) }),
    venue,
    ticker: symbol,
    ...(target.market === undefined ? {} : { market: target.market }),
  };
}
```

`CoreChart` 的 `onSymbolChange` 改成 `ctx.openSymbol(nextSymbolFor(ctx.target, symbol))`。

- [ ] **Step 4: 实现 `openSymbol` 重载**

`types.ts`：

```ts
openSymbol(target: string | InstrumentDetailTarget): void;
```

`controller.ts`：

```ts
openSymbol: (target) => {
  self.setTarget(typeof target === 'string' ? { instrumentId: target } : target);
},
```

`controller.setTarget` 的入参本来就是完整 `InstrumentDetailTarget`；结构分支直接用它，字段不会被丢。

- [ ] **Step 5: 详情图不再无条件解析**

`instrument-detail-chart.tsx` 里把

```ts
const parsed = parseDetailSymbol(symbol);
const target = props.target;
const venue = target?.venue ?? parsed.venue;
const ticker = target?.ticker ?? parsed.ticker;
```

改成

```ts
const target = props.target;
const needsParse = target?.venue === undefined || target?.ticker === undefined;
const parsed = needsParse ? parseDetailSymbol(symbol) : undefined;
const venue = target?.venue ?? parsed?.venue ?? '';
const ticker = target?.ticker ?? parsed?.ticker ?? symbol;
```

选项构造（`:342`）那一处保留：它读的是 `createDetailChart` 的入参，`target` 已经在 `:913` 传过 `venue/ticker`，只有旧调用方没传时才回落。

- [ ] **Step 6: 跑测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/instrument-builtin.spec.tsx tests/client/instrument-detail-chart.spec.tsx`
Expected: PASS。

- [ ] **Step 7: Commit**

```bash
git add packages/dsh-invest/src/client/instrument/types.ts \
  packages/dsh-invest/src/client/instrument/controller.ts \
  packages/dsh-invest/src/client/instrument/builtin/chart.tsx \
  packages/dsh-invest/src/client/components/instrument-detail-chart.tsx \
  packages/dsh-invest/tests/client/instrument-builtin.spec.tsx
git commit -m "refactor(detail): hand structured targets back to openSymbol"
```

---

### Task 4: binance 意图 ticker 不再重编码

**Files:**
- Modify: `integrations/dsh-invest-provider-binance/src/host/intent-instrument.ts:40-51`
- Modify: `integrations/dsh-invest-provider-binance/src/host/binance-futures.ts:337`
- Test: `integrations/dsh-invest-provider-binance/tests/intent-instrument.spec.ts`
- Test: `integrations/dsh-invest-provider-binance/tests/binance-futures.spec.ts`

**Interfaces:**
- Consumes: `OrderIntent.instrument?: OrderInstrumentRef`（`{ venue; ticker; market? }`，`shared/trading/types.ts`）。
- Produces: `intentTickerOf(intent): string` 返回**裸 ticker**（结构化路径不再拼 `market:` 前缀；旧事件仍返回 `instrumentId`，由 `binanceSymbol` 兜底）。

- [ ] **Step 1: 写失败测试**

`tests/intent-instrument.spec.ts`：

```ts
it('市场键不再拼进 ticker', () => {
  const one = intent({ instrument: { venue: 'binance', ticker: 'BTCUSDT', market: 'linear-usdt' } });
  expect(intentTickerOf(one)).toBe('BTCUSDT');
});
```

`tests/binance-futures.spec.ts` 加一条（放在「市场键前缀在发单前摘掉」之后）：

```ts
it('结构化 intent 优先：发单符号取自 intent.instrument.ticker', async () => {
  const { fetch, calls } = exchange({
    '/fapi/v1/exchangeInfo': () => reply(EXCHANGE_INFO),
    '/fapi/v1/order': () => reply({ orderId: 15, status: 'FILLED', executedQty: '0.01', avgPrice: '60000', cumQuote: '600' }),
  });
  const executor = createBinanceFuturesExecutor({ env: creds, fetch, now: () => 4 });
  await executor.place({
    ...intent,
    instrumentId: 'BINANCE:WRONGUSDT',
    instrument: { venue: 'binance', ticker: 'BTCUSDT', market: 'linear-usdt' },
  }, account('testnet'));
  const post = calls.find((call) => call.init?.method === 'POST')!;
  expect(new URL(post.url).searchParams.get('symbol')).toBe('BTCUSDT');
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-binance exec vitest run tests/intent-instrument.spec.ts tests/binance-futures.spec.ts -t "结构化 intent 优先"`
Expected: FAIL —— 发单符号是 `WRONGUSDT`（代码读的是 `instrumentId`）。

- [ ] **Step 3: 改 `intentTickerOf`**

```ts
export function intentTickerOf(intent: OrderIntent): string {
  const ref = intent.instrument;
  return ref === undefined ? intent.instrumentId : ref.ticker;
}
```

`intentVenueOf` / `venueOfInstrumentId` 不动（旧事件仍需从 id 里取 venue）。

- [ ] **Step 4: 让币安合约下单走它**

`binance-futures.ts:337` 的 `const symbol = binanceSymbol(intent.instrumentId);` 改成 `const symbol = binanceSymbol(intentTickerOf(intent));`，并在文件顶部加 `import { intentTickerOf } from './intent-instrument.ts';`（本文件目前没有这个 import）。

其余 `binanceSymbol(intentTickerOf(intent))` 的调用点（spot / usdm-paper / spot-paper / coinm-paper）不改，它们已经走这条；改完 `intentTickerOf` 后它们自然少一次前缀拼接。

- [ ] **Step 5: 更新旧测试的期望**

`intent-instrument.spec.ts` 里「市场键接回行情面写法」改成「市场键不拼进 ticker」，断言 `BTCUSDT`。`旧事件回退到拆 instrumentId` 保持原样。

- [ ] **Step 6: 跑测试**

Run:
```
pnpm --filter dsh-invest-provider-binance exec vitest run tests/intent-instrument.spec.ts tests/binance-futures.spec.ts tests/binance-usdm-paper.spec.ts tests/binance-spot-paper.spec.ts
```
Expected: PASS。

- [ ] **Step 7: Commit**

```bash
git add integrations/dsh-invest-provider-binance/src/host/intent-instrument.ts \
  integrations/dsh-invest-provider-binance/src/host/binance-futures.ts \
  integrations/dsh-invest-provider-binance/tests/intent-instrument.spec.ts \
  integrations/dsh-invest-provider-binance/tests/binance-futures.spec.ts
git commit -m "refactor(binance): stop re-encoding the market into intent tickers"
```

---

### Task 5: 门禁收口到「新增解析必失败」

**Files:**
- Modify: `scripts/identity-parsing.mjs`（加 `scanParsers` + 边界文件白名单）
- Modify: `scripts/identity-parsing-baseline.json`（`--write` 重算）；
- Delete: `packages/dsh-invest/tests/build/provider-identity-parsing.spec.ts`（与脚本重复的窄门禁）
- Test: `packages/dsh-invest/tests/build/instrument-identity.spec.ts`（加一条 parser 门禁）

**Interfaces:**
- Consumes: 现有 `scan()` / `baselineOf()` / `addedOffenders()` / `staleBaseline()`。
- Produces:
  - `export async function scanParsers(): Promise<Array<{ file: string; line: number; text: string }>>` —— 规范解析器在**非边界文件**里的调用。
  - `PARSER_BOUNDARY: ReadonlySet<string>` —— 边界文件的仓库相对路径，每条带注释理由。
  - `main()` 同时跑两类判据：冒号切分按 baseline 只减不增；parser 调用必须在白名单内。

- [ ] **Step 1: 写失败测试**

`tests/build/instrument-identity.spec.ts` 顶部加 import，并加一条用例：

```ts
import { scanParsers } from '../../../../scripts/identity-parsing.mjs';

test('规范解析器只在边界文件里调用', async () => {
  const offenders = await scanParsers();
  expect(offenders, offenders.map((entry) => `${entry.file}:${entry.line}: ${entry.text}`).join('\n')).toEqual([]);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/build/instrument-identity.spec.ts -t "规范解析器"`
Expected: FAIL —— `scanParsers` 还不存在（导入为 undefined）。

- [ ] **Step 3: 实现 `scanParsers`**

`scripts/identity-parsing.mjs`：

```js
/** 规范解析器的调用；只有边界文件允许。 */
const PARSER_CALL = /\b(?:parseInstrumentRef|parseInstrument)\s*\(/;

/** 允许调用规范解析器的边界文件；每条都要能说出为什么。 */
export const PARSER_BOUNDARY = new Set([
  'packages/dsh-invest/src/host/invest/routes.ts',          // HTTP 串入口
  'packages/dsh-invest/src/host/invest/directory.ts',      // 旧串入口（结构化重载已存在）
  'packages/dsh-invest/src/host/invest/router.ts',         // 旧串入口
  'packages/dsh-invest/src/host/charts/actions.ts',        // agent 动作入参
  'packages/dsh-invest/src/host/catalog/routes.ts',        // HTTP 查询
  'packages/dsh-invest/src/host/trading/routes.ts',        // HTTP /instrument
  'packages/dsh-invest/src/host/trading/executor-adapter.ts', // 下单意图归一
  'packages/dsh-invest/src/shared/invest/quote.ts',        // wire 行归一化
  'packages/dsh-invest/src/shared/trading/portfolio.ts',   // 账本键（旧帧）
  'packages/dsh-invest/src/shared/trading/types.ts',       // 比较键（旧帧）
  'packages/dsh-invest/src/host/watchlist/shape.ts',       // 旧文档读时迁移
  'packages/dsh-invest/src/client/chart/extensions.ts',    // 自选读时迁移 + Vela 回调
  'packages/dsh-invest/src/client/chart/vela-controller.ts', // Vela 只回传字符串
  'packages/dsh-invest/src/client/chart/host-provider.ts', // Vela 入口
  'packages/dsh-invest/src/client/chart/venue-market.ts',  // 市场前缀唯一收口
  'packages/dsh-invest/src/client/chart/prediction.ts',    // Vela 边界
  'packages/dsh-invest/src/client/chart/prediction-view.ts', // Vela 边界
  'packages/dsh-invest/src/client/chart/prediction-panel.ts', // Vela 边界
  'packages/dsh-invest/src/client/chart/candle-overlay.ts', // Vela 叠加
  'packages/dsh-invest/src/client/chart/order-chart-model.ts', // Vela 交易图
  'packages/dsh-invest/src/client/components/chart-page.tsx', // 图表文档派生串
  'packages/dsh-invest/src/client/invest/service.ts',      // 打开标的外部入参
  'packages/dsh-invest/src/client/detail-model.ts',        // 旧 target 兜底
  'packages/dsh-invest/src/client/instrument/book-body.tsx', // base/quote 契约缺口（调研 §D4）
  'packages/dsh-invest/src/client/instrument/builtin/chart.tsx', // Vela 换标的入口
  'integrations/dsh-invest-provider-binance/src/host/intent-instrument.ts', // 旧 OrderIntent 事件
  // 其余 *paper*.ts 若扫描命中，同样按「旧事件兜底」加入
]);

/** 规范解析器在非边界文件里的调用。 */
export async function scanParsers() {
  const offenders = [];
  for (const root of ['packages', 'integrations', 'apps']) {
    for (const file of await sourcesOf(join(ROOT, root))) {
      const relativePath = relative(ROOT, file).split('\\').join('/');
      if (PARSER_BOUNDARY.has(relativePath)) continue;
      const source = await readFile(file, 'utf8');
      for (const [index, line] of source.split('\n').entries()) {
        if (!PARSER_CALL.test(line)) continue;
        if (/^\s*(?:import|export\s+function|function|const\s+\w+\s*=\s*\()/.test(line)) continue;
        offenders.push({ file: relativePath, line: index + 1, text: line.trim() });
      }
    }
  }
  return offenders;
}
```

`main()` 里在冒号判据之后补：

```js
const parsers = await scanParsers();
if (parsers.length > 0) {
  process.stderr.write(`identity-parsing: ${parsers.length} 条规范解析器调用不在边界白名单\n`);
  for (const entry of parsers) process.stderr.write(`  ${entry.file}:${entry.line}: ${entry.text}\n`);
  process.exitCode = 1;
}
```

- [ ] **Step 4: 跑脚本，补白名单**

Run: `node scripts/identity-parsing.mjs`
Expected: FAIL，列出白名单外的调用。

逐个判定：属于四个合法边界（用户/Vela/读时迁移/provider 上游）的加进 `PARSER_BOUNDARY`；不属于的**不要**加，回到本计划前面四个任务里确认它是否已经被修掉，没修掉就在「不在本计划」里记一条并单独开票。

- [ ] **Step 5: 重算 baseline（冒号判据）**

Run: `node scripts/identity-parsing.mjs --write`
Expected: `identity-parsing: 写入 N 条基线`；N ≥ 12。打开文件确认每条 `reason` 非空——`--write` 会保留旧 reason，新条目为空时手写。

- [ ] **Step 6: 删掉重复的窄门禁**

```bash
git rm packages/dsh-invest/tests/build/provider-identity-parsing.spec.ts
```

`scripts/identity-parsing.mjs` 已经覆盖 `integrations/`，且带 `reason`；保留两份只会让「到底哪条算数」分叉。

- [ ] **Step 7: 跑门禁测试与脚本**

Run:
```
pnpm --filter dsh-invest exec vitest run tests/build/instrument-identity.spec.ts
node scripts/identity-parsing.mjs && echo ok
```
Expected: 测试 PASS；脚本打印 `ok`，退出码 0。

- [ ] **Step 8: Commit**

```bash
git add scripts/identity-parsing.mjs \
  scripts/identity-parsing-baseline.json \
  packages/dsh-invest/tests/build/instrument-identity.spec.ts
git add -u packages/dsh-invest/tests/build/provider-identity-parsing.spec.ts
git commit -m "test(identity): fail on new parser calls outside the documented boundaries"
```

---

## 不在本计划（裁定与理由）

| 项 | 为什么不在这里做 |
|---|---|
| `Ticket.tsx` / `OrderBook.tsx` 的 base/quote 猜测（调研 §A6、§D3） | 需要扩 `ActionCapabilities.instruments` 的 wire（`packages/api/dsh-invest-executor-api/src/view.ts:29`）并透传到会话页；收益是**展示单位**，且现有后缀表在主流标的上结果正确。单独开票，等票据要显示 base/quote 时一起做。 |
| `InstrumentDetailTarget` 加 `base/quote`、盘口表头（§D4） | 需要把目录行的 `base/quote` 从打开标的的路径一路带进详情；属于详情 wire 的扩展，不是解析收口。 |
| `HoldingView` / `RestingOrder` 加结构化 `instrument`（§D5） | 改的是执行器快照/挂单 wire，牵动所有 provider 的 `snapshot`/`orderStatus`；本计划只保证不再新增解析。 |
| market 的 `worldIndexIdOf` / `globalIdOf`（§A4） | 现在 `worldIndexTargetOf` 与 `sina-global:` 入口只产出 `instrumentId`；把 helper 改成吃结构，会先让这两个 tab 在只有 id 的旧 target 上消失。要先补「目标构造点也带 venue/ticker」，那是详情 wire 的改动，单独开票。 |
| `order-chart-model.ts` 的 `VENUE_PREFIX`（§A7） | `OrderChartSubject.instrument` 来自 `view.orders/positions[].instrument`（executor-api 的串），结构在 executor 层而不在 instrument 层；先补 wire 才有意义。 |
| market 的 A 股代码段表（§A5） | 依赖目录侧的 `listings`（同一实体的各市场代码）；第五轮已裁定「点开时按目录解析」，这里是同一块的剩余。 |
| `executor-depth.ts` 的「ticker 前缀优先」 | **不是坏味道**：`instrument` 是带市场段的 SymbolKey，前缀本身就是结构；执行器的 `marketType` 是 venue 级缺省。保留现有顺序。 |
| `provider-identity-parsing.spec.ts` 的判据 | 本计划直接删掉它，由 `scripts/identity-parsing.mjs` 一份承担。 |

## 自检

- **Spec coverage:** 第九轮 A1 → Task 1；A2 → Task 2；A3 → Task 3；A8 → Task 4；E → Task 5。A4/A5/A6/A7/B/C 的剩余项在「不在本计划」逐条给了裁定。
- **Step scan:** 每个 Step 是「写测试 / 跑失败 / 实现 / 跑通过 / commit」之一，命令与期望都写死；没有「适当处理」「加校验」这类空步。
- **Type consistency:** `TickerTarget` 在 Task 1 定义；`StructuredRef` / `resolveQuoteRef` 在 Task 2 定义；`nextSymbolFor` 返回 `InstrumentDetailTarget` 在 Task 3 定义；`intentTickerOf` 语义在 Task 4 改；后续任务只引用，不另起名字。
- **Review Focus:** 5 条都有对应测试——四段 id 与结算段在 Task 1 Step 5；只有 `{ id }` 的旧行靠 Task 1 Step 6 里现有的 `service.read` 用例与 Task 2 的旧串用例保持绿；Vela 大小写在 Task 3 Step 1 第二条；旧 `instrumentId` 事件在 Task 4 Step 5。
