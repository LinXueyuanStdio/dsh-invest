import { beforeEach, expect, it, vi } from 'vitest';
import { ThsClient } from '../src/host/api-client.ts';
import { apiDatasets } from '../src/host/api-datasets.ts';
import { bindings } from '../src/host/api-scenes.ts';

let client: ThsClient;
beforeEach(() => {
  // Isolate each scenario's quota window, including tests that replace the clock.
  client = new ThsClient(() => undefined, () => 'key');
});
const stock = { ticker: '600519', name: 'A', thscode: '600519.SH' };
const params = { market: 'cn', ticker: stock.ticker };

async function scene(id: string, params: Record<string, unknown>, data: unknown) {
  const match = bindings(client).find(s => s.scene === id)!;
  const provider = apiDatasets(client).find(d => d.id === match.source)!;
  const fetchJson = vi.fn(async (_url: string) => ({ status: 200, body: { code: 0, data } }));
  expect(await match.supports!({ params })).toBe(true);
  const value = await provider.read({ port: { fetchJson }, params, signal: new AbortController().signal });
  return { payload: match.adapt!(value), query: new URL(fetchJson.mock.calls[0]![0]).searchParams };
}

it('竞价按可选交易日查询，保留重复标的、零值和分页终点', async () => {
  const day = '2026-10-12';
  const dates = await scene('market:auction-dates', {}, { dates: ['2026-10-09', day], latest_date: day });
  expect(dates.payload).toEqual({ date: day, rows: [{ name: day }, { name: '2026-10-09' }] });
  const result = await scene('market:auction-opportunities', { day, board: 'growth', page: 2, excludeSt: true }, {
    trade_date: day, pagination: { has_next: false }, item: [
      { ...stock, warn_type: '68710', warn_name: '试盘', bid_change_ratio: 0.01, bid_price: 0 },
      { ...stock, warn_type: '68711', warn_name: null, bid_change_ratio: null },
    ],
  });
  expect(Object.fromEntries(result.query)).toEqual({ date: day, market: 'gem', page: '2', size: '20', exclude_st: 'true' });
  expect(result.payload).toMatchObject({ hasNext: false, rows: [
    { name: 'A', changePct: 1, facts: [{ value: 0 }, { value: null }] },
    { note: '68711', changePct: undefined },
  ] });
});

it('基金走势按指标位置与时间轴对齐，回撤保留字符串精度，诊断按年限对齐同类', async () => {
  const fund = '000001.OF';
  const line = await scene('market:fund-rsi', { fund, days: 90 }, {
    indexes: [{ index_id: 'other' }, { index_id: 'rsi_pct' }],
    time_range: [Date.parse('2026-10-11T16:00Z'), Date.parse('2026-10-12T16:00Z')],
    data: [null, { thscode: fund, values: [{ idx: 1, values: [0, null] }] }],
  });
  expect(JSON.parse(line.query.get('indexes')!)).toEqual([{ thscodes: [fund], index_info: [{ index_id: 'rsi_pct' }] }]);
  const range = JSON.parse(line.query.get('time_range')!);
  expect(range.end - range.start).toBe(90 * 86400000);
  expect(line.payload).toMatchObject({ rows: [
    { name: '2026-10-12', facts: [{ value: 0, trend: true }] },
    { name: '2026-10-13', facts: [{ value: null }] },
  ] });
  const funds = [fund, '110011.OF'];
  const table = await scene('market:fund-drawdown-comparison', { funds }, {
    indexes: [{ index_id: 'maxDrawDownWeek' }], data: [{ thscode: fund, values: [{ idx: 0, value: '3.134500' }] }],
  });
  expect(JSON.parse(table.query.get('code_selectors')!)).toEqual({ include: [{ type: 'fund_code', thscodes: funds }] });
  expect(table.payload).toMatchObject({ rows: [{ name: fund, facts: [{ value: '3.134500' }] }] });
  const scores = await scene('market:fund-diagnosis', { fund }, { item: [{
    thscode: fund, dimensions: [{ year: '3', integrate_score: '42' }],
    peer_dimensions: [{ year: '1', integrate_score: '22' }, { year: '3', integrate_score: '51' }],
  }] });
  expect(scores.query.get('thscode')).toBe(fund);
  expect(scores.payload).toMatchObject({ rows: [{ name: '3', code: fund, facts: expect.arrayContaining([
    expect.objectContaining({ value: '42' }), expect.objectContaining({ value: '51' }),
  ]) }] });
});

