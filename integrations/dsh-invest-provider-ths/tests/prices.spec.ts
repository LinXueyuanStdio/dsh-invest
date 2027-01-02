import { afterEach, expect, it, vi } from 'vitest';
import { ThsClient } from '../src/host/api-client.ts';
import { manifests } from '../src/host/catalog.ts';

const venue = manifests(new ThsClient(() => undefined, () => 'key'))[0]!;
const { history, quote, snapshot } = venue.facets;
const series = { venue: venue.id, family: 'stock', symbol: '600519', timeframe: '1d' } as const;
const at = Date.parse('2026-06-17T00:00:00+08:00');
const bar = { date_ms: at, open_price: 14, high_price: 15, low_price: 13, close_price: 13, volume: 1200, turnover: 16000 };
afterEach(() => { vi.useRealTimers(); });
export function port(data: unknown) {
  const fetchJson = vi.fn(async (_url: string) => ({ status: 200, body: { code: 0, data } }));
  return { fetchJson };
}

it('aligns to the trading date, deduplicates corrections, and defaults to unadjusted', async () => {
  const api = port({ item: [{ ...bar, close_price: 14 }, bar] });
  const { bars } = await history!.fetch({ series, to: at + 86400000 }, api);
  expect(bars).toEqual([{ eventTime: Date.UTC(2026, 5, 17), open: 14, high: 15, low: 13, close: 13, amount: 16000, volume: 1200 }]);
  expect(api.fetchJson.mock.calls[0]![0]).toContain('adjust=none');
});

it.each([['1w', 15, '1w'], ['1M', 1, '1mo']] as const)('uses the exact group and period start for %s', async (timeframe, date, interval) => {
  const api = port({ item: [{ thscode: '600519.SH', item: [bar] }] });
  const request = { series: { ...series, timeframe, adjust: 'qfq' as const }, to: at + 86400000 };
  const { bars } = await history!.fetch(request, api);
  expect(bars[0]!.eventTime).toBe(Date.UTC(2026, 5, date));
  expect(api.fetchJson.mock.calls[0]![0]).toContain('interval=' + interval);
  expect(api.fetchJson.mock.calls[0]![0]).toContain('adjust=forward');
  await expect(history!.fetch(request, port({ item: [] }))).rejects.toMatchObject({ code: 'not-covered' });
  await expect(history!.fetch(request, port({ item: [{ thscode: '600519.SH', item: [], timestamp: null }] }))).resolves.toEqual({ bars: [] });
});

it('reports missing targets and filters snapshots by exchange', async () => {
  const api = port({ timestamp: at, total: 2, item: [
    { thscode: '000001.SZ', last_price: 2 }, { thscode: '600519.SH', last_price: 13, price_change_ratio_pct: -1.7 },
  ] });
  const first = { venue: venue.id, ticker: '600519' };
  const missing = { ...first, ticker: '600000' };
  expect(await quote!.quote([first, missing], api)).toMatchObject({ rows: [{ ...first, price: 13, pct: -1.7, timestamp: at }], missing: [missing] });
  expect(await snapshot!.read(api)).toMatchObject({ tickers: [{ ticker: '600519', price: 13 }] });
});

it('downloads only closed daily bars from the oldest record and advances the lake cursor', async () => {
  const day = 86_400_000;
  const start = Date.UTC(2026, 5, 17);
  const api = port({ item: [{ ...bar, date_ms: at + day }, bar] });
  // 假时钟把系统时间拨回 2026-06；共享客户端窗口里按真实时间记下的请求时间戳会落在
  // “未来”，让请求等一个不会推进的假定时器。用独立客户端隔离，不污染共享窗口。
  const own = manifests(new ThsClient(() => undefined, () => 'key'))[0]!;
  const driver = own.facets.lake!.create(api);
  if (!('bars' in driver)) throw new Error('expected one lake driver');
  const request = { venue: own.id, marketType: 'stock', symbol: '600519', tf: '1d', kind: 'trade', from: start, to: start + day, limit: 1 } as const;
  vi.useFakeTimers();
  try {
    vi.setSystemTime(start + day + 6 * 3_600_000);
    expect(await driver.bars.fetchBars(request)).toMatchObject({ records: [{ eventTime: start }], nextFrom: start + day });
    expect(await driver.bars.fetchBars({ ...request, from: start + day })).toEqual({ records: [] });
    vi.setSystemTime(start + 2 * day);
    expect((await driver.bars.fetchBars({ ...request, from: start + day })).records[0]?.eventTime).toBe(start + day);
    expect(api.fetchJson.mock.calls[0]![0]).toContain('adjust=none');
    expect(driver.bars.emptyIsVerified).not.toBe(true);
  } finally { vi.useRealTimers(); }
});

