# 首页「热榜」分类榜单 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把首页的「热榜」重建为带二级类目 tablist 的分类榜单页：每类含一条或多条榜，页面统一预加载、滚动自动加载到全部，下游插件通过新席位注入榜单。

**Architecture:** 一条榜 = 一个 `RankingEntry` 描述符 + 一个面板组件；描述符挂在组件属性 `component.ranking` 上（宿主 slot 的 `options` 只保留 id/order/priority，其余字段会被丢掉）。页面读原始账本，按 `category` 分组，用通用面板渲染行、状态与分段加载。数据走现有 dataset，一次读完整榜，客户端每 20 行一段渐进渲染。

**Tech Stack:** TypeScript、React 18、vitest + jsdom、Playwright、Cordis slots、dsh-invest dataset。

**Spec:** `docs/superpowers/specs/2026-11-28-home-ranking-design.md`

## Global Constraints

- 榜单 tab 的 id 是 `hot`，文案复用 `tab.hot`（「热榜」），order 40，priority -1。
- 新席位名 `dsh-invest-home.rankings`，kind `list`。
- 描述符只放在注册组件的 `.ranking` 上；slot `options` 只传 `id/order/priority`。
- 不给 dataset 加通用分页；一次读完整榜，客户端按 `revealSize`（缺省 20）分段渲染。
- 基金 v1 不做；期货四家由首页 fallback 注册；旧的 `home:hot` 页面栈与发现页热榜卡的「查看更多」退役。
- 第一方类目顺序：`a-share` 10 / `sector` 20 / `etf` 30 / `convertible` 40 / `futures` 50 / `hk` 60 / `us` 70。
- 数据态必须有可断言文本；旧数据不冒充新数据；UI 文案只保留标题、状态与操作，不写实现说明。
- 测试只跑本任务相关的文件；每个任务结束提交自己的文件。

## Review Focus

- **宿主的 slot options 白名单**：描述符若放回 options 会静默丢光；`read` 必须有反例测试，e2e 必须经过真实 provider 注册。
- **部分载荷失败**：`hotspots` / `hk-movers` / `us-movers` 返回 `unavailable` 数组时不能显示「暂无数据」，要显示可重试的「数据暂不可用」。
- **preload 与订阅生命周期**：非活跃类目只预取一帧就退订；切回来先画缓存再订阅；home tab 不活跃时全部退订。
- **窄容器行布局**：390px 下不横向溢出，primary 列可读，可点行 ≥40px。
- **旧页退役**：`home:hot` 的页面注册、`HOT_RANK_PAGE_KIND`、`hot-page.tsx` 与热榜卡的「查看更多」必须一起删干净，不能只删一半。

---

### Task 1: 榜单契约与类目种子

**Files:**
- Create: `packages/dsh-invest-home/src/shared/rankings.ts`
- Create: `packages/dsh-invest-home/src/client/rankings/types.ts`
- Modify: `packages/dsh-invest-home/src/client/constants.ts`
- Modify: `packages/dsh-invest-home/src/client/service.ts`
- Test: `packages/dsh-invest-home/tests/client/rankings/types.spec.ts`

**Interfaces:**
- Produces: `RANKING_CATEGORIES: readonly RankingCategorySeed[]`
- Produces: `RankingEntry`, `RankingColumn`, `RankingRow`, `RankingFeedState`, `RankingPanelProps`, `RankingPanelComponent`
- Produces: `HOME_RANKINGS_SLOT = 'dsh-invest-home.rankings'`, `HomeRankingsSlotName`

- [ ] **Step 1: Write the failing test**

```ts
// tests/client/rankings/types.spec.ts
import { expect, it } from 'vitest';
import { RANKING_CATEGORIES } from '../../../src/shared/rankings.ts';
import { HOME_RANKINGS_SLOT } from '../../../src/client/constants.ts';

it('类目种子有稳定的 id 与顺序', () => {
  expect(RANKING_CATEGORIES.map((c) => c.id)).toEqual([
    'a-share', 'sector', 'etf', 'convertible', 'futures', 'hk', 'us',
  ]);
  expect(HOME_RANKINGS_SLOT).toBe('dsh-invest-home.rankings');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd packages/dsh-invest-home && pnpm exec vitest run tests/client/rankings/types.spec.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

`shared/rankings.ts`: `RankingCategorySeed { id: string; label: LocalizedText; order: number }` + the 7-entry frozen array with the Global Constraints order.

`client/rankings/types.ts`: the types from spec §5.2/§5.3, plus `RankingColumn.decimals?: number`. `RankingLabel` is `LocalizedText`.

`constants.ts`: `HOME_RANKINGS_SLOT`.

`service.ts`: `export type { ... }` for the types + `export type HomeRankingsSlotName = typeof HOME_RANKINGS_SLOT`（no value export）.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd packages/dsh-invest-home && pnpm exec vitest run tests/client/rankings/types.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest-home/src/shared/rankings.ts packages/dsh-invest-home/src/client/rankings/types.ts packages/dsh-invest-home/src/client/constants.ts packages/dsh-invest-home/src/client/service.ts packages/dsh-invest-home/tests/client/rankings/types.spec.ts
git commit -m "feat(home): 榜单契约与类目种子"
```

