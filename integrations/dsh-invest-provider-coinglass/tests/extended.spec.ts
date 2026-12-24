import { describe, expect, it } from 'vitest';
import type { DatasetProvider, DatasetReadContext, EgressPort } from 'dsh-invest';
import {
  basisParamsOf,
  basisUrl,
  cdriUrl,
  cgdiUrl,
  coinbasePremiumParamsOf,
  coinbasePremiumUrl,
  exchangeBalanceParamsOf,
  exchangeBalanceListUrl,
  exchangeRankParamsOf,
  exchangeRankUrl,
  fundingRateWeightedParamsOf,
  fundingRateWeightedUrl,
  liquidationCoinsParamsOf,
  liquidationCoinsUrl,
  liquidationExchangesParamsOf,
  liquidationExchangesUrl,
  longShortRatioParamsOf,
  longShortRatioUrl,
  openInterestExchangesParamsOf,
  openInterestExchangesUrl,
  optionInfoParamsOf,
  optionInfoUrl,
  optionMaxPainParamsOf,
  optionMaxPainUrl,
  pairsMarketsParamsOf,
  pairsMarketsUrl,
  parseBasisPoints,
  parseCoinbasePremiumPoints,
  parseExchangeBalanceRows,
  parseExchangeRank,
  parseIndexPoints,
  parseLiquidationCoins,
  parseLiquidationExchanges,
  parseLongShortPoints,
  parseOpenInterestExchanges,
  parseOptionInfo,
  parseOptionMaxPain,
  parsePairsMarkets,
} from '../src/host/extended.ts';
import { apiParamsOf, apiUrl, coinglassExtendedDatasets } from '../src/host/extended.ts';

/** 抓 bad-args。 */
function badCodeOf(run: () => unknown): string | undefined {
  try {
    run();
  } catch (error) {
    return (error as { code?: string }).code;
  }
  return undefined;
}