it.each([
  ['auction-dates', { date: '2026-01-01' }, { dates: [] }, { dates: ['2026-02-30'] }],
  ['auction-opportunities', { day: '2026-02-29', board: 'all', page: 1, excludeSt: false }, { item: [] }, { item: [{}] }],
  ['fund-rsi', { fund: '000001.OF', days: 2 }, { time_range: [], data: [] },
    { indexes: [{ index_id: 'rsi_pct' }], time_range: [], data: [{ thscode: '000001.OF', values: [{ idx: 0, values: [3] }] }] }],
  ['fund-drawdown-comparison', { funds: ['000001.OF', '000001.OF'] }, { data: [] }, { data: [{ values: [] }] }],
  ['fund-diagnosis', { fund: '000001.SH' }, { item: [] }, { item: [{ thscode: '000001.OF', dimensions: 'broken' }] }],
] as const)('market:%s 拒绝无效参数和错误容器，保留合法空表', async (name, params, empty, broken) => {
  const match = bindings(client).find(b => b.scene === 'market:' + name)!;
  expect(await match.supports!({ params })).toBe(false);
  expect(match.adapt!(empty)).toMatchObject({ rows: [] });
  for (const value of [null, {}, broken]) expect(() => match.adapt!(value)).toThrow(expect.objectContaining({ code: 'upstream-error' }));
});

it('指标响应含错误基金、重复代码或损坏的数值容器时拒绝写入场景缓存', async () => {
  const fund = '000001.OF';
  const row = { thscode: fund, values: [{ idx: 0, value: null }] };
  for (const data of [[row, row], [{ ...row, thscode: '000002.OF' }], [{ ...row, values: [{}] }]]) {
    await expect(scene('market:fund-drawdown-comparison', { funds: [fund] }, {
      indexes: [{ index_id: 'maxDrawDownWeek' }], data,
    })).rejects.toMatchObject({ code: 'upstream-error' });
  }
  await expect(scene('market:fund-rsi', { fund, days: 30 }, {
    indexes: [{ index_id: 'rsi_pct' }], data: [{ thscode: fund, values: [{ idx: 0, values: [] }] }], time_range: [1704729600000],
  })).rejects.toMatchObject({ code: 'upstream-error' });
});

it('官方场景按工作区检查凭据，标的覆盖不依赖凭据', async () => {
  const scoped = new ThsClient(() => ({
    set: vi.fn(), resolve: async (_, workspace) => workspace === 'A' ? { value: 'key' } : undefined,
  }), () => undefined);
  const candidates = bindings(scoped);
  for (const candidate of candidates) {
    expect(await candidate.available!()).toBe(false);
    expect(await candidate.available!({ workspace: 'A' })).toBe(true);
    expect(await candidate.available!({ workspace: 'B' })).toBe(false);
  }
  const binding = candidates.find(b => b.scene === 'instrument:financials')!;
  expect(await binding.supports!({ params })).toBe(true);
  expect(await binding.supports!({ params, workspace: 'A' })).toBe(true);
  expect(await binding.supports!({ params: { ...params, market: 'hk' }, workspace: 'A' })).toBe(false);
});

