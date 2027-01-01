import { expect, it, vi } from 'vitest';
import type { DatasetProvider } from 'dsh-invest';
import { adjustedCloses, corporateActions, extendedHours, marketInfo } from '../src/host/chart-datasets.ts';
import { financeNews } from '../src/host/rss.ts';
import { apply, name } from '../src/index.ts';

function context(params: Record<string, unknown>, body: unknown, status = 200) {
  return { params, signal: new AbortController().signal, port: { fetchJson: vi.fn(async (_url: string) => ({ status, body })) } };
}

const meta = { symbol: 'BHP.AX', currency: 'AUD', exchangeTimezoneName: 'Australia/Sydney' };
const date = Date.parse('2026-11-30T23:00Z') / 1000;
const daily = (fields: Record<string, unknown>) => ({ chart: { result: [{ meta, ...fields }] } });

it.each([adjustedCloses, marketInfo, extendedHours])('$id 非法标的不出站', async dataset => {
  const ctx = context({ symbol: 'AAPL/../' }, {});
  await expect(dataset.read(ctx)).rejects.toMatchObject({ code: 'bad-args' });
  expect(ctx.port.fetchJson).not.toHaveBeenCalled();
});

it('公司行动按时间排序，使用当地除权日，保留逆向拆股和分配币种，跳过非法比例', async () => {
  const ctx = context({ symbol: 'bhp.ax', range: '5y' }, daily({
    events: {
      splits: { a: { date, numerator: 1, denominator: 5 }, b: { date, numerator: 2, denominator: 0 } },
      dividends: { c: { date: date + 86400, amount: 1.25, currency: 'USD' } },
      capitalGains: { d: { date: date + 86401, amount: 0.25 } },
    },
  }));
  expect(await corporateActions.read(ctx)).toMatchObject({
    symbol: 'BHP.AX', currency: 'AUD', actions: [
      { type: 'split', date: '2026-12-01', timestamp: date * 1000, numerator: 1, denominator: 5 },
      { type: 'dividend', date: '2026-12-02', amount: 1.25, currency: 'USD' },
      { type: 'capitalGain', amount: 0.25 },
    ],
  });
  const url = new URL(ctx.port.fetchJson.mock.calls[0]![0]);
  expect(url.searchParams.get('range')).toBe('5y');
  expect(url.searchParams.get('events')).toContain('capitalGains');
  ctx.params.type = 'split';
  expect(await corporateActions.read(ctx)).toMatchObject({ actions: [{ type: 'split' }] });
  expect(await corporateActions.read(context(ctx.params, daily({})))).toMatchObject({ actions: [] });
});

it('按原始下标对齐两列收盘价，缺复权列不能退回普通收盘价', async () => {
  const ctx = context({ symbol: 'BHP.AX' }, daily({
    timestamp: [date, date + 86400, date + 172800],
    indicators: { quote: [{ close: [10, 11, 12] }], adjclose: [{ adjclose: [9, null, 11.5] }] },
  }));
  expect(await adjustedCloses.read(ctx)).toMatchObject({ prices: [
    { eventTime: Date.UTC(2026, 11, 1), close: 10, adjustedClose: 9 },
    { eventTime: Date.UTC(2026, 11, 3), close: 12, adjustedClose: 11.5 },
  ] });
  await expect(adjustedCloses.read(context(ctx.params, daily({})))).rejects.toMatchObject({ kind: 'not-covered' });
});

it('以各交易日实际边界区分盘前盘后，排除常规时段和右端点', async () => {
  const periods = { pre: [[{ start: date, end: date + 300 }]], post: [[{ start: date + 900, end: date + 1200 }]] };
  const prices = [10, 11, 12, 13];
  const ctx = context({ symbol: 'AAPL' }, daily({
    meta: { symbol: 'AAPL', tradingPeriods: periods },
    timestamp: [date, date + 300, date + 900, date + 1200],
    indicators: { quote: [{ open: prices, high: prices, low: prices, close: prices }] },
  }));
  expect(await extendedHours.read(ctx)).toMatchObject({ bars: [{ phase: 'pre', close: 10 }, { phase: 'post', close: 12 }] });
  expect(ctx.port.fetchJson.mock.calls[0]![0]).toContain('includePrePost=true');
  await expect(extendedHours.read(context({ symbol: 'BHP.AX' }, daily({})))).rejects.toMatchObject({ kind: 'not-covered' });
});

