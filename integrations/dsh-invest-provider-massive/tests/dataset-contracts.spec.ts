import { expect, it } from 'vitest';
import { massiveDatasets } from '../src/host/datasets/index.ts';
import { envAuth, openGate, portOf } from './helpers.ts';

type Params = Record<string, unknown>;
type Contract = [path: string, params: Params, invalid: Params | undefined, body: unknown, empty?: unknown];
const base = 'https://example.test';
const badTicker = { ticker: '' };
const badAsset = { assetClass: 'invalid' };
const badDate = { date: '2025-02-29' };
const badCurrency = { from: '2025-01-01' };
const stock = { ticker: 'AAPL' };
const option = { ticker: 'O:SPY280121C00750000' };
const forex = { from: 'EUR', to: 'USD' };
const date = '2025-01-02';
const contract = encodeURIComponent(option.ticker);

function list(path: string, row: Params, params: Params = {}, invalid: Params | undefined = { limit: 0 }): Contract {
  return [path, params, invalid, { status: 'OK', results: [row], next_url: base + path + '?cursor=next' }, { results: [] }];
}
function indicator(name: string): Contract {
  return ['/v1/indicators/' + name + '/AAPL', stock, badTicker,
    { results: { values: [{ timestamp: 1_700_000_000_000, value: 1.25 }] } }, { results: { values: [] } }];
}
function movers(path: string, ticker: string): Contract {
  return ['/v2/snapshot/locale/' + path + '/gainers', {}, { direction: 'other' }, { tickers: [{ ticker }] }, { tickers: [] }];
}

const contracts: Record<string, Contract> = {
  'market-status': ['/v1/marketstatus/now', {}, undefined, { market: 'open' }],
  'market-holidays': ['/v1/marketstatus/upcoming', {}, undefined, [{ date, status: 'closed' }], []],
  exchanges: list('/v3/reference/exchanges', { id: 1, name: 'NYSE' }, {}, badAsset),
  'condition-codes': list('/v3/reference/conditions', { id: 1, name: 'Regular Sale' }),
  'ticker-types': list('/v3/reference/tickers/types', { code: 'CS' }, {}, badAsset),
  'related-tickers': list('/v1/related-companies/AAPL', { ticker: 'MSFT' }, stock, badTicker),
  'stock-day-bar': ['/v1/open-close/AAPL/' + date, { ...stock, date }, badDate, { symbol: 'AAPL', close: 25 }],
  'treasury-yields': list('/fed/v1/treasury-yields', { date, yield_10_year: 4.2 }),
  inflation: list('/fed/v1/inflation', { date, cpi: 302 }),
  'inflation-expectations': list('/fed/v1/inflation-expectations', { date, market_5_year: 2.3 }),
  'labor-market': list('/fed/v1/labor-market', { date, unemployment_rate: 4 }),
  'funding-conditions': list('/fed/v1/funding-conditions', { date, sofr: 4 }),
  dividends: list('/stocks/v1/dividends', { ...stock, cash_amount: 1 }),
  splits: list('/stocks/v1/splits', { ...stock, split_from: 1, split_to: 2 }),
  'short-interest': list('/stocks/v1/short-interest', { ...stock, short_interest: 120 }),
  'short-volume': list('/stocks/v1/short-volume', { ...stock, short_volume: 42 }),
  ratios: list('/stocks/financials/v1/ratios', { ...stock, price_to_earnings: 12 }),
  'income-statements': list('/stocks/financials/v1/income-statements', { revenue: 10 }, stock),
  'balance-sheets': list('/stocks/financials/v1/balance-sheets', { total_assets: 250 }, stock),
  'cash-flow-statements': list('/stocks/financials/v1/cash-flow-statements', { net_income: 20 }, stock),
  sma: indicator('sma'),
  ema: indicator('ema'),
  rsi: indicator('rsi'),
  macd: indicator('macd'),
  'stock-trades': list('/v3/trades/AAPL', { price: 100 }, stock, badTicker),
  'stock-quotes': list('/v3/quotes/AAPL', { bid_price: 100 }, stock, badTicker),
  'stock-last-trade': ['/v2/last/trade/AAPL', stock, badTicker, { results: { T: 'AAPL', p: 25 } }],
  'stock-last-quote': ['/v2/last/nbbo/AAPL', stock, badTicker, { results: { T: 'AAPL', P: 25 } }],
  'stock-movers': movers('us/markets/stocks', 'AAPL'),
  'crypto-movers': movers('global/markets/crypto', 'X:BTCUSD'),
  'fx-movers': movers('global/markets/forex', 'C:EURUSD'),
  'option-trades': list('/v3/trades/' + contract, { price: 1 }, option, badTicker),
  'option-quotes': list('/v3/quotes/' + contract, { ask_price: 2 }, option, badTicker),
  'option-last-trade': ['/v2/last/trade/' + contract, option, badTicker, { results: { T: option.ticker, p: 1 } }],
  'option-contracts': list('/v3/reference/options/contracts', option, {}, { expired: 'false' }),
  'option-contract': ['/v3/reference/options/contracts/' + contract, option, badTicker, { results: option }],
  'option-chain': list('/v3/snapshot/options/SPY', { details: option }, { underlying: 'SPY' }, { underlying: '' }),
  'option-contract-snapshot': ['/v3/snapshot/options/SPY/' + contract,
    { ...option, underlying: 'SPY' }, badTicker, { results: { details: option } }],
  'option-greeks-iv': list('/options/v1/analytics', { ...option, delta: 0.5 }),
  'option-open-interest': list('/options/v1/open-interest', { ...option, open_interest: 12 }),
  'option-open-interest-by-underlying': list('/options/v1/open-interest/underlying', { underlying: 'SPY', open_interest: 20 }),
  'option-exposure': list('/options/v1/analytics/underlying', { underlying: 'SPY', gamma: 1 }),
  'option-exposure-by-strike': list('/options/v1/analytics/strike', { strike: 750, gamma: 1 }),
  'option-exposure-by-expiration': list('/options/v1/analytics/expiration', { expiration: date, gamma: 1 }),
  'option-unusual-trades': list('/options/v1/unusual-trades', { ...option, price: 1 }),
  'futures-products': list('/futures/v1/products', { product_code: 'GC' }),
  'futures-contracts': list('/futures/v1/contracts', { ticker: 'GCZ6' }, {}, { active: 1 }),
  'futures-schedules': list('/futures/v1/schedules', { date, product_code: 'GC' }),
  'futures-snapshot': list('/futures/v1/snapshot', { ticker: 'GCZ6' }),
  'futures-exchanges': ['/futures/v1/exchanges', {}, undefined, { results: [{ name: 'COMEX' }] }, { results: [] }],
  'futures-market-status': ['/futures/v1/market-status', {}, undefined, { results: [{ status: 'open' }] }, { results: [] }],
  'futures-trades': list('/futures/v1/trades/GCZ6', { price: 25 }, { ticker: 'GCZ6' }, badTicker),
  'futures-quotes': list('/futures/v1/quotes/GCZ6', { bid_price: 25 }, { ticker: 'GCZ6' }, badTicker),
  'fx-quotes': list('/v3/quotes/C%3AEURUSD', { bid_price: 1.1 }, { ticker: 'C:EURUSD' }, badTicker),
  'crypto-trades': list('/v3/trades/X%3ABTCUSD', { price: 100 }, { ticker: 'X:BTCUSD' }, badTicker),
  'fx-last-quote': ['/v1/last_quote/currencies/EUR/USD', forex, badCurrency, { last: { ask: 1.1 } }],
  'fx-conversion': ['/v1/conversion/EUR/USD', forex, badCurrency, { converted: 1.1 }],
  'crypto-last-trade': ['/v1/last/crypto/BTC/USD', { from: 'BTC', to: 'USD' }, badCurrency, { last: { price: 100 } }],
};

