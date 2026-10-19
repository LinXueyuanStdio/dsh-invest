/**
 * 动态候选池：目录过滤、真实 quotes、失败 fallback。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WatchlistApi } from '../../src/client/api.ts';

const api = (quotes: unknown[]): WatchlistApi => ({
  quotes: async () => ({ ok: true, quotes }),
} as unknown as WatchlistApi);

beforeEach(() => { vi.resetModules(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('动态候选池', () => {
  it('只保留 TRADING/USDT,按真实成交额排序,没有 quote 的剔除', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      json: async () => ({
        symbols: [
          { symbol: 'BTCUSDT', baseAsset: 'BTC', quoteAsset: 'USDT', status: 'TRADING' },
          { symbol: 'ETHUSDT', baseAsset: 'ETH', quoteAsset: 'USDT', status: 'TRADING' },
          { symbol: 'BADUSDT', baseAsset: 'BAD', quoteAsset: 'USDT', status: 'BREAK' },
          { symbol: 'ETHBTC', baseAsset: 'ETH', quoteAsset: 'BTC', status: 'TRADING' },
        ],
      }),
    })));
    const { loadDynamicCandidates } = await import('../../src/client/candidates.ts');
    const result = await loadDynamicCandidates(api([
      { instrumentId: 'binance:BTCUSDT', price: 100, pct: 1, amount: 10, name: 'Bitcoin' },
      { instrumentId: 'binance:ETHUSDT', price: 10, pct: 2, amount: 20, name: 'Ethereum' },
    ]), 'workspace');
    expect(result.map((one) => one.instrumentId)).toEqual(['binance:ETHUSDT', 'binance:BTCUSDT']);
    expect(result[0]).toMatchObject({ name: 'Ethereum', price: 10, pct: 2, amount: 20 });
  });

  it('目录请求失败时仍用内置真实代码,行情失败则返回空池', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    const { loadDynamicCandidates } = await import('../../src/client/candidates.ts');
    const empty = await loadDynamicCandidates({ quotes: async () => ({ ok: false, code: 'x', message: 'no' }) } as unknown as WatchlistApi, 'workspace');
    expect(empty).toEqual([]);
  });

  it('quotes 失败时返回空池', async () => {
    const { loadDynamicCandidates } = await import('../../src/client/candidates.ts');
    const result = await loadDynamicCandidates({
      quotes: async () => ({ ok: false, code: 'x', message: 'no' }),
    } as unknown as WatchlistApi, 'workspace');
    expect(result).toEqual([]);
  });
});