it('preserves signed rank changes without inventing editorial themes', async () => {
  const result = await scene('home:ranking:dsh-invest-home.ths-hot', { period: 'hour', limit: 10 },
    { item: [{ ...stock, heat: '1.5', rank: 6, rank_change: -3 }] });
  expect(result.query.get('period')).toBe('hour');
  expect(result.payload).toEqual({ items: [{ ticker: '600519', name: 'A', market: 'sh', heat: 1.5, rank: 6, rankChange: -3 }] });
});

it.each(['home:limit-up', 'market:a-share-limit-up', 'home:ranking:eastmoney.a-share-limit-up'])('maps %s through the real read path', async id => {
  const result = await scene(id, { limit: 12 }, { pagination: { total: 95 },
    item: [{ ...stock, last_price: 10, price_change_ratio_pct: 10, continue_day_cnt: 2, limit_up_time: '10:00' }] });
  expect(result.query.get('size')).toBe('12');
  expect(result.payload).toMatchObject({ count: 95, rows: [{ ticker: '600519', price: 10, changePct: 10, streak: 2 }] });
  expect(result.payload).not.toHaveProperty('rows.0.time');
});

it('maps fractional leaderboard moves and leaves yuan amounts unchanged', async () => {
  const { payload } = await scene('market:a-share-lhb', { limit: 1 }, { stock_items: [{ ...stock, change: -0.1, net_value: 125 }, stock] });
  expect(payload).toMatchObject({ rows: [{ netBuy: 125, changePct: -10 }] });
});

it('uses fiscal year-end and parent net profit, not filing date or total earnings', async () => {
  const result = await scene('instrument:financials', params, { item: [{
    period: 'annual', period_end_ms: Date.parse('2024-12-30T16:00Z'), report_date_ms: Date.parse('2025-04-01'),
    net_profit: 100, parent_holder_net_profit: 95, basic_eps: 0.7,
  }] });
  expect(result.query.get('thscode')).toBe('600519.SH');
  expect(result.payload).toMatchObject({ ticker: '600519', rows: [{ period: '2024-12-31', netProfit: 95, eps: 0.7 }] });
  const valuation = await scene('instrument:company-fundamental', params, { item: [{ ...stock, pe_ttm: -12, pb_mrq: null }] });
  expect(valuation.payload).toEqual({ ticker: '600519', peTtm: -12 });
  const dividends = await scene('instrument:dividend', params, { ticker: '600519', item: [
    { ex_date_ms: Date.parse('2025-12-19'), dividend_per_share: 0.8 }, { per_share_bonus: 0.25 },
  ] });
  expect(dividends.payload).toMatchObject({ rows: [{ date: '2025-12-19', dividendPerShare: 0.8 }] });
});

it('keeps the full index identity and does not invent historical weights', async () => {
  const result = await scene('instrument:index-constituents', { index: '886042.TI' }, { item: [stock] });
  expect(result.query.get('thscode')).toBe('886042.TI');
  expect(result.payload).toEqual({ index: '886042.TI', rows: [{ code: '600519', market: 1, name: 'A' }] });
});

it('maps flashes without losing long IDs or unsafe URLs reaching the consumer', async () => {
  const result = await scene('market:flash', { limit: 10 }, { items: [
    { id: '9007199254740993', title: 'A', create_time_ms: Date.UTC(2026, 0, 1), encoded_url: 'javascript:alert(1)' },
  ] });
  expect(result.query.get('seq')).toBe('0');
  expect(result.payload).toEqual({ items: [{ id: '9007199254740993', title: 'A', time: '2026-01-01 08:00:00', summary: '' }] });
});

it('uses disclosed equity weights for ETF holdings, filtering out bonds and other reporting periods', async () => {
  const result = await scene('instrument:etf-holdings', { ticker: '510300', market: 'cn', venue: 'sse' }, { item: [
    { ...stock, stock_name: 'A', hold_ratio: 4.67, end_date_ms: Date.UTC(2026, 5, 30), asset_type: 'stock' },
    { ...stock, stock_name: 'A', hold_ratio: 2, end_date_ms: Date.UTC(2026, 2, 31), asset_type: 'stock' },
    { asset_type: 'bond', hold_ratio: 20 },
  ] });
  expect(result.query.get('thscode')).toBe('510300.SH');
  expect(result.payload).toEqual({ ticker: '510300', asOf: '2026-06-30', rows: [{ code: '600519', name: 'A', market: 1, weightPercent: 4.67 }] });
});

