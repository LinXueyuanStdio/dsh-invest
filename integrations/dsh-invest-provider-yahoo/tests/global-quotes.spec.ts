import { expect, it, vi } from 'vitest';
import type { DatasetReadContext } from 'dsh-invest';
import { globalQuotes } from '../src/host/quotes.ts';
import { yahooManifests } from '../src/shared/manifest.ts';

it('只接受请求内的标的，按交易地时间和本币返回报价，窗口前收不作为昨日收盘', async () => {
  const make = (symbol: string) => ({
    symbol,
    response: [
      {
        meta: {
          symbol,
          gmtoffset: 32400,
          regularMarketTime: 1704067200,
          currency: 'JPY',
          regularMarketPrice: 2200,
          chartPreviousClose: 1800,
          regularMarketChangePercent: 10,
        },
        indicators: { quote: [{ close: [2000, null, 2200] }] },
      },
    ],
  });
  const fetchJson = vi
    .fn()
    .mockResolvedValueOnce({
      status: 200,
      body: { spark: { result: [make('6501.T'), make('OTHER'), make('6501.T'), null] } },
    })
    .mockRejectedValueOnce(new Error('timeout'));
  const symbols = ['6501.T', '6501.T', ...Array.from({ length: 16 }, (_, i) => 'T' + i)].join(',');
  const read = (symbols: string) =>
    globalQuotes.read({ params: { symbols }, port: { fetchJson } } as unknown as DatasetReadContext);
  expect(await read(symbols)).toMatchObject({
    quotes: [
      {
        symbol: '6501.T',
        currency: 'JPY',
        marketTime: '2024-01-01 09:00:00',
        changePct: 10,
        closes: [2000, 2200],
      },
    ],
    unavailable: expect.arrayContaining(['T15']),
  });
  await expect(read('NVDA&range=1d')).rejects.toThrow();
  expect(fetchJson).toHaveBeenCalledTimes(2);
});
it('欧元区目录按后缀限制标的，提供 K 线', async () => {
  const m = yahooManifests().find((x) => x.id === 'yahoo.eu')!;
  const rows = await m.facets.catalog!.list('stock', { fetchJson: vi.fn() });
  expect(rows.some((r) => r.ticker === 'ASML.AS')).toBe(true);
  const grammar = m.markets[0]!.symbols;
  if (!('matches' in grammar)) throw new Error('Missing symbol matcher');
  expect(rows.every((r) => grammar.matches(r.ticker))).toBe(true);
  expect(grammar.matches('ASML')).toBe(false);
  expect(m.facets.history!.caps.planes).toEqual({ stock: 'stock:eu' });
});

it('遇到限流停止后续批次', async () => {
  const fetchJson = vi.fn().mockResolvedValue({ status: 429 });
  const symbols = Array.from({ length: 37 }, (_, i) => 'T' + i).join(',');
  await expect(
    globalQuotes.read({ params: { symbols }, port: { fetchJson } } as unknown as DatasetReadContext),
  ).rejects.toThrow('429');
  expect(fetchJson).toHaveBeenCalledOnce();
});
