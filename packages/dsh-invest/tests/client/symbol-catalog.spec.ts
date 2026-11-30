import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createSymbolCatalogApi,
  SYMBOLS_CLIENT_MAX,
  SYMBOLS_PAGE_LIMIT,
} from '../../src/client/symbol-catalog.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** 按 offset 返回一页;记录请求过的 URL。 */
function stubPages(pageOf: (offset: number) => { symbols?: unknown[]; nextOffset?: number | null }): string[] {
  const urls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    urls.push(input);
    const offset = Number(new URL(input, 'http://x').searchParams.get('offset') ?? 0);
    return { ok: true, json: async () => pageOf(offset) };
  }));
  return urls;
}

describe('createSymbolCatalogApi.symbols', () => {
  it('沿 nextOffset 翻页,拼成一份列表', async () => {
    const urls = stubPages((offset) => (offset === 0
      ? { symbols: [{ ticker: 'A' }], nextOffset: 1 }
      : { symbols: [{ ticker: 'B' }], nextOffset: null }));
    const rows = await createSymbolCatalogApi().symbols('binance');
    expect(rows.map((row) => row.ticker)).toEqual(['A', 'B']);
    expect(urls).toHaveLength(2);
    expect(urls[0]).toContain(`limit=${SYMBOLS_PAGE_LIMIT}`);
    expect(urls[0]).toContain('offset=0');
    expect(urls[1]).toContain('offset=1');
  });

  it('旧宿主没有 nextOffset:一次请求后停下', async () => {
    const urls = stubPages(() => ({ symbols: [{ ticker: 'A' }] }));
    const rows = await createSymbolCatalogApi().symbols('binance');
    expect(rows).toHaveLength(1);
    expect(urls).toHaveLength(1);
  });

  it('翻到客户端上限就停,不会把十几万行全拉下来', async () => {
    const urls = stubPages((offset) => ({
      symbols: [{ ticker: `T${String(offset)}` }],
      nextOffset: offset + SYMBOLS_PAGE_LIMIT,
    }));
    await createSymbolCatalogApi().symbols('polymarket');
    expect(urls.length).toBe(SYMBOLS_CLIENT_MAX / SYMBOLS_PAGE_LIMIT);
  });

  it('每行剥成 ticker/market/description/type', async () => {
    stubPages(() => ({
      symbols: [{ ticker: 'BTCUSDT', market: 'linear-usdt', description: 'BTC / USDT', type: 'crypto', mintick: 0.1 }],
      nextOffset: null,
    }));
    const [row] = await createSymbolCatalogApi().symbols('binance');
    expect(row).toEqual({ ticker: 'BTCUSDT', market: 'linear-usdt', description: 'BTC / USDT', type: 'crypto' });
  });
});
