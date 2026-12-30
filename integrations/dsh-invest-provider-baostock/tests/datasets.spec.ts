import { expect, it } from 'vitest';
import type { EgressPort } from 'dsh-invest';
import { createDatasetPort } from '../../../packages/dsh-invest/src/host/invest/datasets/port.ts';
import { MARKET_SCENES } from '../../../packages/dsh-invest-market/src/shared/scenes.ts';
import { baostockBindings, baostockDatasets } from '../src/index.ts';
import { fixture } from './fixture.ts';

const ticker = '600000';
const code = 'sh.600000';
const date = '2025-01-02';
const range = { start: date, end: '2025-01-31' };
const report = { ticker, year: 2024, quarter: 4 };
const read = (name: string, params: Record<string, unknown>, port: EgressPort) =>
  baostockDatasets().find(d => d.id === 'baostock:' + name)!.read({ params, port, signal: new AbortController().signal });

// 官方 0.9.4 SDK 在 send_msg 前生成的请求 CRC，覆盖方法号、参数次序和大小写。
it.each([
  ['profit', report, 1670041464],
  ['growth', report, 2441799626],
  ['operation', report, 1603558192],
  ['balance', report, 3371789786],
  ['cash-flow', report, 2488536133],
  ['dupont', report, 277871444],
  ['performance-express', { ticker, ...range }, 3380031702],
  ['forecast', { ticker, ...range }, 1307403790],
  ['adjust-factor', { ticker, ...range }, 256287818],
  ['dividend', { ticker, year: 2024 }, 2694515430],
  ['stock-industry', { ticker, date }, 949150843],
  ['index-constituents', { index: '000300', date }, 462418833],
  ['index-constituents', { index: '000016', date }, 2965938457],
  ['index-constituents', { index: '000905', date }, 1451210305],
  ['all-stock', { date }, 1120305756],
  ['daily-adjust-factor', { date }, 4106117522],
  ['etf-daily', { date }, 417476403],
  ['deposit-rate', range, 581857178],
  ['loan-rate', range, 4048133718],
  ['reserve-ratio', range, 2555546285],
  ['money-supply-month', { start: '2024-01', end: '2024-03' }, 625374231],
  ['money-supply-year', { start: '2023', end: '2024' }, 229082276],
] as const)('%s 和 SDK 请求帧一致，按上游字段解码', async (id, params, crc) => {
  const { port, checksums } = fixture(() => [[code, '123']], false, 'code,value');
  expect(await read(id, params, port)).toMatchObject({ rows: [{ code, value: '123' }] });
  expect(checksums[1]).toBe(crc);
});

it.each([
  ['trade-dates', { month: '2025-13' }], ['trade-dates', { month: '2025-01', ...range }],
  ['index-constituents', { index: 'constructor' }], ['stock-industry', { date: '2025-02-29' }],
  ['profit', { ...report, quarter: 5 }], ['growth', { ...report, year: '2024\n' }],
  ['dividend', { ticker, yearType: 'other' }], ['forecast', { ticker, start: date, end: '2024-01-02' }],
  ['daily-basic', { ticker, market: 'hk' }], ['reserve-ratio', { ...range, basis: 'other' }],
  ['money-supply-month', { start: '2025-00', end: '2025-03' }], ['etf-daily', {}],
] as const)('%s 拒绝无效参数且不登录', async (id, params) => {
  const { port, openTcp } = fixture(() => []);
  await expect(read(id, params, port)).rejects.toMatchObject({ code: 'bad-args' });
  expect(openTcp).not.toHaveBeenCalled();
});

