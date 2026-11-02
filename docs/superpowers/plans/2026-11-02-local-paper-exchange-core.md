# 本地回放市场 · Plan A：core 接缝（investLake / investActions / fundingRate）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 core 里提供三个可独立验收的接缝：唯一的 `investLake` 服务（驱动注册 + bar/funding 读取）、插件可注册的 `investActions`、以及湖自己的 `fundingRate` 序列；三个 provider 通过 `investLake` 注册 `VenueDriver`。

**Architecture:** 现有的 `investLakeVenues` 被 `investLake` 取代：`VenueDriver = { id, marketTypes, kinds, bars, funding? }` 同时表达 bar 与 funding 驱动；`investLake` 还暴露 `readSeries/readFunding/coverage/fundingCoverage/ensure/ensureFunding`。funding 是湖的一种非 OHLCV 序列，写 `<venue>/<marketType>/<symbol>/funding/tail.jsonl` + `coverage.json`，由湖的写锁串行化；不引入 provider sidecar。

**Tech Stack:** TypeScript（ESM、strict、`noUncheckedIndexedAccess`）、vitest、Node `fs/promises`、现有 `withSeriesLock`/原子写模式；无新依赖。

**Spec:** `docs/superpowers/specs/2026-11-02-local-paper-exchange-design.md`（v3，§5.6 funding、§8 core 接缝）

## Global Constraints

- provider 对 `dsh-invest` 只能 `import type`；产物里不得出现运行期核心 import。
- 湖是单写者；funding 写入必须和 bar 一样走串行锁；**不得**在 provider 里另建 funding 文件。
- funding 记录时间字段是 `eventTime`（Binance `fundingTime` 映射过来）；排序/去重键是 `eventTime`。
- 缺资金费默认报错：`funding-data-incomplete`；`backfill` 只在显式传 `backfill: true` 时执行。
- 现有 bar 路径（`readSeries`/`recordBars`/`syncer`/`/lake/*` 路由）的行为必须保持不变；`VenueDriver` 重构只换取 `.bars` 的位置。
- funding 文件损坏/半行：坏行丢弃，不抛整条序列；`coverage.json` 缺失时从 tail 重算。
- 每一步只跑本包/本层测试，不跑全量（AGENTS.md）。
- `docs/` 被 gitignore；提交计划/规格时用 `git add -f`。

## Shared Test Helpers

在 `packages/dsh-invest/tests/host/lake/helpers.ts` 加这些 **exact** 辅助（实现体由实施者写；签名/返回值固定）：

```ts
export function fakeBars(id: string, marketTypes: readonly string[]): BarSource;
export function fakeFunding(id: string, marketTypes: readonly string[]): FundingSource;
export function fakeFundingSource(rates: Readonly<Record<string, number>>, options?: { fail?: number }): FundingSource; // key 是 eventTime 字符串；fail=429 时 fetchFunding 抛带 status 的错误
export function fakeReader(): LakeReader;      // 每个方法都是 vi.fn()，返回空/undefined
export function makeService(root: string, funding?: FundingSource): InvestLake; // 内部建 registry + createLakeService
export async function tempLake(): Promise<string>; // mkdtemp，测试后 rm
export const key: SeriesKey;                   // { venue:'binance', marketType:'usdm', symbol:'BTCUSDT', kind:'trade', tf:'5m' }
export const fundingKey: FundingSeriesKey;     // { venue:'binance', marketType:'usdm', symbol:'BTCUSDT' }
```

provider 侧的 `fakeHttp(routes: Record<string, unknown>)` 放在各自的 `tests/helpers.ts`（已有同名 helper 就复用）；provider 注册测试的 `fakeCtx(services: Record<string, unknown>)` 也放各自的 `tests/helpers.ts`。

## Review Focus

1. **funding tail 有半行/重复 `eventTime`/非有限 `fundingRate`**：读取必须丢坏行、按 `eventTime` 去重排序，不把整条 funding 序列读崩。
2. **funding 驱动 429/网络失败**：`ensureFunding` 必须把错误分类成 `funding-data-unavailable`/`rate-limit`，不写半份 tail，coverage 不前进。
3. **`investLake` 在 webServer/湖运行时之前被调用**：必须抛 `lake-unavailable`，不能返回空数组冒充“没有数据”。
4. **`VenueDriver` 没有 `funding`（spot/ccxt/tencent）**：`ensureFunding` 必须报 `funding-data-unavailable`，不能崩在 `undefined.fetchFunding`。
5. **现有三个 provider 的 bar-only 驱动**：迁移到 `investLake`/`lakeVenues` 后，旧 `/lake/*` 路由、`sync.spec`、`register.spec` 必须仍绿。

