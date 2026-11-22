# Chat History Paging, Prefetch, and Turn Folding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the local 8-row chat slice with real turn-aligned host history paging, reference-style prefetch/pending-page behavior, semantic scroll anchoring, and turn-scoped automatic folding with stable disclosure state.

**Architecture:** A new history-page selector in the API package makes `snapshot` carry a tail activity window (projections stay full), adds a unary `history` method, and rewrites the SSE opening frame as tail-page + live `view/patch`. A page-level history store owns the loaded window, one pending page, and status, so it survives ChatView unmounts and tab switches. ChatView becomes a pure renderer of that window plus turn-scoped fold controls, prefetch intent, semantic anchors, and a back-to-bottom control.

**Tech Stack:** TypeScript 7, React 18, Cordis host/client plugins, Vitest + jsdom, Playwright, SSE, esbuild, pnpm workspaces.

**Spec:** `docs/invest/user_needs.md` §16 and `docs/invest/ui.html` chat stream section, plus the grilling decisions recorded in this plan's Global Constraints.

## Global Constraints

- History is **turn-aligned**: one page starts at a `turn/start`, defaults `minEvents = 50`, `minTurns = 2`, hard `maxEvents = 500`; an oversized turn is split at the cap.
- SSE is the **follow/live** carrier only. `loadOlder` is a separate unary `GET .../history`; never reconnect SSE to fetch older pages.
- Initial `snapshot` and SSE `view/replace` carry only the **latest** activity window. `orders`, `fills`, `positions`, `approvals`, `inbox`, `portfolio`, and `actions` remain full projections.
- ChatView renders the whole loaded window. Delete the local `pageSize=8` slice; `pageSize` must not reappear as a second pager.
- Prefetch at **2 viewport heights**, sampled every **500ms** and on content/size changes; exactly one page may be in flight, and one prepared page may be retained until the user's pointer/touch/scroll gesture settles.
- History states are `idle | loading | pendingConsumption | error`; UI exposes `more | loading | processing | error | start`. Failures retain loaded content and require explicit retry; a no-progress page is an error, never "start".
- Progress is counted in **events**, not folded/merged rows: `loadedEvents / totalEvents` with the copy "条事件".
- Loading older uses a **semantic anchor**: first visible row/group header below the history control; collapsed group anchors its header, expanded group anchors its first visible member; the Turn control is never an anchor.
- New live events append while the reader is up; never steal the scroll. Show a bottom control "N 条新事件 · 回到底部"; clicking it follows the tail again.
- Folding is **turn-scoped**: `turn/end` auto-closes the whole turn; group headers appear only when the turn is expanded; error, approval, user-action, and other non-process rows are never hidden by the fold.
- One whole-turn control per Turn, rendered as the existing centered divider turned into a button. Groups have independent disclosure state stored in a per-page Map; prepending a page reuses a group key when the old members remain a contiguous suffix of the new group. Closing the whole turn resets its inner group states.
- Mode and account-filter changes preserve the loaded window, group state, and reading anchor. Tab switches preserve them through the page-level store. A closed page may reload from the latest tail.
- Fold transitions use height/opacity and respect `prefers-reduced-motion`. Automatic folding must not hide keyboard focus; manual close focuses the control before hiding. Reduced motion completes immediately.
- Do not touch other agents' uncommitted files. Stage only the paths listed in each task. Run only the focused commands in each task, never the full repository suite.
- New copy goes in both `i18nZh.ts` and `i18nEn.ts`; no Chinese literals in `ChatView.tsx` except existing dict calls.

## Review Focus

1. **A live patch must not replace the loaded older window** — reconnect and `view/replace` merge by seq, not whole-array assignment.
2. **A page split must not lose the turn/order anchor** — a page beginning mid-turn is still a valid cap split; the semantic anchor and group-key reuse must survive it.
3. **A failed/no-progress page is not exhaustion** — keep the loaded window, expose retry, and do not flip `hasMore` false.
4. **Auto-fold must not hide focus or move a reader who is up** — focus guard, manual-close focus transfer, and semantic anchor have their own tests.
5. **Tab switch must not refetch or drop history** — the page-level store owns the window and fold/scroll metadata; ChatView remount is a restore, not a cold open.

---

## File Structure

**API (`packages/api/dsh-invest-executor-api`)**
- Create `src/history.ts` — page request/window/page types, constants, `selectHistoryPage`.
- Modify `src/view.ts` — add `history` to `ExecutorSessionView`/`createExecutorSessionView` input.
- Modify `src/api.ts` — snapshot request, `history()`, activity-window view construction, tail-page stream.
- Modify `src/routes.ts` — `history` route + query parsing; client SSE unchanged.
- Tests: `tests/history.spec.ts`, `tests/api-paging.spec.ts`, `tests/routes-history.spec.ts`.

