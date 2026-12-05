# 标的身份结构化直传 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 `venue / market / ticker / assetClass` 从上游一路以结构化字段传到最下游，删掉各层对 `VENUE[:MARKET]:TICKER` 的重复解析，并让静态门禁守住这条规则。

**Architecture:** 只允许四个边界解析标的串：用户/agent 手输、Vela/第三方字符串、旧持久化数据读时迁移、provider 自己的上游符号语法。其余所有层只读结构字段；子插件不能运行期 import 核心，所以结构由核心投影/wire 补齐。核心唯一的语法实现是 `packages/dsh-invest/src/shared/invest/identity.ts`。

**Tech Stack:** TypeScript、React、Vela、Vitest、pnpm workspace。

**Spec:** [`docs/superpowers/specs/2026-12-05-instrument-identity-parsing-survey.md`](../specs/2026-12-05-instrument-identity-parsing-survey.md)（§「第七轮复扫」是本计划的逐条证据）

## Global Constraints

- 直接在 `main` 干活，不开 worktree 或分支；仓库里有其它 agent 的改动，**只提交自己的文件**，不 revert 别人的改动。
- 每个任务结束必须 commit；提交前只跑本任务涉及的测试文件，**不跑全量 `check:all` / `pnpm run test`**。
- 子插件（`packages/dsh-invest-*`）运行期不能 value-import 核心；结构必须来自 core wire/projection，或纯本地格式化。
- 核心的标的语法只认 `shared/invest/identity.ts`：`parseInstrument`、`parseInstrumentRef`、`splitTickerMarket`、`marketOfKey`、`symbolOfInstrument`。
- 保留的边界解析必须在代码里写清理由：用户输入、Vela 字符串、旧文档读时迁移、provider 上游语法。
- 每个任务开始前重读目标文件；HEAD 在工作期间会被其它 agent 推进。

## Review Focus

- `BINANCE:linear-usdt:BTC/USDT:USDT` 经过每一层后仍是 `venue=BINANCE`、`market=linear-usdt`、`ticker=BTC/USDT:USDT`，不会退化成 `USDT`。
- `ccxt.bybit:BTC/USDT:USDT` 的 `:USDT` 是结算段，任何前缀剥离都不能吃掉它。
- 旧持久化数据（没有 `provider/ticker/market` 的 watchlist 条目、只有 `instrumentId` 的 detail target）仍能打开。
- `instrumentDetail.open({ venue, ticker })` 不要求调用方先拼 `instrumentId`。
- Vela 侧大小写敏感的 venue（`CCXT.BYBIT`）在结构化字段里是小写、在 Vela 串里要保持原样。

---

### Task 1: 身份解析静态门禁 + 基线

**Files:**
- Create: `scripts/identity-parsing.mjs`
- Create: `scripts/identity-parsing-baseline.json`（由脚本生成）
- Create: `packages/dsh-invest/tests/build/instrument-identity.spec.ts`
- Modify: `package.json`（加 `identity:baseline` 脚本，可选）

**Interfaces:**
- Consumes: 无。
- Produces: `node scripts/identity-parsing.mjs [--write]`；测试读取 baseline，实现「只减不增」。

- [ ] **Step 1: 写扫描脚本**

`scripts/identity-parsing.mjs` 扫描 `packages/`、`integrations/`、`apps/` 下 `.ts/.tsx`（跳过 `lib/dist/node_modules/tests`）。判据分两档，避免把 provider 的上游符号语法算进来：

- `integrations/**`：只匹配 `instrumentId|instrument` 的冒号切分（核心身份串）。
- 其它目录：匹配 `instrumentId|instrument|symbol|ticker|code` 的冒号切分（含 Vela 边界）。

正则：

```js
const IDENTITY_OP = /\b(?:instrumentId|instrument|symbol|ticker|code)\s*\.\s*(?:indexOf|lastIndexOf|split)\(\s*['"]:[^'"]*['"]\s*\)/;
```

只匹配冒号切分；`replace(/^[^:]*:/, ...)` 这类前缀剥离由各任务顺手删，不靠正则抓（写法太多，抓不全）。

输出 `[{ file, line, text, reason }]`；`--write` 写 `scripts/identity-parsing-baseline.json`（按 `file` 排序，`reason` 初始为空串）。

- [ ] **Step 2: 生成基线并提交**

Run: `node scripts/identity-parsing.mjs --write`
Expected: baseline 里包含当前所有命中（约 60 条），不改源码。

- [ ] **Step 3: 写门禁测试**

`tests/build/instrument-identity.spec.ts` 读 baseline，断言：

```ts
expect(offendersNotInBaseline).toEqual([]);
expect(baselineEntriesStillPresent).toEqual([]);
```

第一条挡住新增；第二条挡住「修了却忘了删基线」。

- [ ] **Step 4: 跑门禁**

Run: `pnpm --filter dsh-invest exec vitest run tests/build/instrument-identity.spec.ts`
Expected: PASS（基线覆盖当前代码）。

- [ ] **Step 5: Commit**

```bash
git add scripts/identity-parsing.mjs scripts/identity-parsing-baseline.json packages/dsh-invest/tests/build/instrument-identity.spec.ts package.json
git commit -m "test(identity): gate raw instrument-string parsing with a shrink-only baseline"
```

---

### Task 2: detail 入口保留 `venue/ticker`

**Files:**
- Modify: `packages/dsh-invest/src/client/instrument/global.ts:38-50`
- Test: `packages/dsh-invest/tests/client/instrument-global.spec.tsx`

**Interfaces:**
- Consumes: `symbolOfInstrument` from `../../shared/invest/identity.ts`。
- Produces: `targetOf(input): InstrumentDetailTarget | undefined` 在缺少 `instrumentId` 但给了 `venue+ticker` 时自行拼出 id，并保留 `venue/ticker`。

