import { expect, it } from 'vitest';
import { baostockDatasets } from '../src/index.ts';
import { fixture, stocks } from './fixture.ts';

const date = '2025-01-02';
const ticker = '600000';
const code = 'sh.' + ticker;
const range = { start: date, end: '2025-01-31' };
const reversed = { end: '2024-12-31' };
type Params = Record<string, unknown>;
type Contract = [Params, Params];
const daily: Contract = [{ date }, { date: '2025-02-29' }];
const stock: Contract = [{ ticker }, { ticker: 'not-a-code' }];
const stockRange: Contract = [{ ticker, ...range }, reversed];
const report: Contract = [{ ticker, year: 2025, quarter: 1 }, { quarter: 5 }];
const contracts: Record<string, Contract> = {
  'stock-basic': stock,
  'trade-dates': [range, reversed],
  'all-stock': daily,
  'stock-industry': stock,
  'index-constituents': [{ index: '000300', date }, { index: 'unknown' }],
  daily,
  'etf-daily': daily,
  'daily-adjust-factor': daily,
  'a-share-heat': daily,
  'market-breadth': daily,
  'daily-basic': stockRange,
  profit: report,
  operation: report,
  growth: report,
  dupont: report,
  balance: report,
  'cash-flow': report,
  dividend: [{ ticker, year: 2024 }, { yearType: 'invalid' }],
  forecast: stockRange,
  'performance-express': stockRange,
  'adjust-factor': stockRange,
  'deposit-rate': [range, reversed],
  'loan-rate': [range, reversed],
  'reserve-ratio': [range, reversed],
  'money-supply-month': [{ start: '2024-01', end: '2024-03' }, { end: '2024-13' }],
  'money-supply-year': [{ start: '2024', end: '2025' }, { end: '2025-12' }],
};

it('覆盖全部已注册 dataset', () => {
  expect(baostockDatasets().map(p => p.id).sort()).toEqual(Object.keys(contracts).map(k => 'baostock:' + k).sort());
});

const dailyRow = { code, date, close: '11', preclose: '10', amount: '123', tradestatus: '1' };
const industry = { code, code_name: '浦发银行', industry: 'J66银行' };
const quarter = { code, statDate: '2025-03-31' };
const samples: Record<string, Record<string, string>> = {
  'stock-basic': { code, name: '浦发银行' },
  'trade-dates': { date },
  'all-stock': { code, tradeStatus: '1', code_name: '浦发银行' },
  'stock-industry': industry,
  'index-constituents': { code, updateDate: date, code_name: '浦发银行' },
  daily: dailyRow,
  'etf-daily': { ...dailyRow, code: 'sh.510300' },
  'daily-adjust-factor': { code, date, adjustFactor: '1.01' },
  'a-share-heat': { ...dailyRow, ...industry },
  'market-breadth': dailyRow,
  'daily-basic': { date, code, close: '11', peTTM: '5', pbMRQ: '1.2', psTTM: '2',
    pcfNcfTTM: '3', turn: '0.2', tradestatus: '1', isST: '0' },
  profit: { ...quarter, netProfit: '123' },
  operation: { ...quarter, NRTurnRatio: '0.7' },
  growth: { ...quarter, YOYNI: '0.4' },
  dupont: { ...quarter, dupontROE: '0.1' },
  balance: { ...quarter, currentRatio: '1.3' },
  'cash-flow': { ...quarter, CAToAsset: '0.3' },
  dividend: { code, dividOperateDate: '2024-09-10', dividCashPsBeforeTax: '0.5' },
  forecast: { code, profitForcastExpPubDate: date, profitForcastType: '预增' },
  'performance-express': { code, performanceExpPubDate: date, performanceExpressNetProfit: '120' },
  'adjust-factor': { code, dividOperateDate: date, adjustFactor: '1.03' },
  'deposit-rate': { pubDate: date, depositRate1Year: '2' },
  'loan-rate': { pubDate: date, loanRate6Month: '4' },
  'reserve-ratio': { pubDate: date, effectiveDate: date },
  'money-supply-month': { statMonth: '2024-01', m2: '21000' },
  'money-supply-year': { statYear: '2024', m2: '20000' },
};

it.each(Object.entries(contracts))('%s 拒绝错误参数、损坏帧与封禁，区分空结果与未覆盖', async (slug, [params, invalid]) => {
  const provider = baostockDatasets().find(p => p.id === 'baostock:' + slug)!;
  const read = async ({ port }: ReturnType<typeof fixture>, args = params) =>
    provider.read({ params: args, signal: new AbortController().signal, port });
  const sample = samples[slug]!;
  const columns = Object.keys(sample).join(',');
  const good = fixture(method => {
    if (method === 'query_trade_dates') return [[date, '1']];
    if (method === 'query_stock_basic') return stocks.slice(0, 1);
    return [Object.values(sample)];
  }, false, columns);
  await expect(read(good, { ...params, ...invalid })).rejects.toMatchObject({ code: 'bad-args' });
  expect(good.openTcp).not.toHaveBeenCalled();
  const data = await read(good);
  if (slug === 'market-breadth') expect(data).toMatchObject({ rising: 1, total: 1 });
  else if (slug === 'a-share-heat') expect(data).toMatchObject({ rows: [{ ticker, industry: '银行', price: 11 }] });
  else expect(data).toMatchObject({ rows: [sample] });
  const empty = read(fixture(() => [], false, columns));
  if (slug === 'a-share-heat' || slug === 'market-breadth') {
    await expect(empty).rejects.toMatchObject({ code: 'not-covered' });
  } else {
    await expect(empty).resolves.toMatchObject({ rows: [] });
  }
  await expect(read(fixture(() => [['a']], false, columns))).rejects.toMatchObject({ code: 'upstream-error' });
  const blocked = fixture(() => [], true);
  await expect(read(blocked)).rejects.toMatchObject({ code: 'rate-limited' });
  await expect(read(blocked)).rejects.toMatchObject({ code: 'rate-limited' });
  expect(blocked.openTcp).toHaveBeenCalledOnce();
});