describe('扩展数据集参数', () => {
  it('缺省值', () => {
    expect(exchangeRankParamsOf({})).toEqual({ limit: 100 });
    expect(pairsMarketsParamsOf({ coin: 'btc' })).toEqual({ coin: 'BTC', limit: 100 });
    expect(liquidationCoinsParamsOf({})).toEqual({ limit: 100 });
    expect(liquidationExchangesParamsOf({})).toEqual({ range: '24h' });
    expect(openInterestExchangesParamsOf({ coin: 'btc' })).toEqual({ coin: 'BTC' });
    expect(longShortRatioParamsOf({})).toEqual({
      kind: 'global-account',
      exchange: 'Binance',
      symbol: 'BTCUSDT',
      interval: '1d',
      limit: 30,
    });
    expect(fundingRateWeightedParamsOf({ coin: 'btc' })).toEqual({
      coin: 'BTC',
      weight: 'oi',
      interval: '1d',
      limit: 90,
    });
    expect(optionMaxPainParamsOf({ coin: 'btc', exchange: 'Deribit' })).toEqual({ coin: 'BTC', exchange: 'Deribit' });
    expect(optionInfoParamsOf({ coin: 'btc' })).toEqual({ coin: 'BTC' });
    expect(basisParamsOf({ exchange: 'Binance', symbol: 'BTCUSDT' })).toEqual({
      exchange: 'Binance',
      symbol: 'BTCUSDT',
      interval: '1d',
      limit: 30,
    });
    expect(coinbasePremiumParamsOf({})).toEqual({ interval: '1d', limit: 30 });
    expect(exchangeBalanceParamsOf({ coin: 'btc' })).toEqual({ coin: 'BTC', limit: 100 });
  });

  it('枚举与边界校验', () => {
    expect(badCodeOf(() => liquidationExchangesParamsOf({ range: '2h' }))).toBe('bad-args');
    expect(badCodeOf(() => longShortRatioParamsOf({ kind: 'everyone' }))).toBe('bad-args');
    expect(badCodeOf(() => fundingRateWeightedParamsOf({ coin: 'BTC', weight: 'oi2' }))).toBe('bad-args');
    expect(badCodeOf(() => optionMaxPainParamsOf({ coin: 'BTC' }))).toBe('bad-args');
    expect(badCodeOf(() => exchangeBalanceParamsOf({ coin: 'BTC', limit: 0 }))).toBe('bad-args');
    expect(badCodeOf(() => pairsMarketsParamsOf({ coin: 'BTC', limit: 301 }))).toBe('bad-args');
    expect(badCodeOf(() => longShortRatioParamsOf({ interval: '2d' }))).toBe('bad-args');
  });

  it('URL：路径与查询参数名', () => {
    expect(new URL(exchangeRankUrl()).pathname).toBe('/api/futures/exchange-rank');
    expect(new URL(pairsMarketsUrl(pairsMarketsParamsOf({ coin: 'BTC' }))).searchParams.get('symbol')).toBe('BTC');
    expect(new URL(liquidationCoinsUrl(liquidationCoinsParamsOf({ exchange: 'Binance' }))).searchParams.get('exchange')).toBe('Binance');
    expect(new URL(liquidationCoinsUrl(liquidationCoinsParamsOf({}))).search).toBe('');
    const liquidation = new URL(liquidationExchangesUrl(liquidationExchangesParamsOf({ coin: 'BTC', range: '4h' })));
    expect(liquidation.pathname).toBe('/api/futures/liquidation/exchange-list');
    expect(liquidation.searchParams.get('range')).toBe('4h');
    expect(liquidation.searchParams.get('symbol')).toBe('BTC');
    expect(new URL(openInterestExchangesUrl(openInterestExchangesParamsOf({ coin: 'ETH' }))).searchParams.get('symbol')).toBe('ETH');
    expect(new URL(longShortRatioUrl(longShortRatioParamsOf({ kind: 'top-position' }))).pathname)
      .toBe('/api/futures/top-long-short-position-ratio/history');
    expect(new URL(longShortRatioUrl(longShortRatioParamsOf({}))).pathname)
      .toBe('/api/futures/global-long-short-account-ratio/history');
    expect(new URL(fundingRateWeightedUrl(fundingRateWeightedParamsOf({ coin: 'BTC', weight: 'volume' }))).pathname)
      .toBe('/api/futures/funding-rate/vol-weight-history');
    expect(new URL(fundingRateWeightedUrl(fundingRateWeightedParamsOf({ coin: 'BTC' }))).pathname)
      .toBe('/api/futures/funding-rate/oi-weight-history');
    const maxPain = new URL(optionMaxPainUrl(optionMaxPainParamsOf({ coin: 'BTC', exchange: 'Deribit' })));
    expect(maxPain.searchParams.get('symbol')).toBe('BTC');
    expect(maxPain.searchParams.get('exchange')).toBe('Deribit');
    expect(new URL(optionInfoUrl(optionInfoParamsOf({ coin: 'BTC' }))).searchParams.get('symbol')).toBe('BTC');
    const basis = new URL(basisUrl(basisParamsOf({ exchange: 'Binance', symbol: 'BTCUSDT' })));
    expect(basis.pathname).toBe('/api/futures/basis/history');
    expect(basis.searchParams.get('exchange')).toBe('Binance');
    expect(basis.searchParams.get('symbol')).toBe('BTCUSDT');
    expect(new URL(cgdiUrl()).pathname).toBe('/api/futures/cgdi-index/history');
    expect(new URL(cdriUrl()).pathname).toBe('/api/futures/cdri-index/history');
    expect(new URL(coinbasePremiumUrl(coinbasePremiumParamsOf({}))).pathname).toBe('/api/coinbase-premium-index');
    expect(new URL(exchangeBalanceListUrl(exchangeBalanceParamsOf({ coin: 'BTC' }))).searchParams.get('symbol')).toBe('BTC');
  });
});