- [ ] **Step 1: 写失败测试**

在 `instrument-global.spec.tsx` 加：

```ts
it('venue+ticker 不要求调用方先拼 instrumentId', async () => {
  const { face, instances } = setup();
  await face.open({ venue: 'binance', ticker: 'BTCUSDT', market: 'spot' });
  expect(instances[0]?.controller.setTarget).toHaveBeenCalledWith({
    instrumentId: 'binance:spot:BTCUSDT', venue: 'binance', ticker: 'BTCUSDT', market: 'spot',
  }, undefined);
});

it('instrumentId 与 venue/ticker 同时给时原样保留结构', async () => {
  const { face, instances } = setup();
  await face.open({ instrumentId: 'BINANCE:linear-usdt:BTC/USDT:USDT', venue: 'BINANCE', ticker: 'BTC/USDT:USDT' });
  expect(instances[0]?.controller.setTarget).toHaveBeenCalledWith(expect.objectContaining({
    venue: 'BINANCE', ticker: 'BTC/USDT:USDT',
  }), undefined);
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/instrument-global.spec.tsx -t "venue+ticker"`
Expected: FAIL（`bad-args`）。

- [ ] **Step 3: 改 `targetOf`**

规则：`instrumentId` 为空时，若 `venue && ticker` 用 `symbolOfInstrument` 拼；否则返回 `undefined`。返回值复制 `venue/ticker/market/provider/name/code/assetClass`。

- [ ] **Step 4: 跑测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/instrument-global.spec.tsx`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/client/instrument/global.ts packages/dsh-invest/tests/client/instrument-global.spec.tsx
git commit -m "fix(instrument): keep structured identity when opening detail"
```

---

### Task 3: 行情页参数与 `OpenInstrumentTarget` 带结构

**Files:**
- Modify: `packages/dsh-invest-market/src/client/types.ts:65-75`
- Modify: `packages/dsh-invest-market/src/client/pages/market-instrument-page.tsx:30-61`
- Modify: `packages/dsh-invest-market/src/client/index.tsx:167-200`
- Test: `packages/dsh-invest-market/tests/client/instrument-page.spec.tsx`

**Interfaces:**
- `OpenInstrumentTarget` 增加 `venue?/ticker?/market?`。
- `MarketInstrumentPageParams` 增加同三个字段；`detail.create` 的 `target` 带上它们。
- `market/index.tsx` 的 `pages.open` 与 `detail.open` 都传结构字段。

- [ ] **Step 1: 写失败测试**

在 `instrument-page.spec.tsx` 用替身 `detail.create` 捕获参数，渲染页后断言：

```ts
expect(create).toHaveBeenCalledWith(expect.objectContaining({
  target: expect.objectContaining({ instrumentId: 'binance:spot:BTCUSDT', venue: 'binance', ticker: 'BTCUSDT', market: 'spot' }),
}));
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-market exec vitest run tests/client/instrument-page.spec.tsx`
Expected: FAIL（target 只有 `instrumentId`）。

- [ ] **Step 3: 改参数类型与两处 open**

页参数只读 `params.venue/ticker/market`；`market/index.tsx` 两处 open 把 `target` 的同名字段展开进 `params` / `detail.open`。

- [ ] **Step 4: 跑测试**

