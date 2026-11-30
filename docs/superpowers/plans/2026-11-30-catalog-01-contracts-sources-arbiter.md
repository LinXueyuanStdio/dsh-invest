# 01 · 契约、Slot、Source、Arbiter

> **For agentic workers:** 先读 [`00-index.md`](./2026-11-30-catalog-00-index.md) 与 [`docs/catalog/index.html`](../../catalog/index.html) §4/§8。本计划只做契约与纯逻辑，不碰 SQLite/HTTP。每个 Task 一次 commit。

**Goal:** 定义 catalog 的共享类型、slot 推导、manifest/lake source 适配，以及复用 scene 的源选择。

**Architecture:** `slot = venue × market`；provider catalog facet 与 lake inventory 各是一种 `CatalogSource`；选择复用 `scenes/select.ts`，只加 `prior` 与 `needs/provides` 过滤。

**Tech Stack:** TypeScript、vitest；无新依赖。

**Spec:** [`docs/catalog/index.html`](../../catalog/index.html)

## Global Constraints

- 目录只存 SQLite；本计划不引入任何持久化。
- 核心不出现交易所协议知识；provider 只实现 `read(ctx)`。
- 测试只 import `src/**`；只跑本 Task 的测试。
- 注释中文、精简。

## Review Focus

1. `catalogSlotId` 的字符集必须允许 venue 的 `.`/`-` 与 market 的 `-`，但不允许空白。
2. lake 的 ticker 是编码过的（`BTC%2FUSDT`），adapter 必须解码一次且只解码一次。
3. `needs` 缺失的源要被过滤，不能靠“读失败再换源”。
4. `prior` 只能放大/缩小 utility，不能改变 tie-break 顺序。
5. 静态种子源不应被当成网络源；先用 caps 标注，05 再逐 provider 补齐。

---

### Task 1: 共享契约与纯助手

**Files:**
- Create: `packages/dsh-invest/src/shared/invest/catalog.ts`
- Modify: `packages/dsh-invest/src/shared/invest/index.ts`
- Test: `packages/dsh-invest/tests/shared/invest/catalog.spec.ts`

**Interfaces:**
- Produces:
  - `type CatalogField`
  - `type CatalogInstrumentStatus`
  - `interface CatalogRow`
  - `type CatalogCadence` / `CatalogRetention` / `CatalogMergePolicy`
  - `interface CatalogSlotDecl`
  - `interface CatalogSource` / `CatalogReadContext` / `CatalogFeed`
  - `interface CatalogSlotState` / `CatalogContributor` / `CatalogError` / `CatalogReport` / `CatalogSourceReport`
  - `interface CatalogSearchQuery` / `CatalogPage` / `CatalogHitRow` / `CatalogLookup` / `CatalogHit` / `CatalogSnapshot` / `CatalogFilter`
  - `function catalogSlotId(venue: string, market: string): string`
  - `function isCatalogField(value: unknown): value is CatalogField`
  - `function isCatalogStatus(value: unknown): value is CatalogInstrumentStatus`
  - `function splitCatalogSymbol(ticker: string, description?: string, type?: string): { base: string; quote: string; name?: string }`（从旧 `host/catalog/index.ts` 原样搬来，行为不变）
  - `const CATALOG_DEFAULT_LIMITS`

- [ ] **Step 1: 写失败测试**

`tests/shared/invest/catalog.spec.ts` 至少覆盖：

```ts
import { describe, expect, it } from 'vitest';
import {
  catalogSlotId, isCatalogField, isCatalogStatus, splitCatalogSymbol,
} from '../../../src/shared/invest/catalog.ts';

describe('catalog contract', () => {
  it('slot id 保留 venue 的点与 market 的连字符', () => {
    expect(catalogSlotId('ccxt.okx', 'linear-usdt')).toBe('ccxt.okx:linear-usdt');
  });
  it('字段/状态白名单', () => {
    expect(isCatalogField('status')).toBe(true);
    expect(isCatalogField('bogus')).toBe(false);
    expect(isCatalogStatus('trading')).toBe(true);
    expect(isCatalogStatus('open')).toBe(false);
  });
  it('描述里有 BASE / QUOTE 时拆开', () => {
    expect(splitCatalogSymbol('BTCUSDT', 'BTC / USDT', 'crypto'))
      .toEqual({ base: 'BTC', quote: 'USDT' });
  });
  it('股票/ETF 不按计价币后缀拆', () => {
    expect(splitCatalogSymbol('600519', '贵州茅台', 'stock'))
      .toEqual({ base: '600519', quote: '' });
  });
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/shared/invest/catalog.spec.ts`
Expected: FAIL，模块不存在。