it('uses Friday at Shanghai midnight for weekend limit-up scenes and respects explicit dates', async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(Date.parse('2026-12-25T16:05:00Z'));
    const page = { pagination: { total: 0 }, item: [] };
    const latest = await scene('market:a-share-limit-up', { limit: 20 }, page);
    expect(latest.query.get('date_ms')).toBe(String(Date.parse('2026-12-25T00:00:00+08:00')));
    const date_ms = Date.parse('2026-12-23T00:00:00+08:00');
    const explicit = await scene('market:a-share-limit-up', { limit: 20, date_ms }, page);
    expect(explicit.query.get('date_ms')).toBe(String(date_ms));
  } finally { vi.useRealTimers(); }
});

it.each([
  ['2027-01-01T00:30:00+08:00', '2026-12-31'],
  ['2026-10-07T14:00:00+08:00', '2026-09-30'],
  ['2027-01-04T09:24:59+08:00', '2026-12-31'],
  ['2027-01-04T09:25:00+08:00', '2027-01-04'],
])('竞价和涨停池在 %s 默认取已结束集合竞价的最近交易日', async (now, expected) => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(Date.parse(now));
    const auction = await scene('home:auction', { latest: true }, { item: [] });
    expect(auction.query.get('date')).toBe(expected);
    const pool = await scene('market:a-share-limit-up', { limit: 20 }, { pagination: { total: 0 }, item: [] });
    expect(pool.query.get('date_ms')).toBe(String(Date.parse(expected + 'T00:00:00+08:00')));
  } finally { vi.useRealTimers(); }
});

it('期货日持仓在休市和日盘收盘前查询上一交易日，保留手选日期', async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(Date.parse('2027-01-04T14:59:00+08:00'));
    const positions = await scene('market:futures-positions', { latest: true }, { item: [] });
    expect(positions.query.get('date')).toBe('2026-12-31');
    expect(positions.query.has('latest')).toBe(false);
    const contract = 'CU2702.SHF';
    const latest = await scene('market:futures-contract-positions', { contract, latest: true }, { position_item: [] });
    expect(latest.query.get('date')).toBe('2026-12-31');
    expect(latest.query.get('variety')).toBe('CU');
    const explicit = await scene('market:futures-positions', { date: '2027-01-01' }, { item: [] });
    expect(explicit.query.get('date')).toBe('2027-01-01');
  } finally { vi.useRealTimers(); }
});

it('keeps auction percentages, exchange identity and the most recent weekday', async () => {
  const { payload, query } = await scene('home:auction', { latest: true }, { item: [{ ...stock, auction_pct: -1.2 }] });
  expect(query.has('latest')).toBe(false);
  expect([1, 2, 3, 4, 5]).toContain(new Date(query.get('date')!).getUTCDay());
  expect(payload).toMatchObject({ rows: [{ target: { venue: 'ths.sh.stock', ticker: '600519' }, changePct: -1.2 }] });
  const individual = await scene('instrument:auction', params, { item: [{ ...stock, auction_price: 32 }] });
  expect(individual.query.get('thscodes')).toBe('600519.SH');
  expect(individual.payload).toMatchObject({ rows: [{ price: 32 }] });
  const events = await scene('instrument:stock-events', params, { items: [{ tag_name: 'event', create_time: Date.parse('2026-01-01T16:00Z') }] });
  expect(events.payload).toMatchObject({ rows: [{ name: 'event', date: '2026-01-02' }] });
});