describe('扩展数据集解析', () => {
  it('exchange rank：按未平仓额降序，缺字段不补 0', () => {
    expect(parseExchangeRank([
      { exchange: 'OKX', open_interest_usd: 200, volume_usd: 20, liquidation_usd_24h: 2 },
      { exchange: 'Binance', open_interest_usd: 100, volume_usd: 10, liquidation_usd_24h: 1 },
      { exchange: 'NoOIch' },
    ])).toEqual([
      { exchange: 'OKX', openInterestUsd: 200, volumeUsd: 20, liquidationUsd24h: 2 },
      { exchange: 'Binance', openInterestUsd: 100, volumeUsd: 10, liquidationUsd24h: 1 },
      { exchange: 'NoOIch' },
    ]);
  });

  it('pairs markets：camelCase 与可选字段', () => {
    const rows = parsePairsMarkets([
      {
        instrument_id: 'BTCUSDT',
        exchange_name: 'Binance',
        symbol: 'BTC/USDT',
        current_price: 100,
        price_change_percent_24h: -1.2,
        volume_usd: 1000,
        long_volume_usd: 600,
        short_volume_usd: 400,
        open_interest_usd: 500,
        open_interest_quantity: 5,
        open_interest_change_percent_24h: 2.5,
        funding_rate: 0.01,
        next_funding_time: 1700000000000,
        long_liquidation_usd_24h: 10,
        short_liquidation_usd_24h: 20,
        open_interest_volume_radio: 0.5,
      },
    ])!;
    expect(rows).toEqual([{
      exchange: 'Binance',
      instrumentId: 'BTCUSDT',
      symbol: 'BTC/USDT',
      price: 100,
      priceChangePct24h: -1.2,
      volumeUsd: 1000,
      longVolumeUsd: 600,
      shortVolumeUsd: 400,
      openInterestUsd: 500,
      openInterestQuantity: 5,
      openInterestVolumeRatio: 0.5,
      openInterestChangePct24h: 2.5,
      fundingRate: 0.01,
      nextFundingTime: 1700000000000,
      longLiquidationUsd24h: 10,
      shortLiquidationUsd24h: 20,
    }]);
  });

  it('liquidation coins：按 24h 清算额降序；12h/4h/1h 可选', () => {
    expect(parseLiquidationCoins([
      { symbol: 'ETH', liquidation_usd_24h: 10, long_liquidation_usd_24h: 6, short_liquidation_usd_24h: 4 },
      { symbol: 'BTC', liquidation_usd_24h: 20, long_liquidation_usd_24h: 12, short_liquidation_usd_24h: 8, liquidation_usd_12h: 5 },
    ])).toEqual([
      { symbol: 'BTC', liquidationUsd24h: 20, longLiquidationUsd24h: 12, shortLiquidationUsd24h: 8, liquidationUsd12h: 5 },
      { symbol: 'ETH', liquidationUsd24h: 10, longLiquidationUsd24h: 6, shortLiquidationUsd24h: 4 },
    ]);
  });

  it('liquidation exchanges：camelCase 的 long/short 字段，缺一个即可留空', () => {
    expect(parseLiquidationExchanges([
      { exchange: 'All', liquidation_usd: 100, longLiquidation_usd: 60, shortLiquidation_usd: 40 },
      { exchange: 'Binance', liquidation_usd: 80 },
    ])).toEqual([
      { exchange: 'All', liquidationUsd: 100, longLiquidationUsd: 60, shortLiquidationUsd: 40 },
      { exchange: 'Binance', liquidationUsd: 80 },
    ]);
  });

  it('open interest exchanges：按 OI 降序', () => {
    expect(parseOpenInterestExchanges([
      { exchange: 'OKX', symbol: 'BTC', open_interest_usd: 100, open_interest_quantity: 2, open_interest_change_percent_24h: 3 },
      { exchange: 'Binance', symbol: 'BTC', open_interest_usd: 200, open_interest_quantity: 4 },
    ])).toEqual([
      { exchange: 'Binance', symbol: 'BTC', openInterestUsd: 200, openInterestQuantity: 4 },
      { exchange: 'OKX', symbol: 'BTC', openInterestUsd: 100, openInterestQuantity: 2, openInterestChangePct24h: 3 },
    ]);
  });

  it('long short：三种口径的前缀各自对', () => {
    expect(parseLongShortPoints([
      { time: 1, global_account_long_percent: 55, global_account_short_percent: 45, global_account_long_short_ratio: 1.22 },
    ], 'global-account')).toEqual([{ time: 1, longPercent: 55, shortPercent: 45, ratio: 1.22 }]);
    expect(parseLongShortPoints([
      { time: 2, top_account_long_percent: 60, top_account_short_percent: 40, top_account_long_short_ratio: 1.5 },
    ], 'top-account')).toEqual([{ time: 2, longPercent: 60, shortPercent: 40, ratio: 1.5 }]);
    expect(parseLongShortPoints([
      { time: 3, top_position_long_percent: 70, top_position_short_percent: 30, top_position_long_short_ratio: 2.33 },
    ], 'top-position')).toEqual([{ time: 3, longPercent: 70, shortPercent: 30, ratio: 2.33 }]);
    expect(parseLongShortPoints([{ time: 4, global_account_long_percent: 1 }], 'global-account')).toBeUndefined();
  });

  it('option max pain：日期字符串、价格字符串转 number、按到期日升序', () => {
    expect(parseOptionMaxPain([
      { date: '270102', max_pain_price: '200000', call_open_interest: 2, put_open_interest: 2, call_open_interest_notional: 20, put_open_interest_notional: 21 },
      { date: '261020', max_pain_price: '100000', call_open_interest: 1, put_open_interest: 1, call_open_interest_notional: 10, put_open_interest_notional: 11 },
    ])).toEqual([
      { date: '261020', maxPainPrice: 100000, callOpenInterest: 1, putOpenInterest: 1, callOpenInterestNotional: 10, putOpenInterestNotional: 11 },
      { date: '270102', maxPainPrice: 200000, callOpenInterest: 2, putOpenInterest: 2, callOpenInterestNotional: 20, putOpenInterestNotional: 21 },
    ]);
  });

  it('option info / basis / index / coinbase premium / exchange balance', () => {
    expect(parseOptionInfo([
      { exchange_name: 'Deribit', open_interest: 10, open_interest_usd: 100, open_interest_change_24h: 1, volume_usd_24h: 5 },
    ])).toEqual([{ exchange: 'Deribit', openInterest: 10, openInterestUsd: 100, openInterestChangePct24h: 1, volumeUsd24h: 5 }]);
    expect(parseBasisPoints([
      { time: 1000, open_basis: 0.1, close_basis: 0.2, open_change: 5, close_change: 6 },
    ])).toEqual([{ time: 1000, openBasis: 0.1, closeBasis: 0.2, openChange: 5, closeChange: 6 }]);
    expect(parseIndexPoints([{ time: 1000, value: 1000 }], 'value')).toEqual([{ time: 1000, value: 1000 }]);
    expect(parseIndexPoints([{ time: 1000, cdri_index_value: 48 }], 'cdri_index_value')).toEqual([{ time: 1000, value: 48 }]);
    expect(parseCoinbasePremiumPoints([
      { time: 1700000000, premium: 10, premium_rate: 0.1, coinbase_price: 100 },
    ])).toEqual([{ time: 1700000000000, premium: 10, premiumRate: 0.1, coinbasePrice: 100 }]);
    expect(parseExchangeBalanceRows([
      { exchange_name: 'Binance', total_balance: 100, balance_change_1d: 5, balance_change_percent_1d: 1.2 },
    ])).toEqual([{ exchange: 'Binance', totalBalance: 100, balanceChange1d: 5, balanceChangePercent1d: 1.2 }]);
  });
});

