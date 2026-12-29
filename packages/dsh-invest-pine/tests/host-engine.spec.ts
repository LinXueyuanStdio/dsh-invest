import { expect, test } from 'vitest';
import { createHostPineEngine } from '../src/host/engine.ts';
import type { ScriptMarket } from 'dsh-invest';

const bars = Array.from({ length: 400 }, (_, i) => ({
  time: 1704067200000 + i * 60000,
  open: 100, high: 105, low: 98, close: 100 + i % 5, volume: 10,
}));
const market: ScriptMarket = {
  symbol: 'X:TEST', timeframe: '1',
  symbolInfo: { ticker: 'TEST', tickerid: 'X:TEST', timezone: 'Etc/UTC', mintick: 0.05, session: '24x7' },
};
const header = '//@version=6\nindicator("test")\n';
const engine = createHostPineEngine();

test('prepared metadata, scalar variables, boolean events, drawings and alert snapshots', async () => {
  const source = header + 'n=input.int(3,"Len")\nx=close*n\nplot(x,"v")\nplotshape(close>100,title="Buy")\nalertcondition(close>100,"Up","rise")\nif barstate.islast\n    label.new(bar_index,close,"hi")';
  const prepared = await engine.prepare(source, { inputs: { n: 2 } });
  expect(prepared.kind).toBe('indicator');
  expect(prepared.inputs[0]).toMatchObject({ name: 'Len', defval: 3 });
  const session = await engine.execute({ prepared, market, bars: bars.slice(0, 3), mode: 'static' });
  const output = session.snapshot();
  expect(output.plots[0]?.values).toEqual([200, 202, 204]);
  expect(output.plots[1]).toMatchObject({ title: 'Buy', style: 'shape', values: [false, true, true] });
  expect(output.alerts).toHaveLength(2);
  expect(output.alertConditions).toEqual(['Up']);
  expect(output.variables?.x).toBe(204);
  expect(output.drawings?.__labels__).toHaveLength(1);
  await session.update({ inputs: { n: 4 } });
  expect(session.snapshot({ last: 1, names: ['v'] }).plots[0]?.values).toEqual([408]);
  session.stop();
  expect(() => session.snapshot()).toThrow();
});

test('period, tick size, viewport and secondary series obey replay cutoff', async () => {
  const prepared = await engine.prepare(header + 'plot(timeframe.in_seconds(),"tf")\nplot(syminfo.mintick,"tick")\nplot(request.security(syminfo.tickerid, "5", close), "htf")\nplot(chart.left_visible_bar_time, "left")');
  const session = await engine.execute({
    prepared, mode: 'replay', bars: bars.slice(0, 30), visibleRange: { left: bars[2]!.time, right: bars[20]!.time },
    market: { ...market, async fetchSeries(_, tf, range) {
      expect(tf).toBe('5');
      expect(range.to).toBeLessThanOrEqual(bars[30]!.time);
      return bars.filter((_, i) => i % 5 === 0).map(b => ({ ...b, close: b.time >= bars[30]!.time ? 999 : 222 }));
    } },
  });
  expect(session.snapshot({ last: 1 }).plots.map(p => p.values[0])).toEqual([60, 0.05, 222, bars[2]!.time]);
  await session.setVisibleRange({ left: bars[4]!.time, right: bars[20]!.time });
  expect(session.snapshot().plots.at(-1)?.values.at(-1)).toBe(bars[4]!.time);
  session.stop();
  await expect(engine.execute({ market, prepared, bars: bars.slice(0, 30), mode: 'live' }))
    .rejects.toMatchObject({ code: 'data-unavailable' });
});

test('continuous secondary candles with inclusive millisecond closes cover the replay but missing periods do not', async () => {
  const prepared = await engine.prepare(header + 'plot(request.security("Y:OTHER","5",close),"htf")');
  const history = bars.slice(0, 30).filter((_, i) => i % 5 === 0)
    .map(bar => ({ ...bar, closeTime: bar.time + 300_000 - 1 }));
  const execute = () => engine.execute({
    prepared, mode: 'replay', bars: bars.slice(0, 30),
    market: { ...market, fetchSeries: async () => history, symbolInfoOf: async () => ({ session: '24x7' }) },
  });
  const session = await execute();
  expect(session.snapshot({ last: 1 }).plots[0]?.values[0]).toBe(history.at(-1)!.close);
  session.stop();
  history.splice(2, 1);
  await expect(execute()).rejects.toMatchObject({ code: 'data-unavailable' });
});

