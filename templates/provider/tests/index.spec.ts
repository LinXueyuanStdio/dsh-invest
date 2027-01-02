import { afterEach, expect, it, vi } from 'vitest';
import type { EgressPort, InvestHostCtx, VenueManifest } from 'dsh-invest';
import { apply, name } from '../src/index.ts';
import { manifest } from '../src/shared/manifest.ts';

const port: EgressPort = { async fetchJson() { throw new Error('Unexpected network request'); } };
const series = { venue: manifest.id, family: 'stock', symbol: 'SAMPLE', timeframe: '1d' } as const;
const history = manifest.facets.history!;
const jan = (day: number) => Date.UTC(2025, 0, day);

afterEach(() => { vi.useRealTimers(); });

it('注册带包名的场所，卸载时撤销', () => {
  let active: readonly VenueManifest[] = [];
  const disposers: Array<() => void> = [];
  apply({
    effect(run: () => () => void) { disposers.push(run()); },
    invest: {
      provideVenues(batch: readonly VenueManifest[]) {
        active = batch;
        return () => { active = []; };
      },
    },
  } as unknown as InvestHostCtx);
  expect(active).toMatchObject([{ id: series.venue, plugin: name }]);
  expect(series.venue).toMatch(/^[a-z][a-z0-9_.]*$/);
  disposers.forEach(dispose => dispose());
  expect(active).toEqual([]);
});

it('静态目录只包含一个可搜索的虚构标的', async () => {
  const catalog = manifest.facets.catalog!;
  expect(await catalog.list('stock', port)).toMatchObject([{ ticker: 'SAMPLE' }]);
  expect(await catalog.list('spot', port)).toEqual([]);
  expect(history.caps.synthetic).toBe(true);
});

it('取闭区间尾部，往前翻页不重叠，空窗口和不支持的标的分开处理', async () => {
  vi.useFakeTimers({ now: jan(8) });
  const page = await history.fetch({ series, from: jan(1), to: jan(5), limit: 2 }, port);
  expect(page.bars.map(bar => bar.eventTime)).toEqual([jan(4), jan(5)]);
  const prev = await history.fetch({ series, from: jan(1) + 1, to: page.bars[0]!.eventTime - 1 }, port);
  expect(prev.bars.map(bar => bar.eventTime)).toEqual([jan(2), jan(3)]);
  expect((await history.fetch({ series, from: jan(9) }, port)).bars).toEqual([]);
  expect((await history.fetch({ series, limit: 5000 }, port)).bars).toHaveLength(history.caps.pageSize);
  await expect(history.fetch({ series: { ...series, symbol: 'OTHER' } }, port)).rejects.toThrow(RangeError);
});

it('批量报价与当日 K 线一致，未覆盖的目标单列', async () => {
  vi.useFakeTimers({ now: jan(8) + 1000 });
  const sample = { venue: series.venue, ticker: series.symbol };
  const other = { ...sample, ticker: 'OTHER' };
  const { rows, missing } = await manifest.facets.quote!.quote([sample, other], port);
  const { bars } = await history.fetch({ series, limit: 2 }, port);
  const today = bars[1]!;
  expect(today.high).toBeGreaterThan(Math.max(today.open, today.close));
  expect(today.low).toBeLessThan(Math.min(today.open, today.close));
  expect(rows).toEqual([{ ...sample, timestamp: jan(8), price: today.close, prevClose: bars[0]!.close, volume: today.volume }]);
  expect(missing).toEqual([other]);
});