Run: `pnpm --filter dsh-invest-market exec vitest run tests/client/instrument-page.spec.tsx`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest-market/src/client/types.ts packages/dsh-invest-market/src/client/pages/market-instrument-page.tsx packages/dsh-invest-market/src/client/index.tsx packages/dsh-invest-market/tests/client/instrument-page.spec.tsx
git commit -m "fix(market): carry venue/ticker/market through the instrument page"
```

---

### Task 4: `loadDetailBars` 与详情图改吃结构

**Files:**
- Modify: `packages/dsh-invest/src/client/detail-bars.ts:44-75`
- Modify: `packages/dsh-invest/src/client/detail-model.ts:38-45`
- Modify: `packages/dsh-invest/src/client/instrument/market.ts:47-60`
- Modify: `packages/dsh-invest/src/client/components/instrument-detail-chart.tsx:115-127, 240-245, 338, 763, 827`
- Test: `packages/dsh-invest/tests/client/instrument-detail-bars.spec.ts`
- Test: `packages/dsh-invest/tests/client/instrument-detail-chart.spec.tsx`

**Interfaces:**
- `export interface DetailBarsQuery { readonly venue: string; readonly ticker: string; readonly market?: string }`
- `export async function loadDetailBars(query: DetailBarsQuery, timeframe: string, range?: BarRange): Promise<readonly OHLCV[]>`
- `DetailChartOptions` 增加 `venue?/ticker?/market?`；组件从 `target` 传。
- `parseDetailSymbol` 的实现改成 `parseInstrumentRef`，仍只服务旧 `instrumentId` 兜底。

- [ ] **Step 1: 更新 bars 测试**

把 `loadDetailBars('range-test:ABC', ...)` 改成 `loadDetailBars({ venue: 'range-test', ticker: 'ABC' }, ...)`；新增：

```ts
await loadDetailBars({ venue: 'binance', ticker: 'BTC/USDT:USDT', market: 'linear-usdt' }, 'D');
expect(getBars).toHaveBeenLastCalledWith('BTC/USDT:USDT', 'D', expect.anything());
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/instrument-detail-bars.spec.ts`
Expected: FAIL（签名不匹配）。

- [ ] **Step 3: 改实现**

- `loadDetailBars` 不再解析 symbol；provider 调用用 `query.ticker`（需要给 Vela 的市场轴时只在函数内部编码一次）。
- `parseDetailSymbol` body 换成 `parseInstrumentRef(text)`。
- `instrument-detail-chart` 的 mount/effect 用 `options.venue ?? parseDetailSymbol(...)`，删除 `:827` 的重复解析。
- `createDetailMarketApi.bars` 直接传 `{ venue, ticker: scoped.ticker, market }`，不再拼 `${venue}:${ticker}`。

- [ ] **Step 4: 跑两个测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/instrument-detail-bars.spec.ts tests/client/instrument-detail-chart.spec.tsx`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/client/detail-bars.ts packages/dsh-invest/src/client/detail-model.ts packages/dsh-invest/src/client/instrument/market.ts packages/dsh-invest/src/client/components/instrument-detail-chart.tsx packages/dsh-invest/tests/client/instrument-detail-bars.spec.ts packages/dsh-invest/tests/client/instrument-detail-chart.spec.tsx
git commit -m "refactor(detail): pass structured identity into detail bars"
```

---

### Task 5: 模板解析结果回写 `assetClass`；book/内置图/主图去拆串

**Files:**
- Modify: `packages/dsh-invest/src/client/instrument/types.ts:127`（`TemplateResolution`）
- Modify: `packages/dsh-invest/src/client/instrument/resolution.ts:120-230`
- Modify: `packages/dsh-invest/src/client/instrument/controller.ts:377-400`
- Modify: `packages/dsh-invest/src/client/instrument/book-body.tsx:100-135`
- Modify: `packages/dsh-invest/src/client/instrument/builtin/chart.tsx:31-37`
- Modify: `packages/dsh-invest/src/client/components/chart-page.tsx:691`
- Test: `packages/dsh-invest/tests/client/instrument-resolution.spec.ts`
- Test: `packages/dsh-invest/tests/client/instrument-book.spec.tsx`
- Test: `packages/dsh-invest/tests/client/instrument-builtin.spec.tsx`

**Interfaces:**
- `TemplateResolution` 增加 `readonly assetClass?: AssetClass`。
- `controller.applyTemplate` 在 `snapshot.target.assetClass === undefined` 时合并解析结果。
- `bookMarketOf(assetClass: string | undefined)` 只按 `assetClass === 'crypto'` 判，删除 venue 白名单。

- [ ] **Step 1: 写测试**

- `instrument-resolution.spec.ts`：catalog 命中 `assetClass:'crypto'` 时 `resolveTemplate` 返回 `{ id:'crypto-spot', resolvedBy:'assetClass', assetClass:'crypto' }`。
- `instrument-book.spec.tsx`：target `{ assetClass:'crypto' }` 画加密列；`{ assetClass:'equity' }` 画股票列；不再依赖 venue id。
- `instrument-builtin.spec.tsx`：target `{ instrumentId:'binance:spot:BTCUSDT', venue:'binance', ticker:'BTCUSDT', market:'spot' }` 下 `openSymbol('ETHUSDT')` 得到 `binance:spot:ETHUSDT`。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/instrument-resolution.spec.ts tests/client/instrument-book.spec.tsx tests/client/instrument-builtin.spec.tsx`
Expected: FAIL。

- [ ] **Step 3: 实现**

- `resolveTemplate` 每个返回点带 `assetClass: facts.assetClass`。
- controller 合并到 `snapshot.target`。
- `book-body` 用 `ctx.target.assetClass` 判市场；`pairUnitsOf` 用 `parseInstrumentRef(ticker)?.ticker ?? ticker` 取裸 ticker，不再 `indexOf(':')`；`QUOTE_SUFFIXES` 只作为 crypto 展示的末端兜底保留。
- `builtin/chart` 用 `ctx.target.venue/ticker` 拼新 symbol；仅缺字段时 `parseInstrumentRef` 兜底。
- `chart-page:691` 只校验非空，不再 `indexOf(':')`（`controller.setSymbol` 是唯一解析点）。

- [ ] **Step 4: 跑测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/instrument-resolution.spec.ts tests/client/instrument-book.spec.tsx tests/client/instrument-builtin.spec.tsx`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/client/instrument/types.ts packages/dsh-invest/src/client/instrument/resolution.ts packages/dsh-invest/src/client/instrument/controller.ts packages/dsh-invest/src/client/instrument/book-body.tsx packages/dsh-invest/src/client/instrument/builtin/chart.tsx packages/dsh-invest/src/client/components/chart-page.tsx packages/dsh-invest/tests/client/instrument-resolution.spec.ts packages/dsh-invest/tests/client/instrument-book.spec.tsx packages/dsh-invest/tests/client/instrument-builtin.spec.tsx
git commit -m "fix(detail): write resolved assetClass back and stop parsing venue in book/chart"
```

---

### Task 6: 下单迷你图返回结构化标的

**Files:**
- Modify: `packages/dsh-invest/src/client/chart/order-chart-model.ts:88-119`
- Test: `packages/dsh-invest/tests/client/chart/order-chart-model.spec.ts`

**Interfaces:**
- `export interface OrderChartRef { readonly venue: string; readonly ticker: string; readonly market?: string }`
- `export function orderChartRef(subject: Pick<OrderChartSubject, 'instrument' | 'pluginId' | 'venue' | 'marketType'>): OrderChartRef | undefined`
- `orderChartSymbol(subject)` = `symbolOfInstrument(ref)`；`orderChartProviderKey(subject)` = `ref.venue`。

- [ ] **Step 1: 写测试**

```ts
it('结构化 ref 与字符串同源，最后一跳不再拆首段', () => {
  expect(orderChartRef(subject)).toEqual({ venue: 'binance', market: 'spot', ticker: 'BTC/USDT' });
  expect(orderChartProviderKey({ ...subject, instrument: 'BINANCE:spot:BTC/USDT' })).toBe('BINANCE');
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/chart/order-chart-model.spec.ts`
Expected: FAIL（`orderChartRef` 不存在）。

