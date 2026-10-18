# Watchlist Professional UI — Implementation Plan

> **Spec:** no separate spec file. The binding requirements are the four independent reviews of
> `.tmp/dsh-real-provider3.png` (design critique, finance-data UX review, UI-systems/a11y review,
> release-gate audit) plus the current plugin code. Where the reviews disagree, the release gate wins;
> where a review asks for data the real provider does not have, remove the surface instead of faking it.

**Goal:** turn the watchlist panel from a vendor-grid demo into a dense, trustworthy professional
trading panel inside the DSH right sidebar and the `watchlist:table` workbench window.

**Non-goals:** no new data providers, no trading actions, no worktree/branch (repo policy is main),
no copying the standalone demos, no fake L2/order-book data, no new dependencies.

## Global Constraints

- Every top-level selector starts with `.dsh-invest-watchlist-`; all colors use host-declared tokens
  with fallbacks or the explicit `--wl-*` palette. Never use `--dsw-alias-brand-primary` as a fill.
- Grid theme variables must land on `.hcg-container` / `.hcg-theme-default`, not only the outer div.
- Dense terminal geometry: header 28px, rows 32px (compact 26px), numeric cells 11.5–12px
  `font-variant-numeric: tabular-nums`, never ellipsize a price/percent/amount.
- At the default sidebar width (~500px) no visible header may be cut mid-word; all columns stay
  reachable through the column menu. Below 560px the group rail is replaced by a group selector.
- No duplicate text in a row: if name === code, render the symbol once and use the second line for
  venue (`BINANCE · BTCUSDT`). No fake order book; derived data is labelled and not the default tab.
- Every new user-visible string exists in `i18nZh.ts` and `i18nEn.ts` with identical keys/placeholders.
- Tests import `src/**`; run focused tests while iterating and `pnpm --filter dsh-invest-watchlist run check:all`
  before each task commit. Do not commit other agents' files.
- Real-data check after the final task: `dsh web`, add `BTCUSDT`, dark and light theme screenshots;
  no console errors; no white grid slab; price/chg fully visible and colored.

---

## Task 1: Dense, trustworthy table rendering

**Files:** `src/client/grid.ts`, `src/client/columns.ts`, `src/client/query.ts`,
`src/client/components/grid-table.tsx`, `src/client/components/watchlist-surface.tsx` (column width hook only),
`src/client/styles.ts`, `tests/client/grid.spec.ts`, `tests/client/surface.spec.tsx`.

**Problem:** price/pct are truncated; up/down colors never reach cells; price color reads the wrong
data key; `amount`/`turnover`/`vr` formatters re-parse pre-formatted strings and always render `—`;
two-line name/code repeats the ticker; 9 fixed columns overflow the 500px panel.

**Implement:**

1. `grid.ts`:
   - `cells.style()`: read `this.value` numerically (Grid passes strings); color `price` by the row's
     `pct` value from the **visible** pct column (`row.data['pct']`, not `__pct`) and `pct`/`chg` by
     their own sign. Zero is flat. Use a single `signOf()` helper.
   - Format price/percent/change once, from numbers: price precision `>=1000 → 2`, `>=1 → 2`,
     `<1 → 4` decimals; thousands separators (`81,491.04`); percent `+0.15%`/`-0.15%`; flat `0.00%`.
   - `amount`/`turnover`/`vr`: push raw numbers (no pre-formatting), format with `Intl.NumberFormat`
     compact notation in `grid.ts` (locale-aware); absent values are `—`. Do not use Chinese 亿/万 in English.
   - Name cell: encode `name \u0000 code \u0000 market`; if `name === code` render the symbol once as
     line 1 and `MARKET` as line 2; otherwise name + `CODE · MARKET`. Never repeat the same string twice.
   - Column defs: right-align numeric cells and their headers; set min widths
     (`name 148, price 92, pct 80, chg 84, amount 96, turnover 72, vr 60, spark 88, status 56`);
     disable Grid's own sorting (`sorting.enabled: false`) so the surface remains the single sort authority.
2. `columns.ts`: built-in defaults — `amount`, `turnover`, `vr` start hidden (the feed has no
   turnover/VR and only an approximated amount); name/price/pct/chg/spark/status start visible.
3. Responsive width tiers (surface): measure the **table column** with `ResizeObserver`; derive
   `maxPriority` from available width and filter visible columns by priority:
   name 0, price 1, pct 2, spark 3, chg 4, status 5, amount 6, turnover 7, vr 8, injected 4.
   Tiers: `<430px` priorities ≤3; `<560px` ≤5; else all. User view visibility still wins; auto-hidden
   columns are reachable from the column menu (menu keeps all columns).
   Do not persist auto-hidden state back into `view`.
4. `styles.ts`: `.hcg-table td` min-width/nowrap; numeric header alignment; sticky first column
   (`position: sticky; left: 0; background` matching surface); horizontal scroll on the table viewport
   (`overflow: auto`), never `overflow: hidden`; ensure selected/hover rules survive.