**Host (`packages/dsh-invest`)**
- Modify `src/host/trading/executor-api-host.ts` — wire the history route through the host handler.
- Client: create `src/client/executor-session-history.ts`; modify `src/client/executor-session-api.ts`, `src/client/executor-session-page.tsx`.
- Tests: `tests/client/executor-session-history.spec.ts`, `tests/client/executor-session-page-view.spec.tsx`.

**Chat UI (`packages/client/dsh-invest-executor-session-ui`)**
- Modify `src/ChatView.tsx` — consume window/store, history control, anchor, back-to-bottom.
- Create `src/chat-history-scroll.ts` — pure prefetch intent + semantic anchor helpers.
- Create `src/chat-fold.ts` — turn-scoped grouping, category summaries, stable keys, fold-state reducer.
- Modify `src/styles.ts`, `src/i18nZh.ts`, `src/i18nEn.ts`.
- Tests: `tests/content.spec.tsx`, `tests/chat-history-scroll.spec.ts`, `tests/chat-fold.spec.ts`.

**E2E**
- Create `e2e/trading/36-chat-history.spec.ts`, extend `e2e/trading/helpers.ts` with `seedChatHistorySession`/`appendChatHistoryEvents` if needed.

## Test Fixture Conventions

- API tests import `header`, `event`, `recordOf`, `sourceWith`, `bridgeOf`, and `listing` from `tests/fixtures.ts`; build the API with `createExecutorSessionApi({ bridge, sessions, live: false })`. `event(seq, type, data)` is already defined there.
- Core client tests use `mount`/`flush` from `tests/client/helpers/kit.ts`. Page tests mount `ExecutorSessionPageView` from `src/client/pages/executor-session-page.tsx`, not the data component.
- Chat tests use `sessionView()`, `withManyActions()`, `mount`, and `flush` from `tests/helpers.ts`.
- Test snippets below may name a local `pageOf`/`snapshotOf`/`chatView` helper; define it in the same test file with the exact shape shown in the Interfaces block. No unspecified production export is allowed.

---

### Task 1: History page selector

**Files:**
- Create: `packages/api/dsh-invest-executor-api/src/history.ts`
- Modify: `packages/api/dsh-invest-executor-api/src/view.ts`
- Test: `packages/api/dsh-invest-executor-api/tests/history.spec.ts`

**Interfaces:**
- Consumes: `ExecutorEvent` from `dsh-invest-executor-session-format`; `ActivityEventView` from `./view.ts`.
- Produces:
  - `HISTORY_MIN_EVENTS = 50`, `HISTORY_MIN_TURNS = 2`, `HISTORY_MAX_EVENTS = 500`;
  - `ExecutorHistoryRequest { beforeSeq: number; minEvents?: number; minTurns?: number; maxEvents?: number }` (exported from `view.ts`);
  - `ExecutorHistoryWindow { firstSeq: number; hasMore: boolean; totalEvents: number; loadedEvents: number }`;
  - `ExecutorHistoryPage extends ExecutorHistoryWindow { asOfSeq: number; activity: readonly ActivityEventView[] }`;
  - `selectHistoryPage(events: readonly ExecutorEvent[], request: Partial<ExecutorHistoryRequest> & { beforeSeq: number }): { events: readonly ExecutorEvent[]; firstSeq: number; hasMore: boolean; totalEvents: number; asOfSeq: number }`.
- Rules: `beforeSeq` is exclusive; choose the latest eligible slice; walk back to a `turn/start` boundary until `minEvents` and `minTurns` are met; if that exceeds `maxEvents`, cut at `maxEvents`; `firstSeq` is the first selected event seq; `totalEvents` is the last seq in the full log; empty log gives `firstSeq=0`, `hasMore=false`, `totalEvents=0`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest';
import { HISTORY_MAX_EVENTS, HISTORY_MIN_EVENTS, selectHistoryPage } from '../src/history.ts';

const event = (seq: number, type = 'clock/tick') => ({ seq, time: seq, type, data: {} });

it('selects 50 events and at least two turns, starting at a turn boundary', () => {
  const events = [
    ...Array.from({ length: 30 }, (_, i) => event(i + 1)),
    event(31, 'turn/start'), ...Array.from({ length: 25 }, (_, i) => event(32 + i)),
    event(57, 'turn/start'), ...Array.from({ length: 25 }, (_, i) => event(58 + i)),
  ];
  const page = selectHistoryPage(events, { beforeSeq: 100, minEvents: HISTORY_MIN_EVENTS, minTurns: 2, maxEvents: HISTORY_MAX_EVENTS });
  expect(page.events.length).toBeGreaterThanOrEqual(50);
  expect(page.events[0]?.type).toBe('turn/start');
  expect(page.firstSeq).toBe(31);
  expect(page.hasMore).toBe(true);
  expect(page.totalEvents).toBe(82);
});

