import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { createCatalogStore, type CatalogStore } from '../../../src/host/catalog/store.ts';
import type { CatalogRow, CatalogSlotDecl } from '../../../src/shared/invest/catalog.ts';

const dirs: string[] = [];
let clock = 1_000;

function slot(): CatalogSlotDecl {
  return {
    id: 'sse:etf', venue: 'sse', market: 'etf',
    title: { zh: 'x', en: 'x' }, version: 1,
    needs: ['ticker'], cadence: { kind: 'interval', softTtlMs: 1_000 },
    retention: { softTtlMs: 1_000, hardTtlMs: 10_000, keepGenerations: 3 },
    merge: { mode: 'single' }, limits: { maxRows: 100, maxBytes: 100_000, minRows: 1 },
  };
}

function row(ticker: string): CatalogRow {
  return { ticker, market: 'etf', assetClass: 'etf', base: ticker, quote: '' };
}

function make(): { store: CatalogStore; archive: string } {
  const dir = mkdtempSync(join(tmpdir(), 'catalog-gc-'));
  dirs.push(dir);
  const archive = join(dir, 'archive.sqlite');
  return {
    store: createCatalogStore({
      file: join(dir, 'catalog.sqlite'), archiveFile: archive, now: () => clock, warn: () => {},
    }),
    archive,
  };
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  clock = 1_000;
});

describe('catalog gc', () => {
  it('冷库超过 keepGenerations 的旧代被删', () => {
    const { store, archive } = make();
    for (let i = 0; i < 6; i += 1) {
      clock += 1_000;
      store.claim('sse:etf', 'owner', 60_000, clock);
      store.commit({
        slot: slot(), owner: 'owner', source: 'provider:sse', contributors: [],
        asOf: clock, rows: [row(`T${i}`)],
      });
    }
    clock += 2 * 60 * 60_000;
    const report = store.gc(clock);
    expect(report.generations).toBeGreaterThan(0);
    const cold = new DatabaseSync(archive);
    const count = Number((cold.prepare('SELECT COUNT(*) AS n FROM generation_cold').get() as { n: number }).n);
    expect(count).toBeLessThanOrEqual(3);
    cold.close();
  });

  it('report 与 close', () => {
    const { store } = make();
    clock += 1_000;
    store.claim('sse:etf', 'owner', 60_000, clock);
    store.commit({
      slot: slot(), owner: 'owner', source: 'provider:sse', contributors: [],
      asOf: clock, rows: [row('A')],
    });
    expect(store.report().slots).toHaveLength(1);
    store.close();
    expect(store.available()).toBe(false);
    expect(() => store.close()).not.toThrow();
  });
});