it('货币供应月报允许服务回传 56 号帧，年报或其他方法的错帧仍拒绝', async () => {
  const params = { start: '2023-01', end: '2023-03' };
  const mock = (method?: string) => fixture(() => [['2023', '01', '10']], false,
    'statYear, statMonth, m2', { type: '56', method }).port;
  await expect(read('money-supply-month', params, mock())).resolves.toEqual({
    rows: [{ statYear: '2023', statMonth: '01', m2: '10' }],
  });
  await expect(read('money-supply-month', params, mock('query_money_supply_data_year')))
    .rejects.toMatchObject({ code: 'upstream-error' });
  await expect(read('loan-rate', range, mock())).rejects.toMatchObject({ code: 'upstream-error' });
});

it('单次匿名登录顺序读取五个年报，不为缺失的收入补零', async () => {
  const { port, calls, openTcp } = fixture((_, __, args) => [[code, args[1] + '-12-31', '', '-120']],
    false, 'code,statDate,MBRevenue,netProfit');
  const data = await read('profit', { ticker }, port);
  const result = baostockBindings.find(b => b.source === 'baostock:profit')!.adapt!(data);
  expect(openTcp).toHaveBeenCalledOnce();
  expect(calls.slice(1, -1).map(c => c[6])).toEqual(['4', '4', '4', '4', '4']);
  expect(result).toHaveProperty('rows.length', 5);
  expect(result).toHaveProperty('rows.0.netProfit', -120);
  expect(result).toHaveProperty('rows.0.revenue', undefined);
});

it('按月请求覆盖闰日，未返回的自然日不会标成休市', async () => {
  const { port, calls } = fixture(() => [['2024-02-29', '1']]);
  expect(await read('trade-dates', { month: '2024-02' }, port)).toEqual({
    month: '2024-02', complete: false, days: [{ date: '2024-02-29', isOpen: true }],
  });
  expect(calls[1]!.slice(-2)).toEqual(['2024-02-01', '2024-02-29']);
});

it('六个绑定全部经过实际行情页场景校验，财务、估值和分红单位保持一致', async () => {
  const samples = [
    ['trade-dates', { month: '2025-01' }, '', [[date, '1']], { days: [{ date, isOpen: true }] }],
    ['market-breadth', { date }, 'code,date,close,preclose', [[code, date, '10', '9']], { rising: 1 }],
    ['index-constituents', { index: '000300' }, 'code,code_name', [[code, '浦发银行']],
      { index: '000300', rows: [{ code: ticker, name: '浦发银行', market: 1 }] }],
    ['profit', report, 'code,statDate,MBRevenue,netProfit', [[code, '2024-12-31', '120', '24.3']],
      { ticker, rows: [{ period: '2024-12-31', revenue: 120, netProfit: 24.3 }] }],
    ['dividend', { ticker, year: 2025 }, 'code,dividOperateDate,dividCashPsBeforeTax', [[code, date, '0.51']],
      { ticker, rows: [{ date, exDate: date, dividendPerShare: 0.51 }] }],
    ['daily-basic', { ticker, ...range }, '', [[date, code, '10', '5', '1.2', '2', '3', '0.2', '1', '0']],
      { ticker, asOf: date, price: 10, peTtm: 5, pb: 1.2, psTtm: 2 }],
  ] as const;
  for (const [id, params, columns, rows, expected] of samples) {
    const { port } = fixture(() => rows.map(row => [...row]), false, columns);
    const binding = baostockBindings.find(b => b.source === 'baostock:' + id)!;
    expect(binding.supports?.({ params }) ?? true).toBe(true);
    const scene = MARKET_SCENES.find(s => s.id === binding.scene)!;
    expect(scene.version).toBe(binding.sceneVersion);
    if (scene.order) expect(scene.order).toContain(binding.source);
    const data = await read(id, params, port);
    const payload = binding.adapt ? binding.adapt(data) : data;
    expect(payload).toMatchObject(expected);
    expect(scene.validate(payload)).toBe(true);
  }
  for (const binding of baostockBindings.filter(b => b.scene.startsWith('instrument:'))) {
    expect(binding.supports!({ params: { market: 'us', ticker, index: '000001' } })).toBe(false);
  }
});

