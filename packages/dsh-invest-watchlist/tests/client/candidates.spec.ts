/**
 * 动态候选池:目录索引与行情**全部来自宿主**(前端不直连交易所)。
 *
 * 所以这里的替身是 `WatchlistApi.catalogSearch` / `.symbols` / `.tickers` /
 * `.quotes` —— 不再 stub 全局 fetch:stub 掉 fetch 的话,「宿主接口有没有被调用」就
 * 测不出来了。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WatchlistApi } from '../../src/client/api.ts';

/** 一行目录索引。 */
function catalogRow(ticker: string, overrides: Record<string, unknown> = {}) {
  const [base = ticker, quote = 'USDT'] = ticker.split('/');
  return {
    venue: 'binance',
    market: 'spot',
    ticker,
    description: `${base} / ${quote}`,
    base,
    quote,
    name: base,
    status: 'trading',
    assetClass: 'crypto',
    ...overrides,
  };
}

/** 一行旧的 `/data/:venue/symbols` 投影。 */
function symbolRow(ticker: string, base: string, quote = 'USDT') {
  return { ticker, market: 'spot', description: `${base} / ${quote}`, type: 'crypto' };
}

function catalogResponse(rows: readonly Record<string, unknown>[], total = rows.length) {
  return { ok: true as const, q: '', rows, total, limit: 600 };
}

