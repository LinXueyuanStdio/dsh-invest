/** 手工构造的最小业务样本。字段来自 Finnhub 的公开响应文档，所有出站均使用假端口。 */
import { describe, expect, it } from 'vitest';
import { finnhubDatasets } from '../src/host/datasets/index.ts';
import { envAuth, portOf } from './helpers.ts';

type Example = { valid: unknown; malformed: unknown; empty?: unknown };

function table(row: unknown, key?: string): Example {
  const wrap = (entries: unknown[]) => key ? { [key]: entries } : entries;
  return { valid: wrap([row]), empty: wrap([]), malformed: wrap([{}]) };
}

const data = (row: unknown) => table(row, 'data');
const field = (name: string, value: unknown): Example => ({
  valid: { [name]: value, extra: '保留扩展字段' },
  malformed: { [name]: null },
});
const estimate = (key: string) => data({ period: '2025-12-31', [key]: 12.5 });
const tick = {
  valid: { s: 'AAPL', count: 1, t: [1700000000000], p: [100], v: [300], c: [['X']] },
  empty: { t: [], p: [] }, malformed: { t: [1], p: [] },
};
const series = {
  valid: { s: 'ok', t: [1700000000], c: [95] },
  empty: { s: 'no_data' }, malformed: { t: [1], c: ['bad'] },
};
const examples: Record<string, Example> = {
  'symbol-search': table({ symbol: 'AAPL' }, 'result'),
  'market-status': field('isOpen', false),
  'market-holiday': data({ atDate: '2025-12-25', eventName: 'Christmas' }),
  'symbol-changes': data({ oldSymbol: 'FB', newSymbol: 'META' }),
  'isin-changes': data({ oldIsin: 'US0378331005' }),
  'forex-exchanges': table('OANDA'),
  'forex-symbols': table({ symbol: 'OANDA:EUR_USD' }),
  'forex-rates': field('quote', { EUR: 0.85 }),
  'crypto-exchanges': table('BINANCE'),
  'crypto-symbols': table({ symbol: 'BINANCE:BTCUSDT' }),
  'market-news': table({ headline: 'Earnings' }),
  'press-releases': table({ headline: 'Release' }, 'majorDevelopment'),
  'news-sentiment': field('buzz', { articlesInLastWeek: 10 }),
  newsroom: data({ title: 'Earnings' }),
  'social-sentiment': data({ score: 0 }),
  'company-metrics': field('metric', { peTTM: 30 }),
  executives: table({ name: 'CEO' }, 'executive'),
  peers: table('MSFT'),
  'price-metrics': field('data', { pe: 20 }),
  'similarity-index': table({ item1: 0.5 }, 'similarity'),
  'revenue-breakdown': data({ accessNumber: '123', breakdown: {} }),
  'revenue-kpi': field('data', { revenue: 5000 }),
  esg: field('totalESGScore', 60),
  'esg-history': data({ period: '2025', totalESGScore: 50 }),
  'earnings-quality': data({ score: 70 }),
  'supply-chain': data({ name: 'Example' }),
  'investment-theme': data({ symbol: 'AAPL' }),
  'sector-metrics': data({ sector: 'IT' }),
  'market-cap-history': data({ atDate: '2025-02-10', marketCapitalization: 123 }),
  'employee-history': data({ atDate: '2025-02-10', employee: 456 }),
  'bank-branches': data({ branchId: 101 }),
  'airline-price-index': data({ date: '2025-01-02', priceIndex: 123 }),
  financials: table({ period: '2025-12-31', revenue: 250 }, 'financials'),
  'financials-reported': data({ year: 2025, report: { bs: [] } }),
  'earnings-calendar': table({ date: '2025-02-05', symbol: 'AAPL' }, 'earningsCalendar'),
  'ipo-calendar': table({ name: 'Example' }, 'ipoCalendar'),
  'price-target': field('targetMean', 200),
  'price-target-history': data({ targetMean: 200 }),
  'upgrade-downgrade': table({ action: 'up' }),
  'estimate-revenue': estimate('revenueAvg'),
  'estimate-ebitda': estimate('ebitdaAvg'),
  'estimate-ebit': estimate('ebitAvg'),
  'estimate-net-income': estimate('netIncomeAvg'),
  'estimate-pretax-income': estimate('pretaxIncomeAvg'),
  'estimate-gross-income': estimate('grossIncomeAvg'),
  'estimate-dps': estimate('dpsAvg'),
  'estimate-fcf': estimate('fcfAvg'),
  'estimate-capex': estimate('capexAvg'),
  'estimate-ocf': estimate('ocfAvg'),
  'estimate-eps': estimate('epsAvg'),
  dividends: table({ date: '2025-01-02', amount: 1 }),
  'dividends-basic': data({ exDate: '2025-01-02', amount: 1 }),
  splits: table({ fromFactor: 1, toFactor: 2 }),
  'earnings-surprises': table({ period: '2025-12-31', actual: 3 }),
  recommendation: table({ period: '2025-12-31', hold: 3 }),
  'index-constituents': table('AAPL', 'constituents'),
  'etf-profile': field('profile', { name: 'SPY' }),
  'etf-holdings': table({ symbol: 'AAPL', percent: 6 }, 'holdings'),
  'etf-sector': table({ industry: 'IT', exposure: 1 }, 'sectorExposure'),
  'etf-country': table({ country: 'US', exposure: 2 }, 'countryExposure'),
  'etf-allocation': field('data', { largeBlend: 10 }),
  'fund-profile': field('profile', { name: 'Fund' }),
  'fund-holdings': table({ name: 'Cash', value: 100 }, 'holdings'),
  'fund-sector': table({ sector: 'IT', exposure: 5 }, 'sectorExposure'),
  'fund-country': table({ country: 'US', exposure: 20 }, 'countryExposure'),
  'fund-eet': field('data', { rating: 'A' }),
  'fund-eet-pai': field('data', { exposure: 10 }),
  'bond-profile': field('isin', 'US91282CHT18'),
  'bond-price': series,
  'bond-ticks': tick,
  'yield-curve': data({ d: '1Y', v: 0.02 }),
  'bid-ask': field('b', 10),
  ticks: tick,
  bbo: { valid: { s: 'AAPL', a: [10], b: [9], t: [1] }, empty: { s: 'AAPL', count: 0 }, malformed: { t: [1], a: [10] } },
  patterns: table({ pattern: 'Double Top' }, 'points'),
  'support-resistance': table(20, 'levels'),
  'technical-indicators': field('trend', { trending: true }),
  'indicator-series': series,
  countries: table({ code2: 'US' }),
  'economic-series': data({ date: '2025-01-01', value: 2 }),
  'economic-codes': table({ code: 'CPI' }),
  'economic-calendar': table({ event: 'CPI' }, 'economicCalendar'),
  'covid-us': table({ state: 'CA' }),
  'fda-calendar': table({ eventDescription: 'Review' }),
  patents: data({ patentNumber: '123' }),
  'visa-applications': data({ caseNumber: '1' }),
  lobbying: data({ year: 2025, name: 'Example' }),
  'usa-spending': data({ recipientName: 'Example' }),
  'congressional-trading': data({ assetName: 'Example' }),
  'transcript-list': table({ id: 'id' }, 'transcripts'),
  transcript: table({ name: 'Speaker', speech: ['Hi'] }, 'transcript'),
  'earnings-call-live': table({ symbol: 'AAPL' }, 'event'),
  presentations: table({ title: 'Q1' }, 'res'),
  'ai-chat': field('content', 'Revenue'),
  'insider-transactions': data({ name: 'Director' }),
  'insider-sentiment': data({ year: 2025, month: 1, mspr: 0 }),
  ownership: table({ name: 'Owner', share: 1 }, 'ownership'),
  'fund-ownership': table({ name: 'Fund', share: 2 }, 'ownership'),
  'institution-profile': data({ cik: '123' }),
  'institution-portfolio': data({ portfolio: [{ symbol: 'AAPL' }] }),
  'institutional-ownership': data({ ownership: [{ name: 'Owner' }] }),
  filings: table({ form: '10-Q' }),
  'filing-sentiment': field('sentiment', { negative: 0.1 }),
  'international-filings': table({ title: 'Annual Report' }),
  'global-filings-search': table({ filingId: '1' }, 'filings'),
  'global-filings-search-in-filing': table({ documentId: '1' }, 'documents'),
  'global-filings-filter': table({ id: '1', name: 'SEC' }),
};