describe('扩展 dataset 的注册与读取', () => {
  it('15 个扩展 dataset（含通用端点），全部有 5 分钟轮询下限', () => {
    const datasets = coinglassExtendedDatasets({ auth: { environment: () => ({}) } });
    expect(datasets.map((one) => one.id)).toEqual([
      'coinglass:api',
      'coinglass:exchange-rank',
      'coinglass:pairs-markets',
      'coinglass:liquidation-coins',
      'coinglass:liquidation-exchanges',
      'coinglass:open-interest-exchanges',
      'coinglass:long-short-ratio',
      'coinglass:funding-rate-weighted',
      'coinglass:option-max-pain',
      'coinglass:option-info',
      'coinglass:basis',
      'coinglass:cgdi',
      'coinglass:cdri',
      'coinglass:coinbase-premium',
      'coinglass:exchange-balance-list',
    ]);
    for (const one of datasets) {
      expect(one.minIntervalMs).toBe(300_000);
      expect(one.cacheTtlMs).toBe(300_000);
    }
  });

  it('exchange-rank 读取：带 Key、业务码 0、按 OI 排序、limit 截断', async () => {
    const calls: Array<{ url: string; headers?: Readonly<Record<string, string>> }> = [];
    const port = {
      async fetchJson(url: string, init?: { headers?: Readonly<Record<string, string>> }) {
        calls.push({ url, ...(init?.headers === undefined ? {} : { headers: init.headers }) });
        return {
          status: 200,
          body: {
            code: '0',
            data: [
              { exchange: 'OKX', open_interest_usd: 100, volume_usd: 10 },
              { exchange: 'Binance', open_interest_usd: 200, volume_usd: 20 },
            ],
          },
        };
      },
    } as unknown as EgressPort;
    const datasets = coinglassExtendedDatasets({ auth: { environment: () => ({ COINGLASS_API_KEY: 'k' }) } });
    const dataset = datasets.find((one) => one.id === 'coinglass:exchange-rank')!;
    const ctx: DatasetReadContext = {
      params: { limit: 1 },
      port,
      signal: new AbortController().signal,
    };
    await expect(dataset.read(ctx)).resolves.toEqual({
      rows: [{ exchange: 'Binance', openInterestUsd: 200, volumeUsd: 20 }],
    });
    expect(calls[0]!.headers?.['CG-API-KEY']).toBe('k');
    expect(new URL(calls[0]!.url).pathname).toBe('/api/futures/exchange-rank');
  });

  it('未配置 Key → unconfigured；option-max-pain 的 symbol/exchange 都在 URL 里', async () => {
    const noKey = coinglassExtendedDatasets({ auth: { environment: () => ({}) } });
    const rank = noKey.find((one) => one.id === 'coinglass:exchange-rank')!;
    const ctx: DatasetReadContext = { params: {}, port: {} as EgressPort, signal: new AbortController().signal };
    await expect(rank.read(ctx)).rejects.toMatchObject({ code: 'unconfigured' });

    let seen = '';
    const port = {
      async fetchJson(url: string) {
        seen = url;
        return { status: 200, body: { code: '0', data: [] } };
      },
    } as unknown as EgressPort;
    const datasets = coinglassExtendedDatasets({ auth: { environment: () => ({ COINGLASS_API_KEY: 'k' }) } });
    const maxPain = datasets.find((one) => one.id === 'coinglass:option-max-pain')!;
    await expect(maxPain.read({
      params: { coin: 'BTC', exchange: 'Deribit' },
      port,
      signal: new AbortController().signal,
    })).resolves.toEqual({ coin: 'BTC', exchange: 'Deribit', rows: [] });
    const url = new URL(seen);
    expect(url.searchParams.get('symbol')).toBe('BTC');
    expect(url.searchParams.get('exchange')).toBe('Deribit');
  });
});


