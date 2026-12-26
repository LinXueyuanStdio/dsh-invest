import { describe, expect, it, vi } from 'vitest';
import type { InvestAction } from 'dsh-invest';
import { apply } from '../../src/index.ts';
import { chains, companies, battery } from '../../src/shared/chains.ts';
import { valid, contracts, aggregate, compare, delta, symbols } from '../../src/shared/market.ts';
import { product } from '../../src/client/models.ts';
import { framing } from '../../src/client/scene.ts';

describe('产品图谱', () => {
  for (const c of chains)
    it(c.id + ' 所有边有端点且无环，每个产品有实体模型及合法股票代码', () => {
      const placed = new Set<string>();
      expect(c.nodes.map((n) => n.id)).toContain(c.focus);
      for (const n of c.nodes) {
        for (const from of n.inputs) expect(placed.has(from)).toBe(true);
        expect(placed.has(n.id)).toBe(false);
        placed.add(n.id);
        expect(n.firms.length).toBeGreaterThan(0);
        const model = product(n.id);
        model.computeBoundingSphere();
        expect(model.boundingSphere!.radius).toBeGreaterThan(0.3);
        model.dispose();
      }
      const tickers = symbols(c).symbols.split(',');
      expect(new Set(tickers).size).toBe(companies(c).length);
      for (const symbol of tickers) expect(symbol).toMatch(/^(sh6|sz[03])\d{5}$/);
      for (const [w, h] of [
        [390, 510],
        [1200, 480],
      ] as const) {
        const { points, size, vertical } = framing(c, w, h);
        expect(vertical).toBe(h > w);
        for (const p of points) {
          expect(Math.abs(p.x) + size).toBeLessThan(w / 2);
          expect(Math.abs(p.y) + size).toBeLessThan(h / 2);
        }
      }
    });
  it('只计算有行情的公司，升降序缺测都在末尾', () => {
    const n = battery.nodes[0]!;
    expect(aggregate(n, new Map()).change).toBeUndefined();
    const symbol = n.firms[0]!.symbol;
    const q = {
      symbol,
      price: 12,
      previousClose: 10,
      open: 10,
      high: 12,
      low: 10,
      changePct: 20,
      amount: 321,
      marketTime: '2026-12-04 15:00:00',
    };
    expect(aggregate(n, new Map([[symbol, q]]))).toEqual({ count: 1, amount: 321, change: 20 });
    for (const asc of [true, false]) expect(compare(undefined, 0, asc)).toBeGreaterThan(0);
    expect(valid('chain:quotes', { quotes: [q] })).toBe(true);
    expect(valid('chain:quotes', { quotes: [{ ...q, price: NaN }] })).toBe(false);
  });
  it('按品种和成交量选择实际合约，无昨结不算涨跌', () => {
    const day = {
      date: '2026-12-04',
      rows: [
        { product: 'lc', symbol: 'lc1', volume: 2, settle: 30 },
        { product: 'lc', symbol: 'lc2', volume: 5, settle: 44, prevSettle: 40 },
        { product: 'cu', symbol: 'cu1', volume: 40, settle: 77 },
      ],
    };
    const rows = contracts(day, 'lc');
    expect(rows.map((r) => r.symbol)).toEqual(['lc2', 'lc1']);
    expect(delta(rows[0]!)).toBeCloseTo(10);
    expect(delta(rows[1]!)).toBeUndefined();
  });
  it('动作验证链和节点组合，返回可打开的页面', async () => {
    let action: InvestAction | undefined;
    const stop = vi.fn();
    const registry = {
      register(a: InvestAction) {
        action = a;
        return stop;
      },
    };
    const stops: Function[] = [];
    apply({
      inject([id], cb) {
        const off = cb({ get: () => (id === 'investActions' ? registry : undefined) });
        if (off) stops.push(off);
      },
    });
    const run = action!.run as (input: unknown) => Promise<unknown>;
    await expect(run({ chain: 'solar', node: 'car' })).rejects.toMatchObject({ code: 'bad-args' });
    const result = await run({ chain: 'battery' });
    expect(action!.reveal!(result)).toEqual({
      kind: 'chain:focus',
      params: { chain: 'battery', node: 'battery' },
    });
    stops.forEach((off) => off());
    expect(stop).toHaveBeenCalledOnce();
  });
});
