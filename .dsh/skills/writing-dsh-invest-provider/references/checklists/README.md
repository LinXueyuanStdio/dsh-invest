# Checklists

Use these **before** writing the first line of a provider and again before handing it off.
Each item is a yes/no; an unchecked P0 is a stop-ship, not a style note.

| File | Category | Use when |
|---|---|---|
| [`01-data-source.md`](./01-data-source.md) | history / catalog / lake / bars | any K-line data source; the "only one candle", "no history", "wrong price" family |
| [`02-manifest-lifecycle.md`](./02-manifest-lifecycle.md) | manifest, facets, caps, registration, client lifecycle | creating a venue or changing its declared capabilities |
| [`03-chart-client.md`](./03-chart-client.md) | chart discovery, symbols, sessions, contributions | a source does not appear in the chart, or you add chart UI |
| [`04-detail-snapshot-stream-execution.md`](./04-detail-snapshot-stream-execution.md) | news/profile/depth, tickers, WebSocket, trading | any facet beyond catalog/history |
| [`05-packaging-and-verification.md`](./05-packaging-and-verification.md) | package, root wiring, tests, e2e, release | every provider, before commit |

## How to use

1. Read [`../protocol.md`](../protocol.md) once; it names the files behind each claim.
2. Pick the category file(s) for what you are changing.
3. Walk the list top-to-bottom. For a P0 item, **write the test first** (the test recipe is
   usually in the item); a checklist item without a test is an opinion.
4. Run the commands in `05-packaging-and-verification.md`.
5. For a code review, use the same list and mark evidence (file:line or test name).

## Severity

- **P0** — data loss, a chart that shows wrong data, a provider that never appears, or a
  credential leak. Stop.
- **P1** — a feature silently degrades (no backfill, no session shading, a catalog that is
  missing rows). Fix before release.
- **P2** — polish/diagnostics. May be a follow-up.

## The cross-cutting invariants

These hold in every category; they are repeated where they bite:

1. **Empty is a page, not an error** unless you can prove the instrument does not exist.
2. **One page is the bars nearest `to`**, never the first bars of the window.
3. **Daily timestamps are `00:00 UTC`** for every market; intraday is the exchange-local bar
   open converted to epoch ms.
4. **`limit` is per request and is clamped to `pageSize`**; it is not the total history.
5. **No second data path / cache / state** — the egress port and the host caches are the
   only ones.
6. **A 200 is not proof** — assert bar count/time span in the real page story.
