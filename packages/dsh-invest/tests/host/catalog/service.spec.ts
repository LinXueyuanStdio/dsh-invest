import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createCatalogService } from '../../../src/host/catalog/service.ts';
import type { VenueManifest } from '../../../src/shared/invest/manifest.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function manifest(): VenueManifest {
  return {
    id: 'sse',
    display: { zh: '上交所', en: 'SSE' },
    assetClass: 'etf',
    markets: [{ family: 'etf', display: { zh: 'ETF', en: 'ETF' }, symbols: ['510050'] }],
    facets: {
      catalog: {
        caps: { names: true },
        list: async () => [{ ticker: '510050', description: '50ETF', type: 'etf' }],
      },
    },
  } as VenueManifest;
}

describe('catalog service', () => {
  it('一天内已更新的目录不会因为 provider 重新挂载而再次刷新', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'catalog-cooldown-'));
    dirs.push(dir);
    const make = () => createCatalogService({
      file: join(dir, 'catalog.sqlite'),
      archiveFile: join(dir, 'archive.sqlite'),
      fetchJsonFor: async () => (async () => ({ status: 200, body: {} })) as never,
      warn: () => {},
    });
    const first = make();
    first.registerVenue({ manifest: manifest(), marketKeys: ['etf'] });
    first.start();
    first.refresh(['sse:etf']);
    await new Promise((resolve) => setTimeout(resolve, 150));
    const asOf = first.report().slots[0]?.asOf;
    expect(asOf).toBeGreaterThan(0);
    first.close();

    const second = make();
    second.registerVenue({ manifest: manifest(), marketKeys: ['etf'] });
    second.start();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(second.report().slots[0]?.asOf).toBe(asOf);
    second.close();
  });

  it('注册 → 刷新 → 搜索', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'catalog-service-'));
    dirs.push(dir);
    const service = createCatalogService({
      file: join(dir, 'catalog.sqlite'),
      archiveFile: join(dir, 'archive.sqlite'),
      fetchJsonFor: async () => (async () => ({ status: 200, body: {} })) as never,
      warn: () => {},
    });
    service.registerVenue({ manifest: manifest(), marketKeys: ['etf'] });
    expect(service.slotForVenue('sse', 'etf')).toBe('sse:etf');
    service.start();
    expect(service.refresh(['sse:etf']).accepted).toEqual(['sse:etf']);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(service.report().slots[0]?.rows).toBe(1);
    expect(service.search({ q: '50ETF' }).rows[0]?.ticker).toBe('510050');
    service.close();
  });
});