it('maps the fractional seal rate and keeps zero counts', async () => {
  const { payload } = await scene('market:limit-statistics', {}, { seal_rate: 0.83, limit_up_stock_count: 5,
    open_stock_count: 0, page_boards: [{ board_level: '首板', stock_count: 3 }] });
  expect(payload).toMatchObject({ sealed: 5, opened: 0, sealPct: 83, rows: [{ name: '首板', count: 3 }] });
});

it('routes OTC fund codes independently of ETF symbols', async () => {
  const fund = { fund: '000001.OF' };
  const profile = await scene('market:fund-profile', fund, { item: [{ fund_name: 'Fund', unit_nav: 1.125,
    manager_info: [{ manager_name: 'A', tenure_return_pct: -2.4 }] }] });
  expect(profile.query.get('thscode')).toBe(fund.fund);
  expect(profile.payload).toMatchObject({ rows: [{ nav: 1.125, managers: [{ name: 'A', returnPct: -2.4 }] }] });
  const portfolio = await scene('market:fund-portfolio', fund, { item: [{ ...stock, stock_name: 'A', asset_type: 'stock', hold_ratio: 3.5 }] });
  expect(portfolio.query.get('thscode')).toBe(fund.fund);
  expect(portfolio.payload).toMatchObject({ rows: [{ name: 'A', weight: 3.5, target: { ticker: '600519' } }] });
});

it('discards unsafe topic links while retaining article titles', async () => {
  const { payload } = await scene('market:topics', { limit: 10 }, { items: [{ title: 'Title', url: 'javascript:alert(1)' }] });
  expect(payload).toMatchObject({ rows: [{ name: 'Title', url: undefined }] });
});

it('shares rank and instrument targets across home and the review tab', async () => {
  const data = { item: [{ ...stock, rank: 8, rank_change: -3 }] };
  const home = await scene('home:skyrocket', { period: 'hour', limit: 5 }, data);
  const market = await scene('market:skyrocket', {}, data);
  expect(home.payload).toEqual(market.payload);
  expect(home.payload).toMatchObject({ rows: [{ rank: 8, target: { venue: 'ths.sh.stock', ticker: '600519' } }] });
});

it('queries quarterly statements by exchange code and displays Shanghai period ends', async () => {
  const { query, payload } = await scene('instrument:balance', { ...params, period: 'quarterly' },
    { item: [{ period_end_ms: Date.parse('2025-03-30T16:00Z'), assets_total: 123, total_debt: 0 }] });
  expect(Object.fromEntries(query)).toMatchObject({ thscode: stock.thscode, period: 'quarterly', limit: '5' });
  expect(payload).toMatchObject({ rows: [{ name: '2025-03-31', facts: [
    { value: 123, format: 'amount' }, { value: 0 }, { value: null }, { value: null },
  ] }] });
});

it('keeps buy and sell seats separate and converts fractional net rates once', async () => {
  const date = '2025-05-07';
  const { query, payload } = await scene('instrument:institutional-trades', { ...params, date },
    { item: [{ end_date: date, org_net_rate: -0.125, buy_departments: [{ department_id: '001' }],
      sell_departments: [{ department_id: '002' }, { name: 'No ID' }] }] });
  expect(query.get('date')).toBe(date);
  expect(payload).toMatchObject({ rows: [{ seats: [{ side: 'buy', id: '001' }, { side: 'sell', id: '002' }],
    facts: expect.arrayContaining([{ zh: '净买入比例', en: 'Net ratio', value: -12.5, format: 'percent' }]) }] });
});

it('only offers OTC fund targets in fund search and preserves percentage points', async () => {
  const { query, payload } = await scene('market:fund-search', { query: '测试' }, { item: [
    stock, { thscode: '110011.OF', name: '测试' }, { thscode: '510300.SH', name: 'ETF' },
  ] });
  expect(Object.fromEntries(query)).toMatchObject({ q: '测试', asset_type: 'fund-otc' });
  expect(payload).toMatchObject({ rows: [{ name: '测试', code: '110011.OF' }] });
  const sectors = await scene('market:fund-industries', { fund: '110011.OF' },
    { item: [{ industry_name: 'F', ratio_pct: 3.2 }] });
  expect(sectors.query.get('thscode')).toBe('110011.OF');
  expect(sectors.payload).toMatchObject({ rows: [{ facts: [{ value: 3.2, format: 'percent' }] }] });
});