---

### Task 1: `VenueDriver` 与 `VenueRegistry`（bars + funding）

**Files:**
- Modify: `packages/dsh-invest/src/host/lake/venues/types.ts`
- Modify: `packages/dsh-invest/src/host/lake/venues/registry.ts`
- Modify: `packages/dsh-invest/src/host/lake/sync.ts:137-283`
- Modify: `packages/dsh-invest/src/host/lake/routes.ts:65-95`
- Modify: `packages/dsh-invest/src/host/lake/venues/service.ts`（临时把旧 `InvestLakeVenues` 的 `BarSource` 工厂包成 `VenueDriver`，保持 provider 未迁移前可编译）
- Test: `packages/dsh-invest/tests/host/lake/venues.spec.ts`

**Interfaces:**
- Produces:
  - `FundingRecord { eventTime: number; fundingRate: number; markPrice?: number }`
  - `FundingSeriesKey { venue: string; marketType: string; symbol: string }`
  - `FundingPage { records: readonly FundingRecord[]; nextFrom?: number }`
  - `FundingSource { id; marketTypes; fetchFunding(request: { key: FundingSeriesKey; from; to; limit }): Promise<FundingPage>; classifyError(error): VenueErrorKind }`
  - `VenueDriver { id; marketTypes; kinds; bars: BarSource; funding?: FundingSource }`
  - `VenueRegistry.register(driver: VenueDriver): () => void; get(venue, marketType): VenueDriver | undefined; list(): readonly VenueDriver[]`

- [ ] **Step 1: Write the failing tests**

在 `venues.spec.ts` 加：

```ts
it('registers a VenueDriver and reads it back by (venue, marketType)', () => {
  const registry = createVenueRegistry();
  const bars = fakeBars('binance', ['usdm']);
  const funding = fakeFunding('binance', ['usdm']);
  const dispose = registry.register({ id: 'binance', marketTypes: ['usdm'], kinds: ['trade'], bars, funding });
  expect(registry.get('binance', 'usdm')?.bars).toBe(bars);
  expect(registry.get('binance', 'usdm')?.funding).toBe(funding);
  dispose();
  expect(registry.get('binance', 'usdm')).toBeUndefined();
});

it('rejects a duplicate (venue, marketType) but allows a spot driver with no funding', () => {
  const registry = createVenueRegistry();
  registry.register({ id: 'binance', marketTypes: ['usdm'], kinds: ['trade'], bars: fakeBars('binance', ['usdm']) });
  expect(() => registry.register({ id: 'binance', marketTypes: ['usdm'], kinds: ['trade'], bars: fakeBars('binance', ['usdm']) }))
    .toThrow(/重复注册/);
  expect(() => registry.register({ id: 'binance', marketTypes: ['spot'], kinds: ['trade'], bars: fakeBars('binance', ['spot']) }))
    .not.toThrow();
});

it('requires bars and at least one kind', () => {
  const registry = createVenueRegistry();
  expect(() => registry.register({ id: 'x', marketTypes: ['spot'], kinds: [], bars: fakeBars('x', ['spot']) }))
    .toThrow(/没有 kinds/);
  expect(() => registry.register({ id: 'x', marketTypes: [], kinds: ['trade'], bars: fakeBars('x', ['spot']) }))
    .toThrow(/没有 marketTypes/);
  expect(() => registry.register({ id: 'x', marketTypes: ['spot'], kinds: ['trade'] } as unknown as VenueDriver))
    .toThrow(/没有 bars/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/venues.spec.ts`
Expected: FAIL — `VenueDriver`/`funding` 类型或注册参数不匹配。

- [ ] **Step 3: Implement the types and registry**

在 `venues/types.ts` 增加 `FundingRecord`/`FundingSeriesKey`/`FundingPage`/`FundingSource`/`VenueDriver`；`VenueRegistry` 的 `register/get/list` 改为 `VenueDriver`，键仍是 `${id}:${marketType}`；`register` 校验 `driver.bars`（缺了抛 `lake: driver 没有 bars`）、`marketTypes`、`kinds`，重复键抛 `lake: driver 重复注册`，disposer 身份检查不变。`sync.ts`/`routes.ts` 里所有 `driver.fetchBars`/`driver.listInstruments`/`driver.classifyError`/`driver.limits` 改成 `driver.bars.*`；`driver.kinds` 保留在 `VenueDriver` 上。`venues/service.ts` 的旧 `register(factory)` 暂时把 `factory(http)` 包成 `{ id, marketTypes, kinds, bars: factory(http) }` 再交给 registry，`list` 映射回 `BarSource[]`；Task 3 再把服务换成 `investLake`，Task 4 迁移 provider。