- [ ] **Step 3: 实现**

用 `parseInstrumentRef` 判「instrument 是否已带 venue」；否则 `venue = subject.venue || subject.pluginId`，`market = marketOfKey(subject.marketType)` 命中时才带。`orderChartSymbol` 用 `symbolOfInstrument`。

- [ ] **Step 4: 跑测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/chart/order-chart-model.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/client/chart/order-chart-model.ts packages/dsh-invest/tests/client/chart/order-chart-model.spec.ts
git commit -m "refactor(order-chart): derive symbol from one structured ref"
```

---

### Task 7: prediction 的 venue/ticker 只走规范解析

**Files:**
- Modify: `packages/dsh-invest/src/client/chart/prediction.ts:25-32`
- Modify: `packages/dsh-invest/src/client/chart/prediction-view.ts:38-95`
- Modify: `packages/dsh-invest/src/client/chart/prediction-panel.ts:196-200, 378-384`
- Modify: `packages/dsh-invest/src/client/chart/prediction-overlay.ts:120-130`
- Test: `packages/dsh-invest/tests/client/chart/prediction.spec.ts`
- Test: `packages/dsh-invest/tests/client/chart/prediction-view.spec.ts`

**Interfaces:**
- `venueOfChartSymbol(symbol)` = `parseInstrument(symbol)?.venue ?? ''`（小写）。
- `tickerOfChartSymbol(symbol, declared: readonly string[] = ['prediction'])` = `parseInstrumentRef(symbol, declared)?.ticker ?? symbol`。
- `prediction-panel` 换 outcome 时用 `symbolOfInstrument({ venue, market, ticker: itemTicker })` 重建，不切前缀。

- [ ] **Step 1: 写测试**

```ts
expect(tickerOfChartSymbol('POLYMARKET:prediction:559652')).toBe('559652');
expect(tickerOfChartSymbol('ccxt:binance:BTC/USDT:USDT', ['binance'])).toBe('BTC/USDT:USDT');
expect(tickerOfChartSymbol('ccxt:binance:BTC/USDT:USDT', ['spot', 'linear-usdt'])).toBe('BTC/USDT:USDT');
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/chart/prediction.spec.ts tests/client/chart/prediction-view.spec.ts`
Expected: FAIL（旧实现取最后一个冒号，得到 `USDT`）。

- [ ] **Step 3: 实现并改调用点**

`predictionGroupOf`/面板/overlay 用同一声明表；`prediction-panel` 的 click 重建改用 `symbolOfInstrument`。

- [ ] **Step 4: 跑测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/chart/prediction.spec.ts tests/client/chart/prediction-view.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/client/chart/prediction.ts packages/dsh-invest/src/client/chart/prediction-view.ts packages/dsh-invest/src/client/chart/prediction-panel.ts packages/dsh-invest/src/client/chart/prediction-overlay.ts packages/dsh-invest/tests/client/chart/prediction.spec.ts packages/dsh-invest/tests/client/chart/prediction-view.spec.ts
git commit -m "fix(prediction): read venue/ticker through identity parsers"
```

---

### Task 8: K 线叠加面板的键与展示走规范解析

**Files:**
- Modify: `packages/dsh-invest/src/client/chart/candle-overlay.ts:119-146, 545-560, 668-676`
- Test: `packages/dsh-invest/tests/client/chart/candle-overlay.spec.ts`

**Interfaces:**
- `overlayInstrumentKey(symbol)` 用 `parseInstrumentRef(symbol)`；ticker 仍走 `tickerWithoutMarket`。
- `venueOf(symbol)` 用 `parseInstrument(symbol)?.venue ?? ''`。

- [ ] **Step 1: 写测试**

```ts
expect(overlayInstrumentKey('BINANCE:linear-usdt:BTC/USDT:USDT')).toBe('binance:BTC/USDT:USDT');
expect(overlayInstrumentKey('tencent:stock:600519')).toBe('tencent:600519');
expect(overlayInstrumentKey('ccxt.bybit:BTC/USDT:USDT')).toBe('ccxt.bybit:BTC/USDT:USDT');
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/chart/candle-overlay.spec.ts`
Expected: FAIL（`overlayInstrumentKey` 未导出或结果不同）。

- [ ] **Step 3: 实现**

三处手拆全部换成 canonical parser；行显示 venue 用 `parseInstrument(row.symbol)?.venue`。

- [ ] **Step 4: 跑测试**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/chart/candle-overlay.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/client/chart/candle-overlay.ts packages/dsh-invest/tests/client/chart/candle-overlay.spec.ts
git commit -m "refactor(candle-overlay): use identity parsers for overlay keys"
```

---

### Task 9: 行情插件 helper + 搜索资产的类别判定改吃结构

**Files:**
- Modify: `packages/dsh-invest-market/src/client/instrument-link.ts:88-144, 231-254, 296-310`
- Modify: `packages/dsh-invest/src/client/components/symbol-search-panel.tsx:445-474`
- Modify: `packages/dsh-invest-market/src/client/detail-tabs/registry.ts:39, 47, 55, 63, 71, 79, 140-141`
- Modify: `packages/dsh-invest-market/src/client/detail-tabs/{fundamentals,options,global-quote,index-facts,index-valuation,related-etfs,index-constituents}.tsx`
- Modify: `packages/dsh-invest-market/src/client/index.tsx:273`
- Test: `packages/dsh-invest-market/tests/client/instrument-link.spec.ts`
- Test: `packages/dsh-invest/tests/client/symbol-search-panel.spec.tsx`

**Interfaces:**
- `export interface InstrumentTargetLike { readonly instrumentId: string; readonly venue?: string; readonly ticker?: string; readonly market?: string }`
- `indexCodeOfInstrument(target: InstrumentTargetLike)`、`boardCodeOfInstrument(target)`、`lixingerCompanyOf(target)`、`globalIdOf(target)`、`worldIndexIdOf(target)`、`optionUnderlyingOf(target)` 全部改签名；只有 `venue/ticker` 缺省时才用 `instrumentId` 的规范解析兜底。
- `categoryMarkOf(entry)` 只读 `sourceAssetClass` 与 `market`；资产类别映射用 `ASSET_CLASSES`，市场徽标用 `market`（`cn/hk/us/...`），删除 ticker 后缀（`.HK/.SS`）、6 位码与 venue 白名单。

- [ ] **Step 1: 写测试**

```ts
expect(indexCodeOfInstrument({ instrumentId: 'eastmoney.index:000001', venue: 'eastmoney.index', ticker: '000001' })).toBe('000001');
expect(lixingerCompanyOf({ instrumentId: 'fmp:stock:AAPL', venue: 'fmp', ticker: 'AAPL', market: 'stock' }))
  .toEqual({ market: 'us', ticker: 'AAPL' });