- [ ] **Step 3: 写契约**

新建 `src/shared/invest/catalog.ts`：只放类型、常量、纯函数；`import type { AssetClass } from '../market/ids.ts'`、`LocalizedText`、`EgressPort`、`SceneSample`。类型按 00-index 的契约速查写全，`CatalogRow.market` 必填，`assetClass` 必填。

`splitCatalogSymbol` 从 `src/host/catalog/index.ts` 搬来，原文件暂时保留同名导出以避免编译冲突（02 会删旧文件）。

在 `src/shared/invest/index.ts` 增加 `export * from './catalog.ts';`。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter dsh-invest exec vitest run tests/shared/invest/catalog.spec.ts`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/shared/invest/catalog.ts packages/dsh-invest/src/shared/invest/index.ts packages/dsh-invest/tests/shared/invest/catalog.spec.ts
git commit -m "feat(catalog): add shared catalog contract"
```

---

### Task 2: Slot 推导

**Files:**
- Create: `packages/dsh-invest/src/host/catalog/slots.ts`
- Test: `packages/dsh-invest/tests/host/catalog/slots.spec.ts`

**Interfaces:**
- Consumes: `catalogSlotId`、`CatalogSlotDecl`（Task 1）；`VenueManifest`、`MarketKey`。
- Produces:
  - `interface DeriveSlotOptions { readonly hasLake?: boolean; readonly staticSources?: boolean }`
  - `function deriveCatalogSlots(manifest: VenueManifest, marketKeys: readonly MarketKey[], options?: DeriveSlotOptions): readonly CatalogSlotDecl[]`
  - `function defaultNeedsOf(manifest: VenueManifest): readonly CatalogField[]`

规则（测试逐条钉住）：

| 条件 | cadence | soft | hard | keep |
|---|---|---|---|---|
| `staticSources: true` | `static` | — | — | 3 |
| `assetClass === 'crypto'` | `interval` | 6h | 48h | 3 |
| `assetClass === 'prediction'` | `interval` | 1h | 24h | 3 |
| `equity/etf/fund` 且市场有 `clock` | `daily` | 最后一节 `sessions[].close` + 15m | 7d | 3 |
| 其余 | `interval` | 24h | 7d | 3 |

- `needs`：`['ticker','assetClass']`；`catalog.caps.names === true` 时追加 `'name'`。
- `merge`：`hasLake` 时 `{ mode:'overlay', fieldOrder: { status: ['lake:...'], mintick: ['lake:...'], name: ['provider:...'] }, allowAdd:false }`；否则 `{ mode:'single' }`。
- `limits`：`{ maxRows: 500_000, maxBytes: 128 * 1024 * 1024, minRows: 1 }`；`assetClass === 'prediction'` 时 `allowEmpty: true`、`minRows: 0`（今天可能没有活跃市场）。
- `title`：`{ zh: `${manifest.display.zh} · ${market.display.zh}`, en: ... }`。
- `version: 1`。

- [ ] **Step 1: 写失败测试**

覆盖 crypto（`ccxt.okx` 风格 manifest）、A 股 ETF（clock 09:30–11:30 / 13:00–15:00，期望 `close:'15:00'`、`delayMs:900000`）、prediction、static、无 catalog caps names 时不追加 `name`、`hasLake` 时 merge 是 overlay。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/catalog/slots.spec.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 `deriveCatalogSlots`**

