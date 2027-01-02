import { marketBindings, marketDatasets } from '../src/host/market.ts';
import { expect, it, vi } from 'vitest';
import type { DatasetReadContext } from 'dsh-invest';
import { globalQuotes } from '../src/host/quotes.ts';
import { yahooManifests } from '../src/shared/manifest.ts';

it('批量行情在拆批前拒绝空列表、非法标的与超出 80 个不同标的的请求', async () => {
  const fetchJson = vi.fn(async () => ({ status: 200, body: {} }));
  for (const symbols of ['', 'AAPL,?bad', Array.from({ length: 81 }, (_, i) => 'ABC' + i).join(',')]) {
    await expect(globalQuotes.read({
      params: { symbols }, port: { fetchJson }, signal: new AbortController().signal,
    })).rejects.toMatchObject({ code: 'bad-args' });
  }
  expect(fetchJson).not.toHaveBeenCalled();
});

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

function sparkResult(symbol: string) {
  return { symbol, response: [{ meta: {
    symbol, regularMarketTime: 1704067200, regularMarketPrice: 123, regularMarketChangePercent: 1.1,
    chartPreviousClose: 88, currency: 'USD', gmtoffset: 0, regularMarketDayHigh: 125, regularMarketDayLow: 119,
  } }] };
}

it('批量报价支持指数、外汇、期货与加密货币，特殊符号不改变参数结构', async () => {
  const codes = ['^GSPC', 'EURUSD=X', 'GC=F', 'BTC-USD', 'M&M.NS'];
  const fetchJson = vi.fn(async (_url: string) => ({ status: 200, body: { spark: { result: codes.map(sparkResult) } } }));
  const result = await globalQuotes.read({
    params: { symbols: codes.join(',') }, port: { fetchJson }, signal: new AbortController().signal,
  });
  expect(result).toMatchObject({ unavailable: [], quotes: codes.map((symbol) => ({ symbol })) });
  const url = new URL(fetchJson.mock.calls[0]![0]);
  expect(url.searchParams.get('symbols')).toBe(codes.join(','));
  expect(url.searchParams.size).toBe(3);
});

it('自选报价按目标回显，规范代码去重，未命中行可回退，不能用整月前收充当昨收', async () => {
  const venue = 'yahoo.index.world';
  const facet = yahooManifests().find((m) => m.id === venue)!.facets.quote!;
  const fetchJson = vi.fn(async (_url: string) => ({
    status: 200, body: { spark: { result: [sparkResult('^HSCE'), sparkResult('^DJI')] } },
  }));
  const targets = ['HSCEI.HK', 'hscei.hk', 'N225.JP', 'bad'].map((ticker) => ({ venue, ticker }));
  const batch = await facet.quote(targets, { fetchJson }, { fields: ['high'] });
  expect(new URL(fetchJson.mock.calls[0]![0]).searchParams.get('symbols')).toBe('^HSCE,^N225');
  expect(batch.rows).toMatchObject(targets.slice(0, 2).map((target) => ({
    ...target, timestamp: 1704067200000, price: 123, pct: 1.1, cells: { high: 125 },
  })));
  expect(batch.rows[0]?.prevClose).toBeUndefined();
  expect(batch.rows[0]?.cells?.low).toBeUndefined();
  expect(batch.missing).toEqual(targets.slice(2));
});

it('每个市场都有行情，新增目录的代表代码可用于自选和历史查询', async () => {
  for (const venue of yahooManifests()) {
    expect(venue.facets.quote?.caps.batch).toBe(16);
    expect(venue.facets.history?.caps.timeframes).toEqual(expect.arrayContaining(['1w', '1M']));
    if (!['ca', 'au', 'uk', 'sg', 'br', 'ch', 'fx', 'crypto'].includes(venue.id.slice(6))) continue;
    const market = venue.markets[0]!;
    const rows = await venue.facets.catalog!.list(market.family, { fetchJson: vi.fn() });
    const grammar = market.symbols;
    if (!('matches' in grammar)) throw new Error('Missing symbol matcher');
    expect(rows.every((r) => grammar.matches(r.ticker))).toBe(true);
    expect(grammar.matches('AAPL')).toBe(false);
    expect(rows.map((r) => r.ticker)).toContain(venue.defaultInstrument?.ticker);
    expect(venue.facets.execution).toBeUndefined();
  }
});

it('单批 HTTP 失败不丢掉后续批次', async () => {
  const unavailable = Array.from({ length: 16 }, (_, i) => 'S' + i);
  const fetchJson = vi.fn().mockResolvedValueOnce({ status: 503 })
    .mockResolvedValueOnce({ status: 200, body: { spark: { result: [sparkResult('AAPL')] } } });
  const result = await globalQuotes.read({
    params: { symbols: [...unavailable, 'AAPL'].join(',') }, port: { fetchJson }, signal: new AbortController().signal,
  });
  expect(result).toMatchObject({ unavailable, quotes: [{ symbol: 'AAPL' }] });
});

