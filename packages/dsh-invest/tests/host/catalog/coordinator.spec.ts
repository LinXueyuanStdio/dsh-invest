import { describe, expect, it } from 'vitest';
import { createCatalogCoordinator } from '../../../src/host/catalog/coordinator.ts';
import { createCatalogEventHub } from '../../../src/host/catalog/events.ts';
import type { CatalogStore } from '../../../src/host/catalog/store.ts';
import type { CatalogSourceRegistry } from '../../../src/host/catalog/sources.ts';
import type { CatalogArbiter } from '../../../src/host/catalog/arbiter.ts';
import type { CatalogSlotDecl } from '../../../src/shared/invest/catalog.ts';

const slot: CatalogSlotDecl = {
  id: 'sse:etf', venue: 'sse', market: 'etf',
  title: { zh: 'x', en: 'x' }, version: 1, needs: ['ticker'],
  cadence: { kind: 'interval', softTtlMs: 1_000 },
  retention: { softTtlMs: 1_000, hardTtlMs: 10_000, keepGenerations: 3 },
  merge: { mode: 'single' }, limits: { maxRows: 100, maxBytes: 100_000, minRows: 1 },
};

function coordinator(claim: boolean) {
  const store = {
    snapshot: () => undefined,
    claim: () => claim,
    due: () => [],
    nextDueAt: () => undefined,
    gc: () => ({ generations: 0, rows: 0, bytes: 0 }),
    slot: () => undefined,
    schedule: () => {},
    record: () => {},
    commit: () => ({ generation: 1, rows: 0, digest: '', bytes: 0 }),
    report: () => ({ revision: 1, slots: [], sources: [] }),
    release: () => {},
  } as unknown as CatalogStore;
  const registry = {
    slot: () => slot,
    slots: () => [slot],
    sources: () => [],
  } as unknown as CatalogSourceRegistry;
  const arbiter = {
    order: async () => [],
  } as unknown as CatalogArbiter;
  return createCatalogCoordinator({
    store, registry, arbiter,
    events: createCatalogEventHub(),
    fetchJsonFor: async () => (async () => ({ status: 200, body: {} })) as never,
    now: () => 1_000,
    warn: () => {},
  });
}

describe('catalog coordinator', () => {
  it('租约被占时 ensureFresh 不挂死', async () => {
    const service = coordinator(false);
    await expect(service.ensureFresh('sse:etf', { maxAgeMs: 0 })).rejects.toThrow('catalog-stale');
  });
});