it.each(['futures', 'options'])('keeps the %s trading date separate from the night session', async kind => {
  const { payload, query } = await scene('market:' + kind + '-session', { contract: 'au2612.SHF' },
    { trade_date: '2026-06-08', trade_stages: [{ trade_period: 'night',
      trade_ranges: [{ begin_time: Date.parse('2026-06-05T13:00Z'), end_time: Date.parse('2026-06-05T18:30Z') }] }] });
  expect(query.get('thscode')).toBe('au2612.SHF');
  expect(payload).toMatchObject({ date: '2026-06-08', rows: [{ name: 'night', facts: [
    { value: '2026-06-05 21:00' }, { value: '2026-06-06 02:30' },
  ] }] });
});

it('preserves opaque flash cursors and renders article content as plain text', async () => {
  const cursor = '9007199254740993123';
  const published = Date.parse('2026-05-04T09:00Z');
  const { query } = await scene('market:flash-refresh', { channel: 'hk', cursor, published }, { items: [] });
  expect(Object.fromEntries(query)).toMatchObject({ tag_id: '21105', seq: cursor, create_time_ms: String(published) });
  const { payload } = await scene('market:article', { article: 'abc123' },
    { encoded_seq: 'abc123', title: 'Headline', content: '<p>One &amp; two</p><img src="untrusted">' });
  expect(payload).toMatchObject({ rows: [{ name: 'Headline', note: 'One & two' }] });
});

it('keeps the reported precision of cash ratios and distinguishes turnover multiples', async () => {
  const report = '2025-1';
  const { payload, query } = await scene('instrument:financial-indicators', { ...params, report }, {
    report, thscode: stock.thscode, abilities: [{ indicators: [
      { index_id: 'cash_ratio', value: '89.12000000' },
      { index_id: 'receive_account_turnover_ratio', value: '2.800' },
      { index_id: 'sale_gross_margin', value: null },
      { index_id: 'new_metric', value: '4' },
    ] }],
  });
  expect(query.get('report')).toBe(report);
  expect(payload).toMatchObject({ rows: [{ facts: [{ value: '89.12000000%' }, { value: '2.800' }, { value: null }] }] });
});

it('uses the last opaque sequence for historical news and respects the topic end marker', async () => {
  const before = '9007199254740993123';
  const page = await scene('market:news-by-category', { channel: 'us', before }, { items: [] });
  expect(Object.fromEntries(page.query)).toMatchObject({ seq: before, tag_id: '21107' });
  const topics = await scene('market:topics', { limit: 10 }, { items: [{ title: 'A' }], has_more: true, next_cursor: 'page-B' });
  expect(topics.payload).toMatchObject({ next: 'page-B' });
  const end = await scene('market:topics', { cursor: 'page-B', limit: 10 }, { items: [], has_more: false, next_cursor: 'page-C' });
  expect(end.query.get('cursor')).toBe('page-B');
  expect(end.payload).not.toHaveProperty('next');
});