const samples: Record<string, unknown> = {
  q: 'Apple', ticker: 'AAPL', category: 'general', from: '2025-01-01', to: '2025-02-01',
  date: '2025-01-02', exchange: 'OANDA', freq: 'annual', statement: 'bs', airline: 'AAL',
  code: 'CPI', accessNumber: '123', cik: '123', cusip: '037833100', isin: 'US0378331005',
  resolution: 'D', indicator: 'sma', query: 'Earnings', field: 'sources', filingId: '1',
  id: '1', region: 'US', theme: 'AI',
};
const keyless = finnhubDatasets({ auth: envAuth(undefined) });
const providers = finnhubDatasets({ auth: envAuth('fixture') });
it('所有已注册接口都有独立样本', () => {
  expect(providers.map(p => p.id).sort()).toEqual(Object.keys(examples).map(id => 'finnhub:' + id).sort());
});

describe.each(providers)('$id', provider => {
  const example = examples[provider.id.slice(8)]!;
  const keys = Object.keys(provider.params ?? {});
  const params = Object.fromEntries(keys.filter(key => key in samples).map(key => [key, samples[key]]));
  const read = (body: unknown, status = 200) => provider.read({
    params, port: portOf(() => ({ status, body })).port, signal: new AbortController().signal,
  });

  it('保留正常数据和允许的空结果', async () => {
    const result = await read(example.valid);
    expect(result).toBeDefined();
    if (provider.id === 'finnhub:ticks' || provider.id === 'finnhub:bond-ticks') {
      expect(result).toMatchObject({ rows: [{ p: 100, v: 300, t: 1700000000000, c: ['X'] }] });
    }
    if (provider.id === 'finnhub:bbo') expect(result).toMatchObject({ rows: [{ a: 10, b: 9, t: 1 }] });
    if (provider.id === 'finnhub:newsroom') expect(result).toMatchObject({ rows: [{ title: 'Earnings' }] });
    if (provider.id === 'finnhub:press-releases') expect(result).toMatchObject({ rows: [{ headline: 'Release' }] });
    if (!Array.isArray(example.valid) && 'extra' in (example.valid as object) && !provider.id.endsWith(':company-metrics')) {
      expect(result).toMatchObject({ extra: '保留扩展字段' });
    }
    if (example.empty !== undefined) await expect(read(example.empty)).resolves.toBeDefined();
  });

  it('缺容器、无关对象、坏字段和业务错误均不进入成功缓存', async () => {
    for (const bad of [{}, { unexpected: 1 }, example.malformed, { error: 'no access' }]) {
      await expect(read(bad)).rejects.toMatchObject({ code: 'upstream-error' });
    }
  });

  it('凭据失效、套餐无权、频控与上游故障分开', async () => {
    for (const [status, code] of [[401, 'unconfigured'], [403, 'not-covered'], [429, 'rate-limited'], [500, 'upstream-error']] as const) {
      await expect(read({}, status)).rejects.toMatchObject({ code });
    }
  });

  it('缺凭据时拒绝出站', async () => {
    const fake = portOf(() => ({ status: 200, body: example.valid }));
    const missing = keyless.find(item => item.id === provider.id)!;
    await expect(missing.read({ params, port: fake.port, signal: new AbortController().signal }))
      .rejects.toMatchObject({ code: 'unconfigured' });
    expect(fake.calls).toHaveLength(0);
  });

  if (keys.length > 0) it('非法参数在出站前拒绝', async () => {
    const fake = portOf(() => ({ status: 200, body: example.valid }));
    for (const key of keys) {
      await expect(provider.read({
        params: { ...params, [key]: {} }, port: fake.port, signal: new AbortController().signal,
      }), key).rejects.toMatchObject({ code: 'bad-args' });
    }
    expect(fake.calls).toHaveLength(0);
  });
});

it.each([
  ['market-news', { category: 'general', limit: 51 }],
  ['market-news', { category: 'invalid' }],
  ['press-releases', { ticker: 'AAPL', from: '2025-02-29' }],
  ['global-filings-search', { query: 'Apple', from: '2025-12-01', to: '2025-01-01' }],
] as const)('%s 识别格式合法但无效的参数', async (id, params) => {
  const fake = portOf(() => ({ status: 200, body: {} }));
  const provider = providers.find(item => item.id === 'finnhub:' + id)!;
  await expect(provider.read({ params, port: fake.port, signal: new AbortController().signal }))
    .rejects.toMatchObject({ code: 'bad-args' });
  expect(fake.calls).toHaveLength(0);
});