只处理有 `facets.catalog` 的 manifest；`marketKeys` 里不在 `caps.markets` 的跳过。`daily` 取 `manifest.markets` 中对应 market 的 `clock?.sessions` 最后一节的 `close`，没有 clock 退到 `interval 24h`。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/catalog/slots.ts packages/dsh-invest/tests/host/catalog/slots.spec.ts
git commit -m "feat(catalog): derive slots from venue manifests"
```

---

### Task 3: Source 注册表与 manifest / lake 适配

**Files:**
- Create: `packages/dsh-invest/src/host/catalog/sources.ts`
- Test: `packages/dsh-invest/tests/host/catalog/sources.spec.ts`
- Modify: `packages/dsh-invest/src/shared/invest/manifest.ts`（给 `CatalogCaps` 加可选 `provides?: readonly CatalogField[]` 与 `static?: boolean`）

**Interfaces:**
- Consumes: `deriveCatalogSlots`、`CatalogSource`、`CatalogRow`。
- Produces:
  - `interface CatalogVenueRegistration { readonly manifest: VenueManifest; readonly marketKeys: readonly MarketKey[] }`
  - `interface CatalogLakeIndex { (key: { venue: string; marketType: string }): Promise<readonly { symbol: string; marketType: string; status?: string; name?: string; tickSize?: number }[] | undefined> }`
  - `interface CatalogSourceRegistry { register(reg): () => void; slots(): readonly CatalogSlotDecl[]; slot(id): CatalogSlotDecl | undefined; slotFor(venue, market?): CatalogSlotDecl | undefined; sources(slot): readonly CatalogSource[]; all(): readonly CatalogSource[]; dispose(): void }`
  - `function createCatalogSourceRegistry(options?: { lakeIndex?: CatalogLakeIndex; warn?: (m: string) => void }): CatalogSourceRegistry`
  - `function catalogRowOf(symbol: SymbolRow, market: string, venue: string): CatalogRow`

规则：
- provider source id：`provider:<venue>:<market>`；`cost:'network'`；`priority = manifest.order ?? 1000`；`provides = caps.provides ?? (['ticker','assetClass'] + caps.names ? ['name','description'] : [])`。
- lake source id：`lake:<venue>:<market>`；`cost:'local'`；`priority = (manifest.order ?? 1000) + 10`；`provides = ['ticker','assetClass','status','mintick']`；`read` 调 `lakeIndex`，`ticker` 用 `decodeURIComponent` 一次，status 归一成 `trading/halted/delisted/unknown`。
- `caps.static === true` 时 provider source `cost:'local'`（静态种子不联网）。
- `register` 返回幂等 disposer；重复 register 同一 venue 先撤旧再挂新（测试）。

- [ ] **Step 1: 写失败测试**

用假 manifest + 假 `lakeIndex`：
- `register` 后 `slots()` 有 2 个 market；
- provider source 的 `read` 收到 `market` 与 port，返回的 `CatalogRow.assetClass` 来自 manifest；
- lake source 把 `BTC%2FUSDT` 解成 `BTC/USDT`，`status:'TRADING'` 归一成 `trading`；
- dispose 后 `sources(slot)` 为空；
- 重复 register 同一 venue 不产生重复 source。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/catalog/sources.spec.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

`read` 返回 `CatalogFeed`：`asOf: Date.now()`，`rows` 是 async generator，逐行 yield 单元素数组；provider 一次 `facet.list` 可能返回全表，直接分块 yield（每 512 行一块）。

`catalogRowOf`：`market` 用传入的 canonical market；`assetClass` 用 `manifest.assetClass`，缺省按 `manifest.marketType` 映射（`spot/perp/future/option → crypto`，`stock → equity`，`etf → etf`，`fx → fx`）；`type` 保留 `SymbolRow.type`。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/catalog/sources.ts packages/dsh-invest/src/shared/invest/manifest.ts packages/dsh-invest/tests/host/catalog/sources.spec.ts
git commit -m "feat(catalog): register manifest and lake catalog sources"
```

---

### Task 4: scene `select` 的 `prior`

**Files:**
- Modify: `packages/dsh-invest/src/host/invest/scenes/select.ts:36-49,192-208`
- Modify: `packages/dsh-invest/src/host/invest/scenes/score.ts`（只加导出注释，不改 `scoreOf`）
- Test: `packages/dsh-invest/tests/host/invest/scenes/select.spec.ts`（追加用例）

**Interfaces:**
- `CandidateInput` 新增 `readonly prior?: number`（缺省 1）。
- `CandidateView` 的 `utility` 变为 `scoreOf(...).utility * prior`；`reliability/speed/freshness` 保持原值。
- 选择排序仍按 `utility` 降序 → `order` → `source`。

- [ ] **Step 1: 追加失败测试**

```ts
it('prior 放大 utility，但不改 tie-break', () => {
  const candidates = [
    { source: 'a', order: 0, prior: 0.5, samples: [{ at: 1, ms: 100, outcome: 'ok' as const }] },
    { source: 'b', order: 1, prior: 1.0, samples: [{ at: 1, ms: 100, outcome: 'ok' as const }] },
  ];
  const decision = select(candidates, { now: 1, budgetMs: 1000 });
  expect(decision?.source).toBe('b');
});
it('prior 缺省为 1', () => {
  // 与现有用例同样的样本，结果不变
});
```

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/invest/scenes/select.spec.ts`
Expected: 新用例 FAIL（`prior` 不生效）。

- [ ] **Step 3: 实现**

`viewOf` 里 `const base = scoreOf(...)`，返回 `{ ...base, utility: base.utility * (candidate.prior ?? 1) }`。`CandidateInput` 注释说明“只用于 catalog/其他平面的质量先验”。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS，原有 scene 用例不回归。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/invest/scenes/select.ts packages/dsh-invest/tests/host/invest/scenes/select.spec.ts
git commit -m "feat(scenes): support per-candidate utility prior"
```

