import { describe, expect, it, vi } from 'vitest';
import { eastmoneyDatasetProviders } from '../src/host/datasets.ts';

const stock = { venue: 'sh', ticker: '600519' };
const paramsById: Record<string, Record<string, unknown>> = {
  'board-members': { board: 'BK0475' },
  'index-constituents': { index: '000300' },
  'stock-sectors': stock,
  'stock-ownership': stock,
  'stock-research': stock,
  'stock-fund-flow': stock,
  'chip-distribution': stock,
  'symbol-trends': { ticker: stock.ticker },
  'fund-units': { ticker: '159915' },
  'fund-profile': { ticker: '159915' },
  'fund-net-value': { ticker: '159915' },
  'index-closes': { tickers: ['399001'] },
  'etf-closes': { tickers: ['510300'] },
  'etf-holdings': { venue: 'sh', ticker: '510300' },
  lhb: { date: '2026-12-27' },
  pledge: { date: '2026-12-27' },
};
const providers = eastmoneyDatasetProviders().map((provider) => {
  const id = provider.id.slice('eastmoney:'.length);
  const read = (body: unknown, params = paramsById[id] ?? {}) => provider.read({
    port: { fetchJson: async () => ({ status: 200, body }) },
    params, signal: new AbortController().signal,
  });
  return { id, provider, read };
});

const diff = { rc: 0, data: { total: 0, diff: [] } };
const pool = { rc: 0, data: { tc: 0, pool: [] } };
const noResult = { success: false, code: 9201, result: null };
const noBars = { rc: 0, data: { klines: [] } };
const noTrades = { rc: 0, data: { preClose: 100, trends: [] } };
const rows = { rows: [] };
const items = { items: [] };
// 同样是零行，排行可以是空榜，指数快照却必须包含业务所需的指数。
const emptyCases: Array<[string[], unknown, object | 'not-covered' | 'upstream-error']> = [
  [['a-share-heat', 'hot-stocks', 'hot-sectors', 'capital-flow', 'board-flow',
    'etf-quotes', 'convertible-quotes', 'index-constituents', 'board-members'], diff, rows],
  [['distribution'], diff, { total: 0 }],
  [['hk-movers', 'us-movers', 'a-share-movers'], diff, { gainers: [], losers: [], unavailable: [] }],
  [['hotspots'], diff, { industry: [], concept: [], unavailable: [] }],
  [['stock-sectors'], diff, { sectors: [] }],
  [['breadth', 'index-quotes', 'world-indices', 'size-style', 'st-risk'], diff, 'upstream-error'],
  [['limit-up'], pool, { count: 0, rows: [] }],
  [['limit-pools'], pool, { limitUp: rows, broken: rows, limitDown: rows, yesterday: rows }],
  [['buyback', 'earnings-forecast', 'holder-trades', 'institution-survey', 'ipo-calendar', 'lockup', 'lhb'], noResult, rows],
  [['stock-ownership'], noResult, { sections: { holders: { status: 'empty', rows: [] } } }],
  [['pledge'], noResult, 'not-covered'],
  [['margin-trading'], noResult, 'upstream-error'],
  [['ma', 'lpr', 'convertible-bonds'], { success: true, result: { data: [], count: 0 } }, rows],
  [['hot-rank'], { code: 0, data: [] }, rows],
  [['anomaly'], { result: 0, date: 20261230, data: [] }, rows],
  [['monitor'], [], rows],
  [['stock-fund-flow'], noBars, { points: [] }],
  [['chip-distribution'], noBars, 'not-covered'],
  [['index-closes', 'etf-closes', 'turnover'], noBars, 'upstream-error'],
  [['headlines', 'flash'], 'var ajaxResult={"LivesList":[]};', items],
  [['calendar'], { code: 20000, data: { items: [] } }, rows],
  [['stock-research', 'industry-research'], { hits: 0, data: [] }, items],
  [['symbol-trends'], noTrades, { points: [] }],
  [['trends'], noTrades, 'upstream-error'],
  [['etf-holdings'], 'var apidata={ content:"<table></table>",arryear:[]};', rows],
  [['fund-net-value'], 'var Data_netWorthTrend = [];', 'not-covered'],
  [['fund-units'], '<table></table>', 'not-covered'],
  [['fund-profile'], { Datas: null }, 'not-covered'],
];