expect(categoryMarkOf({ instrumentId: 'x:1', venue: 'x', ticker: 'AAPL', sourceAssetClass: 'equity', market: 'us' })).toEqual({ key: 'equity-US', label: 'US' });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-market exec vitest run tests/client/instrument-link.spec.ts`
Expected: FAIL（函数只收 string）。

- [ ] **Step 3: 实现并更新所有调用点**

先加一个本地 `venueTickerOf(target)`（结构化优先，缺省一次 `parseInstrumentRef`），再把 6 个 helper 与 registry/tab body 全部改成传 `ctx.target`。

- [ ] **Step 4: 跑测试**

Run: `pnpm --filter dsh-invest-market exec vitest run tests/client/instrument-link.spec.ts`
Run: `pnpm --filter dsh-invest exec vitest run tests/client/symbol-search-panel.spec.tsx`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/client/components/symbol-search-panel.tsx packages/dsh-invest/tests/client/symbol-search-panel.spec.tsx packages/dsh-invest-market/src/client/instrument-link.ts packages/dsh-invest-market/src/client/detail-tabs packages/dsh-invest-market/src/client/index.tsx packages/dsh-invest-market/tests/client/instrument-link.spec.ts
git commit -m "refactor(market): resolve instrument tabs from structured target"
```

---

### Task 10: 首页与行情 tab 不再用字符串造身份

**Files:**
- Modify: `packages/dsh-invest-home/src/client/discover/search.ts:216-235`
- Modify: `packages/dsh-invest-home/src/client/instrument-link.ts:20-25`
- Modify: `packages/dsh-invest-home/src/client/discover/cards/hot-rank.tsx:76`
- Modify: `packages/dsh-invest-home/src/client/rankings/builtin.ts:53-58`
- Modify: `packages/dsh-invest-market/src/client/tabs/crypto-tab.tsx:70`
- Modify: `packages/dsh-invest/src/client/chart/extensions.ts:388-396, 1340`
- Test: `packages/dsh-invest-home/tests/client/instrument-link.spec.ts`
- Test: `packages/dsh-invest/tests/client/chart/extensions.spec.ts`（新建）
- Test: `packages/dsh-invest-home/tests/client/discover/search.spec.tsx`
- Test: `packages/dsh-invest-market/tests/client/tabs/crypto-tab.spec.tsx`

**Interfaces:**
- `aShareInstrumentOf(code, market?)` 返回 `{ instrumentId: string; venue?: string; ticker?: string } | undefined`（`venue:'tencent'`、`ticker:\`${exchange}${code}\``）。
- `watchlistTargetsOf(instrumentIds: readonly string[]): readonly { instrumentId: string; provider: string; ticker: string; market?: string }[]`：从 `extensions.ts` 导出，内部只调一次 `parseInstrumentRef`。
- `search.ts` 的 `open()` 传 `{ instrumentId, venue, ticker, market, name }`。
- `crypto-tab` 传裸 `symbol` 作为 `instrumentId`，由核心目录解析（与 `cryptoInstrumentOf` 的裁定一致）。

- [ ] **Step 1: 写/改测试**

```ts
expect(aShareInstrumentOf('600519', 'sh')).toEqual({ instrumentId: 'tencent:sh600519', venue: 'tencent', ticker: 'sh600519' });
expect(aShareInstrumentOf('600519')).toEqual({ instrumentId: '600519' });
expect(watchlistTargetsOf(['BINANCE:linear-usdt:BTC/USDT:USDT'])).toEqual([
  { instrumentId: 'BINANCE:linear-usdt:BTC/USDT:USDT', provider: 'binance', ticker: 'BTC/USDT:USDT', market: 'linear-usdt' },
]);
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-home exec vitest run tests/client/instrument-link.spec.ts`
Expected: FAIL（返回 string）。

- [ ] **Step 3: 实现并更新调用点**

`hot-rank`/`rankings` 用 `ref.instrumentId` 当 key、`ref` 当 open 参数；`crypto-tab` 改裸符号；`extensions.addWatchlistSymbols` 用 `parseInstrumentRef` 拆一次（不再 `indexOf`），`:1340` 的搜索作用域同样用 `parseInstrumentRef(api.symbol)?.venue`。

- [ ] **Step 4: 跑测试**

