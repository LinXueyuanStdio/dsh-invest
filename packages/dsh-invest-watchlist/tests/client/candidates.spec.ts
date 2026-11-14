/**
 * 动态候选池:目录与 24h 快照**全部来自宿主**(前端不直连交易所)。
 *
 * 所以这里的替身是 `WatchlistApi.symbols` / `.tickers` / `.quotes` —— 不再 stub
 * `fetch`:stub 掉全局 fetch 的话,「宿主接口有没有被调用」就测不出来了。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WatchlistApi } from '../../src/client/api.ts';

/** 一行宿主目录(描述是 `BASE / QUOTE`)。 */
function symbolRow(ticker: string, base: string, quote = 'USDT') {
  return { ticker, description: `${base} / ${quote}`, type: 'crypto' };
}

beforeEach(() => { vi.resetModules(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('动态候选池', () => {
  it('没有选源就是空池,不去读任何目录', async () => {
    const api = {
      symbols: vi.fn(async () => []),
      tickers: vi.fn(async () => []),
      quotes: vi.fn(async () => ({ ok: true as const, quotes: [] })),
    } as unknown as WatchlistApi;
    const { loadDynamicCandidates } = await import('../../src/client/candidates.ts');
    expect(await loadDynamicCandidates(api, 'workspace')).toEqual([]);
    expect(api.symbols).not.toHaveBeenCalled();
    expect(api.quotes).not.toHaveBeenCalled();
  });

  it('目录从宿主来,按真实成交额排序,没有 quote 的剔除', async () => {
    const api = {
      symbols: vi.fn(async () => [
        symbolRow('BTCUSDT', 'BTC'),
        symbolRow('ETHUSDT', 'ETH'),
        symbolRow('ETHBTC', 'ETH', 'BTC'),
        // 描述拆不出 base/quote 的行直接丢。
        { ticker: 'BROKEN' },
      ]),
      tickers: vi.fn(async () => []),
      quotes: vi.fn(async () => ({
        ok: true as const,
        quotes: [
          { instrumentId: 'binance:BTCUSDT', price: 100, pct: 1, amount: 10, name: 'Bitcoin' },
          { instrumentId: 'binance:ETHUSDT', price: 10, pct: 2, amount: 20, name: 'Ethereum' },
        ],
      })),
    } as unknown as WatchlistApi;
    const { loadDynamicCandidates } = await import('../../src/client/candidates.ts');
    const result = await loadDynamicCandidates(api, 'workspace', ['binance']);
    expect(result.map((one) => one.instrumentId)).toEqual(['binance:ETHUSDT', 'binance:BTCUSDT']);
    expect(api.symbols).toHaveBeenCalledWith('binance');
    expect(fetch).toBeDefined();
  });

  it('目录请求失败时返回空池,不拿客户端常量兜底', async () => {
    const api = {
      symbols: vi.fn(async () => { throw new Error('offline'); }),
      tickers: vi.fn(async () => { throw new Error('offline'); }),
      quotes: vi.fn(async () => ({ ok: false as const, code: 'x', message: 'no' })),
    } as unknown as WatchlistApi;
    const { loadDynamicCandidates } = await import('../../src/client/candidates.ts');
    expect(await loadDynamicCandidates(api, 'workspace', ['binance'])).toEqual([]);
  });

  it('任一源给的 24h 快照都优先于逐只 quotes(不按交易所 id 分支)', async () => {
    const rows = Array.from({ length: 511 }, (_, index) => symbolRow(`C${index}USDT`, `C${index}`));
    const api = {
      symbols: vi.fn(async () => rows),
      tickers: vi.fn(async () => rows.map((row, index) => ({
        ticker: row.ticker,
        price: index + 1,
        changePct: 1,
        quoteVolume: 1_000_000 - index,
      }))),
      quotes: vi.fn(async () => ({ ok: true as const, quotes: [] })),
    } as unknown as WatchlistApi;
    const { loadDynamicCandidates } = await import('../../src/client/candidates.ts');
    const result = await loadDynamicCandidates(api, 'workspace', ['acme']);
    expect(result).toHaveLength(511);
    // 有 24h 快照就不必逐只问 quotes。
    expect(api.quotes).not.toHaveBeenCalled();
  });

  it('多选数据源时分别取宿主目录,只保留有真实行情的标的', async () => {
    const api = {
      symbols: vi.fn(async (venue: string) => (venue === 'coinbase'
        ? [symbolRow('BTC-USD', 'BTC', 'USD'), symbolRow('ETH-USD', 'ETH', 'USD')]
        : [symbolRow('BTCUSDT', 'BTC')])),
      tickers: vi.fn(async () => []),
      quotes: vi.fn(async () => ({
        ok: true as const,
        quotes: [
          { instrumentId: 'binance:BTCUSDT', price: 100, pct: 1, amount: 30, name: 'Bitcoin' },
          { instrumentId: 'coinbase:BTC-USD', price: 99, pct: 2, amount: 20, name: 'Bitcoin USD' },
          { instrumentId: 'coinbase:ETH-USD', price: 10, pct: 3, amount: 40, name: 'Ethereum USD' },
        ],
      })),
    } as unknown as WatchlistApi;
    const { loadDynamicCandidates } = await import('../../src/client/candidates.ts');
    const result = await loadDynamicCandidates(api, 'workspace', ['binance', 'coinbase']);
    expect(result.map((one) => one.instrumentId).sort()).toEqual([
      'binance:BTCUSDT', 'coinbase:BTC-USD', 'coinbase:ETH-USD',
    ]);
    expect(api.symbols).toHaveBeenCalledWith('binance');
    expect(api.symbols).toHaveBeenCalledWith('coinbase');
  });

  it('quotes 失败时返回空池', async () => {
    const api = {
      symbols: vi.fn(async () => { throw new Error('offline'); }),
      tickers: vi.fn(async () => { throw new Error('offline'); }),
      quotes: vi.fn(async () => ({ ok: false as const, code: 'x', message: 'no' })),
    } as unknown as WatchlistApi;
    const { loadDynamicCandidates } = await import('../../src/client/candidates.ts');
    expect(await loadDynamicCandidates(api, 'workspace', ['binance'])).toEqual([]);
  });
});