---

### Task 5: CatalogArbiter

**Files:**
- Create: `packages/dsh-invest/src/host/catalog/arbiter.ts`
- Test: `packages/dsh-invest/tests/host/catalog/arbiter.spec.ts`

**Interfaces:**
- Consumes: `select`、`CandidateInput`、`SceneSample`、`CatalogSource`、`CatalogSlotDecl`、`CatalogField`。
- Produces:
  - `interface CatalogLedger { samples(slot: string, source: string): readonly SceneSample[]; state(slot: string, source: string): { breakerUntil?: number; demoteUntil?: number; probation?: boolean }; lastRows(slot: string, source: string): number | undefined; }`
  - `interface CatalogChoice { readonly source: CatalogSource; readonly reason: string; readonly degraded: boolean; readonly missing: readonly CatalogField[] }`
  - `interface CatalogArbiter { order(slot: CatalogSlotDecl, sources: readonly CatalogSource[], needs: readonly CatalogField[], now: number): Promise<readonly CatalogSource[]>; choose(...): Promise<CatalogChoice | undefined>; }`
  - `function createCatalogArbiter(options: { ledger: CatalogLedger; now?: () => number }): CatalogArbiter`

规则：
- `available()` / `supports(slot)` 任一 false → 过滤，不进样本。
- `provides` 不覆盖 `needs` → 过滤，记进 `missing`。
- 过滤后无候选 → 返回 `undefined`；`choose` 返回 `{ source: 按 priority 最小可读源, degraded: true, missing: needs }`。
- 有候选 → `select`，`budgetMs = 120_000`；`prior = 0.6 + 0.4 * (lastRows / maxLastRows)`，`lastRows` 缺失时 0.6。
- `order` 返回 `select.candidates` 的 source 顺序（含被挡住的，供回退）。

- [ ] **Step 1: 写失败测试**

假 ledger + 三个 source：
- `names` 需求：没有 name 的 source 被过滤；
- 熔断中的 source 排到最后（`order` 仍包含）；
- 全部 `available() === false` → `choose` undefined；
- 全部缺 needs → `choose.degraded === true` 且 missing 含 `name`；
- 熔断源在 `order` 的最后，恢复后回到前面。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter dsh-invest exec vitest run tests/host/catalog/arbiter.spec.ts`
Expected: FAIL。

- [ ] **Step 3: 实现**

`order` 用 `select` 的 `candidates` 数组（已按 utility 降序）返回；`select` 的 `context.incumbent` 不传（目录没有订阅级粘滞；slot 级生成本身就是粘滞）。`choose` 取 `order[0]`。

- [ ] **Step 4: 跑测试确认通过**

Run: 同上。Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/host/catalog/arbiter.ts packages/dsh-invest/tests/host/catalog/arbiter.spec.ts
git commit -m "feat(catalog): arbitrate catalog sources with scene utility"
```

---

### Task 6: 导出面

**Files:**
- Modify: `packages/dsh-invest/src/host/catalog/index.ts`（只加 re-export，不删旧实现）
- Test: `packages/dsh-invest/tests/host/catalog/exports.spec.ts`

**Interfaces:**
- `src/host/catalog/index.ts` 顶部追加：
  ```ts
  export * from './slots.ts';
  export * from './sources.ts';
  export * from './arbiter.ts';
  ```
- 不改变现有 `createCatalogIndex` / `CatalogRow` 导出（02 删除旧实现时一并处理）。

- [ ] **Step 1: 写一个 import 测试**，从 `src/host/catalog/index.ts` 导入 `deriveCatalogSlots`、`createCatalogSourceRegistry`、`createCatalogArbiter` 并断言是 function。
- [ ] **Step 2: 跑测试确认失败**；**Step 3: 加 re-export**；**Step 4: 跑测试确认通过**；**Step 5: Commit**（命令按上一条格式）。

## 完成标准

- `pnpm --filter dsh-invest run typecheck` 通过（本计划改动的文件）。
- `pnpm --filter dsh-invest exec vitest run tests/shared/invest/catalog.spec.ts tests/host/catalog/slots.spec.ts tests/host/catalog/sources.spec.ts tests/host/catalog/arbiter.spec.ts tests/host/invest/scenes/select.spec.ts` 全绿。
- 01 的接口与 00-index 一致；02–05 可以直接按名字引用。