- [ ] **Step 4: Run tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/venues.spec.ts tests/host/lake/sync.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/lake/venues packages/dsh-invest/src/host/lake/sync.ts packages/dsh-invest/src/host/lake/routes.ts packages/dsh-invest/tests/host/lake/venues.spec.ts packages/dsh-invest/tests/host/lake/sync.spec.ts
git commit -m "feat(lake): VenueDriver 同时承载 bars 与 funding"
```

---

### Task 2: 湖的 `fundingRate` 序列（record / read / coverage）

**Files:**
- Create: `packages/dsh-invest/src/host/lake/funding.ts`
- Test: `packages/dsh-invest/tests/host/lake/funding.spec.ts`

**Interfaces:**
- Consumes: `FundingRecord`/`FundingSeriesKey` (Task 1), `withSeriesLock` (`host/lake/serial.ts`).
- Produces:
  - `fundingDir(root, key): string` → `<root>/<venue>/<marketType>/<symbol>/funding`
  - `readFunding(deps: { root: string }, key, range: { from; to }): Promise<readonly FundingRecord[]>`
  - `recordFunding(deps: { root: string; now: () => number; warn?: (m: string) => void }, key, records): Promise<{ accepted: number }>`
  - `fundingCoverage(root, key): Promise<{ firstTime; lastTime; records } | undefined>`
- Storage: `funding/tail.jsonl`、`funding/coverage.json`（`{schemaVersion:1, firstTime, lastTime, records}`）；去重键 `eventTime`。

- [ ] **Step 1: Write the failing tests**

```ts
it('appends funding records sorted by eventTime and drops duplicates', async () => {
  const root = await tempLake();
  await recordFunding({ root, now: () => 1 }, fundingKey, [
    { eventTime: 2000, fundingRate: 0.0001 },
    { eventTime: 1000, fundingRate: -0.0002, markPrice: 100 },
    { eventTime: 2000, fundingRate: 0.0003 },
  ]);
  expect(await readFunding({ root }, fundingKey, { from: 0, to: 3000 })).toEqual([
    { eventTime: 1000, fundingRate: -0.0002, markPrice: 100 },
    { eventTime: 2000, fundingRate: 0.0003 },
  ]);
  expect(await fundingCoverage(root, fundingKey)).toEqual({ firstTime: 1000, lastTime: 2000, records: 2 });
});

it('drops malformed/half lines instead of failing the whole series', async () => {
  const root = await tempLake();
  await appendFile(join(fundingDir(root, fundingKey), 'tail.jsonl'), '{"eventTime":1000,"fundingRate":0.1}\n{"eventTime":\n');
  expect(await readFunding({ root }, fundingKey, { from: 0, to: 2000 })).toHaveLength(1);
});