---

### Task 2: 账本读取、分组与遮蔽

**Files:**
- Create: `packages/dsh-invest-home/src/client/rankings/read.ts`
- Test: `packages/dsh-invest-home/tests/client/rankings/read.spec.ts`

**Interfaces:**
- Consumes: `RankingEntry`, `RankingPanelProps` from Task 1; `RANKING_CATEGORIES`
- Produces: `RankingContribution { entry; component; priority }`
- Produces: `RankingCategory { id; label; order; rankings: readonly RankingContribution[] }`
- Produces: `readRankingCategories(entries: readonly unknown[], warn?: (m: string) => void): readonly RankingCategory[]`

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it, vi } from 'vitest';
import { readRankingCategories } from '../../../src/client/rankings/read.ts';

const entry = (id: string, category: string, order = 0) => ({
  id, label: { zh: id, en: id }, order, category,
  dataset: { id: 'demo:x' }, row: { idPath: 'id', namePath: 'name' }, columns: [],
});

const panel = (ranking: unknown) => Object.assign(() => null, { ranking });

it('按 category 分组，同 id 取 priority 最低的一条', () => {
  const categories = readRankingCategories([
    { options: { id: 'a', priority: 0 }, component: panel(entry('a', 'a-share', 20)) },
    { options: { id: 'a', priority: -1 }, component: panel(entry('a', 'a-share', 10)) },
    { options: { id: 'b', priority: 0 }, component: panel(entry('b', 'a-share', 30)) },
  ]);
  expect(categories).toHaveLength(1);
  expect(categories[0]!.rankings.map((r) => r.entry.id)).toEqual(['a', 'b']);
});

it('描述符塞在 options 里、组件上没有 ranking 时跳过并 warn', () => {
  const warn = vi.fn();
  const categories = readRankingCategories([
    { options: { id: 'x', dataset: { id: 'demo:x' } }, component: () => null },
  ], warn);
  expect(categories).toEqual([]);
  expect(warn).toHaveBeenCalled();
});