describe.each(providers)('eastmoney:$id', ({ id, provider, read }) => {
  it('HTTP 200 缺少关键容器时报告上游错误', async () => {
    await expect(read({ unrelated: true })).rejects.toMatchObject({ code: 'upstream-error' });
  });

  it('HTTP 429 在单接口与聚合接口都保留限流分类', async () => {
    await expect(provider.read({
      params: paramsById[id] ?? {}, signal: new AbortController().signal,
      port: { fetchJson: async () => ({ status: 429, body: null }) },
    })).rejects.toMatchObject({ code: 'rate-limited' });
  });

  it('按接口语义处理空结果', async () => {
    const matches = emptyCases.filter(([ids]) => ids.includes(id));
    expect(matches).toHaveLength(1);
    const [, body, expected] = matches[0]!;
    if (typeof expected === 'string') await expect(read(body)).rejects.toMatchObject({ code: expected });
    else await expect(read(body)).resolves.toMatchObject(expected);
  });

  for (const key of Object.keys(provider.params ?? {})) {
    const invalid: unknown[] = [{ invalid: true }];
    if (['date', 'from', 'to', 'reportDate'].includes(key)) invalid.push('2026-02-29');
    it.each(invalid)(`参数 ${key} 值为 %j 时拒绝出站`, async (value) => {
      const fetchJson = vi.fn(async () => ({ status: 200, body: {} }));
      const params = { ...paramsById[id], [key]: value };
      await expect(provider.read({ params, port: { fetchJson }, signal: new AbortController().signal }))
        .rejects.toMatchObject({ code: 'bad-args' });
      expect(fetchJson).not.toHaveBeenCalled();
    });
  }
});

it.each([
  ['board-members', { data: { diff: [{}] } }],
  ['index-constituents', { data: { diff: [null] } }],
  ['stock-sectors', { data: { diff: [{}] } }],
  ['stock-research', { data: [{}] }],
  ['stock-fund-flow', { data: { klines: ['bad'] } }],
  ['symbol-trends', { data: { trends: ['bad'] } }],
  ['chip-distribution', { data: { klines: ['2026-12-01,10,,12,9,200,2200,1,2,3,1.2'] } }],
  ['fund-net-value', 'var Data_netWorthTrend = [{}];'],
  ['fund-net-value', 'var Data_netWorthTrend = [bad];'],
  ['fund-units', '<html>unavailable</html>'],
] as const)('%s 不能把损坏的行集当成空载荷或无覆盖', async (id, body) => {
  const { read } = providers.find((one) => one.id === id)!;
  await expect(read(body)).rejects.toMatchObject({ code: 'upstream-error' });
});

it('基金近期净值区分明确空表和全坏行，并兼容查询串的整数参数', async () => {
  const { read } = providers.find((one) => one.id === 'fund-net-value')!;
  const params = { ticker: '159915', days: '1' };
  await expect(read({ Data: { LSJZList: [] } }, params)).rejects.toMatchObject({ code: 'not-covered' });
  await expect(read({ Data: { LSJZList: [{}] } }, params)).rejects.toMatchObject({ code: 'upstream-error' });
});

it.each(['board-members', 'index-constituents', 'stock-sectors', 'stock-research',
  'stock-fund-flow', 'chip-distribution', 'symbol-trends'])('%s 明确返回 data:null 才表示无覆盖', async (id) => {
  const { read } = providers.find((one) => one.id === id)!;
  await expect(read({ rc: 0, data: null })).rejects.toMatchObject({ code: 'not-covered' });
  await expect(read({ rc: 0, data: 42 })).rejects.toMatchObject({ code: 'upstream-error' });
  await expect(read({ rc: 1, data: null })).rejects.toMatchObject({ code: 'upstream-error' });
});

it('基金资料缺名称或代码不一致时报告上游错误', async () => {
  const { read } = providers.find((one) => one.id === 'fund-profile')!;
  for (const Datas of [{ FCODE: '159915' }, { FCODE: '510300', FULLNAME: 'A' }, []]) {
    await expect(read({ Datas })).rejects.toMatchObject({ code: 'upstream-error' });
  }
});

it('筹码日线按收盘价和交易日生成有效载荷，坏行不能充当空历史', async () => {
  const { read } = providers.find((one) => one.id === 'chip-distribution')!;
  const bar = '2026-12-01,10,11,12,9,200,2200,1,2,3,1.2';
  await expect(read({ data: { klines: [bar] } })).resolves.toMatchObject({
    ...stock, price: 11, days: 1, from: '2026-12-01', to: '2026-12-01',
  });
  await expect(read({ data: { klines: [null] } })).rejects.toMatchObject({ code: 'upstream-error' });
});