Run: `pnpm --filter dsh-invest-home exec vitest run tests/client/instrument-link.spec.ts tests/client/discover/search.spec.tsx`
Run: `pnpm --filter dsh-invest exec vitest run tests/client/chart/extensions.spec.ts`
Run: `pnpm --filter dsh-invest-market exec vitest run tests/client/tabs/crypto-tab.spec.tsx`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/client/chart/extensions.ts packages/dsh-invest/tests/client/chart/extensions.spec.ts packages/dsh-invest-home/src/client/discover/search.ts packages/dsh-invest-home/src/client/instrument-link.ts packages/dsh-invest-home/src/client/discover/cards/hot-rank.tsx packages/dsh-invest-home/src/client/rankings/builtin.ts packages/dsh-invest-market/src/client/tabs/crypto-tab.tsx packages/dsh-invest-home/tests/client/instrument-link.spec.ts packages/dsh-invest-home/tests/client/discover/search.spec.tsx packages/dsh-invest-market/tests/client/tabs/crypto-tab.spec.tsx
git commit -m "fix(home): open instruments with structured targets"
```

---

### Task 11: 自选视图消费 `provider/ticker/market/family`

**Files:**
- Modify: `packages/dsh-invest/src/shared/watchlist.ts:153-179`
- Modify: `packages/dsh-invest/src/host/watchlist/shape.ts:355-380`
- Modify: `packages/dsh-invest-watchlist/src/client/grouping.ts:47-97`
- Modify: `packages/dsh-invest-watchlist/src/client/symbol.ts:15-19`
- Modify: `packages/dsh-invest-watchlist/src/client/actions.ts:88-92`
- Modify: `packages/dsh-invest-watchlist/src/client/query.ts:127-134`
- Modify: `packages/dsh-invest-watchlist/src/client/tradingview.ts:60-205`
- Modify: `packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx:1526-1530`
- Test: `packages/dsh-invest-watchlist/tests/client/grouping.spec.ts`
- Test: `packages/dsh-invest-watchlist/tests/client/symbol.spec.ts`
- Test: `packages/dsh-invest-watchlist/tests/client/actions.spec.ts`
- Test: `packages/dsh-invest-watchlist/tests/client/query.spec.ts`
- Test: `packages/dsh-invest-watchlist/tests/client/tradingview.spec.ts`

**Interfaces:**
- `WatchlistItem` 增加 `readonly family?: MarketFamily`；`shape.ts` 用 `marketOfKey(market)?.family` 补齐（只在缺失时）。
- `grouping.marketOf` 读 `item.family`：`perp/future/option` → `'perp'`，其余 → `'spot'`；删除 `/^(linear|inverse|...)-/`。
- `chartSymbolOf(item: Pick<WatchlistItem, 'instrumentId' | 'provider' | 'ticker' | 'market'>)` 用 `provider/ticker/market` 格式化；字段缺失时原样返回 `instrumentId`（它本来就是合法 Vela 串），不再解析。
- `actions` 复制代码用 `item.ticker ?? item.instrumentId`；`query.fallbackIdentity(item)` 用 `item.provider/ticker`，缺失时用 `instrumentId` 原文。
- `parseTradingView` 返回 `items: readonly { instrumentId: string; provider: string; ticker: string }[]`，`watchlist-surface` 直接写 `store.add(parsed.items)`，不再导入后重拆；`instrumentIds` 去掉，调用点与测试一起改。

- [ ] **Step 1: 写/改测试**

```ts
expect(marketOf(item('binance:BTCUSDT', { market: 'linear-usdt', family: 'perp' }))).toBe('perp');
expect(marketOf(item('binance:BTCUSDT', { market: 'spot', family: 'spot' }))).toBe('spot');
expect(chartSymbolOf({ instrumentId: 'BINANCE:linear-usdt:BTC/USDT:USDT', provider: 'BINANCE', ticker: 'BTC/USDT:USDT', market: 'linear-usdt' }))
  .toBe('BINANCE:linear-usdt:BTC/USDT:USDT');
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/grouping.spec.ts tests/client/symbol.spec.ts`
Expected: FAIL（签名/字段不存在）。

- [ ] **Step 3: 实现**

保留旧文档读时迁移：`shape.ts` 只在这一处解析；其余消费方字段缺失才 fallback，并在注释标明是旧文档路径。

- [ ] **Step 4: 跑四个测试**

Run: `pnpm --filter dsh-invest-watchlist exec vitest run tests/client/grouping.spec.ts tests/client/symbol.spec.ts tests/client/actions.spec.ts tests/client/query.spec.ts tests/client/tradingview.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/shared/watchlist.ts packages/dsh-invest/src/host/watchlist/shape.ts packages/dsh-invest-watchlist/src/client/tradingview.ts packages/dsh-invest-watchlist/src/client/grouping.ts packages/dsh-invest-watchlist/src/client/symbol.ts packages/dsh-invest-watchlist/src/client/actions.ts packages/dsh-invest-watchlist/src/client/query.ts packages/dsh-invest-watchlist/src/client/components/watchlist-surface.tsx packages/dsh-invest-watchlist/tests/client/grouping.spec.ts packages/dsh-invest-watchlist/tests/client/symbol.spec.ts packages/dsh-invest-watchlist/tests/client/actions.spec.ts packages/dsh-invest-watchlist/tests/client/query.spec.ts packages/dsh-invest-watchlist/tests/client/tradingview.spec.ts
git commit -m "refactor(watchlist): consume projected identity fields"
```

---

### Task 12: 资产页报价行发送 `ticker`

**Files:**
- Modify: `packages/dsh-invest-asset/src/client/model.ts:327-340`
- Test: `packages/dsh-invest-asset/tests/client/model.spec.ts`

**Interfaces:**
- `QuoteRowInput` 已支持 `ticker?`；`quoteRowsOf` 在 `position.ticker` 存在时一并发。

- [ ] **Step 1: 写测试**

```ts
const rows = quoteRowsOf([portfolioWith({ instrumentId: 'BTC/USDT:USDT', venue: 'binance', ticker: 'BTC/USDT:USDT' })]);
expect(rows[0]).toMatchObject({ id: 'binance:BTC/USDT:USDT', venue: 'binance', ticker: 'BTC/USDT:USDT' });
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-asset exec vitest run tests/client/model.spec.ts`
Expected: FAIL（没有 `ticker`）。

- [ ] **Step 3: 实现**

在 `rows.set` 的对象里加 `...(position.ticker === undefined ? {} : { ticker: position.ticker })`，注释改成「结构化字段一起带过去」。

- [ ] **Step 4: 跑测试**

Run: `pnpm --filter dsh-invest-asset exec vitest run tests/client/model.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest-asset/src/client/model.ts packages/dsh-invest-asset/tests/client/model.spec.ts
git commit -m "fix(asset): send the source ticker with quote rows"
```

---

### Task 13: provider 侧收口（binance / ccxt / eastmoney / futu / 前缀剥离）

**Files:**
- Modify: `integrations/dsh-invest-provider-binance/src/shared/market.ts:82-115, 199-237`
- Modify: `integrations/dsh-invest-provider-binance/src/host/intent-instrument.ts:47-51`
- Modify: `integrations/dsh-invest-provider-ccxt/src/shared/manifest.ts:106-112`
- Modify: `integrations/dsh-invest-provider-ccxt/src/host/lake.ts:87-99, 243`
- Modify: `integrations/dsh-invest-provider-eastmoney/src/host/datasets.ts:4592-4604, 583-596`
- Modify: `integrations/dsh-invest-provider-futu/src/host/venue.ts:17-20, 43`
- Modify: 八个 `*SymbolOf` 包：`tiingo`、`polygon`、`alpaca`、`twelvedata`、`finnhub`、`yahoo`、`longbridge`、`futu`（`symbol.ts` 的前缀剥离）
- Test: `integrations/dsh-invest-provider-binance/tests/market.spec.ts`
- Test: `integrations/dsh-invest-provider-binance/tests/intent-instrument.spec.ts`
- Test: `integrations/dsh-invest-provider-ccxt/tests/manifest.spec.ts`
- Test: `integrations/dsh-invest-provider-eastmoney/tests/datasets.spec.ts`
- Test: `integrations/dsh-invest-provider-futu/tests/venue.spec.ts`（不存在则新建）

**Interfaces:**
- `binance.splitTicker(ticker)` 委托 `splitTickerMarket(ticker, [SPOT_MARKET, LINEAR_MARKET, INVERSE_MARKET])`；`withoutVenue` 委托 `parseInstrument(ticker)?.symbol ?? ticker`；`marketOfTicker`/`marketOfSeries` 行为不变。
- `binance.intentTickerOf(intent)` 用 `intent.instrument` 的 `market+ticker` 直接格式化，不先拼 `instrumentId`。
- `ccxt.displayOf(market)` 用 `marketOfKey(market)?.contract` 取 margin/settle。
- `eastmoney` 有 `venueDeclOf(venue)?.market` 时不再用代码段兜底；只在 venue 未声明时保留协议兜底并注释。
- `futu.timeZoneOf(venue, ticker)` 先按 venue 映射（`futu.hk`/`futu.us`/`futu.sh`/`futu.sz`），不再从 `.HK` 后缀推。
- 八个 `*SymbolOf` 的 `indexOf(':')` 改成 `parseInstrument(raw)?.symbol ?? raw`。

- [ ] **Step 1: 写测试**

binance：

```ts
expect(splitTicker('linear-usdt:BTCUSDT')).toEqual({ market: 'linear-usdt', symbol: 'BTCUSDT' });
expect(splitTicker('BTC/USDT:USDT')).toEqual({ symbol: 'BTC/USDT:USDT' });
expect(upstreamSymbolOf('BINANCE:linear-usdt:BTC/USDT:USDT')).toBe('BTCUSDT');
```

ccxt：`displayOf('linear-usdt')` 仍给 `USDT 永续`；`displayOf('inverse-btc')` 给 `BTC 永续`。
eastmoney：venue 声明 `.sh` 时，即使 ticker 以 `sz` 开头也按声明走 `1.code`。
futu：`futu.hk` + `700.HK` 与 `futu.us` + `AAPL.US` 的时区来自 venue。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest-provider-binance exec vitest run tests/market.spec.ts tests/intent-instrument.spec.ts`
Run: `pnpm --filter dsh-invest-provider-ccxt exec vitest run tests/manifest.spec.ts`
Run: `pnpm --filter dsh-invest-provider-eastmoney exec vitest run tests/datasets.spec.ts`
Expected: 逐包跑，先红后绿。

