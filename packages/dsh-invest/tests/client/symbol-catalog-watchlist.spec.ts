import { describe, expect, it } from 'vitest';
import { createSymbolCatalogApi } from '../../src/client/symbol-catalog.ts';

function response(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

describe('createSymbolCatalogApi 的自选文档', () => {
  it('读出用户的自选列表与其中的标的', async () => {
    const urls: string[] = [];
    const api = createSymbolCatalogApi({
      fetch: async (url) => {
        urls.push(String(url));
        return response(200, {
          document: {
            groups: [
              { id: 'g1', name: '核心', parentId: null, order: 0 },
              { id: 'g2', name: '科技', parentId: 'g1', order: 1, dynamic: { kind: 'filter' } },
              { id: 'g3', name: '   ', parentId: null, order: 2 },
            ],
            items: [
              { venue: 'tencent', market: 'stock', ticker: '600519', name: '贵州茅台', groupId: 'g1' },
              { venue: 'binance', ticker: 'BTC/USDT', groupId: 'g2' },
              { venue: 'missing-group', ticker: 'X', groupId: '' },
            ],
          },
        });
      },
    });
    const snapshot = await api.loadWatchlist?.();
    expect(urls).toEqual(['/dsh-invest/watchlist']);
    expect(snapshot).toEqual({
      groups: [
        { id: 'g1', name: '核心', parentId: null, order: 0 },
        { id: 'g2', name: '科技', parentId: 'g1', order: 1, dynamic: true },
        { id: 'g3', name: 'g3', parentId: null, order: 2 },
      ],
      items: [
        { venue: 'tencent', market: 'stock', ticker: '600519', name: '贵州茅台', groupId: 'g1' },
        { venue: 'binance', ticker: 'BTC/USDT', groupId: 'g2' },
      ],
    });
  });

  it('读取失败或形状不对时抛错，面板据此给可重试的错误态', async () => {
    const failed = createSymbolCatalogApi({ fetch: async () => response(503, {}) });
    await expect(failed.loadWatchlist?.()).rejects.toThrow();
    const invalid = createSymbolCatalogApi({ fetch: async () => response(200, { document: {} }) });
    await expect(invalid.loadWatchlist?.()).rejects.toThrow();
  });
});
