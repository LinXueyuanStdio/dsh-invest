import { expect, it, vi } from 'vitest';
import type { DatasetReadContext, InvestReadsService, CatalogHitRow, CatalogSearchQuery } from 'dsh-invest';
import { basketDataset, discover } from '../../src/catalog.ts';
import { evidenceDataset } from '../../src/evidence.ts';
import { classify, matchRoles, symbolOf } from '../../src/discovery.ts';
import { maps, paths, companies } from '../../src/shared/chains.ts';
import { valid, symbols } from '../../src/shared/market.ts';
import { attach, combine } from '../../src/shared/discovery.ts';
import { product } from '../../src/client/models.ts';
import { packageLabels, packageParts } from '../../src/client/package-model.ts';
const fab = maps.find((c) => c.id === 'chip-fab')!;
const chip = maps.find((c) => c.id === 'semiconductor')!;
const row = (ticker: string, patch: Partial<CatalogHitRow> = {}): CatalogHitRow => ({
  venue: 'krx',
  exchange: '코스닥',
  market: 'stock',
  assetClass: 'equity',
  ticker,
  ...patch,
});
const ctx = (params: Record<string, string>) =>
  ({ params, workspace: 'test', signal: new AbortController().signal }) as unknown as DatasetReadContext;

it('七张分图的焦点、边和实物均存在，工序依赖无环，追溯沿方向进行', () => {
  const sections = maps.filter((c) => c.parent === chip.id);
  const ids = new Set();
  expect(sections).toHaveLength(7);
  for (const c of sections) {
    const seen = new Set<string>();
    for (const n of c.nodes) {
      ids.add(n.id);
      expect(seen.has(n.id)).toBe(false);
      for (const i of n.inputs) expect(seen.has(i), n.id + ' ← ' + i).toBe(true);
      seen.add(n.id);
      expect(new Set(n.firms.map((f) => f.symbol)).size).toBe(n.firms.length);
      const g = product(n.model, n.id);
      g.computeBoundingSphere();
      expect(g.boundingSphere!.radius).toBeGreaterThan(0.3);
      g.dispose();
    }
    expect(seen.has(c.focus)).toBe(true);
  }
  expect(ids.size).toBeGreaterThan(120);
  expect(paths(fab, 'chip-cmp').upstream).toContain('chip-pad');
  expect(paths(fab, 'chip-cmp').downstream).toContain('chip-finished');
  const pkg = sections.find((c) => c.id === 'chip-packaging')!;
  const parts = packageParts();
  expect(new Set(parts.map((p) => p.id))).toEqual(new Set(packageLabels));
  for (const p of parts) {
    expect(paths(pkg, 'chip-cowos').upstream).toContain(p.id);
    expect(p.travel.length()).toBeGreaterThan(0);
    expect(p.geo.attributes.color!.count).toBe(p.geo.attributes.position!.count);
    p.geo.dispose();
  }
});

it('目录换代能新增和撤回产品角色，过期、同名与行业候选不影响行情', () => {
  let revision = 42;
  const search = vi.fn((q: CatalogSearchQuery) => ({
    revision,
    staleSlots: revision === 43 ? ['krx:stock'] : [],
    rows: q.tickers
      ? []
      : [
          row('0100A0', { products: revision === 44 ? '다른 제품' : 'CMP slurry, CMP pad' }),
          row('000009', { name: 'CMP slurry' }),
          row('1234', { venue: 'twse', industryCode: '24' }),
          row('4444', { venue: 'jpx', industry: '半導体', status: 'delisted' }),
          row('FUND', { venue: 'finnhub', type: 'etf', name: 'Semiconductor ETF' }),
        ],
  }));
  const market = { catalog: () => ({ search }) };
  const r = discover(market, fab);
  expect(valid('chain:catalog', r)).toBe(true);
  expect(r.found?.map((c) => c.symbol)).toEqual(['0100A0.KQ', '000009.KQ', '1234.TW']);
  expect(search).toHaveBeenCalledWith(
    expect.objectContaining({
      market: 'stock',
      classes: ['equity'],
      alternatives: expect.arrayContaining(['CMP slurry']),
    }),
  );
  const expanded = attach(fab, r.found!);
  expect(expanded.nodes.filter((n) => n.firms.some((f) => f.symbol === '0100A0.KQ')).map((n) => n.id)).toEqual([
    'chip-slurry',
    'chip-pad',
  ]);
  expect(companies(expanded).length).toBe(companies(fab).length + 1);
  expect(symbols(expanded, true).symbols).toContain('0100A0.KQ');
  revision++;
  expect(companies(attach(fab, discover(market, fab).found!))).toEqual(companies(fab));
  revision++;
  expect(discover(market, fab).found?.some((c) => c.symbol === '0100A0.KQ')).toBe(false);
  expect(matchRoles(fab, { products: 'MALDI-TOF' })).toHaveLength(0);
  expect(matchRoles(chip, { products: '반도체테스트핸들러,포토마스크용 케이스' })).toHaveLength(0);
  expect(
    matchRoles(
      maps.find((c) => c.id === 'chip-packaging')!,
      { products: '반도체테스트핸들러' },
    )[0]?.node,
  ).toBe('chip-handler');
  expect(symbolOf(row('920001', { venue: 'tencent', exchange: '北京证券交易所' }))).toBe('bj920001');
  expect(symbolOf(row('285A', { venue: 'jpx' }))).toBe('285A.T');
  expect(symbolOf(row('521100', { exchange: '유가' }))).toBe('521100.KS');
  expect(symbolOf(row('LSCC.US', { venue: 'longbridge' }))).toBe('LSCC');
});