it('recomputes coverage when coverage.json is missing', async () => {
  const root = await tempLake();
  await appendFile(join(fundingDir(root, fundingKey), 'tail.jsonl'), '{"eventTime":1000,"fundingRate":0.1}\n{"eventTime":2000,"fundingRate":0.2}\n');
  expect(await fundingCoverage(root, fundingKey)).toEqual({ firstTime: 1000, lastTime: 2000, records: 2 });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/funding.spec.ts`
Expected: FAIL — module not found。

- [ ] **Step 3: Implement `funding.ts`**

用 `withSeriesLock('funding:'+seriesId)` 串行化；`appendFile` 后 `open` + `sync`；`coverage.json` 用 `.tmp` + `rename`。`recordFunding` 丢弃非有限 `fundingRate`/非正 `eventTime`，返回 `{accepted}`；`readFunding` 过滤 `from <= eventTime <= to`，按 `eventTime` 去重排序；`fundingCoverage` 读 coverage，缺失/损坏时扫 tail 重算。

- [ ] **Step 4: Run tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/funding.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/lake/funding.ts packages/dsh-invest/tests/host/lake/funding.spec.ts
git commit -m "feat(lake): fundingRate 序列的写/读/覆盖"
```

---

### Task 3: `investLake` 服务（注册 + 读取 + `ensureFunding`）

**Files:**
- Modify: `packages/dsh-invest/src/host/lake/venues/service.ts`
- Modify: `packages/dsh-invest/src/index.ts:1675-1705, 1970-1990, 2210-2240`
- Test: `packages/dsh-invest/tests/host/lake/invest-lake.spec.ts`
- Test: `packages/dsh-invest/tests/host/lake/funding-service.spec.ts`

**Interfaces:**
- Consumes: `VenueDriver`/`VenueRegistry` (Task 1), `readFunding`/`fundingCoverage`/`recordFunding` (Task 2).
- Produces:
  - `LakeReader { root; listSeries; readSeries; readFunding; readInstrument; coverage; fundingCoverage; ensure; ensureFunding }`
  - `InvestLake extends LakeReader { registerVenue(factory: (http: FetchJson) => VenueDriver): () => void; listVenues(): readonly VenueDriver[] }`
  - `createLakeService(registry, http: () => FetchJson | undefined, reader: () => LakeReader | undefined, now: () => number): InvestLake`

- [ ] **Step 1: Write the failing tests**

`invest-lake.spec.ts`：

```ts
it('one service registers drivers and reads bars', async () => {
  const registry = createVenueRegistry();
  const reader = fakeReader();
  const service = createLakeService(registry, () => undefined, () => reader, () => 1);
  const bars = fakeBars('binance', ['usdm']);
  const dispose = service.registerVenue(() => ({ id: 'binance', marketTypes: ['usdm'], kinds: ['trade'], bars }));
  expect(service.listVenues()).toHaveLength(1);
  await service.readSeries(key, { last: 1 });
  expect(reader.readSeries).toHaveBeenCalledWith(key, { last: 1 });
  dispose();
  expect(service.listVenues()).toEqual([]);
});

it('throws lake-unavailable instead of returning empty data before the runtime is up', async () => {
  const service = createLakeService(createVenueRegistry(), () => undefined, () => undefined, () => 1);
  await expect(service.readSeries(key, { last: 1 })).rejects.toThrow('lake-unavailable');
});
```

`funding-service.spec.ts`：

```ts
it('reads local funding and reports incomplete when a gap is larger than 1.5x the interval', async () => {
  const root = await tempLake();
  await recordFunding({ root, now: () => 1 }, fundingKey, [
    { eventTime: 0, fundingRate: 0.1 }, { eventTime: 8 * 3600_000, fundingRate: 0.2 },
  ]);
  const service = makeService(root, undefined);
  expect(await service.readFunding(fundingKey, { from: 0, to: 8 * 3600_000 })).toHaveLength(2);
  expect((await service.ensureFunding(fundingKey, { from: 0, to: 24 * 3600_000 })).complete).toBe(false);
});

it('backfills via VenueDriver.funding when asked', async () => {
  const root = await tempLake();
  const source = fakeFundingSource({ 0: 0.1, 28800000: 0.2 });
  const service = makeService(root, source);
  const result = await service.ensureFunding(fundingKey, { from: 0, to: 8 * 3600_000 }, { backfill: true });
  expect(result.complete).toBe(true);
  expect(await readFunding({ root }, fundingKey, { from: 0, to: 8 * 3600_000 })).toHaveLength(2);
});

it('reports funding-data-unavailable when the driver has no funding', async () => {
  const root = await tempLake();
  const service = makeService(root, undefined);
  await expect(service.ensureFunding(fundingKey, { from: 0, to: 1 }, { backfill: true }))
    .rejects.toThrow('funding-data-unavailable');
});

it('classifies a 429 and leaves coverage unchanged', async () => {
  const root = await tempLake();
  const source = fakeFundingSource({}, { fail: 429 });
  const service = makeService(root, source);
  const before = await service.fundingCoverage(fundingKey);
  await expect(service.ensureFunding(fundingKey, { from: 0, to: 1 }, { backfill: true }))
    .rejects.toThrow(/rate-limit|429/);
  expect(await service.fundingCoverage(fundingKey)).toEqual(before);
});
```

`makeService(root, funding?)` 是测试内 helper：建 `registry`（`fakeBars` + 可选 `funding`），建 `createLakeService`，`reader` 用 Task 2 的函数 + 一个空 `readSeries` stub。`fakeFundingSource({}, { fail: 429 })` 要按 `classifyError` 把 `status:429` 折成 `rate-limit`。

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/invest-lake.spec.ts tests/host/lake/funding-service.spec.ts`
Expected: FAIL — `createLakeService`/`ensureFunding` 不存在。

- [ ] **Step 3: Implement `investLake` and wire it**

`service.ts` 用 `InvestLake` 替换 `InvestLakeVenues`：`registerVenue` 调 `registry.register(factory(http()))`；`listVenues` 调 `registry.list()`；读方法委托 `reader()`，`reader()` 为 `undefined` 时抛 `new Error('lake-unavailable')`。`ensureFunding`：`fundingCoverage` 判缺段（1.5×最近记录间隔，默认 8h）；`backfill` 时取 `registry.get(key.venue, key.marketType)?.funding`，没有就抛 `funding-data-unavailable`；有就按 `[from,to]` 翻页 `fetchFunding`，`recordFunding`，重查 coverage，返回 `{complete, missing, jobId}`。`index.ts` 的 `provideLakeVenues` 改成 `provideLake`（`ctx.provide('investLake', lakeService)`）；**同时保留一个临时兼容别名 `ctx.provide('investLakeVenues', legacyLakeVenues)`**：`legacyLakeVenues.register(factory)` 接旧的 `(http) => BarSource` 工厂，内部包成 `{ id, marketTypes, kinds, bars: factory(http) }` 交给 `registry.register`；`legacyLakeVenues.list()` 返回 `registry.list().map(d => d.bars)`。Task 4 迁完三个 provider 后删除别名。`lakeReader` 从 `lakeRuntime.deps()` 组装（`readSeries` 用 root+cache；`readFunding`/`fundingCoverage` 用 Task 2；`ensure` 用 coverage + syncer；`ensureFunding` 由服务实现）。

- [ ] **Step 4: Run tests + typecheck**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/lake/invest-lake.spec.ts tests/host/lake/funding-service.spec.ts`
Run: `pnpm --filter dsh-invest run typecheck`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/lake/venues/service.ts packages/dsh-invest/src/index.ts packages/dsh-invest/tests/host/lake/invest-lake.spec.ts packages/dsh-invest/tests/host/lake/funding-service.spec.ts
git commit -m "feat(lake): investLake 合并注册/读取/ensureFunding"
```

---

### Task 4: 三个 provider 迁到 `investLake` / `lakeVenues`

> 这三个包目前都用 `investLakeVenues` + `lakeDrivers`；`investLake` 取代它后必须一起迁，否则现有 provider 的 lake 驱动全部静默失效。

**Files:**
- Modify: `integrations/dsh-invest-provider-binance/src/shared/register.ts`
- Modify: `integrations/dsh-invest-provider-binance/src/index.ts:110-130`
- Modify: `integrations/dsh-invest-provider-ccxt/src/shared/register.ts`
- Modify: `integrations/dsh-invest-provider-ccxt/src/index.ts:105-175`
- Modify: `integrations/dsh-invest-provider-tencent-finance/src/shared/register.ts`
- Modify: `integrations/dsh-invest-provider-tencent-finance/src/index.ts:40-50`
- Test: `integrations/dsh-invest-provider-binance/tests/register.spec.ts`
- Test: `integrations/dsh-invest-provider-ccxt/tests/apply.spec.ts`
- Test: `integrations/dsh-invest-provider-tencent-finance/tests/index.spec.ts`

**Interfaces:**
- Consumes: `InvestLake`/`VenueDriver` (Task 3).
- Produces: each provider's `Registrations.lakeVenues` is `readonly LakeVenueFactory[]` (`(http) => VenueDriver`); `registerAll` wires `investLake` with method `registerVenue`.

- [ ] **Step 1: Write the failing tests**

每个 provider 的注册测试改成断言 `investLake` 的 `registerVenue` 被调用，并且驱动是 `{ bars: ... }`：

```ts
it('registers the lake driver through investLake.registerVenue', () => {
  const calls: unknown[] = [];
  const ctx = fakeCtx({ investLake: { registerVenue: (f: () => unknown) => { calls.push(f()); return () => {}; } } });
  apply(ctx);
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ id: 'binance', marketTypes: ['usdm'] });
  expect((calls[0] as VenueDriver).bars).toBeDefined();
});
```

ccxt/tencent 的期望 `marketTypes` 按各自 driver 的实际值写（ccxt 的每个 exchange/marketType；tencent 的 `['stock']`/实际值）。

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter dsh-invest-provider-binance exec vitest run tests/register.spec.ts`
Run: `pnpm --filter dsh-invest-provider-ccxt exec vitest run tests/apply.spec.ts`
Run: `pnpm --filter dsh-invest-provider-tencent-finance exec vitest run tests/index.spec.ts`
Expected: FAIL — 仍找 `investLakeVenues`/`register`。