**Acceptance:**
- At 500px width, the first screen shows symbol/price/pct/spark with no clipped header and no clipped
  number; at 700px chg/status appear; all 9 columns reachable via the menu.
- `BTCUSDT 81,491.04 -0.15%` renders complete and colored (red-up in zh, green-up in en; flat neutral).
- Name cell for BTCUSDT shows `BTCUSDT` + `BINANCE · BTCUSDT` (no duplicated plain ticker).
- `amount` from real feed volume×price renders when the column is enabled, formatted per locale;
  turnover/vr render `—` and are hidden by default.
- New/updated tests cover formatter output, sign coloring, name dedupe, default visibility, tier filter.

---

## Task 2: One chrome, one status line

**Files:** `src/client/components/watchlist-surface.tsx`, `src/client/styles.ts`,
`src/client/i18nZh.ts`, `src/client/i18nEn.ts`, `tests/client/surface.spec.tsx`.

**Problem:** 8 equal-weight buttons wrap into two rows; duplicate title (`自选` tab + inner title);
count repeated in status/footer/group meta; import/export/reset are peers of refresh; no venue,
live/stale, or age context; primary CTA was invisible (baseline fixed, keep the explicit accent).

**Implement:**

1. Remove the inner `surface.title` heading. One 32px toolbar row:
   - search input (flex, min 140px);
   - group selector `<select>` at <560px (reuse groups; hidden when rail is visible);
   - refresh icon button (28×28, `aria-label`, title) + columns icon button + `⋯` more button.
2. Overflow menu (anchored under `⋯`, closes on Escape/outside click/selection) contains:
   `在投资工作台打开`, `导入 JSON…`, `导出 JSON`, `重置自选…`. Remove those buttons from the toolbar.
   Keep `列` as a popover opened by the columns icon; keep the existing width/visibility controls.
3. Meta/status line under the toolbar (one line, 11px, muted, truncates gracefully):
   `● 实时 · 3 只 · 均 -0.65% · BINANCE · 23:02:17`
   - `实时` when ready + quotes + not stale; `缓存` when stale; `等待行情` when no quotes;
     `模拟` only if a quote source self-identifies. Use `--wl-live` / `--wl-warn` dots.
   - Average pct labelled `均`/`Avg`; venue from quote `market`; update time from `lastUpdated`.
4. Remove the duplicate count from the footer and the duplicate `全部` group row when it equals the
   only group; footer keeps only `Powered by Highcharts Grid Lite` (11px muted; no second logo).
5. Collapse the empty detail state to a 28px hint bar (`surface.selectHint`), not a 96–46% band.
6. i18n: add `chrome.live`, `chrome.cached`, `chrome.waiting`, `chrome.avg`, `chrome.more`,
   `chrome.openWindow`, `chrome.import`, `chrome.export`, `chrome.reset`, `chrome.columns`,
   `chrome.refresh`, `surface.addPlaceholder` (symbols), `surface.addHint`; remove dead keys only if
   no other usage. Both dictionaries identical.
7. Menu/popover z-index above grid; click outside closes both; focus returns to trigger on Escape.

**Acceptance:**
- At 500px, only one control row is visible above the table; no `列/↑/立即刷新/导入/导出/重置` peers.
- Status line shows live/stale, count, average, venue, time; no duplicated count elsewhere.
- Import/export/reset/open-window all reachable from `⋯`; tests cover each dispatch.
- Empty detail is a single 28px line; no oversized blank region.
- Real browser screenshot at 1440×900 (dark) has no wrapped toolbar and no clipped button labels.

---

## Task 3: Real quote fields and an honest detail panel

**Files:** `src/shared/watchlist.ts` (quote type only), `src/host/watchlist/feed-quotes.ts`,
`src/client/components/detail-panel.tsx`, `src/client/components/watchlist-surface.tsx`,
`src/client/query.ts`, `src/client/i18n*.ts`, `tests/host/watchlist/feed-quotes.spec.ts`,
`tests/client/detail.spec.tsx`.

**Problem:** `price` is the last daily close but the UI says 最新价; the detail panel's default tab is a
synthetic five-level order book labelled "for UI verification only"; no open/high/low/volume; status
always `正常`; stale is computed against the bar time.

**Implement:**

1. Extend `WatchlistQuote` (optional, additive) with `open? high? low? volume? market?` (market
   already exists) and fill from the last daily bar in `feed-quotes.ts`:
   `open/high/low = last bar`, `volume = last.volume` (base volume), `amount = volume * price` when
   volume is present. Keep `spark` = 48 hourly closes.
2. Status semantics: `stale = fetchedAt - asOf > refreshSec*2` (or 10s floor); expose `asOf`/`stale`
   to the row status column: `实时` / `延迟` / `过期` / `无行情` / `模拟`; do not call every quote `正常`.
   Label `最新价` as `最新` for live bars; if the last daily bar is closed, keep the price but the
   detail shows `收盘 · 截至 HH:mm`.