- [ ] **Step 3: 实现**

按 Interfaces 改；provider 可以 value-import `dsh-invest/identity`，这是允许的边界。

- [ ] **Step 4: 跑各包测试**

逐包：
`pnpm --filter dsh-invest-provider-binance exec vitest run tests/market.spec.ts tests/intent-instrument.spec.ts`
`pnpm --filter dsh-invest-provider-ccxt exec vitest run tests/manifest.spec.ts`
`pnpm --filter dsh-invest-provider-eastmoney exec vitest run tests/datasets.spec.ts`
`pnpm --filter dsh-invest-provider-futu exec vitest run tests/venue.spec.ts`
`pnpm --filter dsh-invest-provider-tiingo exec vitest run tests/symbol.spec.ts`（各包按实际文件名）

- [ ] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-binance integrations/dsh-invest-provider-ccxt integrations/dsh-invest-provider-eastmoney integrations/dsh-invest-provider-futu integrations/dsh-invest-provider-tiingo integrations/dsh-invest-provider-polygon integrations/dsh-invest-provider-alpaca integrations/dsh-invest-provider-twelvedata integrations/dsh-invest-provider-finnhub integrations/dsh-invest-provider-yahoo integrations/dsh-invest-provider-longbridge
git commit -m "refactor(providers): use the shared identity parser for core symbol syntax"
```

---

### Task 14: 清空门禁基线；补文档

**Files:**
- Modify: `scripts/identity-parsing-baseline.json`（每条只保留带 `reason` 的边界；没有 reason 的一律删）
- Modify: `docs/superpowers/specs/2026-12-05-instrument-identity-parsing-survey.md`（第七轮状态改成「已落地」，列出保留边界）
- Modify: `packages/dsh-invest/CHANGELOG.md`

**基线收敛判据：**
- 必须为空：`client/instrument/**`、`client/chart/{order-chart-model,prediction,prediction-view,candle-overlay}.ts`、`client/components/{chart-page,instrument-detail-chart}.tsx`、`market/src/client/**`、`watchlist/src/client/{grouping,symbol,actions,query}.ts`、`home/src/client/**`。
- 允许保留（必须带 reason）：`shared/invest/identity.ts`（唯一语法）、`host/lake/paths.ts`（磁盘编码）、`shared/mux/wire.ts` 与 `shared/chart-contributions/ids.ts`（非标的 id）、`client/chart/venue-market.ts`（市场前缀的唯一收口）、`client/detail-model.ts` 与 `client/instrument/market.ts`（旧 `instrumentId` 读时兜底）、`client/chart/vela-controller.ts` 的缓存候选键（Vela 只给字符串）、`client/chart/symbol-search/panel.ts` 的旧调用兜底、`shared/invest/catalog.ts` 的 `splitCatalogSymbol`（provider 不给 base/quote 时的归一化）、`packages/client/dsh-invest-executor-ticket/**` 的展示格式化（Vela 票据只拿字符串）。

- [ ] **Step 1: 重新生成/手删基线**

Run: `node scripts/identity-parsing.mjs`
Expected: 只剩上面列出的边界文件。

- [ ] **Step 2: 跑门禁**

Run: `pnpm --filter dsh-invest exec vitest run tests/build/instrument-identity.spec.ts`
Expected: PASS，且 baseline 条目数与 Step 1 一致。

- [ ] **Step 3: 跑受影响包的构建/类型**

逐包（不跑根 `check:all`）：
`pnpm --filter dsh-invest exec tsc -p tsconfig.client.json --noEmit`（按实际 tsconfig）
`pnpm --filter dsh-invest-market run build`
`pnpm --filter dsh-invest-watchlist run build`
`pnpm --filter dsh-invest-asset run build`
`pnpm --filter dsh-invest-home run build`
Expected: 各包 build 自检通过。

- [ ] **Step 4: 更新文档并提交**

```bash
git add scripts/identity-parsing-baseline.json docs/superpowers/specs/2026-12-05-instrument-identity-parsing-survey.md packages/dsh-invest/CHANGELOG.md
git commit -m "docs(identity): record the structured-flow migration and remaining boundaries"
```

---

## 保留的边界（不在本计划里改）

| 位置 | 为什么保留 |
|---|---|
| `shared/invest/identity.ts` | 唯一语法实现，必须有 `indexOf/split` |
| `host/lake/paths.ts` | 磁盘上的 `seriesId` 是编码，`parseSeriesId` 是读回；旧库回填后自然失效 |
| `shared/mux/wire.ts`、`shared/chart-contributions/ids.ts` | 订阅 id / 贡献 id，不是标的身份 |
| `client/detail-model.ts`、`client/instrument/market.ts` | 只服务旧 `instrumentId` 的读时兜底；新调用点不再走 |
| `client/chart/vela-controller.ts:337-363`、`client/chart/symbol-search/panel.ts:85`、`client/components/chart-avatar.ts:14` | Vela 只回传字符串，这几处是显示/缓存键；任务 6/8 已把同文件的其它拆法收口 |
| provider 的 `*SymbolOf`（任务 13 之外的私有语法） | 交易所自己的上游符号语法（ccxt `BTC/USDT:USDT`、腾讯 `sh600519`、长桥 `700.HK`） |
| `coindesk/theblock` 的 `isCryptoVenue` / `cryptoPlaneOf` | 根因是 `DetailTarget` 只有 `venue+symbol`，没有 `assetClass/family`；扩 host detail 契约是另一项改动，本计划不碰 |
| `ticket`/`OrderBook` 的展示格式化 | Vela/票据只拿字符串；本计划不扩 `TicketModel`，只保证它不再被当成身份真源 |
| `watchlist-surface.tsx:2007` 的 `providerId` 本地段 | `<plugin>:<local>` 是插件 id，不是标的身份；与 `venue` 无关 |
| `market/src/client/tabs/quote-tab.tsx` 的 `sina:hk:<id>` / `sina:us:<id>` | `sina` 的 dataset 行目前只给 dataset id，没给 `instrumentId/venue`；等 dataset 行补 `venue/ticker` 后再删，不能在客户端硬猜 |

## 自检

- **Spec coverage:** 第七轮 A #1–#7 → 任务 2–5；B #8–#22 → 任务 4–11；C #23–#30 → 任务 13；门禁 → 任务 1/14；契约缺口 → 任务 2/3/11。
- **Step scan:** 每步都有可执行命令或明确签名；没有「TBD / 适当处理」。
- **Type consistency:** `DetailBarsQuery`、`OrderChartRef`、`InstrumentTargetLike`、`WatchlistItem.family` 在首次定义的任务里给出，后续任务只引用。
- **Review Focus:** 四段 id、ccxt 结算段、旧文档、`open({venue,ticker})`、Vela 大小写都有对应测试。
