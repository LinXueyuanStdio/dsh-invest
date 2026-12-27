import { expect, it, vi } from 'vitest';
import { baostockManifests, baostockDatasets } from '../src/index.ts';
import { fixture, stocks } from './fixture.ts';

const fields = 'date,code,open,high,low,close,preclose,volume,amount,tradestatus,pctChg';
const daily = [
  ['2025-01-02', 'sh.600000', '10', '13', '9', '11', '10', '12000', '123400', '1', '10'],
  ['2025-01-02', 'sz.000001', '10', '11', '8', '9', '10', '500', '4550', '1', '-10'],
  ['2025-01-02', 'sz.000002', '10', '11', '8', '10', '10', '500', '5000', '1', '0'],
  ['2025-01-02', 'sz.000003', '', '', '', '10', '10', '0', '0', '0', '0'],
];

it('同一盘后截面服务沪深快照和批量报价，当日尚未发布则回退，停牌与跨市标的进 missing', async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date('2025-01-03T08:00:00Z'));
    const { port, calls } = fixture((method, _, args) => method === 'query_trade_dates'
      ? [['2025-01-02', '1'], ['2025-01-03', '1']] : args[0] === '2025-01-02' ? daily : [], false, fields);
    const [sh, sz] = baostockManifests();
    const targets = ['000001', 'sz.000003', '600000'].map(ticker => ({ ticker, venue: sz!.id }));
    const [a, b, batch] = await Promise.all([
      sh!.facets.snapshot!.read(port), sz!.facets.snapshot!.read(port), sz!.facets.quote!.quote(targets, port),
    ]);
    expect(a.tickers).toMatchObject([{ ticker: '600000', price: 11, changePct: 10, volume: 120, quoteVolume: 123400 }]);
    expect(b.tickers.map(t => t.ticker)).toEqual(['000001', '000002']);
    expect(batch.rows).toMatchObject([{ price: 9, pct: -10, chg: -1, timestamp: Date.UTC(2025, 0, 2, 7) }]);
    expect(batch.missing).toEqual(targets.slice(1));
    expect(calls.filter(p => p[0]?.startsWith('query_daily')).map(p => p[2])).toEqual(['2025-01-03', '2025-01-02']);
  } finally { vi.useRealTimers(); }
});

it('指定交易日只读一次，涨跌家数剔除停牌与重复行，拒绝错日行情', async () => {
  const { port, checksums } = fixture(() => [...daily, daily[0]!], false, fields);
  const ctx = { port, params: { date: '2025-01-02' }, signal: new AbortController().signal };
  const breadth = baostockDatasets().find(d => d.id === 'baostock:market-breadth')!;
  expect(await breadth.read(ctx)).toMatchObject({
    date: '2025-01-02', rising: 1, falling: 1, flat: 1, total: 3,
    buckets: expect.arrayContaining(['down9', 'flat', 'up9'].map(id => ({ id, count: 1 }))),
  });
  expect(checksums[1]).toBe(1484994237);
  await expect(breadth.read({ ...ctx, params: { date: '2025-01-03' } })).rejects.toMatchObject({ code: 'upstream-error' });
});

it('整日行情单帧可以超过普通查询的 2000 行', async () => {
  const { port, calls } = fixture(() => Array(2350).fill(daily[0]), false, fields);
  const data = baostockDatasets().find(d => d.id === 'baostock:daily')!;
  const result = await data.read({ port, params: { date: '2025-01-02' }, signal: new AbortController().signal });
  expect(result).toHaveProperty('rows.length', 2350);
  expect(calls).toHaveLength(3);
});

it('详情只认对应交易所股票，英文资料保留上市和退市日', async () => {
  const { port } = fixture(() => stocks);
  const sh = baostockManifests()[0]!;
  const detail = sh.facets.detail!;
  const ref = { venue: sh.id, symbol: '600001' };
  expect(detail.accepts(ref)).toBe(true);
  expect(detail.accepts({ ...ref, market: 'index' })).toBe(false);
  expect(detail.accepts({ ...ref, symbol: 'sz.000001' })).toBe(false);
  const result = await detail.profile!({ venue: sh.id, ticker: ref.symbol, locale: 'en' }, {
    ...port, now: () => 123, warn: () => {},
  });
  expect(result).toMatchObject({ ok: true, asOf: 123, data: { title: '邯郸钢铁', sections: [{ facts: [
    { value: 'sh.600001' }, { value: 'Delisted' }, { value: '1998-01-22' }, { value: '2009-12-29' },
  ] }] } });
});

it('湖目录使用实际上市日，日线从头翻页，代码、休市日和成交量与行情一致', async () => {
  const { port } = fixture(method => method === 'query_stock_basic' ? stocks : ['02', '03', '06'].map(day =>
    ['2025-01-' + day, 'sh.600000', '10', '13', '9', '11', '12000', '123400', '1']));
  const venue = baostockManifests()[0]!;
  const lake = venue.facets.lake!;
  expect(lake.map!.ticker!('600000.SH')).toBe('600000');
  const driver = lake.create(port);
  if (!('bars' in driver)) throw new Error('expected a single driver');
  expect(driver).toHaveProperty('timeframes', ['1d']);
  expect(venue.markets[0]!.clock!.holidays).toContain('2025-01-01');
  expect(driver.bars.calendar.holidays).toContain('2025-01-04');
  expect(await driver.bars.listInstruments()).toMatchObject([{ symbol: '600000', listings: [{ validFrom: Date.UTC(1999, 10, 10) }] }]);
  const req = {
    venue: venue.id, marketType: 'stock', kind: 'trade', tf: '1d', symbol: '600000',
    from: Date.UTC(2025, 0, 1), to: Date.UTC(2025, 0, 6), limit: 2,
  } as const;
  const page = await driver.bars.fetchBars(req);
  expect(page.records.map(b => b.eventTime)).toEqual([Date.UTC(2025, 0, 2), Date.UTC(2025, 0, 3)]);
  expect(page.records[0]!.volume).toBe(120);
  expect(page.nextFrom).toBe(Date.UTC(2025, 0, 4));
  const next = await driver.bars.fetchBars({ ...req, from: page.nextFrom! });
  expect(next.records.map(b => b.eventTime)).toEqual([Date.UTC(2025, 0, 6)]);
  await expect(driver.bars.fetchBars({ ...req, tf: '5m' })).rejects.toMatchObject({ code: 'bad-args' });
});

it('在市股票显示行业和分类标准，缺行业时仍可看上市资料', async () => {
  const venue = baostockManifests()[0]!;
  const query = { venue: venue.id, ticker: '600000', locale: 'zh' } as const;
  for (const available of [true, false]) {
    const { port } = fixture(method => method === 'query_stock_basic' ? stocks
      : available ? [['sh.600000', '货币金融服务', '证监会行业分类']] : [], false, 'code,industry,industryClassification');
    const result = await venue.facets.detail!.profile!(query, { ...port, now: Date.now, warn: () => {} });
    expect(result).toMatchObject({ ok: true, data: { title: '浦发银行' } });
    if (available) expect(result).toHaveProperty('data.sections.0.facts.3.value', '货币金融服务');
  }
});