test('continuous var and EMA across 300 bars, tail replacement, independent sessions', async () => {
  const source = header + 'var int n=0\nn+=1\nplot(n,"n")\nplot(ta.ema(close,20),"EMA")';
  const prepared = await engine.prepare(source);
  const session = await engine.execute({ prepared, market, bars: bars.slice(0,300), mode: 'live' });
  for (const bar of bars.slice(300)) await session.notifyBars([bar]);
  await session.notifyBars([{ ...bars[399]!, close: 130 }]);
  const two = await engine.execute({ prepared, market, bars: [...bars.slice(0,399), { ...bars[399]!, close: 130 }], mode: 'static' });
  const output = session.snapshot({ last: 1 });
  expect(output.plots[0]?.values).toEqual([400]);
  expect(output.plots).toEqual(two.snapshot({ last: 1 }).plots);
  session.stop();
  two.stop();
});

test('strategy keeps native ledger, properties and per-bar equity', async () => {
  const prepared = await engine.prepare('//@version=6\nstrategy("S", initial_capital=10000)\nstrategy.entry("L",strategy.long)', { props: { initial_capital: 20000 } });
  expect(prepared.kind).toBe('strategy');
  const session = await engine.execute({ prepared, market, bars: bars.slice(0, 10), mode: 'replay' });
  const output = session.snapshot();
  expect(output.strategy?.initialCapital).toBe(20000);
  expect(output.strategy?.equity).toHaveLength(10);
  expect(output.broker?.position_size).toBe(1);
  expect(output.plots).toEqual([]);
  session.stop();
});

