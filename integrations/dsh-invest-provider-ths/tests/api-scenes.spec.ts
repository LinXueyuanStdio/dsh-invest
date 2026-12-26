import { expect, it, vi } from 'vitest';
import { ThsClient } from '../src/host/api-client.ts';
import { apiDatasets } from '../src/host/api-datasets.ts';
import { bindings } from '../src/host/api-scenes.ts';

const client = new ThsClient(() => undefined, () => 'key');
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

it('does not select unconfigured or incompatible targets', async () => {
  const scoped = new ThsClient(() => ({ set: vi.fn(), resolve: async (_, workspace) => workspace ? { value: 'key' } : undefined }), () => undefined);
  const binding = bindings(scoped).find(b => b.scene === 'instrument:financials')!;
  expect(await binding.supports!({ params })).toBe(false);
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
