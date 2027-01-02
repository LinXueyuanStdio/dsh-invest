import { expect, it } from 'vitest';
import type { InvestSeam, DatasetProvider, SceneBinding } from 'dsh-invest';
import { marketClock } from '../../src/client/world-clock.ts';
import { registerGlobal } from '../../src/host/global.ts';
import { SIGNAL, SIGNAL_SCENES } from '../../src/shared/a-share-signals.ts';
import { GLOBAL_SCENES, GLOBAL } from '../../src/shared/global-scenes.ts';

it('午休、假日与跨夏令时以交易所当地日期为准', () => {
  const timezone = 'Asia/Shanghai';
  const hours = { timezone, sessions: [{ open: '09:30', close: '11:30' }, { open: '13:00', close: '15:00' }] };
  expect(marketClock(Date.parse('2026-12-30T03:29:59Z'), timezone, hours)).toMatchObject({ open: true, minutes: 1, breakNext: true });
  expect(marketClock(Date.parse('2026-12-30T04:45Z'), timezone, hours)).toEqual({ time: '12:45', open: false, minutes: 15, paused: true });
  expect(marketClock(Date.parse('2026-12-30T05:00Z'), timezone, hours)).toMatchObject({ open: true, minutes: 120, breakNext: false });
  expect(marketClock(Date.parse('2026-12-30T05:00Z'), timezone, { ...hours, holidays: ['2026-12-30'] }).minutes).toBe(1230);
  expect(marketClock(Date.parse('2026-03-06T21:00Z'), 'America/New_York', {
    timezone: 'America/New_York', sessions: [{ open: '09:30', close: '16:00' }],
  }).minutes).toBe(64.5 * 60);
});

it('股票交易时钟、日频适配和撤销', async () => {
  const bindings = new Map<string, SceneBinding>();
  let dataset: DatasetProvider | undefined;
  const disposers: Array<() => void> = [];
  const clock = { timezone: 'Asia/Tokyo', sessions: [{ open: '09:00', close: '11:30' }] };
  registerGlobal({
    provideDataset(d: DatasetProvider) { dataset = d; return () => { dataset = undefined; }; },
    provideSceneBinding(b: SceneBinding) { bindings.set(b.scene, b); return () => { bindings.delete(b.scene); }; },
    venues: () => [{ markets: [{ family: 'stock', clock }] }],
  } as unknown as InvestSeam, 'market', disposers);
  expect(await dataset!.read({} as Parameters<DatasetProvider['read']>[0])).toEqual([clock]);
  const points = [{ date: '2026-01-01', value: 1.2 }];
  expect(bindings.get(GLOBAL.euro)?.adapt?.({ readings: [{ points }] })).toEqual(points);
  const curve = { '10y': points };
  expect(bindings.get(GLOBAL.curve)?.adapt?.({ curve })).toEqual(curve);
  const reports = bindings.get(GLOBAL.earnings)!;
  expect(reports.adapt?.({ earningsCalendar: [
    { date: '2027-02-03', symbol: 'MSFT', epsEstimate: 0 },
    { date: '2027-01-25', symbol: 'AAPL', hour: 'amc', revenueEstimate: 123 },
    { date: '2027-01-28', symbol: 'UNTRACKED' },
  ] })).toEqual([
    { date: '2027-01-25', symbol: 'AAPL', hour: 'amc', revenue: 123 },
    { date: '2027-02-03', symbol: 'MSFT', hour: '', eps: 0 },
  ]);
  const cot = { date: '2026-12-28', markets: [
    { code: '088691', categories: [{ category: 'non-commercial', long: 1, short: 2 }] },
    { code: '085692', categories: [{ category: 'non-commercial', long: 3, short: 4 }] },
  ] };
  expect(bindings.get(GLOBAL.metals)?.adapt?.(cot)).toMatchObject({ long: 3, short: 4 });
  expect(bindings.get(GLOBAL.positions)?.adapt?.(cot)).toMatchObject({ long: 1, short: 2 });
  const regional = bindings.get(GLOBAL.regional)!;
  const russell = bindings.get(GLOBAL.russell)!;
  expect(regional.source).toBe('yahoo:world-extra');
  expect(russell.source).toBe('yahoo:world-contracts');
  const snapshot = { quotes: [{ id: 'ndx' }, { id: 'rut' }, { id: 'rty' }] };
  expect(regional.adapt?.(snapshot)).toEqual({
    quotes: [{ id: 'rut' }], unavailable: ['taiex', 'nifty', 'mib', 'smi', 'tsx', 'tasi'],
  });
  expect(russell.adapt?.(snapshot)).toEqual({ quotes: [{ id: 'rty' }], unavailable: [] });
  expect(russell.adapt?.({ quotes: null })).toBeUndefined();
  const usd = bindings.get(SIGNAL.fx)!;
  expect(usd.source).toBe('ecb:usd-cny');
  const fx = { symbol: 'USDCNY', points: [{ date: '2026-01-01', close: 7.12 }] };
  const validate = (id: string, data: unknown) => SIGNAL_SCENES.find(s => s.id === id)!.validate(data);
  expect(validate(SIGNAL.fx, fx)).toBe(true);
  const minutes = [{ date: '2026-12-31 23:59', value: 2 }, { date: '2027-01-01 00:01', value: 1 }];
  expect(validate(SIGNAL.minutes, { symbol: 'ym', points: minutes })).toBe(true);
  expect(validate(SIGNAL.minutes, { symbol: 'turnover', points: minutes })).not.toBe(true);
  expect(validate(SIGNAL.minutes, { symbol: 'ym', points: minutes.slice().reverse() })).not.toBe(true);
  expect(validate(SIGNAL.minutes, { symbol: 'ym', points: [{ date: '2026-12-31 24:01', value: 2 }] })).not.toBe(true);
  expect(validate(SIGNAL.minutes, fx)).not.toBe(true);
  expect(validate(SIGNAL.reverseRepo, { ...fx, symbol: 'GC001' })).toBe(true);
  expect(validate(SIGNAL.futures, { symbol: 'ym', points: [{ date: '2026-01-01', close: 20 }] })).toBe(true);
  const row = { date: '2026-01-01', r001: 1.1, r007: 1.5 };
  expect(validate(SIGNAL.repo, { kind: 'FR', rows: [row] })).toBe(true);
  expect(validate(SIGNAL.repo, { kind: 'FR', rows: [row, row] })).not.toBe(true);
  const market = { market: 'SSE Northbound', turnover: 1e9 };
  expect(validate(SIGNAL.north, { date: row.date, markets: [market] })).toBe(true);
  expect(validate(SIGNAL.north, { date: row.date, markets: [market, market] })).not.toBe(true);
  for (const scene of GLOBAL_SCENES) expect(scene.validate(null)).not.toBe(true);
  for (const dispose of disposers) dispose();
  expect(dataset).toBeUndefined();
  expect(bindings.size).toBe(0);
});