it('未知类目缺 categoryLabel/categoryOrder 时跳过', () => {
  const categories = readRankingCategories([
    { options: { id: 'z', priority: 0 }, component: panel(entry('z', 'unknown')) },
  ]);
  expect(categories).toEqual([]);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd packages/dsh-invest-home && pnpm exec vitest run tests/client/rankings/read.spec.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement**

Read raw entries; `asRecord`; `component.ranking` must pass a shape check (`id/category/dataset/row/columns`); `options.id` must equal `entry.id` (else warn/skip). Group by category; known ids use `RANKING_CATEGORIES`; unknown ids require `categoryLabel` + `categoryOrder`. Same ranking id: lower `options.priority` wins; ties keep first. Sort categories by order/label; rankings by order/registration order.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd packages/dsh-invest-home && pnpm exec vitest run tests/client/rankings/read.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest-home/src/client/rankings/read.ts packages/dsh-invest-home/tests/client/rankings/read.spec.ts
git commit -m "feat(home): 榜单账本读取与类目分组"
```

---

### Task 3: 格式化与行构建

**Files:**
- Create: `packages/dsh-invest-home/src/client/rankings/format.ts`
- Create: `packages/dsh-invest-home/src/client/rankings/rows.ts`
- Test: `packages/dsh-invest-home/tests/client/rankings/format.spec.ts`

**Interfaces:**
- Produces: `formatRankingValue(value: unknown, column: RankingColumn, locale?: string): string`
- Produces: `toneOf(value: unknown, column: RankingColumn): 'up' | 'down' | 'flat'`
- Produces: `rowsOf(value: unknown, entry: RankingEntry): readonly RankingRow[]`

- [ ] **Step 1: Write the failing test**

```ts
import { expect, it } from 'vitest';
import { formatRankingValue, toneOf } from '../../../src/client/rankings/format.ts';
import { rowsOf } from '../../../src/client/rankings/rows.ts';

it('涨跌带符号，缺值画破折号', () => {
  const col = { key: 'c', label: { zh: '涨跌', en: 'Change' }, path: 'changePct', kind: 'percent' as const, tone: 'change' as const };
  expect(formatRankingValue(3.7, col, 'zh')).toBe('+3.70%');
  expect(formatRankingValue(-1.2, col, 'zh')).toBe('-1.20%');
  expect(formatRankingValue(undefined, col, 'zh')).toBe('—');
  expect(toneOf(3.7, col)).toBe('up');
  expect(toneOf(-1.2, col)).toBe('down');
});

it('rowsOf 按 normalize 与 sort 生成行，行 key 带下标', () => {
  const entry = {
    id: 'demo:x', label: { zh: 'x', en: 'x' }, category: 'a-share',
    dataset: { id: 'demo:x' }, itemsPath: 'rows',
    row: { idPath: 'code', namePath: 'name' },
    columns: [{ key: 'c', label: { zh: '涨跌', en: 'C' }, path: 'changePct', kind: 'percent' as const }],
    sort: { by: 'changePct', dir: 'desc' as const },
    normalize: (r: Record<string, unknown>) => ({ ...r, changePct: Number(r['raw']) }),
  };
  const rows = rowsOf({ rows: [{ code: 'a', name: 'A', raw: 1 }, { code: 'b', name: 'B', raw: 3 }] }, entry);
  expect(rows.map((r) => r.name)).toEqual(['B', 'A']);
  expect(rows.map((r) => r.key)).toEqual(['b#0', 'a#1']);
  expect(rows[0]!.values['c']).toBe(3);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd packages/dsh-invest-home && pnpm exec vitest run tests/client/rankings/format.spec.ts`
Expected: FAIL — modules not found.

- [ ] **Step 3: Implement**

`format.ts`: `price` (decimals default 2), `percent` (`+`/`-`, 2 decimals, `%`), `money` (zh 亿/万、en B/M/K), `integer` (grouping), `delta` (`+n`/`-n`), `text`; null/NaN → `—`. `toneOf` only colors `percent` / `delta` / columns with `tone: 'change'`.

`rows.ts`: dot-path reader; `itemsPath` default `items`; normalize per row (drop undefined); build `RankingRow` (name falls back to id); `values` per column; `instrumentOf` guarded; stable sort by `sort.by`.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd packages/dsh-invest-home && pnpm exec vitest run tests/client/rankings/format.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest-home/src/client/rankings/format.ts packages/dsh-invest-home/src/client/rankings/rows.ts packages/dsh-invest-home/tests/client/rankings/format.spec.ts
git commit -m "feat(home): 榜单行解析与格式化"
```

---

### Task 4: 数据 hook（订阅、预取、错误、unavailable）

**Files:**
- Create: `packages/dsh-invest-home/src/client/rankings/feed.ts`
- Test: `packages/dsh-invest-home/tests/client/rankings/feed.spec.tsx`

**Interfaces:**
- Consumes: `rowsOf`, `RankingEntry`, `InvestDataApi`
- Produces: `useRankingFeed(input: { data?: InvestDataApi; entry: RankingEntry; active: boolean; warm: boolean; locale?: string }): { state: RankingFeedState; rows: readonly RankingRow[]; retry: () => void }`

- [ ] **Step 1: Write the failing test**

```tsx
import { expect, it, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react'; // check repo test helpers; use existing kit if no RTL
import { useRankingFeed } from '../../../src/client/rankings/feed.ts';

it('首帧到达后 ready；warm 时收到首帧就退订', () => {
  const off = vi.fn();
  const subscribe = vi.fn((_d, _p, onData) => { onData({ data: { items: [{ id: 'a', name: 'A' }] } }); return off; });
  const data = { subscribe, refresh: vi.fn(), peek: vi.fn(), status: () => 'live' as const };
  const { result } = renderHook(() => useRankingFeed({ data, entry, active: false, warm: true }));
  expect(result.current.state.status).toBe('ready');
  expect(off).toHaveBeenCalled();
});

it('载荷点名 unavailable 时不显示为空', () => {
  // entry.unavailablePath='unavailable', section='industry'; payload { industry: [], unavailable: ['industry'] }
  // expect state.status === 'unavailable'
});
```

Use the repo's existing hook test helper (`tests/client/helpers/kit.ts` / `renderHook` pattern) instead of adding a dependency; the implementer should mirror `tests/client/discover/use-card-data.spec.tsx`.

- [ ] **Step 2–4:** run fail / implement / run pass. Effect deps use `entry.id`, `JSON.stringify(entry.dataset.params ?? {})`, `active`, `warm`, `locale`, retry attempt. 10s watchdog. `active=false,warm=false` → no subscribe, keep rows. `warm && !active` → subscribe, first frame, `off()`. `active` → live. `unavailablePath` + `section` → `status:'unavailable'`. Error → `status:'error'`; keep rows if any.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest-home/src/client/rankings/feed.ts packages/dsh-invest-home/tests/client/rankings/feed.spec.tsx
git commit -m "feat(home): 榜单数据订阅与预取"
```

---

### Task 5: 通用面板（行、骨架、状态、分段加载）

**Files:**
- Create: `packages/dsh-invest-home/src/client/rankings/panel.tsx`
- Test: `packages/dsh-invest-home/tests/client/rankings/panel.spec.tsx`

**Interfaces:**
- Consumes: `useRankingFeed`, `formatRankingValue`, `toneOf`, `RankingPanelComponent`
- Produces: `<RankingPanel entry component pageActive categoryActive locale data openInstrument />`
- Produces: `DefaultRankingPanel` factory? No; the page's `renderDefault` is local. The slot component is rendered by the panel with props from §5.3.

- [ ] **Step 1: Write failing tests:** ready rows render rank/name/code/percent; `revealed` starts 20; clicking sentinel? jsdom has no IntersectionObserver, so expose a `data-reveal-more` button? No. Test the reveal by mocking IntersectionObserver in the test setup (the repo already stubs it for cards). Assert footer `已加载全部 N 条` when rows ≤ 20; assert loading skeleton; error + retry; empty; unavailable; clickable row calls `openInstrument`.

- [ ] **Steps:** implement; the default list uses `useState(revealed)` initialized to `entry.revealSize ?? 20`, `useEffect` resets when entry.id changes; `IntersectionObserver` on the sentinel (guard `typeof IntersectionObserver === 'undefined'`), `setRevealed`; header row with `#` + `ranking.name` + column labels; tier classes; footer status. Rendering the plugin component: `createElement(component, props)` where props includes `renderDefault`. The component is `entry.component`; catch render errors with a small boundary? Use `SurfaceBoundary` with label; it's okay.

- [ ] **Commit:** `feat(home): 通用榜单面板`.

---

### Task 6: 页面（二级类目 tablist + chips + 预加载）

**Files:**
- Create: `packages/dsh-invest-home/src/client/rankings/page.tsx`
- Test: `packages/dsh-invest-home/tests/client/rankings/page.spec.tsx`

**Interfaces:**
- Consumes: `readRankingCategories`, `RankingPanel`, `useSlotEntries`, `TabList`
- Produces: `<RankingPage slots data active locale openInstrument />`

- [ ] **Step 1: Write failing tests:** two categories from fake ledger → tablist; click second → its panel visible, first hidden; chips show when >1 ranking; no entries → `还没有榜单`; late slot registration re-renders; theme classes.
- [ ] **Steps:** `useSlotEntries(slots, HOME_RANKINGS_SLOT)`; `useMemo(readRankingCategories)`; active category/ranking state; `TabList` for categories; chips as `aria-pressed` buttons; all category panels mounted, inactive `hidden` + `inert`; pass `pageActive`, `categoryActive`, `warm={pageActive && !categoryActive}`; on category change, reset scroll via `.closest('.dsh-invest-home-root')?.scrollTo({top:0})` guarded.
- [ ] **Commit:** `feat(home): 榜单页类目与预加载`.

---

### Task 7: 首页接线、内置榜（热榜/期货）、旧页退役

**Files:**
- Create: `packages/dsh-invest-home/src/client/rankings/builtin.ts`
- Modify: `packages/dsh-invest-home/src/client/index.tsx`
- Modify: `packages/dsh-invest-home/src/index.ts`
- Modify: `packages/dsh-invest-home/src/client/constants.ts` (only if needed)
- Move: `src/client/hotboard/cards/hot-rank.tsx` → `src/client/discover/cards/hot-rank.tsx`; `src/client/hotboard/rows.ts` → `src/client/discover/hot-rows.ts`
- Delete: `src/shared/hotboard.ts`, `src/client/hotboard/hot-page.tsx`, `tests/client/hotboard/board.spec.tsx`
- Modify: `tests/client/hotboard/cards.spec.tsx` / `rows.spec.ts` paths → `tests/client/discover/hot-card.spec.tsx` / `hot-rows.spec.ts`
- Test: `tests/client/apply.spec.tsx`, `tests/client/rankings/builtin.spec.ts`, `tests/client/discover/hot-card.spec.tsx`

**Interfaces:**
- Produces: `HOME_RANKING_BUILTINS: readonly { entry: RankingEntry; component: RankingPanelComponent }[]` (THS 人气 + 期货四家)
- Produces: `registerRankingTab(...)`, `registerHomeRankings(...)`, `makeRankingTabPage(...)` (internal)
- `apply` registers tab id `hot`, order 40, priority -1, label `tab.hot`, children `{ [HOME_RANKINGS_SLOT]: { kind: 'list', scope: 'root' } }`; no `home:hot` page.

- [ ] **Step 1: failing tests:** apply registers the hot tab with the rankings child, no `hot-page`; builtins ids/categories; hot card has no `.dsh-invest-home-hotrank-more` and no `open` call.
- [ ] **Steps:** implement; host card target removed; `HOT_RANK_PAGE_KIND` imports removed; move/delete; update tests; i18n keys (`tab.hot` reused; `ranking.*`); styles.
- [ ] **Commit:** `feat(home): 热榜页接入分类榜单,退役旧整页`.

---

### Task 8: 东财榜单

**Files:**
- Create: `integrations/dsh-invest-provider-eastmoney/src/client/rankings.tsx`
- Modify: `integrations/dsh-invest-provider-eastmoney/src/client/index.tsx`
- Test: `integrations/dsh-invest-provider-eastmoney/tests/client/rankings.spec.tsx`

- [ ] **Step 1: failing test:** fake slots captures `register` specs; assert ids/categories/datasets/params; `component.ranking` present; row click mapping for A/ETF/HK/US.
- [ ] **Steps:** implement 14 entries per spec §6.1; `unavailablePath/section` for hotspots/hk/us; `registerRankings(ctx, slots)` inside `apply`; reuse `instrumentIdOf`/`venueOfCode`; tests. Run package typecheck + the new test only.
- [ ] **Commit:** `feat(eastmoney): 首页分类榜单`.

---

### Task 9: 新浪可转债榜单

**Files:**
- Create: `integrations/dsh-invest-provider-sina/src/client/rankings.ts`
- Modify: `integrations/dsh-invest-provider-sina/src/client/index.ts`
- Test: `integrations/dsh-invest-provider-sina/tests/client/rankings.spec.ts`

- [ ] **Step 1: failing test:** 3 entries; params `{limit:100, sort}`; instrument mapping 11→`eastmoney.sh.stock`, 12→`eastmoney.sz.stock`, template `market:bond`.
- [ ] **Steps:** implement; register in `apply`; tests.
- [ ] **Commit:** `feat(sina): 首页可转债榜单`.

---

### Task 10: 文案、样式、文档与 e2e

**Files:**
- Modify: `src/client/i18nZh.ts`, `i18nEn.ts`, `styles.ts`
- Modify: `README.md`, `CHANGELOG.md`, `.dsh/skills/.../03-provide-ui/home.md`
- Delete: `e2e/home/04-trending.spec.ts`, `08-trending-wide.spec.ts`
- Create: `e2e/home/04-ranking.spec.ts`, `08-ranking-wide.spec.ts`
- Test: `tests/client/styles.spec.ts`, `tests/client/i18n.spec.ts`

- [ ] **Step 1: failing tests:** styles prefix; i18n parity; e2e story (real browser, real datasets).
- [ ] **Steps:** implement copy (`tab.hot` 热榜; `ranking.categories` / `chips` / `list` / `empty` / `noData` / `loading` / `allLoaded` / `updatedAt` / `cachedAt` / `stale` / `unavailable` / `updateFailed` / `name`); styles; docs; e2e.
- [ ] **Commit:** `docs(home): 热榜分类榜单说明与 e2e`.

---

### Task 11: 验证与收尾

- [ ] Run `cd packages/dsh-invest-home && pnpm run build && pnpm run typecheck && pnpm exec vitest run tests/client/rankings tests/client/apply.spec.tsx tests/client/discover/hot-card.spec.ts tests/client/styles.spec.ts tests/client/i18n.spec.ts && pnpm run verify`.
- [ ] Run eastmoney/sina package typecheck + their new tests.
- [ ] Run the two e2e stories against a real DSH (`DSH_E2E_PATH=e2e/home/04-ranking.spec.ts pnpm run e2e`), open the screenshots, verify rows/categories/scroll.
- [ ] `git status` — only own files; commit any remaining docs/tests.