it('uses opaque announcement cursors and the reported date, not the cursor as a timestamp', async () => {
  const cursor = '1.788797014689449E9';
  const api = port({ items: [{ seq: '10987', title: 'A', date: '2026-10-23', pc_url: 'https://example.org/' }], next_ctime: cursor });
  const page = await venue.facets.detail!.announcements!({ venue: venue.id, ticker: '600519', locale: 'zh' },
    { ...api, now: Date.now, warn: () => {} });
  expect(page).toMatchObject({ ok: true, data: { nextCursor: cursor, items: [{ publishedAt: Date.parse('2026-10-23T00:00:00+08:00') }] } });
});

it('rejects index windows entirely outside coverage and omits adjust from index requests', async () => {
  const index = manifests(new ThsClient(() => undefined, () => 'key')).find(v => v.assetClass === 'index')!;
  const id = { ...series, venue: index.id, symbol: '886042.TI' };
  const api = port({ item: [] });
  await expect(index.facets.history!.fetch({ series: id, to: Date.UTC(2000, 1) }, api)).rejects.toMatchObject({ code: 'not-covered' });
  await index.facets.history!.fetch({ series: id }, api);
  expect(api.fetchJson.mock.calls[0]![0]).not.toContain('adjust');
});

it('keeps index symbols distinct from bare A-share tickers', () => {
  const index = manifests(new ThsClient(() => undefined, () => 'key')).find(v => v.assetClass === 'index')!;
  const symbols = index.markets[0]!.symbols;
  if (!('matches' in symbols)) throw new Error('Expected a symbol matcher');
  expect(symbols.matches('000001')).toBe(false);
  expect(symbols.matches('000001.SH')).toBe(true);
});

it('advertises only forward-adjusted ETF bars even when the wire adjustment is null', async () => {
  const etf = manifests(new ThsClient(() => undefined, () => 'key')).find(v => v.id === 'ths.sh.etf')!;
  const history = etf.facets.history!;
  const id = { ...series, venue: etf.id, family: 'etf', symbol: '510300' } as const;
  const api = port({ item: [{ ...bar, date_ms: Date.UTC(2000, 1) }, bar], adjust: null });
  const clock = vi.spyOn(Date, 'now').mockReturnValue(at + 86400000);
  try {
    expect(history.caps.adjust).toEqual(['qfq']);
    await expect(history.fetch({ series: { ...id, adjust: 'none' } }, api)).rejects.toMatchObject({ code: 'bad-args' });
    await expect(history.fetch({ series: id, to: Date.UTC(2000, 1) }, api)).rejects.toMatchObject({ code: 'not-covered' });
    expect((await history.fetch({ series: id, to: at + 86400000 }, api)).bars).toHaveLength(1);
    expect(api.fetchJson).toHaveBeenCalledTimes(1);
    expect(api.fetchJson.mock.calls[0]![0]).not.toContain('adjust');
  } finally { clock.mockRestore(); }
});

it('deduplicates the timeline page and stops when the cursor does not advance', async () => {
  const article = { id: '9223372036854775805', title: 'News', publish_time_ms: at, jump_url: 'javascript:alert(0)' };
  const api = port({ items: [article, article], has_more: true, offset: 'opaque==' });
  const page = await venue.facets.detail!.news!({ venue: venue.id, ticker: '600519', cursor: 'opaque==', locale: 'zh' },
    { ...api, now: Date.now, warn: () => {} });
  if (!page.ok) throw new Error('Expected a news page');
  expect(page.data.items).toHaveLength(1);
  expect(page.data.items[0]?.id).toBe(article.id);
  expect(page.data.items[0]?.url).toBeUndefined();
  expect(page.data.nextCursor).toBeUndefined();
  expect(new URL(api.fetchJson.mock.calls[0]![0]).searchParams.get('offset')).toBe('opaque==');
});

it('resumes oversized notice pages from the last visible row, preserving the opaque time', async () => {
  const notices = ['1.793213579381E9', '1.793213579380E9', '1.793213579379E9'].map((time, i) => ({
    seq: String(i), date: '2026-10-28', title: 'Report ' + i, time,
  }));
  const fetchJson = vi.fn(async (url: string) => {
    const ctime = new URL(url).searchParams.get('ctime');
    const start = notices.findIndex(row => row.time === ctime) + 1;
    return { status: 200, body: { code: 0, data: { items: notices.slice(start), next_ctime: notices.at(-1)!.time } } };
  });
  const read = (cursor?: string) => venue.facets.detail!.announcements!(
    { venue: venue.id, ticker: '600519', locale: 'zh', limit: 2, cursor }, { fetchJson, now: Date.now, warn: () => {} },
  );
  const first = await read();
  if (!first.ok) throw new Error('Expected the first notice page');
  expect(first.data.items.map(row => row.id)).toEqual(['0', '1']);
  expect(first.data.nextCursor).toBe(notices[1]!.time);
  const second = await read(first.data.nextCursor);
  if (!second.ok) throw new Error('Expected the next notice page');
  expect(second.data.items.map(row => row.id)).toEqual(['2']);
  expect(second.data.nextCursor).toBe(notices[2]!.time);
  expect(await read(second.data.nextCursor)).toMatchObject({ ok: true, data: { items: [], nextCursor: undefined } });
});