it('caps an oversized turn without claiming history is exhausted', () => {
  const events = Array.from({ length: 700 }, (_, i) => event(i + 1));
  const page = selectHistoryPage(events, { beforeSeq: 701, minEvents: 50, minTurns: 2, maxEvents: 500 });
  expect(page.events).toHaveLength(500);
  expect(page.firstSeq).toBe(201);
  expect(page.hasMore).toBe(true);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-api exec vitest run tests/history.spec.ts`
Expected: FAIL with "selectHistoryPage is not exported" / module missing.

- [ ] **Step 3: Implement `selectHistoryPage` and the history types**

Implement the backward walk in `src/history.ts`; export the types from `view.ts`; use exact constants above. Keep the selector pure and do not read the filesystem or build view models.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-api exec vitest run tests/history.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/api/dsh-invest-executor-api/src/history.ts packages/api/dsh-invest-executor-api/src/view.ts packages/api/dsh-invest-executor-api/tests/history.spec.ts
git commit -m "feat(executor-api): select turn-aligned history pages"
```

---

### Task 2: Paged snapshot and tail-page SSE

**Files:**
- Modify: `packages/api/dsh-invest-executor-api/src/api.ts`
- Modify: `packages/api/dsh-invest-executor-api/src/view.ts`
- Test: `packages/api/dsh-invest-executor-api/tests/api-paging.spec.ts`

**Interfaces:**
- Consumes: `selectHistoryPage` and `ExecutorHistoryRequest` from Task 1.
- Produces:
  - `ExecutorSessionApi.snapshot(executorSessionId: string, request?: ExecutorHistoryRequest): Promise<ExecutorSessionView>`;
  - `ExecutorSessionApi.history(executorSessionId: string, request: ExecutorHistoryRequest): Promise<ExecutorHistoryPage>`;
  - `ExecutorSessionView.history?: ExecutorHistoryWindow` (optional on the wire so older raw view fixtures keep compiling; `createExecutorSessionView` fills the default `{firstSeq:0,hasMore:false,totalEvents:0,loadedEvents:0}`);
  - SSE `view/replace` contains the latest page; `view/patch` carries only the appended activity window and new `history` meta. Every patch still carries full projected sections.
- `snapshot` default request is `{beforeSeq: lastSeq + 1, minEvents: 50, minTurns: 2, maxEvents: 500}`. `history` uses the same defaults but requires `beforeSeq`.
- Cached full view may be cloned; replace only `activity`/`history` on the clone. Do not recompute full projections per page.

- [ ] **Step 1: Write the failing test**

```ts
it('keeps projections full while snapshot activity is one tail page', async () => {
  const events = Array.from({ length: 120 }, (_, i) => event(i + 1, 'clock/tick', {}));
  const record = recordOf(events);
  const api = createExecutorSessionApi({ bridge: bridgeOf([listing()]), sessions: sourceWith(record) });
  const view = await api.snapshot(record.id);
  expect(view.orders).toHaveLength(0); // no order events in this fixture
  expect(view.activity.length).toBeLessThan(120);
  expect(view.history.hasMore).toBe(true);
  expect(view.history.loadedEvents).toBe(view.activity.length);
});

it('opens SSE with the tail page and appends only live activity', async () => {
  const events = Array.from({ length: 120 }, (_, i) => event(i + 1, 'clock/tick', {}));
  const record = recordOf(events);
  const api = createExecutorSessionApi({ bridge: bridgeOf([listing()]), sessions: sourceWith(record) });
  const frames = [];
  for await (const frame of api.eventStream(record.id, 120)) frames.push(frame);
  expect(frames[0]?.type).toBe('view/replace');
  expect(frames[0].view.history.firstSeq).toBeGreaterThan(1);
  const patch = frames.find((frame) => frame.type === 'view/patch');
  expect(patch?.patch.activity?.[0]?.seq).toBe(120);
  expect(patch?.patch.history?.totalEvents).toBe(120);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-api exec vitest run tests/api-paging.spec.ts`
Expected: FAIL — snapshot activity still full / `history` missing.

- [ ] **Step 3: Implement the paged view and stream**

Add `activityEvents`/`history` parameters to `buildSessionView`; make `readExecutorSessionView` accept a request; make `history()` map the selected events through `activityData`; initialize the stream's `loaded` window from the tail page; on live append push to `loaded` and patch `activity` + `history`. `history` errors use `ExecutorApiError('not-found')` for unknown sessions.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-api exec vitest run tests/api-paging.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/api/dsh-invest-executor-api/src/api.ts packages/api/dsh-invest-executor-api/src/view.ts packages/api/dsh-invest-executor-api/tests/api-paging.spec.ts
git commit -m "feat(executor-api): serve tail activity pages over snapshot and SSE"
```

---

### Task 3: History HTTP route and client fetcher

**Files:**
- Modify: `packages/api/dsh-invest-executor-api/src/routes.ts`
- Modify: `packages/dsh-invest/src/host/trading/executor-api-host.ts`
- Modify: `packages/dsh-invest/src/client/executor-session-api.ts`
- Test: `packages/api/dsh-invest-executor-api/tests/routes-history.spec.ts`

**Interfaces:**
- Consumes: `ExecutorSessionApi.history` from Task 2.
- Produces:
  - `GET /executor-sessions/:id/history?beforeSeq=<int>&minEvents=<int>&minTurns=<int>&maxEvents=<int>` → `ExecutorHistoryPage` JSON; 400 for missing/invalid beforeSeq or non-positive limits; 404 for unknown id.
  - Client `readExecutorSessionHistory(executorSessionId, request): Promise<ExecutorHistoryPage>` in `executor-session-api.ts` with the same session header/token path as `readExecutorSessionView`.
- Route parsing must not collide with `/stream`; add the history route before the generic snapshot route.

- [ ] **Step 1: Write the failing test**

```ts
it('returns a history page and validates the cursor', async () => {
  const historyEvents = Array.from({ length: 120 }, (_, i) => event(i + 1, 'clock/tick', {}));
  const api = createExecutorSessionApi({ bridge: bridgeOf([listing()]), sessions: sourceWith(recordOf(historyEvents)) });
  const routes = createExecutorSessionRoutes(api);
  const reply = await routes({ method: 'GET', path: '/executor-sessions/es_1/history?beforeSeq=120&minEvents=50&minTurns=2&maxEvents=500' });
  expect(reply.status).toBe(200);
  expect(reply.body).toMatchObject({ hasMore: true });
  const bad = await routes({ method: 'GET', path: '/executor-sessions/es_1/history' });
  expect(bad.status).toBe(400);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-api exec vitest run tests/routes-history.spec.ts`
Expected: FAIL — route missing.

- [ ] **Step 3: Implement route and client fetcher**

Parse only safe integers; default missing limits to 50/2/500, reject explicit invalid values. Use the same `ExecutorApiError` mapping as snapshot. Add `readExecutorSessionHistory` using `call<ExecutorHistoryPage>(...)`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-api exec vitest run tests/routes-history.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/api/dsh-invest-executor-api/src/routes.ts packages/dsh-invest/src/host/trading/executor-api-host.ts packages/dsh-invest/src/client/executor-session-api.ts packages/api/dsh-invest-executor-api/tests/routes-history.spec.ts
git commit -m "feat(executor-api): expose the history page route"
```

---

### Task 4: Page-level history store

**Files:**
- Create: `packages/dsh-invest/src/client/executor-session-history.ts`
- Test: `packages/dsh-invest/tests/client/executor-session-history.spec.ts`

**Interfaces:**
- Consumes: `ExecutorHistoryPage`, `ExecutorHistoryRequest`, `ActivityEventView`, `ExecutorSessionView` from the API package.
- Produces:
  - `ExecutorHistoryStatus = 'idle' | 'loading' | 'pendingConsumption' | 'error'`;
  - `ExecutorHistorySnapshot extends ExecutorHistoryWindow { activity: readonly ActivityEventView[]; status: ExecutorHistoryStatus; error?: string }`;
  - `ExecutorHistoryStore` with `snapshot(): ExecutorHistorySnapshot`, `subscribe(listener): () => void`, `resetFromView(view: ExecutorSessionView): void`, `mergeView(view: Pick<ExecutorSessionView, 'activity' | 'history' | 'asOfSeq'>): void`, `loadOlder(options?: { deferConsumption?: boolean }): Promise<void>`, `consumeOlder(): boolean`, `retry(): Promise<void>`;
  - `createExecutorHistoryStore({ fetchPage, initial }): ExecutorHistoryStore`.
- Rules: at most one request; `beforeSeq = snapshot.firstSeq`; pending page stored; `deferConsumption` leaves status `pendingConsumption`; `consumeOlder` prepends only older seqs and updates `firstSeq/loadedEvents/hasMore/totalEvents`; no-progress page → `error`; `mergeView` dedupes by seq and never drops already-loaded older events; total grows monotonically.

- [ ] **Step 1: Write the failing test**

```ts
const activity = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => ({
  seq: from + i, time: from + i, type: 'clock/tick', data: {},
}));
const snapshotOf = (items: ReturnType<typeof activity>, history: Record<string, unknown>) => ({
  activity: items, status: 'idle' as const, ...history,
});
it('loads one older page and preserves the loaded window across a live merge', async () => {
  const page = { activity: activity(50, 69), firstSeq: 50, hasMore: true, totalEvents: 120, loadedEvents: 20, asOfSeq: 120 };
  const store = createExecutorHistoryStore({ fetchPage: async () => page, initial: snapshotOf(activity(70, 120), { firstSeq: 70, hasMore: true, totalEvents: 120, loadedEvents: 51 }) });
  await store.loadOlder({ deferConsumption: true });
  expect(store.snapshot().status).toBe('pendingConsumption');
  expect(store.consumeOlder()).toBe(true);
  expect(store.snapshot().activity[0]?.seq).toBe(50);
  store.mergeView({ activity: activity(121, 121), history: { firstSeq: 51, hasMore: true, totalEvents: 121, loadedEvents: 71 }, asOfSeq: 121 });
  expect(store.snapshot().activity.at(-1)?.seq).toBe(121);
  expect(store.snapshot().firstSeq).toBe(51);
});

it('treats a no-progress page as an error, not exhaustion', async () => {
  const initial = snapshotOf(activity(70, 120), { firstSeq: 70, hasMore: true, totalEvents: 120, loadedEvents: 51 });
  const store = createExecutorHistoryStore({
    fetchPage: async () => ({ activity: [], firstSeq: 70, hasMore: true, totalEvents: 120, loadedEvents: 0, asOfSeq: 120 }),
    initial,
  });
  await store.loadOlder();
  expect(store.snapshot().status).toBe('error');
  expect(store.snapshot().hasMore).toBe(true);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/executor-session-history.spec.ts`
Expected: FAIL — module missing.

- [ ] **Step 3: Implement the store**

Use a notifier plus a plain snapshot object; do not subscribe to React. Guard duplicate requests and stale responses with a generation token; clean up pending state on reset. Return `false` from `consumeOlder` when no pending page.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/executor-session-history.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/client/executor-session-history.ts packages/dsh-invest/tests/client/executor-session-history.spec.ts
git commit -m "feat(executor): add the page-level history store"
```

---

### Task 5: Page wiring and ChatView data source

**Files:**
- Modify: `packages/dsh-invest/src/client/executor-session-page.tsx`
- Modify: `packages/client/dsh-invest-executor-session-ui/src/ChatView.tsx`
- Test: `packages/dsh-invest/tests/client/executor-session-page-view.spec.tsx`, `packages/client/dsh-invest-executor-session-ui/tests/content.spec.tsx`

**Interfaces:**
- Consumes: `createExecutorHistoryStore` from Task 4; `readExecutorSessionHistory` from Task 3.
- Produces:
  - `ChatViewProps` adds `activity: readonly ActivityEventView[]` and `history: ExecutorHistorySnapshot & { loadOlder; consumeOlder; retry }`; removes `pageSize` and local slice behavior.
  - `buildChatRows(view, t, selectedAccountIds, activity = view.activity)` so tests and ChatView can render the window.
  - Page creates one store per `executorSessionId`, initializes it from the first `readExecutorSessionView`, merges SSE `view/replace`/`view/patch`, and passes the snapshot/handlers to ChatView. The store is not recreated on ChatView mount.
- Rules: ChatView renders `activity` exactly as loaded; no `visibleCount`; if `activity` is empty, keep the existing fallback session-status/fills path. Tab switch must remount ChatView without fetching; the page-level store supplies the same window.

- [ ] **Step 1: Write the failing test**

```tsx
it('passes the page history window into ChatView and keeps it after remount', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(pagedSessionView), { status: 200 })));
  // pagedSessionView: the existing sessionView fixture with 51 activity rows and matching history meta.
  const page = mount(<ExecutorSessionPageView params={params()} back={() => {}} t={t} />);
  await flush(async () => { await Promise.resolve(); });
  expect(page.queryAll('[data-chat-row]')).toHaveLength(51); // host window, not 8
  page.unmount();
  const again = mount(<ExecutorSessionPageView params={params()} back={() => {}} t={t} />);
  await flush(async () => { await Promise.resolve(); });
  expect(again.queryAll('[data-chat-row]')).toHaveLength(51);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/executor-session-page-view.spec.tsx`
Expected: FAIL — ChatView still receives the full view / local 8 rows.

- [ ] **Step 3: Wire the store and change ChatView props**

Create the store with a `useMemo`/ref keyed by session id; subscribe with `useSyncExternalStore`; update it from `readExecutorSessionView` and both SSE callbacks. Pass `activity`/`history` into `SessionShell` → `ChatView`. Remove `visibleCount`, `pageSize`, local sentinel auto-load, and `loadEarlier` local slicing from ChatView; leave the data-driven render and fold logic for Tasks 6–7.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest exec vitest run tests/client/executor-session-page-view.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/dsh-invest/src/client/executor-session-page.tsx packages/client/dsh-invest-executor-session-ui/src/ChatView.tsx packages/dsh-invest/tests/client/executor-session-page-view.spec.tsx
git commit -m "feat(executor): feed ChatView from the paged history store"
```

---

### Task 6: History control, prefetch, anchor, back-to-bottom

**Files:**
- Create: `packages/client/dsh-invest-executor-session-ui/src/chat-history-scroll.ts`
- Modify: `packages/client/dsh-invest-executor-session-ui/src/ChatView.tsx`
- Modify: `packages/client/dsh-invest-executor-session-ui/src/styles.ts`
- Modify: `packages/client/dsh-invest-executor-session-ui/src/i18nZh.ts`, `i18nEn.ts`
- Test: `packages/client/dsh-invest-executor-session-ui/tests/chat-history-scroll.spec.ts`, `tests/content.spec.tsx`

**Interfaces:**
- Produces:
  - `HISTORY_PREFETCH_SCREENS = 2`, `HISTORY_SAMPLE_MS = 500`;
  - `shouldPrefetchHistory(distance: number, viewport: number): boolean`;
  - `ChatAnchor { key: string; offset: number }`, `captureChatAnchor(scroller: HTMLElement): ChatAnchor | null`, `restoreChatAnchor(scroller: HTMLElement, anchor: ChatAnchor): boolean`;
  - UI states `more | loading | processing | error | start` from history status + input hold; event-count copy keys:
    - `executor.chat.history.more`: `已加载 {loaded} / {total} 条事件 · 向上滚动加载更早`
    - `executor.chat.history.loading`: `正在加载更早…`
    - `executor.chat.history.processing`: `松开后继续加载更早`
    - `executor.chat.history.error`: `加载更早失败 · 重试`
    - `executor.chat.history.start`: `已到最早 · 共 {total} 条事件`
    - `executor.chat.newEvents`: `{count} 条新事件 · 回到底部`
  - English values: `Loaded {loaded} / {total} events · Scroll up for older`, `Loading older…`, `Release to load older`, `Couldn't load older · Retry`, `Start of history · {total} events`, `{count} new events · Back to bottom`. Both dictionaries must satisfy `DictKey`.
  - ChatView markup: `[data-chat-history]` control with five state spans, `[data-chat-history-sentinel]`, `[data-chat-anchor-key]` on rows/folds/turn controls, `[data-chat-new-events]` button.
- Rules: request when `distance <= 2 * viewport`; sample at 500ms and on content/size changes; one page in flight; if pointer/touch is down, retain page and show `processing`; explicit click consumes immediately; error stops auto retries until retry/scroll gesture; new live events while not following increment `newEvents`, bottom button scrolls/follows and clears; semantic anchor captures first visible row below the control, falls back to the first row.

- [ ] **Step 1: Write the failing test**

```ts
it('prefetches only inside two viewports and anchors the first visible row', () => {
  expect(shouldPrefetchHistory(180, 100)).toBe(true);
  expect(shouldPrefetchHistory(201, 100)).toBe(false);
  const anchor = captureChatAnchor(document.querySelector('[data-chat]') as HTMLElement);
  expect(anchor?.key).toBe('row:visible');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/chat-history-scroll.spec.ts`
Expected: FAIL — helpers missing.

- [ ] **Step 3: Implement helpers and wire ChatView**

Add `data-chat-anchor-key` to row/fold/turn wrappers (`row:<id>`, `fold:<key>`, `turn:<key>`). Capture before `loadOlder`, restore after the store publishes; when a group is collapsed use its header key, when expanded use its first visible member. Add scroll/touch/pointer listeners for the 500ms sample and held-page state. Add the five-state control and the bottom `N 条新事件` button. Preserve the loaded window on mode/filter changes; do not reset visible count.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/chat-history-scroll.spec.ts tests/content.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-session-ui/src/chat-history-scroll.ts packages/client/dsh-invest-executor-session-ui/src/ChatView.tsx packages/client/dsh-invest-executor-session-ui/src/styles.ts packages/client/dsh-invest-executor-session-ui/src/i18nZh.ts packages/client/dsh-invest-executor-session-ui/src/i18nEn.ts packages/client/dsh-invest-executor-session-ui/tests/chat-history-scroll.spec.ts packages/client/dsh-invest-executor-session-ui/tests/content.spec.tsx
git commit -m "feat(executor): prefetch history with semantic anchors"
```

---

### Task 7: Turn-scoped fold model

**Files:**
- Create: `packages/client/dsh-invest-executor-session-ui/src/chat-fold.ts`
- Modify: `packages/client/dsh-invest-executor-session-ui/src/ChatView.tsx`
- Test: `packages/client/dsh-invest-executor-session-ui/tests/chat-fold.spec.ts`, `tests/content.spec.tsx`

**Interfaces:**
- Produces:
  - `ChatFoldCategory = 'market' | 'order' | 'fill' | 'account' | 'agent' | 'system' | 'error'`;
  - `ChatProcessGroup { key: string; rows: readonly ChatRow[]; categories: readonly { category; count }[] }`;
  - `ChatTurnFold { key: string; turnKey: string; control: ChatRow; closed: boolean; groups: readonly ChatProcessGroup[] }`;
  - `buildTurnFolds(rows: readonly ChatRow[], mode: ChatMode): readonly ChatTurnFold[]`;
  - `stableGroupKeys(previous: readonly ChatTurnFold[], next: readonly ChatTurnFold[]): Map<string, string>` — reuse an old key when its members are a contiguous suffix of the new group;
  - `shouldDeferAutoFold(active: Element | null, foldRoot: Element | null): boolean` — true when the focused element is inside the fold;
  - `reduceFoldState(state, action)` with actions `toggle-turn`, `toggle-group`, `reset-turn`, `reset`; state is `{turns: Record<string, boolean>; groups: Record<string, boolean>}`.
- Rules: group only within a Turn; `turn/end` closes the turn; error/approval/user-action/high rows terminate a group and remain outside; category summary uses event/row kind, no raw event names; control is the merged turn row; group keys stable on prepend; default a closed turn folded unless the user opened it.

- [ ] **Step 1: Write the failing test**

```ts
it('keeps one stable group key when an older page extends its front', () => {
  const before = foldOfGroup('turn:1', [row('b'), row('c')]);
  const after = foldOfGroup('turn:1', [row('a'), row('b'), row('c')]);
  const keys = stableGroupKeys([before], [after]);
  expect([...keys.values()]).toEqual([before.groups[0].key]);
});

it('defers automatic closing while keyboard focus is inside the fold', () => {
  const root = document.createElement('div');
  const member = document.createElement('button');
  root.append(member);
  expect(shouldDeferAutoFold(member, root)).toBe(true);
  expect(shouldDeferAutoFold(document.body, root)).toBe(false);
});

it('folds a closed turn and keeps an approval outside it', () => {
  const folds = buildTurnFolds([turnStart, processA, approval, processB, turnEnd], 'balanced');
  expect(folds[0].closed).toBe(true);
  expect(folds[0].groups).toHaveLength(2);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/chat-fold.spec.ts`
Expected: FAIL — module missing.

- [ ] **Step 3: Implement the pure fold model**

Track the active `turnKey` from turn rows; collect foldable rows into groups; flush at turn end, approval/user/error/high rows; category counts from `ChatRow.kind/event`; key groups `process:<turnKey>:<firstRowId>` then reconcile via suffix reuse. Implement the reducer without React.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/chat-fold.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-session-ui/src/chat-fold.ts packages/client/dsh-invest-executor-session-ui/tests/chat-fold.spec.ts
git commit -m "feat(executor): add turn-scoped fold model"
```

---

### Task 8: Fold controls, auto-fold, and transition

**Files:**
- Modify: `packages/client/dsh-invest-executor-session-ui/src/ChatView.tsx`
- Modify: `packages/client/dsh-invest-executor-session-ui/src/styles.ts`
- Modify: `packages/client/dsh-invest-executor-session-ui/src/i18nZh.ts`, `i18nEn.ts`
- Test: `packages/client/dsh-invest-executor-session-ui/tests/content.spec.tsx`

**Interfaces:**
- Consumes: `ChatTurnFold`, `reduceFoldState`, `stableGroupKeys` from Task 7; semantic anchor from Task 6.
- Produces:
  - Turn control button `[data-chat-turn-control]` with `aria-expanded`, center-divider markup `第 N 轮 · 完成 · K 组过程`, chevron.
  - Group header button `[data-chat-fold-header]` with category summary `行情 2 · 成交 1`, chevron, `aria-expanded`.
  - Copy keys: `executor.chat.turnControl` (`第 {turn} 轮 · {status} · {groups} 组过程` / `Turn {turn} · {status} · {groups} process groups`) and `executor.chat.foldCategory.market|order|fill|account|agent|system|error` (`行情/订单/成交/账户/Agent/系统/错误` / `Market/Order/Fill/Account/Agent/System/Error`).
  - Fold state Map persisted in ChatView/page store; `turn/end` closes a turn unless manually opened; focus guard; manual close focuses control; auto close resets inner groups; height/opacity transition 180ms; reduced motion 0.
  - Non-process rows (approval/user/error/high) render outside the fold.

- [ ] **Step 1: Write the failing test**

```tsx
it('auto-folds a completed turn, preserves a manual group open state, and keeps approvals visible', () => {
  const chat = mount(<ChatView view={viewWithClosedTurn} mode="balanced" onMode={() => {}}
    activity={viewWithClosedTurn.activity} history={historyStub} />); // historyStub: { ...window, status:'idle', loadOlder: vi.fn(), consumeOlder: () => false, retry: vi.fn() }
  expect(chat.query('[data-chat-turn-control]')?.getAttribute('aria-expanded')).toBe('false');
  act(() => chat.query<HTMLButtonElement>('[data-chat-turn-control]')!.click());
  expect(chat.query('[data-chat-fold-header]')).not.toBeNull();
  expect(chat.query('[data-approval-thread]')).not.toBeNull();
  const member = chat.query<HTMLButtonElement>('[data-chat-fold-header]')!;
  member.focus();
  // The pure shouldDeferAutoFold test owns the defer rule; this asserts the DOM control stays focusable.
  expect(document.activeElement).toBe(member);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/content.spec.tsx`
Expected: FAIL — turn control/fold header missing.

- [ ] **Step 3: Implement controls and motion**

Render turn control as a centered `<button>`; keep existing divider styling. Render group headers only when the turn is open. Use `useLayoutEffect` to capture/restore anchor around state changes; guard focus by checking `activeElement` and moving focus on manual close. Add CSS grid `grid-template-rows` transition for fold bodies; set `data-chat-fold-open` for tests.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/content.spec.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/client/dsh-invest-executor-session-ui/src/ChatView.tsx packages/client/dsh-invest-executor-session-ui/src/styles.ts packages/client/dsh-invest-executor-session-ui/src/i18nZh.ts packages/client/dsh-invest-executor-session-ui/src/i18nEn.ts packages/client/dsh-invest-executor-session-ui/tests/content.spec.tsx
git commit -m "feat(executor): auto-fold turns with stable controls"
```

---

### Task 9: Real-page e2e and docs

**Files:**
- Create: `e2e/trading/36-chat-history.spec.ts`
- Modify: `e2e/trading/helpers.ts` only if the existing `seedJsonlSession` needs a `seedChatHistorySession` wrapper.
- Modify: `packages/dsh-invest/src/client/pages` not needed.
- Docs: `packages/client/dsh-invest-executor-session-ui/README.md` and `AGENTS.md` line for history/fold semantics.

**Interfaces:**
- Consumes all previous tasks.
- Test plan: use `seedJsonlSession` (not `/trading/sessions`, which currently 404s the JSONL page) and open the session page. Generate **at least 60 events across 3+ turns** using the session action route or a deterministic JSONL append helper; assert:
  - initial status shows `已加载 X / Y 条事件` with X < Y;
  - scrolling within two screens triggers one loading state, then loaded count grows exactly one page;
  - first visible row stays at the same screen Y after prepend (measure `getBoundingClientRect().top`);
  - loading all pages reaches `已到最早 · 共 Y 条事件`;
  - a completed turn auto-folds, expanding shows group headers, collapsing preserves approval outside;
  - switch to Trajectory and back restores the loaded count and scroll anchor;
  - error/no-progress path shows `加载更早失败 · 重试` (inject a bad history response or abort the history route).
- Screenshots: `chat-history-more.png`, `chat-history-loaded.png`, `chat-turn-folded.png`, `chat-history-restored.png`.
- The e2e must not depend on the old `35-chat-rich.spec.ts` seed; that story remains the card smoke test.

- [ ] **Step 1: Write the failing e2e**

```ts
test('US-36 对话历史分页、预取、折叠与恢复', async ({ page }, testInfo) => {
  const seeded = await seedJsonlSession(page, 'Chat History E2E', 'e2e-chat-history');
  await appendChatHistoryEvents(seeded, 60, 3); // deterministic fixture helper
  await openExecutorSessionPage(page, seeded.executorSessionId);
  await expect(page.locator('[data-chat-history]')).toContainText(/已加载\s+\d+\s+\/\s+\d+\s+条事件/);
  // ...scroll/anchor/fold/restore assertions and screenshots
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `DSH_E2E_PATH=e2e/trading/36-chat-history.spec.ts pnpm run e2e:run`
Expected: FAIL — history control/route missing.

- [ ] **Step 3: Add the deterministic fixture helper and finish the story**

`appendChatHistoryEvents` must write valid Session-format events into the seeded JSONL session before the page opens, or drive the real `session.create`/`trade.place` action route until 60 events exist. Prefer the action route when it can reach 60 deterministically; otherwise document the JSONL helper and validate seq continuity. Do not add a production-only seed route.

- [ ] **Step 4: Run e2e to verify it passes**

Run: `DSH_E2E_PATH=e2e/trading/36-chat-history.spec.ts pnpm run e2e:run`
Expected: PASS and four screenshots.

- [ ] **Step 5: Run focused build/tests**

Run: `pnpm --filter dsh-invest run build && pnpm --filter dsh-invest-executor-session-ui exec vitest run tests/content.spec.tsx tests/chat-history-scroll.spec.ts tests/chat-fold.spec.ts`
Expected: build PASS; tests PASS.

- [ ] **Step 6: Commit**

```bash
git add e2e/trading/36-chat-history.spec.ts e2e/trading/helpers.ts packages/client/dsh-invest-executor-session-ui/README.md
git commit -m "test(executor): cover real chat history paging and folding"
```

---

## Self-Review

- **Spec coverage:** host turn-aligned pages, snapshot/SSE tail, history route, page store, prefetch, states, anchor, back-to-bottom, turn-scoped fold, stable keys, focus/motion, tab-switch persistence, and e2e all have a task.
- **Dependency order:** Task 1 → 2 → 3 → 4 → 5 → 6/7 → 8 → 9. Task 7 can run in parallel with Task 6 after Task 5.
- **Type consistency:** `ExecutorHistoryWindow`/`ExecutorHistoryPage`/`ExecutorHistoryRequest` defined in Task 1 and consumed unchanged; `ExecutorHistorySnapshot` adds UI-only `status/error`; `ChatTurnFold`/`ChatProcessGroup` names are used consistently in Task 8.
- **Review focus tests:** live merge (Task 4), cap split/anchor (Tasks 1/6), failure/no-progress (Tasks 4/6), focus/auto-fold (Task 8), tab switch (Tasks 5/6/9).
- **Known blockers to resolve during execution:** the current `seedJsonlSession` path is the only valid e2e session seed; the old `/trading/sessions` seed 404s the JSONL page. Do not use `35-chat-rich.spec.ts` as the history fixture.