it('行情场景按各自标的读取，当日窗口才允许使用窗口前收，缺格不补零', async () => {
  expect(marketBindings.map(b => b.scene)).toEqual(['market:us-movers', 'market:world-sectors', 'market:world-fx', 'market:world-extra', 'market:world-contracts', 'market:futures', 'market:metals',
    ...['vix', 'dxy', 'us10y', 'wti', 'brent', 'gold'].map(id => 'market:cross-asset:' + id)]);
  const read = (id: string, symbol: string) => marketDatasets.find(d => d.id === id)!.read({
    params: {}, signal: new AbortController().signal, port: { async fetchJson(url) {
      expect(url).toContain('range=1d&interval=5m');
      const meta = { symbol, currency: 'USD', gmtoffset: 0, regularMarketTime: 1704067200,
        regularMarketPrice: 11, chartPreviousClose: 10 };
      return { status: 200, body: { spark: { result: [{ symbol, response: [{ meta }] }] } } };
    } },
  });
  expect(await read('yahoo:cross-asset-gold', 'GC=F')).toMatchObject({ id: 'gold', change: 1, changePct: 10 });
  expect(await read('yahoo:metals', 'GC=F')).toMatchObject({ quotes: [{ id: 'gc' }],
    unavailable: expect.arrayContaining(['xau', 'si']) });
  expect(await read('yahoo:world-fx', 'USDCNH=X')).toMatchObject({ quotes: [{ id: 'cnh' }], unavailable: expect.arrayContaining(['cny']) });
  expect(await read('yahoo:world-sectors', 'IXN')).toMatchObject({ quotes: [{ id: 'IXN' }] });
  expect(await read('yahoo:world-extra', '^NDX')).toMatchObject({ quotes: [{ id: 'ndx' }] });
  expect(await read('yahoo:world-contracts', 'ES=F')).toMatchObject({ quotes: [{ id: 'es' }] });
  expect(await read('yahoo:world-contracts', 'HG=F')).toMatchObject({
    quotes: [{ id: 'hg', price: 1100, previousClose: 1000, change: 100, changePct: 10 }],
  });
  await expect(read('yahoo:futures', 'ABC')).rejects.toThrow();
});

it.each(marketDatasets.filter(d => d.id !== 'yahoo:us-movers'))('$id 只接收匹配标的且有昨收的报价', async dataset => {
  const read = (mode: 'ok' | 'empty' | 'broken') => dataset.read({
    params: {}, signal: new AbortController().signal, port: { async fetchJson(url) {
      const symbol = new URL(url).searchParams.get('symbols')!.split(',')[0]!;
      const meta = { symbol, currency: 'USD', gmtoffset: 0, regularMarketTime: 1704067200,
        regularMarketPrice: 11, chartPreviousClose: mode === 'ok' ? 10 : null };
      const result = mode === 'empty' ? [] : [{ symbol, response: [{ meta }] }];
      return { status: 200, body: { spark: { result } } };
    } },
  });
  const quote = { price: 11, previousClose: 10 };
  await expect(read('ok')).resolves.toMatchObject(dataset.id.includes('cross-asset') ? quote : { quotes: [quote] });
  for (const mode of ['empty', 'broken'] as const) {
    await expect(read(mode)).rejects.toMatchObject({ kind: 'upstream-error' });
  }
});

it('美股榜非法行数不出站，两侧全失败时保留限流分类', async () => {
  const dataset = marketDatasets.find(d => d.id === 'yahoo:us-movers')!;
  let calls = 0;
  const read = (limit: number) => dataset.read({
    params: { limit }, signal: new AbortController().signal, port: { async fetchJson(url) {
      calls++;
      return { status: url.includes('day_losers') ? 429 : 200, body: {} };
    } },
  });
  await expect(read(101)).rejects.toMatchObject({ code: 'bad-args' });
  expect(calls).toBe(0);
  const error = await read(10).catch((cause: unknown) => cause);
  expect(dataset.classifyError?.(error)).toBe('rate-limited');
  expect(calls).toBe(2);
});

it('美股涨跌榜过滤缺价行，保留单边结果', async () => {
  const dataset = marketDatasets.find(d => d.id === 'yahoo:us-movers')!;
  const result = await dataset.read({
    params: { limit: 10 }, signal: new AbortController().signal, port: { async fetchJson(url) {
      if (url.includes('day_losers')) return { status: 429, body: {} };
      const quote = { region: 'US', symbol: 'ABC', shortName: 'ABC Corp', regularMarketPrice: 12, regularMarketChangePercent: 2 };
      return { status: 200, body: { finance: { result: [{ quotes: [quote, { ...quote, regularMarketPrice: null }] }] } } };
    } },
  });
  expect(result).toEqual({ gainers: [{ code: 'ABC', name: 'ABC Corp', price: 12, changePct: 2 }],
    losers: [], unavailable: ['losers'] });
});