function providers(key?: string) {
  return massiveDatasets({ auth: envAuth(key), gate: openGate(), base });
}

it('每个已注册 dataset 都有独立路径和响应夹具', () => {
  expect(providers().map(p => p.id).sort()).toEqual(Object.keys(contracts).map(k => 'massive:' + k).sort());
});

it.each(Object.entries(contracts))('%s 校验出站、凭据、透传、空值、畸形与限流', async (slug, contract) => {
  const [path, params, invalid, body, empty] = contract;
  const id = 'massive:' + slug;
  const provider = providers('test').find(p => p.id === id)!;
  const keyless = providers().find(p => p.id === id)!;
  let response = { status: 200, body };
  const { port, calls } = portOf(() => response);
  const ctx = { params, port, signal: new AbortController().signal };
  const read = (data: unknown, status = 200) => {
    response = { status, body: data };
    return provider.read(ctx);
  };
  const missing = await keyless.read(ctx).catch((err: unknown) => err);
  expect(keyless.classifyError!(missing)).toBe('unconfigured');
  if (invalid) await expect(provider.read({ ...ctx, params: { ...params, ...invalid } }))
    .rejects.toMatchObject({ code: 'bad-args' });
  expect(calls).toHaveLength(0);
  await expect(read(body)).resolves.toEqual(body);
  expect(calls).toHaveLength(1);
  expect(new URL(calls[0]!.url).pathname).toBe(path);
  expect(calls[0]!.headers?.Authorization).toBe('Bearer test');
  if (empty !== undefined) await expect(read(empty)).resolves.toEqual(empty);
  else await expect(read(null)).rejects.toMatchObject({ code: 'upstream-error' });
  for (const bad of [{ unexpected: true }, { status: 'ERROR', results: [] }, { results: [null] }]) {
    await expect(read(bad)).rejects.toMatchObject({ code: 'upstream-error' });
  }
  for (const [status, code] of [[401, 'unconfigured'], [403, 'not-covered'], [429, 'rate-limited']] as const) {
    const err = await read(null, status).catch((e: unknown) => e);
    expect(provider.classifyError!(err)).toBe(code);
  }
  const sent = calls.length;
  await expect(read(body)).rejects.toMatchObject({ code: 'rate-limited' });
  expect(calls).toHaveLength(sent);
});

it.each([
  ['stock-day-bar', { ...stock, date, adjusted: 'false' }],
  ['fx-conversion', { ...forex, precision: -1 }],
  ['fx-conversion', { ...forex, amount: Infinity }],
  ['fx-conversion', { ...forex, from: 'EUR/USD' }],
] as const)('%s 拒绝错误类型、超范围数值或路径字符', async (slug, params) => {
  const { port, calls } = portOf(() => ({ status: 200, body: {} }));
  const provider = providers('test').find(p => p.id === 'massive:' + slug)!;
  await expect(provider.read({ params, port, signal: new AbortController().signal })).rejects.toMatchObject({ code: 'bad-args' });
  expect(calls).toHaveLength(0);
});
