import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createCatalogStore, type CatalogStore } from '../../../src/host/catalog/store.ts';
import type { CatalogRow, CatalogSlotDecl } from '../../../src/shared/invest/catalog.ts';

const dirs: string[] = [];
const clock = 1_000;

function slot(id = 'sse:etf', venue = 'sse', market = 'etf'): CatalogSlotDecl {
  return {
    id, venue, market,
    title: { zh: id, en: id }, version: 1,
    needs: ['ticker', 'assetClass'],
    cadence: { kind: 'interval', softTtlMs: 1 },
    retention: { softTtlMs: 1, hardTtlMs: 1_000_000, keepGenerations: 3 },
    merge: { mode: 'single' },
    limits: { maxRows: 1_000, maxBytes: 1_000_000, minRows: 1 },
  };
}

function row(ticker: string, patch: Partial<CatalogRow> = {}): CatalogRow {
  return { ticker, market: 'etf', assetClass: 'etf', base: ticker, quote: '', ...patch };
}

function makeStore(): CatalogStore {
  const dir = mkdtempSync(join(tmpdir(), 'catalog-search-'));
  dirs.push(dir);
  return createCatalogStore({
    file: join(dir, 'catalog.sqlite'),
    archiveFile: join(dir, 'catalog-archive.sqlite'),
    now: () => clock,
    warn: () => {},
  });
}

function put(store: CatalogStore, decl: CatalogSlotDecl, rows: readonly CatalogRow[]): void {
  store.claim(decl.id, 'owner', 60_000, clock);
  store.commit({
    slot: decl, owner: 'owner', source: `provider:${decl.venue}`,
    contributors: [], asOf: clock, rows,
  });
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('catalog search', () => {
  it('搜索 + 游标翻页不重复', () => {
    const store = makeStore();
    put(store, slot(), [row('BTCUSDT', { base: 'BTC' }), row('ETHUSDT', { base: 'ETH' }), row('BTCUSDC', { base: 'BTC' })]);
    const first = store.search({ q: 'BTC', limit: 1 });
    expect(first.rows).toHaveLength(1);
    expect(first.total).toBe(2);
    expect(first.nextCursor).toBeDefined();
    const second = store.search({ q: 'BTC', limit: 1, cursor: first.nextCursor });
    expect(second.rows[0]?.ticker).not.toBe(first.rows[0]?.ticker);
    expect(second.nextCursor).toBeDefined();
    const third = store.search({ q: 'BTC', limit: 1, cursor: second.nextCursor });
    expect(third.rows).toHaveLength(0);
  });

  it('get 按 venue/ticker 精确命中', () => {
    const store = makeStore();
    put(store, slot(), [row('510050', { name: '50ETF' })]);
    expect(store.get({ venue: 'sse', ticker: '510050' })?.row.name).toBe('50ETF');
    expect(store.get({ venue: 'sse', ticker: 'NOPE' })).toBeUndefined();
  });

  it('iterate 按 status 过滤', async () => {
    const store = makeStore();
    put(store, slot(), [
      row('A', { status: 'trading' }),
      row('B', { status: 'halted' }),
    ]);
    const rows: CatalogRow[] = [];
    for await (const page of store.iterate('sse:etf', { status: 'trading' })) rows.push(...page);
    expect(rows.map((one) => one.ticker)).toEqual(['A']);
  });

  it('事件标题进搜索匹配列', () => {
    const store = makeStore();
    put(store, slot('polymarket:prediction', 'polymarket', 'prediction'), [
      row('1', { eventId: 'e1', eventTitle: 'Next Prime Minister of Sweden', outcomeIndex: 0 }),
      row('2', { eventTitle: 'Will it rain?' }),
    ]);
    const hit = store.search({ q: 'prime minister' });
    expect(hit.rows.map((one) => one.ticker)).toEqual(['1']);
    expect(hit.total).toBe(1);
  });

  it('stale slot 出现在 staleSlots', () => {
    const store = makeStore();
    put(store, slot(), [row('A')]);
    store.schedule('sse:etf', { state: 'stale' });
    expect(store.search({ q: '' }).staleSlots).toEqual(['sse:etf']);
  });
});
