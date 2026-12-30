import { expect, it, vi } from 'vitest';
import { coinglassDatasets } from '../src/host/datasets.ts';
import { coinglassExtendedDatasets } from '../src/host/extended.ts';

const coin = { coin: 'BTC' };
const pair = { exchange: 'Binance', symbol: 'BTCUSDT' };
const time = 1_700_000_000_000;
const ohlc = { time, open: 1, high: 2, low: 0, close: '1.2' };
const badLimit = { limit: 0 };
const badCoin = { coin: 123 };

type Params = Record<string, unknown>;
type Contract = [Params, Params | undefined, unknown, 'rows' | 'points' | 'data', unknown];
const contracts: Record<string, Contract> = {
  'liquidation-history': [coin, badCoin,
    { time, aggregated_long_liquidation_usd: 11, aggregated_short_liquidation_usd: 3 }, 'points', { longUsd: 11 }],
  'open-interest': [coin, badCoin, ohlc, 'points', { close: 1.2 }],
  'funding-rate': [pair, { symbol: '' }, ohlc, 'points', { close: 1.2 }],
  'etf-flows': [{}, { days: 0 },
    { timestamp: time, flow_usd: 20, price_usd: 100, etf_flows: [] }, 'points', { flowUsd: 20 }],
  'exchange-rank': [{}, badLimit, { exchange: 'OKX', open_interest_usd: 21 }, 'rows', { openInterestUsd: 21 }],
  'pairs-markets': [coin, badCoin,
    { exchange_name: 'OKX', instrument_id: 'BTCUSDT', symbol: 'BTC/USDT', current_price: 999,
      price_change_percent_24h: 1, volume_usd: 200, long_volume_usd: 120, short_volume_usd: 80,
      open_interest_usd: 300, open_interest_quantity: 1, open_interest_volume_radio: 1.5 }, 'rows', { price: 999 }],
  'liquidation-coins': [{}, badLimit,
    { symbol: 'BTC', liquidation_usd_24h: 10, long_liquidation_usd_24h: 8, short_liquidation_usd_24h: 2 },
    'rows', { liquidationUsd24h: 10 }],
  'liquidation-exchanges': [{}, { range: '33h' },
    { exchange: 'OKX', liquidation_usd: 2 }, 'rows', { liquidationUsd: 2 }],
  'open-interest-exchanges': [coin, badCoin,
    { exchange: 'OKX', symbol: 'BTC', open_interest_usd: 100, open_interest_quantity: 2 }, 'rows', { openInterestUsd: 100 }],
  'long-short-ratio': [{}, { kind: 'invalid' },
    { time, global_account_long_percent: 60, global_account_short_percent: 40, global_account_long_short_ratio: 1.5 },
    'points', { ratio: 1.5 }],
  'funding-rate-weighted': [coin, badCoin, ohlc, 'points', { close: 1.2 }],
  'option-max-pain': [{ ...coin, exchange: 'Deribit' }, badCoin,
    { date: '270101', max_pain_price: '123', call_open_interest: 1, put_open_interest: 2,
      call_open_interest_notional: 3, put_open_interest_notional: 4 }, 'rows', { maxPainPrice: 123 }],
  'option-info': [coin, badCoin,
    { exchange_name: 'Deribit', open_interest: 10, open_interest_usd: 100, open_interest_change_24h: 1, volume_usd_24h: 5 },
    'rows', { openInterestUsd: 100 }],
  basis: [pair, badLimit,
    { time, open_basis: 1, close_basis: 2, open_change: 3, close_change: 4 }, 'points', { closeBasis: 2 }],
  cgdi: [{}, undefined, { time, cgdi_index_value: 123 }, 'points', { value: 123 }],
  cdri: [{}, undefined, { time, cdri_index_value: 48 }, 'points', { value: 48 }],
  'coinbase-premium': [{}, badLimit,
    { time: time / 1000, premium: 10, premium_rate: 0.1, coinbase_price: 100 }, 'points', { time, premiumRate: 0.1 }],
  'exchange-balance-list': [coin, badCoin, { exchange_name: 'OKX', total_balance: 123 }, 'rows', { totalBalance: 123 }],
  api: [{ path: '/api/futures/supported-coins' }, { path: '/forbidden' }, 'BTC', 'data', 'BTC'],
};

function providers(configured: boolean) {
  const options = { auth: { environment: () => configured ? { COINGLASS_API_KEY: 'test' } : {} } };
  return [...coinglassDatasets(options), ...coinglassExtendedDatasets(options)];
}

it('每个已注册 dataset 都有独立业务夹具', () => {
  expect(providers(true).map(p => p.id).sort()).toEqual(Object.keys(contracts).map(k => 'coinglass:' + k).sort());
});

it.each(Object.entries(contracts))('%s 校验转换、空值、畸形、参数与凭据', async (slug, [params, invalid, row, field, expected]) => {
  const id = 'coinglass:' + slug;
  const configured = providers(true).find(p => p.id === id)!;
  const missing = providers(false).find(p => p.id === id)!;
  const fetchJson = vi.fn(async (_url: string, _init?: { headers?: Readonly<Record<string, string>> }) => ({ status: 200, body: {} as unknown }));
  const ctx = { port: { fetchJson }, params, signal: new AbortController().signal };
  await expect(missing.read(ctx)).rejects.toMatchObject({ code: 'unconfigured' });
  if (invalid) await expect(configured.read({ ...ctx, params: { ...params, ...invalid } }))
    .rejects.toMatchObject({ code: 'bad-args' });
  expect(fetchJson).not.toHaveBeenCalled();
  const read = (body: unknown) => {
    fetchJson.mockResolvedValueOnce({ status: 200, body });
    return configured.read(ctx);
  };
  await expect(read({ code: '0', data: [row] })).resolves.toMatchObject({ [field]: [expected] });
  expect(fetchJson).toHaveBeenCalledOnce();
  expect(fetchJson.mock.calls[0]![1]?.headers?.['CG-API-KEY']).toBe('test');
  await expect(read({ code: '0', data: [] })).resolves.toMatchObject({ [field]: [] });
  await expect(read({ code: '0' })).rejects.toMatchObject({ code: 'upstream-error' });
  if (slug !== 'api') {
    await expect(read({ code: '0', data: [{ unexpected: true }] })).rejects.toMatchObject({ code: 'upstream-error' });
  }
  fetchJson.mockResolvedValueOnce({ status: 401, body: null });
  await expect(configured.read(ctx)).rejects.toMatchObject({ code: 'unconfigured' });
  fetchJson.mockResolvedValueOnce({ status: 403, body: null });
  await expect(configured.read(ctx)).rejects.toMatchObject({ code: 'not-covered' });
  await expect(read({ code: '401' })).rejects.toMatchObject({ code: 'unconfigured' });
  await expect(read({ code: '429' })).rejects.toMatchObject({ code: 'rate-limited' });
  const sent = fetchJson.mock.calls.length;
  await expect(configured.read(ctx)).rejects.toMatchObject({ code: 'rate-limited' });
  expect(fetchJson).toHaveBeenCalledTimes(sent);
});