3. Detail panel:
   - Default tab becomes `概览/Overview`; remove the synthetic five-level book tab and its derivation
     entirely (no `detail.simulated` book copy). Keep `分时` and `日 K` derived views, labelled as
     derived when needed.
   - Overview: venue badge, large price, signed pct/chg, rows for 前收/开盘/最高/最低/成交量/成交额/
     更新时间; missing values render `—`.
   - Header shows `TICKER` + `VENUE · TICKER`, not the same string twice; action buttons (pin/remove)
     compact and labelled.
   - Empty/unselected state is handled by Task 2 (28px hint), not a fake book.
4. `query.ts` aggregates: label as `均` (mean), exclude stale quotes from the average (or show
   `—` when none fresh); one `signOf` for color; format avg to 2 decimals.
5. Tests: feed quote fills OHLC/volume/amount and stale by refresh interval; detail overview renders
   real values; no synthetic book; missing fields `—`; status strings zh/en parity.

**Acceptance:**
- Real BTCUSDT detail shows venue, last/prev/open/high/low/volume/amount/time; no fake L2.
- No `模拟数据` label on real quotes; status is `实时` (or `延迟` when stale), not `正常`.
- `quote.amount` equals volume×price (± rounding) in the host test.
- Detail works when a quote is missing (all fields `—`, no crash).

---

## Task 4: Interaction, sorting, keyboard, and narrow layout

**Files:** `src/client/components/grid-table.tsx`, `src/client/components/watchlist-surface.tsx`,
`src/client/components/context-menu.tsx`, `src/client/styles.ts`,
`tests/client/surface.spec.tsx`, `tests/client/grid.spec.ts`, `tests/client/context-menu.spec.tsx`.

**Problem:** Grid header sorting and surface sorting are two authorities; after Grid sorts, row-index
selection opens the wrong instrument. Headers are inert. Right-click does not select the row, so
Delete can remove another row. Arrow keys move selection without focus/scroll; Shift+F10 opens at a
hardcoded position. Column width writes per keystroke. Focus is invisible.

**Implement:**

1. Single sort authority: Grid `sorting.enabled:false`; header click reads `th[data-column-id]`,
   maps to the column kind, calls `onSort(kind)`; surface toggles `view.sort` (`desc` default,
   toggle asc/desc) and passes the current sort back. Add `aria-sort` (`ascending`/`descending`/`none`)
   and a visible caret (`▲/▼`) via a header class. Never let Grid reorder rows.
2. Selection correctness: attach a click handler that resolves the instrument by the row's stable
   `data-row-id`/item id (not a positional index) or ensure the Grid never sorts; right-click selects
   the row before opening the menu; Delete operates on the selected id only.
3. Keyboard: Arrow/Home/End move selection and call `scrollIntoView({block:'nearest'})`; `Escape`
   closes menus and returns focus to the grid; `Shift+F10` opens the menu anchored at the selected
   row's bounding rect; menu supports ArrowUp/Down/Enter/Escape and viewport clamping.
4. Column width input: local draft state, commit on blur/Enter (one `store.setView`), Escape cancels;
   empty value does not write 0/40.
5. Responsive: below 560px hide the group rail and show the group `<select>` from Task 2; at <400px
   hide the search placeholder/secondary controls but keep search icon.
6. CSS: `:focus-visible` ring on buttons/inputs/rows/menu items; selected row left bar; reachable
   horizontal scrollbar (thin) for the table.

**Acceptance:**
- Header click on 涨跌幅 sorts by pct and shows `aria-sort=descending` + caret; clicking a row after
  sorting selects the visible instrument (test with mocked Grid DOM row ids).
- Right-click + Delete deletes the right-clicked row.
- Arrow keys move and keep the selected row in view; Escape restores focus; shift+F10 menu stays in viewport.
- Width edit commits once (spy), Escape restores the old width.
- Narrow (<560px) shows a group select and no clipped group rail; keyboard tab order is search → refresh
  → columns → more → grid → add.

---

## Task 5: Real-browser polish and regression evidence

**Files:** no production changes unless verification finds a defect; may add
`tests/client/layout.spec.ts` or documentation in `README.md`.

**Implement:** run `dsh web`, add `binance:BTCUSDT` (and `ETHUSDT`), capture light/dark/500px/700px
screenshots, verify:
- no white sheet in dark; table/header/cells match host tokens; no console/page errors;
- price/chg complete and colored; name/venue not duplicated; status live; detail overview values real;
- toolbar one row; all utility actions in `⋯`; empty detail 28px;
- keyboard selection, header sort, right-click delete on the correct row (manual).
Update README screenshots/limits if the detail/status semantics changed.

**Acceptance:** screenshots exist under `.tmp/` (not committed) and a short evidence block in the
task report; plugin `check:all` green; no regression in the 10k-row count (<60 rendered rows).

---

## Execution Order

Task 1 → Task 2 → Task 3 → Task 4 → Task 5. Tasks 2–4 touch `watchlist-surface.tsx` and `styles.ts`;
execute sequentially and rebase mentally on the previous task's interfaces. Do not dispatch two
implementers at once.
