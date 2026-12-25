import { describe, expect, it } from 'vitest';
import { marketKey } from 'dsh-invest/identity';
import { catalogRowsOf, finnhubCatalogFacet } from '../src/host/catalog.ts';
import { envAuth, openGate, portOf } from './helpers.ts';

const BASE = 'https://example.test/api/v1';

describe('catalogRowsOf', () => {
  it('去重、丢坏代码、ETP 标成 etf', () => {
    const rows = catalogRowsOf([
      { symbol: 'AAPL', description: 'Apple Inc', type: 'Common Stock' },
      { symbol: 'AAPL', description: 'dup', type: 'Common Stock' },
      { symbol: 'SPY', description: 'SPDR S&P 500', type: 'ETP' },
      { symbol: 'BRK.B', description: 'Berkshire', type: 'Common Stock' },
      { symbol: ' bad symbol ', type: 'Common Stock' },
      { displaySymbol: 'MSFT', type: 'Common Stock' },
    ]);
    expect(rows).toEqual([
      { ticker: 'AAPL', description: 'Apple Inc', type: 'stock' },
      { ticker: 'SPY', description: 'SPDR S&P 500', type: 'etf' },
      { ticker: 'BRK.B', description: 'Berkshire', type: 'stock' },
      { ticker: 'MSFT', description: 'MSFT', type: 'stock' },
    ]);
  });

  it('响应不是数组时抛错，不折成空目录', () => {
    expect(() => catalogRowsOf({ error: 'nope' })).toThrow();
  });
});

describe('finnhubCatalogFacet', () => {
  it('带认证头并映射成 SymbolRow', async () => {
    const fake = portOf(() => ({ status: 200, body: [{ symbol: 'AAPL', description: 'Apple Inc', type: 'Common Stock' }] }));
    const facet = finnhubCatalogFacet({ auth: envAuth('k'), gate: openGate(), base: BASE });
    const rows = await facet.list(marketKey('stock'), fake.port);
    expect(fake.calls[0]!.headers?.['X-Finnhub-Token']).toBe('k');
    expect(fake.calls[0]!.url).toBe(`${BASE}/stock/symbol?exchange=US`);
    expect(rows).toEqual([{ ticker: 'AAPL', description: 'Apple Inc', type: 'stock' }]);
  });

  it('缺 Key 时给出配置提示', async () => {
    const facet = finnhubCatalogFacet({ auth: envAuth(undefined), base: BASE });
    await expect(facet.list(marketKey('stock'), portOf(() => ({ status: 200, body: [] })).port))
      .rejects.toThrow(/FINNHUB_API_KEY/);
  });
});

describe('Finnhub 静态目录', () => {
  const facet = finnhubCatalogFacet({ auth: envAuth('k'), gate: openGate(), base: BASE });
  const location = 'https://static2.finnhub.io/file/exchange/USf.json?Authorization=test';

  it('手动取一次签名文件，第二跳不携带 Key', async () => {
    const calls: string[] = [];
    const rows = await facet.list(marketKey('stock'), {
      async fetchJson(url, init) {
        calls.push(url);
        expect(init?.redirect).toBe('manual');
        if (calls.length === 1) {
          expect(init?.headers?.['X-Finnhub-Token']).toBe('k');
          return { status: 302, body: null, location };
        }
        expect(init?.headers).toBeUndefined();
        return { status: 200, body: [{ symbol: 'AAPL', description: 'Apple', type: 'Common Stock' }] };
      },
    });
    expect(calls).toEqual([BASE + '/stock/symbol?exchange=US', location]);
    expect(rows[0]?.ticker).toBe('AAPL');
  });

  it.each(['http://static2.finnhub.io/file/a', 'https://static2.finnhub.io.example.test/file/a',
    'https://static2.finnhub.io/other', 'https://user@static2.finnhub.io/file/a'])('拒绝 %s', async (url) => {
    const fake = portOf(() => ({ status: 302, body: null, location: url }));
    await expect(facet.list(marketKey('stock'), fake.port)).rejects.toThrow(/非预期/);
    expect(fake.calls).toHaveLength(1);
  });
});