it('热力图按交易日和交易所匹配行业，剔除停牌与零成交，保留平盘和未分类', async () => {
  const { port } = fixture((method, _, args) => {
    if (method === 'query_stock_industry') {
      expect(args).toEqual(['', date]);
      return [
        [code, '', '', '', '', '', '浦发银行', 'J66货币金融服务'],
        ['sz.000001', '', '', '', '', '', '平安银行', ''],
      ];
    }
    return [
      [code, date, '10', '10', '500', '1', '', ''],
      ['sz.000001', date, '9', '10', '800', '1', '', ''],
      ['sz.000002', date, '3', '2', '0', '1', '', ''],
      ['sz.000003', date, '3', '2', '100', '0', '', ''],
    ];
  }, false, 'code,date,close,preclose,amount,tradestatus,code_name,industry');
  const snapshot = await read('a-share-heat', { date }, port);
  expect(snapshot).toMatchObject({ tradeDate: date, total: 3, rows: [
    { ticker: '000001', amount: 800, changePct: -10, industry: '' },
    { ticker: '600000', amount: 500, changePct: 0, industry: '货币金融服务' },
  ] });
  expect(MARKET_SCENES.find(scene => scene.id === 'market:a-share-heat')!.validate(snapshot)).toBe(true);
});

it('热力图、涨跌家数与最新日行情按工作区复用，新出站端口不打断合并，指定日独立读', async () => {
  let dailyReads = 0;
  let day = '';
  const { port } = fixture((method, _, args) => {
    if (method === 'query_trade_dates') {
      day = args[1]!;
      return [[day, '1']];
    }
    if (method === 'query_stock_industry') return [[code, '', '', '', '', '浦发银行', 'J66货币金融服务']];
    dailyReads++;
    return [[code, day, '11', '10', '500', '', '']];
  }, false, 'code,date,close,preclose,amount,code_name,industry');
  const providers = baostockDatasets();
  const read = (id: string, workspace: string, params = {}, override?: EgressPort) =>
    providers.find(p => p.id === 'baostock:' + id)!.read({
      port: override ?? { ...port, fetchJson: async () => { throw new Error('unexpected HTTP'); } },
      workspace, params, signal: new AbortController().signal,
    });
  const [heat, breadth] = await Promise.all([read('a-share-heat', 'w1'), read('market-breadth', 'w1')]);
  await read('daily', 'w1', {}, port);
  expect(dailyReads).toBe(1);
  expect(heat).toMatchObject({ tradeDate: day, total: 1 });
  expect(breadth).toMatchObject({ date: day, rising: 1 });
  await read('daily', 'w2', {}, port);
  expect(dailyReads).toBe(2);
  await read('daily', 'w1', { date: day }, port);
  expect(dailyReads).toBe(3);
});

it('首个工作区消费者取消后其余端口仍能读到共享截面，取消热力图不再查询行业', async () => {
  const controller = new AbortController();
  const { port, calls } = fixture((method, _, args) => {
    if (method === 'query_trade_dates') return [[args[1]!, '1']];
    return [[code, args[0]!, '11', '10', '500']];
  }, false, 'code,date,close,preclose,amount');
  const datasets = baostockDatasets();
  const read = (id: string, signal: AbortSignal) => datasets.find(d => d.id === 'baostock:' + id)!.read({
    workspace: 'shared', params: {}, signal,
    port: createDatasetPort(async () => {
      controller.abort();
      return Object.assign(async () => { throw new Error('unexpected HTTP'); }, { openTcp: port.openTcp });
    }, signal),
  });
  const heat = read('a-share-heat', controller.signal);
  const breadth = read('market-breadth', new AbortController().signal);
  await expect(heat).rejects.toMatchObject({ name: 'AbortError' });
  await expect(breadth).resolves.toMatchObject({ rising: 1 });
  expect(calls.filter(([method]) => method?.startsWith('query_')).map(row => row[0]))
    .toEqual(['query_trade_dates', 'query_daily_history_k_AStock']);
});