beforeEach(() => { vi.resetModules(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('动态候选池', () => {
  it('没有选源就是空池,不去读任何目录', async () => {
    const api = {
      catalogSearch: vi.fn(async () => catalogResponse([])),
      symbols: vi.fn(async () => []),
      tickers: vi.fn(async () => []),
      quotes: vi.fn(async () => ({ ok: true as const, quotes: [] })),
    } as unknown as WatchlistApi;
    const { loadDynamicCandidates } = await import('../../src/client/candidates.ts');
    expect(await loadDynamicCandidates(api, 'workspace')).toEqual([]);
    expect(api.catalogSearch).not.toHaveBeenCalled();
    expect(api.symbols).not.toHaveBeenCalled();
    expect(api.quotes).not.toHaveBeenCalled();
  });

  it('目录索引优先,按真实成交额排序,没有 quote 的剔除', async () => {
    const api = {
      catalogSearch: vi.fn(async () => catalogResponse([
        catalogRow('BTCUSDT'),
        catalogRow('ETHUSDT'),
        catalogRow('ETHBTC', { base: 'ETH', quote: 'BTC' }),
      ])),
      symbols: vi.fn(async () => []),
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
    expect(result[0]).toMatchObject({
      provider: 'binance',
      market: 'spot',
      status: 'trading',
      assetClass: 'crypto',
    });
    expect(api.catalogSearch).toHaveBeenCalledWith('', 600, 0, ['binance']);
    expect(api.symbols).not.toHaveBeenCalled();
  });

  it('目录行没有 base/quote 也保留;下市行与重复 instrumentId 丢掉', async () => {
    const api = {
      catalogSearch: vi.fn(async () => catalogResponse([
        catalogRow('AAPL', { venue: 'fmp', market: 'stock', assetClass: 'equity', name: 'Apple', base: 'AAPL', quote: '' }),
        catalogRow('DEAD', { status: 'delisted' }),
        catalogRow('BTCUSDT', { market: 'spot' }),
        catalogRow('BTCUSDT', { market: 'linear-usdt' }),
      ])),
      symbols: vi.fn(async () => []),
      tickers: vi.fn(async () => []),
      quotes: vi.fn(async () => ({
        ok: true as const,
        quotes: [
          { instrumentId: 'fmp:AAPL', price: 200, pct: 1, amount: 30, name: 'Apple Inc.' },
          { instrumentId: 'binance:BTCUSDT', price: 100, pct: 2, amount: 40, name: 'Bitcoin' },
        ],
      })),
    } as unknown as WatchlistApi;
    const { loadDynamicCandidates } = await import('../../src/client/candidates.ts');
    const result = await loadDynamicCandidates(api, 'workspace', ['fmp', 'binance']);
    expect(result.map((one) => one.instrumentId)).toEqual(['binance:BTCUSDT', 'fmp:AAPL']);
    expect(result.find((one) => one.instrumentId === 'fmp:AAPL')?.quote).toBeUndefined();
  });

  it('目录搜索不可用时退回旧的 symbols 路由,且不要求描述能拆成 BASE / QUOTE', async () => {
    const api = {
      catalogSearch: vi.fn(async () => ({ ok: false as const, code: 'unavailable', message: 'no catalog' })),
      symbols: vi.fn(async () => [{ ticker: '600519', description: '贵州茅台' }]),
      tickers: vi.fn(async () => []),
      quotes: vi.fn(async () => ({
        ok: true as const,
        quotes: [{ instrumentId: 'sse:600519', price: 1600, pct: 0.5, amount: 1e9, name: '贵州茅台' }],
      })),
    } as unknown as WatchlistApi;
    const { loadDynamicCandidates } = await import('../../src/client/candidates.ts');
    const result = await loadDynamicCandidates(api, 'workspace', ['sse']);
    expect(result).toEqual([expect.objectContaining({
      instrumentId: 'sse:600519', provider: 'sse', code: '600519', name: '贵州茅台',
    })]);
    expect(api.symbols).toHaveBeenCalledWith('sse');
  });

  it('目录索引为空时退回 symbols,不把索引冷启动当成空市场', async () => {
    const api = {
      catalogSearch: vi.fn(async () => catalogResponse([])),
      symbols: vi.fn(async () => [symbolRow('BTCUSDT', 'BTC')]),
      tickers: vi.fn(async () => []),
      quotes: vi.fn(async () => ({
        ok: true as const,
        quotes: [{ instrumentId: 'binance:BTCUSDT', price: 100, pct: 1, amount: 10, name: 'Bitcoin' }],
      })),
    } as unknown as WatchlistApi;
    const { loadDynamicCandidates } = await import('../../src/client/candidates.ts');
    expect((await loadDynamicCandidates(api, 'workspace', ['binance'])).map((one) => one.instrumentId))
      .toEqual(['binance:BTCUSDT']);
    expect(api.symbols).toHaveBeenCalledWith('binance');
  });

  it('目录里只有下市标的时不回退 symbols', async () => {
    const api = {
      catalogSearch: vi.fn(async () => catalogResponse([catalogRow('DEAD', { status: 'delisted' })])),
      symbols: vi.fn(async () => [symbolRow('DEAD', 'DEAD')]),
      tickers: vi.fn(async () => []),
      quotes: vi.fn(async () => ({
        ok: true as const,
        quotes: [{ instrumentId: 'binance:DEAD', price: 1, pct: 0, amount: 1 }],
      })),
    } as unknown as WatchlistApi;
    const { loadDynamicCandidates } = await import('../../src/client/candidates.ts');
    expect(await loadDynamicCandidates(api, 'workspace', ['binance'])).toEqual([]);
    expect(api.symbols).not.toHaveBeenCalled();
  });

  it('任一源给的 24h 快照都优先于逐只 quotes(不按交易所 id 分支)', async () => {
    const rows = Array.from({ length: 511 }, (_, index) => catalogRow(`C${index}USDT`));
    const api = {
      catalogSearch: vi.fn(async () => catalogResponse(rows)),
      symbols: vi.fn(async () => []),
      tickers: vi.fn(async () => rows.map((row, index) => ({
        ticker: row.ticker,
        price: index + 1,
        changePct: 1,
        quoteVolume: 1_000_000 - index,
      }))),
      quotes: vi.fn(async () => ({ ok: true as const, quotes: [] })),
    } as unknown as WatchlistApi;
    const { loadDynamicCandidates } = await import('../../src/client/candidates.ts');
    const result = await loadDynamicCandidates(api, 'workspace', ['binance']);
    expect(result).toHaveLength(511);
    // 有 24h 快照就不必逐只问 quotes。
    expect(api.quotes).not.toHaveBeenCalled();
  });

  it('多选数据源时逐个源查目录,只保留有真实行情的标的', async () => {
    const api = {
      catalogSearch: vi.fn(async (_q: string, _limit: number, _offset: number, venues?: readonly string[]) => {
        const venue = venues?.[0];
        return venue === 'coinbase'
          ? catalogResponse([
            catalogRow('BTC-USD', { venue: 'coinbase', base: 'BTC', quote: 'USD' }),
            catalogRow('ETH-USD', { venue: 'coinbase', base: 'ETH', quote: 'USD' }),
          ])
          : catalogResponse([catalogRow('BTCUSDT', { venue: 'binance' })]);
      }),
      symbols: vi.fn(async () => []),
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
    expect(api.catalogSearch).toHaveBeenCalledTimes(2);
    expect(api.catalogSearch).toHaveBeenCalledWith('', 600, 0, ['binance']);
    expect(api.catalogSearch).toHaveBeenCalledWith('', 600, 0, ['coinbase']);
  });

  it('目录与 quotes 都失败时返回空池', async () => {
    const api = {
      catalogSearch: vi.fn(async () => { throw new Error('offline'); }),
      symbols: vi.fn(async () => { throw new Error('offline'); }),
      tickers: vi.fn(async () => { throw new Error('offline'); }),
      quotes: vi.fn(async () => ({ ok: false as const, code: 'x', message: 'no' })),
    } as unknown as WatchlistApi;
    const { loadDynamicCandidates } = await import('../../src/client/candidates.ts');
    expect(await loadDynamicCandidates(api, 'workspace', ['binance'])).toEqual([]);
  });
});