it.each([
  ['market:index-closes', '399001', '000001'],
  ['market:etf-closes', '159915', '510300'],
])('maps %s by code and Shanghai day, retaining empty groups and the last valid close', async (id, sz, sh) => {
  const date = Date.parse('2026-10-19T16:00:00Z');
  const result = await scene(id, { tickers: [sz, sh, sz] }, { interval: '1d', adjust: null, item: [
    { thscode: sh + '.SH', item: [] },
    { thscode: sz + '.SZ', item: [
      { date_ms: date, close_price: 3 }, { date_ms: date - 86400000, close_price: 1 },
      { date_ms: date, close_price: 2 }, { date_ms: date + 86400000, close_price: null },
    ] },
  ] });
  expect(result.query.get('thscodes')).toBe(sz + '.SZ,' + sh + '.SH');
  expect(result.query.get('interval')).toBe('1d');
  expect(+result.query.get('end')! - +result.query.get('start')!).toBe(120 * 86400000);
  expect(result.payload).toEqual({ series: [
    { ticker: sh, points: [] },
    { ticker: sz, points: [{ date: '2026-10-19', close: 1 }, { date: '2026-10-20', close: 2 }] },
  ] });
});

it('declines malformed board requests and never assigns a close to a different market', async () => {
  const binding = bindings(client).find(b => b.scene === 'market:etf-closes')!;
  for (const tickers of [[], ['000001'], ['510300.SH'], ['510300', null], Array(11).fill('510300')]) {
    expect(await binding.supports!({ params: { tickers } })).toBe(false);
  }
  expect(() => binding.adapt!({ interval: '1d', item: [{ thscode: '510300.SZ', item: [] }] })).toThrow();
});

it.each([
  ['income', 'operating_income'], ['balance', 'assets_total'], ['cash-flow', 'act_cash_flow_net'],
])('selects one annual %s per member with its actual year, currency and missing fields', async (report, metric) => {
  const { query, payload } = await scene('instrument:member-' + report, { tickers: ['600519', '000858'] }, { item: [
    { thscode: '000858.SZ', item: [] },
    { thscode: '600519.SH', item: [{ thscode: '600519.SH', period: 'annual', currency: 'CNY',
      period_end_ms: Date.parse('2025-12-30T16:00:00Z'), [metric]: -123 }] },
  ] });
  expect(Object.fromEntries(query)).toEqual({ thscodes: '600519.SH,000858.SZ', period: 'annual', limit: '1' });
  expect(payload).toMatchObject({ rows: [{ name: '600519', date: '2025-12-31', code: 'CNY',
    facts: [{ value: -123, format: 'amount' }, { value: null }, { value: null }] }] });
});

it('rejects a report attributed to the wrong member', async () => {
  const match = bindings(client).find(b => b.scene === 'instrument:member-balance')!;
  expect(() => match.adapt!({ item: [{ thscode: '000858.SZ', item: [
    { thscode: '600519.SH', period: 'annual', period_end_ms: Date.parse('2025-12-31') },
  ] }] })).toThrow();
});

it.each([
  ['hk-issue', { issue_code: 'HK2636' }, { issue_code: '' }, undefined],
  ['department-record', { department_id: '012', classic_record: { name: 'A', thscode: '600519.SH' } },
    { department_id: '012', classic_record: [] }, { department_id: '012', classic_record: null }],
  ['futures-contract', { thscode: 'CU2601.SHF' }, { thscode: '' }, { thscode: null }],
  ['options-contract', { thscode: 'IO2601-C-4000.CFE' }, { thscode: 1 }, { thscode: null }],
  ['notice', { seq: '012', summary: { items: [{ title: 'A' }] } },
    { seq: '012', summary: {} }, { seq: '012', summary: null }],
] as const)('ths:api-%s 拒绝无关载荷，仅在明确无数据时给空行', (slug, normal, broken, empty) => {
  const adapt = bindings(client).find(b => b.source === 'ths:api-' + slug)!.adapt!;
  for (const bad of [null, { unrelated: true }, broken]) {
    expect(() => adapt(bad)).toThrow(expect.objectContaining({ code: 'upstream-error' }));
  }
  expect(adapt(normal)).toMatchObject({ rows: [expect.any(Object)] });
  if (empty) expect(adapt(empty)).toEqual({ rows: [] });
  if (slug === 'notice') expect(adapt({ seq: '012', summary: { items: [] } })).toEqual({ rows: [] });
});