it('中证按主题读取，部分失败仍保留可在市场目录定位的成分，指数身份不能补造产品', async () => {
  const dataset = vi.fn<InvestReadsService['dataset']>(async (_id, params) =>
    params?.index === '931865'
      ? { ok: true, data: { index: params.index, asOf: '2026-08-01', rows: [{ code: '688981' }, { code: '000001' }] } }
      : { ok: false, code: 'unavailable', message: 'Unavailable' },
  );
  const market = {
    catalog: () => ({
      search: () => ({
        rows: [row('688981', { venue: 'tencent', name: '中芯国际' })],
        revision: 5,
        staleSlots: [],
      }),
    }),
  };
  const payload = await basketDataset(market, { dataset }).read(
    ctx({ chain: chip.id }),
  );
  if (!valid('chain:members', payload)) throw new Error('Invalid members');
  expect(payload.missing).toEqual(['931743']);
  expect(dataset).toHaveBeenCalledWith(
    'cnindex:csi-constituents',
    { index: '931865' },
    expect.objectContaining({ workspace: 'test' }),
  );
  expect(payload.found).toMatchObject([{ symbol: 'sh688981', index: '931865', matches: [] }]);
  expect(combine(payload.found, payload.found)).toHaveLength(1);
  expect(companies(attach(chip, payload.found))).toEqual(companies(chip));
});

it('核对主营只按目录身份请求，剔除非安全链接，合作方需要明确方向', async () => {
  const entry = row('688981', { venue: 'tencent' });
  const market = { catalog: () => ({ search: () => ({ rows: [entry], revision: 1, staleSlots: [] }) }) };
  const detail = vi.fn<InvestReadsService['detail']>(async (section) => ({
    ok: true,
    data:
      section === 'profile'
        ? {
            sections: [{ kind: 'table', id: 'business', columns: ['类别', '项目'], rows: [['产品', '晶圆代工']] }],
          }
        : { items: [{ title: '年报', publishedAt: 1, url: 'javascript:test', source: 'test' }] },
  }));
  const provider = evidenceDataset(market, { detail });
  const query = { ticker: '688981', venue: 'tencent', chain: chip.id, locale: 'zh' };
  await expect(provider.read(ctx({ ...query, ticker: '999999' }))).rejects.toThrow();
  expect(detail).not.toHaveBeenCalled();
  const payload = await provider.read(ctx(query));
  if (!valid('chain:evidence', payload)) throw new Error('Invalid evidence');
  expect(payload.matches[0]?.node).toBe('fab');
  expect(payload.filings[0]?.url).toBeUndefined();
  expect(detail).toHaveBeenCalledTimes(2);
  const r = { ticker: 'NVDA', data: [{ symbol: 'MU', name: 'Micron', customer: false, supplier: true }] };
  expect(valid('chain:relationships', r)).toBe(true);
  expect(valid('chain:relationships', { ...r, symbol: 'AMD' })).toBe(false);
  expect(valid('chain:relationships', { ...r, data: [{ symbol: 'MU', name: 'Micron' }] })).toBe(false);
});

it('批量订阅按上限分组，目录发现不能挤走代表企业', () => {
  const found = Array.from({ length: 145 }, (_, i) =>
    classify(chip, row(String(100000 + i), { products: 'probe card' }))!,
  );
  const expanded = attach(chip, found);
  const first = symbols(expanded, true).symbols.split(',');
  const second = symbols(expanded, true, 80).symbols.split(',');
  expect(first).toHaveLength(80);
  expect(second).toHaveLength(80);
  expect(new Set([...first, ...second]).size).toBe(160);
  expect(first).toEqual(expect.arrayContaining(symbols(chip, true).symbols.split(',')));
});