test('real compilation diagnostics and abort', async () => {
  await expect(engine.prepare(header + 'plot(')).rejects.toThrow(/line 3/);
  const prepared = await engine.prepare(header + 'plot(close)');
  await expect(engine.execute({ prepared, market, bars, mode: 'live', signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' });
});

test('request.footprint reuses directed trades, replaces the tail, refuses incomplete replay', async () => {
  const prepared = await engine.prepare(header + 'fp=request.footprint(1)\nplot(na(fp) ? na : fp.delta(),"delta")');
  const tape = bars.flatMap((b, i) => [
    { timestamp: b.time, price: 100, side: 'buy' as const, amount: 8, id: 'buy' + i },
    { timestamp: b.time + 1, price: 101, side: 'sell' as const, amount: 2, id: 'sell' + i },
  ]);
  const session = await engine.execute({
    prepared, bars: bars.slice(0, 3), mode: 'live',
    market: { ...market, trades: async () => [...tape, tape[0]!] },
  });
  await session.notifyBars([bars[3]!]);
  expect(session.snapshot().plots[0]?.values).toEqual([6, 6, 6, 6]);
  session.stop();
  for (const trades of [async () => tape.slice(1), async () => tape.slice(2), async () => { throw new Error('offline'); }]) {
    await expect(engine.execute({ prepared, bars: bars.slice(0, 3), market: { ...market, trades }, mode: 'replay' }))
      .rejects.toMatchObject({ code: 'data-unavailable' });
  }
});

test('footprint 逐根累计数量截断上限，不修补信号或放过漏笔与多计', async () => {
  const prepared = await engine.prepare(header + 'fp=request.footprint(1)\nplot(na(fp) ? na : fp.delta(),"delta")');
  const sample = bars.slice(0, 3).map(bar => ({ ...bar, volume: 0.27196084 }));
  const trades = sample.map(bar => ({
    timestamp: bar.time, price: 100, amount: 0.27196083, side: 'buy' as const, maxAmountShortfall: 1e-8,
  }));
  const run = (tape: readonly typeof trades[number][]) => engine.execute({
    prepared, bars: sample, mode: 'replay', market: { ...market, trades: async () => tape },
  });
  const session = await run(trades);
  expect(session.snapshot().plots[0]?.values).toEqual(sample.map(() => 0.27196083));
  session.stop();
  for (const invalid of [
    trades.slice(1),
    trades.map(t => ({ ...t, maxAmountShortfall: 0 })),
    trades.map(t => ({ ...t, amount: 0.27196085 })),
    trades.map(t => ({ ...t, amount: 0.27196082 })),
  ]) {
    await expect(run(invalid)).rejects.toMatchObject({ code: 'data-unavailable' });
  }
});

test('live security sees the last closed secondary bar at each primary close', async () => {
  const prepared = await engine.prepare(header + 'plot(request.security("Y:OTHER","5",close),"price")');
  const session = await engine.execute({
    prepared, bars: bars.slice(0, 10), mode: 'live',
    market: { ...market, async fetchSeries(symbol, tf) {
      expect(symbol).toBe('Y:OTHER');
      expect(tf).toBe('5');
      return bars.filter((_, i) => i % 5 === 0).map((b, i) => ({ ...b, close: i + 1 }));
    } },
  });
  for (const b of bars.slice(10, 16)) await session.notifyBars([b]);
  expect(session.snapshot({ last: 7 }).plots[0]?.values).toEqual([2, 2, 2, 2, 2, 3, 3]);
  session.stop();
});

test('live strategy preserves user plots and one equity point per timestamp', async () => {
  const prepared = await engine.prepare('//@version=6\nstrategy("S",initial_capital=10000)\nif bar_index==2\n    strategy.entry("L",strategy.long)\nplot(close,"__dsh_strategy_equity__")');
  const session = await engine.execute({ prepared, bars: bars.slice(0, 3), market, mode: 'live' });
  await session.notifyBars([bars[3]!]);
  const output = session.snapshot();
  expect(output.strategy?.equity.map(p => p.time)).toEqual(bars.slice(0, 4).map(b => b.time));
  expect(output.plots[0]?.values).toEqual([100, 101, 102, 103]);
  expect(output.broker?.position_size).toBe(1);
  session.stop();
});

test('same ticker on different venues keeps its full identity', async () => {
  const prepared = await engine.prepare(header + 'plot(request.security("Y:spot:TEST","1",close),"other")');
  const session = await engine.execute({
    prepared, bars: bars.slice(0, 10), mode: 'static',
    market: { ...market, async fetchSeries(id) {
      expect(id).toBe('Y:spot:TEST');
      return bars.map(b => ({ ...b, close: 201 }));
    } },
  });
  expect(session.snapshot({ last: 1 }).plots[0]?.values).toEqual([201]);
  session.stop();
});

test('host chart style drives chart.is_heikinashi and derived candles', async () => {
  const prepared = await engine.prepare(header + 'plot(chart.is_heikinashi ? close : na,"HA")');
  const session = await engine.execute({ prepared, market: { ...market, chartStyle: 'heikinashi' }, bars: bars.slice(0, 2), mode: 'live' });
  await session.notifyBars([bars[2]!]);
  expect(session.snapshot().plots[0]?.values).toEqual([100.75, 101, 101.25]);
  session.stop();
});

test('missing interior bars on a continuous secondary market block replay', async () => {
  const prepared = await engine.prepare(header + 'plot(request.security(syminfo.tickerid,"5",close),"htf")');
  await expect(engine.execute({ prepared, market: {
    ...market, fetchSeries: async () => [bars[0]!, bars[10]!],
  }, bars: bars.slice(0, 15), mode: 'replay' })).rejects.toMatchObject({ code: 'data-unavailable' });
});

test('footprint without tick size cannot silently settle an empty strategy', async () => {
  const prepared = await engine.prepare('//@version=6\nstrategy("No tick")\nfp=request.footprint(1)\nplot(na(fp) ? na : fp.delta(),"delta")');
  await expect(engine.execute({
    prepared, bars: bars.slice(0, 5), mode: 'replay',
    market: { ...market, symbolInfo: { ticker: 'TEST' } },
  })).rejects.toMatchObject({ code: 'data-unavailable', message: expect.stringContaining('mintick') });
});

test('contract replay settles Pine fills before strategy.equity drives the next reversal', async () => {
  const prepared = await engine.prepare([
    '//@version=6', 'strategy("Cross", initial_capital=5)',
    'if bar_index == 0', '    strategy.entry("Long", strategy.long, qty=10)',
    'if bar_index == 1 and strategy.equity == 7 and strategy.margin_liquidation_price == 90', '    strategy.entry("Short", strategy.short, qty=2)',
    'if bar_index == 2 and strategy.grossprofit == 1', '    strategy.close("Short")',
  ].join('\n'));
  const fills: number[][] = [];
  const contract: import('dsh-invest').ContractReplay = {
    tick: 0.01, currency: 'AVAX',
    match(orders, trade) {
      return new Map(orders.map(o => [o, { price: trade.price, qty: o.qty, maker: false }]));
    },
    start(capital) {
      expect(capital).toBe(5);
      const result = { initialCapital: capital, trades: [{ profit: 1 }, { profit: 2 }],
        equity: [] as { time: number; value: number }[], contract: { last: { liquidationPrice: 90 } } };
      return {
        result: result as ReturnType<typeof contract.start>['result'],
        atClose() { throw new Error('unexpected immediate fill'); },
        advance(time, rows) {
          fills.push(rows.map(row => row.quantity));
          result.equity.push({ time, value: 7 });
          return Object.assign(result.contract.last, { quantity: [0, 10, -2, 0][fills.length - 1], equity: 7, wallet: 7, unrealized: 0, entry: 100 }) as import('dsh-invest').MarginPoint;
        },
      };
    },
  };
  const session = await engine.execute({ prepared, bars: bars.slice(0, 4), mode: 'replay', market: { ...market, contract,
    trades: async () => bars.slice(0, 4).flatMap(b => [b.open, b.high, b.low, b.close].map((price, i) =>
      ({ price, timestamp: b.time + i, amount: 2.5 }))),
  } });
  expect(fills).toEqual([[], [10], [-10, -2], [2]]);
  expect(session.snapshot().strategy?.equity.map(point => point.value)).toEqual([7, 7, 7, 7]);
  session.stop();
});