describe('coinglass:api（通用端点）', () => {
  it('缺省 query 与 URL；路径必须在白名单；query 只收标量或标量数组', () => {
    expect(apiParamsOf({ path: '/api/futures/liquidation/coin-list' })).toEqual({
      path: '/api/futures/liquidation/coin-list',
      query: {},
    });
    expect(() => apiParamsOf({ path: '/api/nope' })).toThrow(/bad-args|path|CoinGlass/u);
    expect(apiParamsOf({ path: '/api/futures/liquidation/coin-list', query: { exchange: 'Binance', limit: 10 } }).query)
      .toEqual({ exchange: 'Binance', limit: 10 });
    expect(apiParamsOf({ path: '/api/futures/liquidation/coin-list', query: { keys: ['a', 'b'] } }).query)
      .toEqual({ keys: ['a', 'b'] });
    expect(() => apiParamsOf({ path: '/api/futures/liquidation/coin-list', query: { x: { nested: 1 } } }))
      .toThrow(/query/u);
    const url = new URL(apiUrl(apiParamsOf({
      path: '/api/futures/liquidation/coin-list',
      query: { exchange: 'Binance', limit: 10 },
    })));
    expect(url.origin).toBe('https://open-api-v4.coinglass.com');
    expect(url.pathname).toBe('/api/futures/liquidation/coin-list');
    expect(url.searchParams.get('exchange')).toBe('Binance');
    expect(url.searchParams.get('limit')).toBe('10');
  });

  it('原始 data 可以是对象；maxRows 只截数组；返回 { path, data }', async () => {
    const bodies = new Map<string, unknown>([
      ['/api/futures/taker-buy-sell-volume/exchange-list', { symbol: 'BTC' }],
      ['/api/futures/liquidation/coin-list', [{ symbol: 'A' }, { symbol: 'B' }, { symbol: 'C' }]],
    ]);
    const port = {
      async fetchJson(url: string) {
        return { status: 200, body: { code: '0', data: bodies.get(new URL(url).pathname) } };
      },
    } as unknown as EgressPort;
    const datasets = coinglassExtendedDatasets({ auth: { environment: () => ({ COINGLASS_API_KEY: 'k' }) } });
    const api = datasets.find((one) => one.id === 'coinglass:api')!;
    const ctxOf = (params: Record<string, unknown>): DatasetReadContext => ({
      params, port, signal: new AbortController().signal,
    });
    await expect(api.read(ctxOf({ path: '/api/futures/taker-buy-sell-volume/exchange-list' })))
      .resolves.toEqual({ path: '/api/futures/taker-buy-sell-volume/exchange-list', data: { symbol: 'BTC' } });
    await expect(api.read(ctxOf({ path: '/api/futures/liquidation/coin-list', maxRows: 2 })))
      .resolves.toEqual({ path: '/api/futures/liquidation/coin-list', data: [{ symbol: 'B' }, { symbol: 'C' }] });
  });

  it('数组结果缺省只留最后 1000 条', async () => {
    const rows = Array.from({ length: 1200 }, (_, i) => ({ symbol: `C${i}` }));
    const port = {
      async fetchJson() {
        return { status: 200, body: { code: '0', data: rows } };
      },
    } as unknown as EgressPort;
    const datasets = coinglassExtendedDatasets({ auth: { environment: () => ({ COINGLASS_API_KEY: 'k' }) } });
    const api = datasets.find((one) => one.id === 'coinglass:api')!;
    const result = await api.read({
      params: { path: '/api/futures/liquidation/coin-list' },
      port,
      signal: new AbortController().signal,
    }) as { data: unknown[] };
    expect(result.data).toHaveLength(1000);
    expect(result.data[0]).toEqual({ symbol: 'C200' });
  });
});