it('交易时段是毫秒，零宽盘前段不显示', async () => {
  const ctx = context({ symbol: 'BHP.AX' }, daily({
    meta: { ...meta, fiftyTwoWeekLow: 40, currentTradingPeriod: {
      pre: { start: date, end: date }, regular: { start: date, end: date + 3600 },
    } },
  }));
  expect(await marketInfo.read(ctx)).toMatchObject({
    yearLow: 40, sessions: [{ phase: 'regular', start: date * 1000, end: (date + 3600) * 1000 }],
  });
});

it('校验参数、取消、限流与上游标的错配', async () => {
  for (const params of [{ symbol: 'AAPL/../' }, { symbol: 'AAPL', type: 'allx' }, { symbol: 'AAPL', range: 'max' }]) {
    const ctx = context(params, {});
    await expect(corporateActions.read(ctx)).rejects.toMatchObject({ code: 'bad-args' });
    expect(ctx.port.fetchJson).not.toHaveBeenCalled();
  }
  const ctx = context({ symbol: 'AAPL' }, daily({}));
  await expect(marketInfo.read({ ...ctx, signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' });
  expect(ctx.port.fetchJson).not.toHaveBeenCalled();
  await expect(marketInfo.read(ctx)).rejects.toMatchObject({ kind: 'upstream-error' });
  const error = await marketInfo.read(context(ctx.params, {}, 429)).catch((cause: unknown) => cause);
  expect(marketInfo.classifyError!(error)).toBe('rate-limited');
});

it('官方订阅保留署名、标题和链接，按链接去重并按日期降序排列', async () => {
  const item = (link: string, title: string, day: number) =>
    `<item><title>${title}</title><link>${link}</link><pubDate>2026-12-0${day}T00:00Z</pubDate><guid/></item>`;
  const link = 'https://tw.news.yahoo.com/a';
  const ctx = context({ category: 'research' }, '<rss version="2.0"><channel>'
    + item(link, 'A', 1) + item(link + 'b', 'B &amp; C', 2) + item(link, '<![CDATA[来源 · A&B]]>', 3)
    + item('javascript:alert(1)', 'X', 4) + '</channel></rss>');
  expect(await financeNews.read(ctx)).toMatchObject({ items: [
    { source: 'Yahoo股市', title: '来源 · A&B', link }, { title: 'B & C', link: link + 'b' },
  ] });
  expect(ctx.port.fetchJson.mock.calls[0]![0]).toBe('https://tw.stock.yahoo.com/rss?category=research');
  for (const params of [{ category: 'unknown' }, { feed: 'https://example.com/rss?a' }, { feed: 'https://tw.stock.yahoo.com/rss/../x?a' }]) {
    const invalid = context(params, '');
    await expect(financeNews.read(invalid)).rejects.toMatchObject({ code: 'bad-args' });
    expect(invalid.port.fetchJson).not.toHaveBeenCalled();
  }
});

it('入口默认只注册行情与研究数据，显式开启才有私人 RSS', () => {
  function datasets(flag?: string) {
    vi.stubEnv('DSH_INVEST_YAHOO_PRIVATE_RSS', flag);
    let providers: DatasetProvider[] = [];
    apply({
      effect: (run: () => void) => run(),
      invest: { provideVenues() {}, provideDatasets: (rows: DatasetProvider[]) => { providers = rows; } },
    } as never);
    expect(providers.every((p) => p.plugin === name)).toBe(true);
    return providers.map((p) => p.id);
  }
  try {
    const ids = ['yahoo:global-quotes', 'yahoo:corporate-actions', 'yahoo:adjusted-closes', 'yahoo:market-info', 'yahoo:extended-hours', 'yahoo:financials', 'yahoo:trending',
      'yahoo:us-movers', 'yahoo:world-sectors', 'yahoo:world-fx', 'yahoo:world-extra', 'yahoo:world-contracts',
      'yahoo:futures', 'yahoo:metals', ...['vix', 'dxy', 'us10y', 'wti', 'brent', 'gold'].map(id => 'yahoo:cross-asset-' + id)];
    ids.push('yahoo:world-closes');
    expect(datasets()).toEqual(ids);
    expect(datasets('1')).toEqual([...ids, 'yahoo:finance-news']);
  } finally {
    vi.unstubAllEnvs();
  }
});
