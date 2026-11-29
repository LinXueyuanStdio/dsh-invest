import { describe, expect, it } from 'vitest';
import type { EgressPort, VenueManifest } from 'dsh-invest';
import { futuManifests } from '../src/shared/manifest.ts';

/** 任何一次出站调用都失败：静态目录不该碰 port。 */
const PORT: EgressPort = {
  fetchJson() {
    throw new Error('静态目录不应发出请求');
  },
};

/** 行数下限（种子只增不减时留的余量）。 */
const FLOORS: Readonly<Record<string, number>> = {
  'futu.hk': 45,
  'futu.us': 55,
  'futu.sh': 35,
  'futu.sz': 30,
};

function acceptsOf(manifest: VenueManifest): (ticker: string) => boolean {
  const grammar = manifest.markets[0]!.symbols;
  if (typeof grammar === 'object' && 'matches' in grammar) return grammar.matches;
  const listed = grammar as readonly string[];
  return (ticker) => listed.includes(ticker);
}

describe('Futu 静态目录', () => {
  const manifests = futuManifests();

  it('四个 venue 都挂了 catalog 与展示名能力', () => {
    expect(manifests.map((manifest) => manifest.id)).toEqual(['futu.hk', 'futu.us', 'futu.sh', 'futu.sz']);
    for (const manifest of manifests) {
      expect(manifest.facets.catalog).toBeDefined();
      expect(manifest.facets.catalog!.caps.names).toBe(true);
    }
  });

  for (const manifest of manifests) {
    it(`${manifest.id}：纯静态、唯一、可匹配、有描述`, async () => {
      const rows = await manifest.facets.catalog!.list('stock', PORT);
      expect(rows.length).toBeGreaterThanOrEqual(FLOORS[manifest.id]!);

      const tickers = rows.map((row) => row.ticker);
      expect(new Set(tickers).size).toBe(tickers.length);

      const accepts = acceptsOf(manifest);
      for (const row of rows) {
        expect(row.ticker.trim()).toBe(row.ticker);
        expect(accepts(row.ticker)).toBe(true);
        expect(row.description?.trim()).not.toBe('');
        expect(['equity', 'index', 'etf']).toContain(row.type);
      }
    });
  }

  it('港股代码是 5 位前导零 + .HK', async () => {
    const rows = await futuManifests().find((manifest) => manifest.id === 'futu.hk')!.facets.catalog!.list('stock', PORT);
    for (const row of rows) expect(row.ticker).toMatch(/^\d{5}\.HK$/);
  });

  it('抽查已知代码', async () => {
    const rowsOf = async (id: string) => (await futuManifests().find((manifest) => manifest.id === id)!.facets.catalog!.list('stock', PORT)).map((row) => row.ticker);
    expect(await rowsOf('futu.hk')).toEqual(expect.arrayContaining(['00700.HK', '09988.HK']));
    expect(await rowsOf('futu.us')).toEqual(expect.arrayContaining(['AAPL.US', 'BRK.B.US']));
    expect(await rowsOf('futu.sh')).toEqual(expect.arrayContaining(['600519.SH', '688981.SH']));
    expect(await rowsOf('futu.sz')).toEqual(expect.arrayContaining(['000001.SZ', '300750.SZ']));
  });
});
