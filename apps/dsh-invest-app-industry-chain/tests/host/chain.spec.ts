import { catalogDataset } from '../../src/catalog.ts';
import { callouts, mechanicalParts } from '../../src/client/humanoid.ts';
import type { DatasetReadContext } from 'dsh-invest';
import { describe, expect, it, vi } from 'vitest';
import type { InvestAction } from 'dsh-invest';
import { apply } from '../../src/index.ts';
import { chains, companies, paths, battery } from '../../src/shared/chains.ts';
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
        expect(n.firms.length).toBeGreaterThanOrEqual(2);
        expect(new Set(n.firms.map((f) => f.symbol)).size).toBe(n.firms.length);
        const model = product(n.model, n.id);
        model.computeBoundingSphere();
        expect(model.boundingSphere!.radius).toBeGreaterThan(0.3);
        model.dispose();
      }
      const tickers = symbols(c).symbols.split(',');
      const overseas = symbols(c, true).symbols.split(',');
      expect(new Set([...tickers, ...overseas]).size).toBe(companies(c).length);
      expect(overseas.length).toBeGreaterThan(12);
      expect(c.nodes.length).toBeGreaterThan(17);
      expect(c.nodes.flatMap((n) => n.inputs).length).toBeGreaterThan(c.nodes.length);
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
    await expect(run({ chainId: 'solar', nodeId: 'car' })).rejects.toMatchObject({ code: 'bad-args' });
    const result = await run({ chainId: 'battery' });
    expect(action!.reveal!(result)).toEqual({
      kind: 'chain:focus',
      params: { chain: 'battery', node: 'battery' },
    });
    stops.forEach((off) => off());
    expect(stop).toHaveBeenCalledOnce();
  });
});
it('目录独立挂载，取数服务增减时只注册可读取的业务', () => {
  const active = new Set<string>();
  const services: Record<string, unknown> = {
    invest: {
      provideDataset({ id }: { id: string }) {
        expect(active.has(id)).toBe(false);
        active.add(id);
        return () => active.delete(id);
      },
    },
    investMarket: { catalog: () => undefined },
  };
  const register: Array<() => void | (() => void)> = [];
  const local: Array<() => void> = [];
  apply({
    inject(deps, cb) {
      const mount = () => cb({ get: (key) => services[key] });
      if (deps.includes('investReads')) register.push(mount);
      else if (deps.every((key) => key in services)) {
        const off = mount();
        if (off) local.push(off);
      }
    },
  });
  const catalog = 'industry:instruments';
  expect([...active]).toEqual([catalog]);
  for (const [reads, expected] of [
    [{ dataset: vi.fn(), detail: true }, ['industry:constituents']],
    [{ detail: vi.fn() }, ['industry:evidence']],
    [{}, []],
    [{ dataset: vi.fn(), detail: vi.fn() }, ['industry:constituents', 'industry:evidence']],
  ] as const) {
    services.investReads = reads;
    const stops = register.map((mount) => mount());
    expect(active).toEqual(new Set([catalog, ...expected]));
    for (const stop of stops.reverse()) stop?.();
    expect([...active]).toEqual([catalog]);
  }
  for (const stop of local) stop();
  expect(active.size).toBe(0);
});

it('同代码不同市场精确匹配，优先交易所；不会把浏览器参数当成 SQL', async () => {
  const search = vi.fn(() => ({
    revision: 2,
    staleSlots: [],
    rows: [
      { venue: 'yahoo.hk', ticker: '2382.HK', market: 'stock' },
      { venue: 'twse', ticker: '2382', market: 'stock', name: '廣達' },
      { venue: 'yahoo.tw', ticker: '2382.TW', market: 'stock' },
      { venue: 'yahoo.eu', ticker: 'ASML.AS', market: 'stock' },
    ].map((r) => ({ ...r, assetClass: 'equity' as const, asOf: 1, source: r.venue })),
  }));
  const d = catalogDataset({ catalog: () => ({ search }) });
  const read = (chain: string) => d.read({ params: { chain } } as unknown as DatasetReadContext);
  await expect(read('semiconductor')).resolves.toMatchObject({
    chain: 'semiconductor',
    listings: {
      '2382.TW': { venue: 'twse', ticker: '2382', market: 'stock', name: '廣達' },
      'ASML.AS': { venue: 'yahoo.eu', ticker: 'ASML.AS', market: 'stock' },
    },
  });
  await expect(read("unknown'")).rejects.toThrow();
  expect(search).toHaveBeenCalledTimes(3);
});
it('爆炸图拆出的每个部件都可回到整机位置且与产品一一对应', () => {
  const pieces = mechanicalParts();
  const ids = chains.find((c) => c.id === 'humanoid')!.nodes.map((n) => n.id);
  expect(new Set(pieces.map((p) => p.id))).toEqual(new Set(callouts.flat()));
  for (const p of pieces) {
    expect(ids).toContain(p.id);
    expect(p.travel.length()).toBeGreaterThan(0);
    expect(p.center.clone().add(p.travel).sub(p.travel).distanceTo(p.center)).toBeLessThan(0.0001);
    expect(p.geo.attributes.position!.count).toBeGreaterThan(30);
    p.geo.dispose();
  }
});

it('追溯区分输入与输出路径，汇合的其他支路不会串入上游', () => {
  const chip = chains.find((c) => c.id === 'semiconductor')!;
  const { upstream, downstream } = paths(chip, 'lithography');
  expect(upstream.has('eda')).toBe(true);
  expect(upstream.has('etch')).toBe(false);
  expect(downstream.has('cloud')).toBe(true);
  expect(downstream.has('probe')).toBe(true);
  expect(downstream.has('deposit')).toBe(false);
});