- [ ] **Step 3: Migrate the three providers**

三个 `shared/register.ts` 的 `wire` 增加方法名参数（默认 `register`）：`wire(ctx, 'investLake', '行情湖驱动', registrations.lakeVenues ?? [], 'registerVenue')`；`isRegistry` 检查 `typeof value[method] === 'function'`。`Registrations` 的 `lakeDrivers` 改名 `lakeVenues`，类型 `LakeVenueFactory = (http: FetchJson) => VenueDriver`。三个 `index.ts` 把原 `create*Driver(http)` 包成 `{ id, marketTypes, kinds, bars: create*Driver(http) }`；binance 的 usdm 先只包 `bars`（funding 在 Task 6 加），ccxt/tencent 同样只包 `bars`。`Act`/`apply` 的 `lakeVenues` 数组保持原有数量与顺序。三个 provider 迁完后，删除 Task 3 的 `investLakeVenues` 临时兼容别名（`ctx.provide('investLakeVenues', ...)` 那一小段）。

- [ ] **Step 4: Run tests + typecheck**

Run: `pnpm --filter dsh-invest-provider-binance exec vitest run tests/register.spec.ts`
Run: `pnpm --filter dsh-invest-provider-ccxt exec vitest run tests/apply.spec.ts`
Run: `pnpm --filter dsh-invest-provider-tencent-finance exec vitest run tests/index.spec.ts`
Run: `pnpm --filter dsh-invest-provider-binance run typecheck`
Run: `pnpm --filter dsh-invest-provider-ccxt run typecheck`
Run: `pnpm --filter dsh-invest-provider-tencent-finance run typecheck`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-binance/src/shared/register.ts integrations/dsh-invest-provider-binance/src/index.ts integrations/dsh-invest-provider-binance/tests/register.spec.ts integrations/dsh-invest-provider-ccxt/src/shared/register.ts integrations/dsh-invest-provider-ccxt/src/index.ts integrations/dsh-invest-provider-ccxt/tests/apply.spec.ts integrations/dsh-invest-provider-tencent-finance/src/shared/register.ts integrations/dsh-invest-provider-tencent-finance/src/index.ts integrations/dsh-invest-provider-tencent-finance/tests/index.spec.ts
git commit -m "feat(providers): 迁到 investLake/lakeVenues"
```

---

### Task 5: `investActions`（插件注册宿主动作）

**Files:**
- Modify: `packages/dsh-invest/src/index.ts:1610-1620, 1980-1995`
- Modify: `packages/dsh-invest/src/index.ts` 的 `export type` 区
- Test: `packages/dsh-invest/tests/host/actions/invest-actions.spec.ts`

**Interfaces:**
- Produces: `ctx.investActions` is the existing `hostActions` `ActionRegistry`; public types `ActionRegistry`, `InvestAction`, `InvestActionInfo`.

- [ ] **Step 1: Write the failing test**

```ts
it('lets a plugin register a host action that list/dispatch sees', async () => {
  const registry = createActionRegistry();
  const dispose = registry.register({
    name: 'binance-spot-paper.state', side: 'host', title: 'read spot state',
    idempotency: 'pure', args: { type: 'object' }, run: async () => ({ ok: true }),
  });
  expect(registry.list().map((a) => a.name)).toContain('binance-spot-paper.state');
  expect(await registry.get('binance-spot-paper.state')!.run({}, {})).toEqual({ ok: true });
  dispose();
  expect(registry.get('binance-spot-paper.state')).toBeUndefined();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/actions/invest-actions.spec.ts`
Expected: FAIL — `ActionRegistry` 类型未从 `dsh-invest` 导出。

- [ ] **Step 3: Expose the service and types**

`index.ts` 在 `hostActions` 创建后 `ctx.provide('investActions', hostActions)`（与 `provideExecutors` 同一条“不可用告警、不抛”的封装）；`ActionRegistry`/`InvestAction`/`InvestActionInfo` 加进公开 `export type` 区。

- [ ] **Step 4: Run tests**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/actions/invest-actions.spec.ts tests/host/actions/actions.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/index.ts packages/dsh-invest/tests/host/actions/invest-actions.spec.ts
git commit -m "feat(actions): 暴露 investActions 给插件注册宿主动作"
```

---

### Task 6: Binance usdm funding 驱动 + spot 湖驱动

**Files:**
- Create: `integrations/dsh-invest-provider-binance/src/host/binance-usdm-funding.ts`
- Create: `integrations/dsh-invest-provider-binance/src/host/binance-spot-lake.ts`
- Modify: `integrations/dsh-invest-provider-binance/src/index.ts`（usdm `VenueDriver` 加 `funding`；注册 spot `VenueDriver`）
- Test: `integrations/dsh-invest-provider-binance/tests/binance-usdm-funding.spec.ts`
- Test: `integrations/dsh-invest-provider-binance/tests/binance-spot-lake.spec.ts`

**Interfaces:**
- Consumes: `VenueDriver`, `FundingSource`, `FundingRecord`, `BarSource`.
- Produces:
  - `createBinanceUsdmFunding(http): FundingSource`：`id:'binance'`、`marketTypes:['usdm']`、`GET /fapi/v1/fundingRate?symbol=&startTime=&endTime=&limit=`；`fundingTime → eventTime`；翻页 `eventTime+1`。
  - `createBinanceSpotLakeDriver(http): VenueDriver`：`id:'binance'`、`marketTypes:['spot']`、`kinds:['trade']`、`bars`（`/api/v3/klines`+`/api/v3/exchangeInfo`、`PRICE_FILTER/LOT_SIZE/NOTIONAL`）。

- [ ] **Step 1: Write the failing tests**

Funding:

```ts
it('parses fundingRate and maps fundingTime to eventTime', async () => {
  const http = fakeHttp({ '/fapi/v1/fundingRate': [{ symbol: 'BTCUSDT', fundingTime: 1735689600000, fundingRate: '0.0001' }] });
  const page = await createBinanceUsdmFunding(http).fetchFunding({
    key: { venue: 'binance', marketType: 'usdm', symbol: 'BTCUSDT' },
    from: 0, to: 1735689600001, limit: 1000,
  });
  expect(page.records).toEqual([{ eventTime: 1735689600000, fundingRate: 0.0001 }]);
});
```

Spot:

```ts
it('maps a spot exchangeInfo entry and klines into a VenueDriver', async () => {
  const http = fakeHttp({
    '/api/v3/exchangeInfo': { symbols: [{ symbol: 'BTCUSDT', status: 'TRADING', baseAsset: 'BTC', quoteAsset: 'USDT', filters: [
      { filterType: 'PRICE_FILTER', tickSize: '0.01' }, { filterType: 'LOT_SIZE', stepSize: '0.0001', minQty: '0.0001' },
    ] }] },
    '/api/v3/klines': [[1735689600000, '1', '2', '0.5', '1.5', '10', 1735689899999, '15']],
  });
  const driver = createBinanceSpotLakeDriver(http);
  const files = await driver.bars.listInstruments();
  expect(files[0]).toMatchObject({ marketType: 'spot', symbol: 'BTCUSDT', tickSize: 0.01, stepSize: 0.0001 });
  const page = await driver.bars.fetchBars({ venue: 'binance', marketType: 'spot', symbol: 'BTCUSDT', kind: 'trade', tf: '5m', from: 0, to: 1735689900000, limit: 10 });
  expect(page.records[0]).toMatchObject({ eventTime: 1735689600000 as never, close: 1.5 });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --filter dsh-invest-provider-binance exec vitest run tests/binance-usdm-funding.spec.ts tests/binance-spot-lake.spec.ts`
Expected: FAIL — modules not found。

- [ ] **Step 3: Implement the drivers and register them**

funding 用 `FetchJson`，解析 `fundingTime`/`fundingRate`/`markPrice`（可选），跳过坏行；spot 复用 `parse.ts` 的 `rowsOf`/`numberOf`/`pairOf` 与 `venue.ts` 的 `binanceTickOf` 思路，`instrumentId: 'binance:spot:<symbol>'`。`index.ts` 的 usdm `VenueDriver` 加 `funding: createBinanceUsdmFunding(http)`；`lakeVenues` 增加 spot 的 `VenueDriver`。**同时把 `tests/register.spec.ts` 的期望从 1 个驱动改成 2 个**（spot 只有 bars，usdm 有 bars+funding）。

- [ ] **Step 4: Run tests + typecheck**

Run: `pnpm --filter dsh-invest-provider-binance exec vitest run tests/binance-usdm-funding.spec.ts tests/binance-spot-lake.spec.ts tests/register.spec.ts`
Run: `pnpm --filter dsh-invest-provider-binance run typecheck`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add integrations/dsh-invest-provider-binance/src/host/binance-usdm-funding.ts integrations/dsh-invest-provider-binance/src/host/binance-spot-lake.ts integrations/dsh-invest-provider-binance/src/index.ts integrations/dsh-invest-provider-binance/tests/binance-usdm-funding.spec.ts integrations/dsh-invest-provider-binance/tests/binance-spot-lake.spec.ts
git commit -m "feat(binance): usdm funding 与 spot 湖驱动"
```

---

### Task 7: 公开类型面与验证

**Files:**
- Modify: `packages/dsh-invest/src/index.ts`（`export type` 区）
- Test: `packages/dsh-invest/tests/host/lake/public-types.spec.ts`

**Interfaces:**
- Produces: `LakeReader`、`InvestLake`、`VenueDriver`、`FundingRecord`、`FundingSeriesKey`、`FundingSource`、`FundingPage`、`ActionRegistry`、`InvestAction`、`InvestActionInfo` 都在 `dsh-invest` 的公开类型面。

- [ ] **Step 1: Write the failing type import**

```ts
import type { InvestLake, VenueDriver, FundingRecord, FundingSource, ActionRegistry } from 'dsh-invest';
const _ok: [InvestLake, VenueDriver, FundingRecord, FundingSource, ActionRegistry] | undefined = undefined;
void _ok;
```

- [ ] **Step 2: Run typecheck to verify it fails**

Run: `pnpm --filter dsh-invest run typecheck`
Expected: FAIL — 类型未导出。

- [ ] **Step 3: Add the exports**

`src/index.ts` 的 `export type` 区补 `LakeReader`/`InvestLake`/`VenueDriver`/`Funding*`/`ActionRegistry`/`InvestAction`/`InvestActionInfo`；provider 只 `import type`。

- [ ] **Step 4: Run checks**

Run: `pnpm --filter dsh-invest run typecheck && pnpm --filter dsh-invest run build && pnpm --filter dsh-invest-provider-binance run typecheck && pnpm --filter dsh-invest-provider-binance run build`
Expected: PASS；`scripts/verify.mjs` 的现有路由/服务断言仍绿。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/index.ts packages/dsh-invest/tests/host/lake/public-types.spec.ts
git commit -m "feat(core): 公开 investLake/funding/actions 类型"
```

---

## Self-Review

**Spec coverage（Plan A 范围）：**
- §5.6 fundingRate 序列 → Task 2/3/6；
- §8.1 `investActions` → Task 5；
- §8.2 `investLake`（唯一服务，注册 + 读取，无 `investLakeFunding`）→ Task 1/3/4；
- §8.4 spot 湖驱动 → Task 6；
- §7 动作面、§7.4 投影、§9.3 日志/自动化 → **不在 Plan A**，由 Plan B/C 覆盖；Plan A 只保证它们依赖的接缝。

**Step scan：** 每个 task 都有 failing test → run → implement → run → commit；没有“TBD/适当处理”这类空步。

**Type consistency：** `VenueDriver`/`VenueRegistry`/`InvestLake`/`LakeReader`/`FundingRecord`/`FundingSource`/`FundingPage` 的字段在 Task 1/2/3/4/6/7 中同名同形；`readFunding` 的 range 都是 `{from,to}`；`fundingTime` 只在 provider 映射点出现，内部统一 `eventTime`。

**Review Focus 覆盖：**
1. 半行/重复 → Task 2 测试；
2. 429/网络失败 → Task 3 的 `ensureFunding` 测试加一条 `fakeFundingSource` 抛 `429` 的用例，断言抛 `funding-data-unavailable` 且 coverage 不前进；
3. `lake-unavailable` → Task 3 测试；
4. 无 funding 驱动 → Task 3 测试；
5. bar-only 兼容 → Task 1 的 sync/venue 测试 + Task 4 三个 provider 的注册测试 + Task 7 的 build/verify。

**Proportion：** 7 个 task，签名/测试为主，没有贴实现体。

## Execution Handoff

Plan A 完成并保存到 `docs/superpowers/plans/2026-11-02-local-paper-exchange-core.md`。Plan B（回放市场 + 16 动作）和 Plan C（Run/Portfolio 投影 + e2e）依赖 Plan A 的接口，建议在 Plan A 合入后再各写一份。

**推荐执行方式：Subagent-driven** —— Task 1/3/4 都改核心装配面与三个 provider，彼此接口耦合紧，每个 task 让一个新 subagent 实现、另一个 reviewer 检查，能早发现 `VenueDriver`/`investLake` 的签名漂移；Plan A 合入后再用 Native 跑 B/C 的 provider 部分。
