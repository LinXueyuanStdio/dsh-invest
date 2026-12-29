import { expect, test, vi } from 'vitest';
import { createPineEngine } from '../src/client/engine.ts';
import { footprintsOf, chartFootprints } from '../src/shared/footprint.ts';

test('Vela owns model and context including plotshape', async () => {
  const engine = createPineEngine({ worker: false });
  const prepared = await engine.prepare('//@version=6\nindicator("demo")\nplotshape(close > 1,title="Buy")', 'demo');
  expect(prepared.kind).toBe('indicator');
  const bars = [1, 2, 3].map((close, i) => ({ time: 1704067200000 + i * 60000, open: 1, high: 3, low: 1, close, volume: 5 }));
  const onModel = vi.fn();
  let session!: ReturnType<typeof engine.execute>;
  await new Promise<void>((resolve, reject) => {
    session = engine.execute({ prepared, bars, market: { symbol: 'X:TEST', timeframe: '1' }, mode: 'static' },
      { onModel, onError: reject, onDone: resolve });
  });
  expect(onModel).toHaveBeenCalledTimes(1);
  const context = await session.getContext?.(['plots']);
  expect(context?.plots.Buy?.map(x => x.value)).toEqual([false, true, true]);
  session.stop();
  engine.dispose?.();
});

test('aggregate only directed trades, dedupe trade IDs, release tape on last stop', async () => {
  const buy = { id: 'a', timestamp: 60002, price: 3, amount: 5, side: 'buy' as const };
  const sell = { ...buy, id: 'b', side: 'sell' as const };
  const expected = [{ openTime: 60000, levels: [{ price: 3, buyVolume: 5, sellVolume: 5 }] }];
  expect(footprintsOf([buy, buy, sell, { ...buy, side: undefined }], [{ openTime: 60000, closeTime: 120000 }])).toEqual(expected);
  const stop = vi.fn();
  const source = chartFootprints((_s, push) => { push(buy); push(sell); return stop; });
  const off = source.onChange!('test', '1', vi.fn());
  expect(await source('test','1',{ from: 60000, to: 120000 })).toEqual(expected);
  off();
  expect(stop).toHaveBeenCalledOnce();
});

test('editor validation rejects unknown calls before the first chart execution', async () => {
  const engine = createPineEngine({ worker: false });
  await expect(engine.prepare('//@version=6\nindicator("Bad")\nplot(not_a_function(close))', 'draft', { validate: true }))
    .rejects.toThrow(/not_a_function/);
  engine.dispose?.();
});
