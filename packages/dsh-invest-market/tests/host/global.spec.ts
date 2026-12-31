import { expect, it } from 'vitest';
import type { InvestSeam, DatasetProvider, SceneBinding } from 'dsh-invest';
import { marketClock } from '../../src/client/world-clock.ts';
import { registerGlobal } from '../../src/host/global.ts';
import { GLOBAL_SCENES, GLOBAL } from '../../src/shared/global-scenes.ts';

it('午休、假日与跨夏令时以交易所当地日期为准', () => {
  const timezone = 'Asia/Shanghai';
  const hours = { timezone, sessions: [{ open: '09:30', close: '11:30' }, { open: '13:00', close: '15:00' }] };
  expect(marketClock(Date.parse('2026-12-30T04:45Z'), timezone, hours)).toEqual({ time: '12:45', open: false, minutes: 15 });
  expect(marketClock(Date.parse('2026-12-30T05:00Z'), timezone, hours).open).toBe(true);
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
  for (const scene of GLOBAL_SCENES) expect(scene.validate(null)).not.toBe(true);
  for (const dispose of disposers) dispose();
  expect(dataset).toBeUndefined();
  expect(bindings.size).toBe(0);
});
