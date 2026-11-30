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
  it('超过一天才允许重新刷新，比较的是数据库写入时间', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'catalog-cooldown-clock-'));
    dirs.push(dir);
    let fetches = 0;
    const make = (at: number) => createCatalogService({
      file: join(dir, 'catalog.sqlite'),
      archiveFile: join(dir, 'archive.sqlite'),
      now: () => at,
      fetchJsonFor: async () => {
        fetches += 1;
        return (async () => ({ status: 200, body: {} })) as never;
      },
      warn: () => {},
    });
    const first = make(1_000);
    first.registerVenue({ manifest: manifest(), marketKeys: ['etf'] });
    first.start();
    first.refresh(['sse:etf']);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(fetches).toBe(1);
    first.close();

    const withinDay = make(1_000 + 23 * 60 * 60_000);
    withinDay.registerVenue({ manifest: manifest(), marketKeys: ['etf'] });
    withinDay.start();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(fetches).toBe(1);
    withinDay.close();

    const afterDay = make(1_000 + 25 * 60 * 60_000);
    afterDay.registerVenue({ manifest: manifest(), marketKeys: ['etf'] });
    afterDay.start();
    afterDay.refresh(['sse:etf']);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(fetches).toBe(2);
    afterDay.close();
  });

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
