import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createCatalogService } from '../../../src/host/catalog/service.ts';
import { orderSymbolSearchRows } from '../../../src/host/catalog/symbols.ts';
import { createCatalogStore, type CatalogStore } from '../../../src/host/catalog/store.ts';
import type { CatalogRow, CatalogSlotDecl } from '../../../src/shared/invest/catalog.ts';

const dirs: string[] = [];
const clock = 1_000;

function slot(id = 'sse:etf', venue = 'sse', market = 'etf'): CatalogSlotDecl {
  return {
    id, venue, market,
    title: { zh: id, en: id }, version: 1,
    needs: ['ticker', 'assetClass'],
    cadence: { kind: 'interval', softTtlMs: 1 },
    retention: { softTtlMs: 1, hardTtlMs: 1_000_000, keepGenerations: 3 },
    merge: { mode: 'single' },
    limits: { maxRows: 1_000, maxBytes: 1_000_000, minRows: 1 },
  };
}

function row(ticker: string, patch: Partial<CatalogRow> = {}): CatalogRow {
  return { ticker, market: 'etf', assetClass: 'etf', base: ticker, quote: '', ...patch };
}

function makeStore(): CatalogStore {
  const dir = mkdtempSync(join(tmpdir(), 'catalog-search-'));
  dirs.push(dir);
  return createCatalogStore({
    file: join(dir, 'catalog.sqlite'),
    archiveFile: join(dir, 'catalog-archive.sqlite'),
    now: () => clock,
    warn: () => {},
  });
}

async function put(store: CatalogStore, decl: CatalogSlotDecl, rows: readonly CatalogRow[]): Promise<void> {
  store.claim(decl.id, 'owner', 60_000, clock);
  await store.commit({
    slot: decl, owner: 'owner', source: `provider:${decl.venue}`,
    contributors: [], asOf: clock, rows,
  });
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('catalog search', () => {
  it('搜索 + 游标翻页不重复', async () => {
    const store = makeStore();
    await put(store, slot(), [row('BTCUSDT', { base: 'BTC' }), row('ETHUSDT', { base: 'ETH' }), row('BTCUSDC', { base: 'BTC' })]);
    const first = store.search({ q: 'BTC', limit: 1 });
    expect(first.rows).toHaveLength(1);
    expect(first.total).toBe(2);
    expect(first.nextCursor).toBeDefined();
    const second = store.search({ q: 'BTC', limit: 1, cursor: first.nextCursor });
    expect(second.rows[0]?.ticker).not.toBe(first.rows[0]?.ticker);
    expect(second.nextCursor).toBeDefined();
    const third = store.search({ q: 'BTC', limit: 1, cursor: second.nextCursor });
    expect(third.rows).toHaveLength(0);
  });

  it('浏览候选只取领先代码及其全部变体，旧库升级和后续换代都能命中', async () => {
    const store = makeStore();
    await put(store, slot(), [
      row('hk00700', { marketCap: 99 }), row('0700.HK', { base: '' }),
      row('700'), row('00001', { marketCap: 50 }), row('OTHER'),
    ]);
    const first = store.browseCandidates(1)!;
    expect(first.floor).toBe(50);
    expect(first.page.total).toBe(5);
    expect(first.page.rows.map((hit) => hit.ticker)).toEqual(['0700.HK', '700', 'hk00700']);
    store.close();

    const file = join(dirs.at(-1)!, 'catalog.sqlite');
    const db = new DatabaseSync(file);
    db.exec('DROP INDEX active_browse_key; DROP INDEX active_cap; ALTER TABLE active_instrument DROP COLUMN browse_alias');
    db.close();
    const reopened = createCatalogStore({ file, archiveFile: join(dirs.at(-1)!, 'catalog-archive.sqlite'), now: () => clock });
    expect(reopened.browseCandidates(1)).toEqual(first);
    await put(reopened, slot(), [
      row('YES', { eventId: 'x', marketCap: 10 }), row('NO', { eventId: 'x' }), row('OTHER'),
    ]);
    expect(reopened.browseCandidates(1)?.page.rows.map((hit) => hit.ticker)).toEqual(['NO', 'YES']);
    reopened.close();
  });

  it('全市场分组分页与完整排序一致，跨页同组、低优先级和边界并列都不漏行', async () => {
    const store = makeStore();
    await put(store, slot(), [
      row('hk00700', { marketCap: 1000 }), row('0700.HK'),
      row('SH600001', { marketCap: 2000, name: 'ST测试' }),
      row('BTC', { marketCap: 3000, type: 'crypto' }),
      ...Array.from({ length: 150 }, (_, i) => row(`X${i}`, { marketCap: 10, turnover: i })),
      row('LAST'),
    ]);
    const expected = orderSymbolSearchRows(store.searchAll({ q: '' }).rows, '', () => undefined);
    store.close();
    const service = createCatalogService({
      file: join(dirs.at(-1)!, 'catalog.sqlite'),
      archiveFile: join(dirs.at(-1)!, 'catalog-archive.sqlite'),
      fetchJsonFor: async () => { throw new Error('浏览不应访问上游'); },
    });
    try {
      expect(expected.slice(0, 2).map((hit) => hit.groupKey)).toEqual(['hk:700', 'hk:700']);
      for (const offset of [0, 1, 2, 40, 150]) {
        const page = service.searchSymbols({ q: '', offset, limit: 1 });
        expect(page.total).toBe(expected.length);
        expect(page.rows).toEqual(expected.slice(offset, offset + 1));
      }
      expect(service.searchSymbols({ q: '', venues: [], limit: 1 }).rows).toEqual([]);
    } finally {
      service.close();
    }
  });

  it('空查询按市值降级链排序：市值 → 成交额 → 价格 → 代码', async () => {
    const store = makeStore();
    await put(store, slot(), [
      row('000006'),
      row('000005', { price: 100 }),
      row('000004', { turnover: 5e8 }),
      row('000003', { marketCap: 1e12 }),
      row('000002', { marketCap: 9e12 }),
    ]);
    expect(store.search({ q: '' }).rows.map((one) => one.ticker))
      .toEqual(['000002', '000003', '000004', '000005', '000006']);
    expect(store.get({ venue: 'sse', ticker: '000002' })?.row.marketCap).toBe(9e12);
  });

  it('空查询的复合游标不重不漏', async () => {
    const store = makeStore();
    await put(store, slot(), [
      row('000005'),
      row('000004', { price: 100 }),
      row('000003', { turnover: 5e8 }),
      row('000002', { marketCap: 9e12 }),
      row('000001', { marketCap: 1e12 }),
    ]);
    const first = store.search({ q: '', limit: 2 });
    expect(first.rows.map((one) => one.ticker)).toEqual(['000002', '000001']);
    const second = store.search({ q: '', limit: 2, cursor: first.nextCursor });
    expect(second.rows.map((one) => one.ticker)).toEqual(['000003', '000004']);
    const third = store.search({ q: '', limit: 2, cursor: second.nextCursor });
    expect(third.rows.map((one) => one.ticker)).toEqual(['000005']);
    expect(third.nextCursor).toBeUndefined();
  });

  it('get 按 venue/ticker 精确命中', async () => {
    const store = makeStore();
    await put(store, slot(), [row('510050', { name: '50ETF' })]);
    expect(store.get({ venue: 'sse', ticker: '510050' })?.row.name).toBe('50ETF');
    expect(store.get({ venue: 'sse', ticker: 'NOPE' })).toBeUndefined();
  });

  it('iterate 按 status 过滤', async () => {
    const store = makeStore();
    await put(store, slot(), [
      row('A', { status: 'trading' }),
      row('B', { status: 'halted' }),
    ]);
    const rows: CatalogRow[] = [];
    for await (const page of store.iterate('sse:etf', { status: 'trading' })) rows.push(...page);
    expect(rows.map((one) => one.ticker)).toEqual(['A']);
  });

  it('事件标题进搜索匹配列', async () => {
    const store = makeStore();
    await put(store, slot('polymarket:prediction', 'polymarket', 'prediction'), [
      row('1', { eventId: 'e1', eventTitle: 'Next Prime Minister of Sweden', outcomeIndex: 0 }),
      row('2', { eventTitle: 'Will it rain?' }),
    ]);
    const hit = store.search({ q: 'prime minister' });
    expect(hit.rows.map((one) => one.ticker)).toEqual(['1']);
    expect(hit.total).toBe(1);
  });

  it('market 过滤只回本市场的行，分页与计数用同一组过滤', async () => {
    const store = makeStore();
    await put(store, slot('binance:spot', 'binance', 'spot'), [row('BTC/USDT', { market: 'spot', base: 'BTC' })]);
    await put(store, slot('binance:linear-usdt', 'binance', 'linear-usdt'), [row('BTC/USDT:USDT', { market: 'linear-usdt', base: 'BTC' })]);
    const perp = store.search({ q: '', venues: ['binance'], market: 'linear-usdt' });
    expect(perp.rows.map((one) => one.ticker)).toEqual(['BTC/USDT:USDT']);
    expect(perp.total).toBe(1);
    const fts = store.search({ q: 'BTC', venues: ['binance'], market: 'linear-usdt', limit: 10 });
    expect(fts.rows.map((one) => one.ticker)).toEqual(['BTC/USDT:USDT']);
    expect(fts.total).toBe(1);
  });

  it('stale slot 出现在 staleSlots', async () => {
    const store = makeStore();
    await put(store, slot(), [row('A')]);
    store.schedule('sse:etf', { state: 'stale' });
    expect(store.search({ q: '' }).staleSlots).toEqual(['sse:etf']);
  });
});

describe('catalog search: FTS', () => {
  it('3 个字符以上是子串匹配:pepe 命中 1000PEPEUSDT', async () => {
    const store = makeStore();
    await put(store, slot(), [row('1000PEPEUSDT', { base: '1000PEPE' }), row('ETHUSDT', { base: 'ETH' })]);
    const hit = store.search({ q: 'pepe' });
    expect(hit.rows.map((one) => one.ticker)).toEqual(['1000PEPEUSDT']);
    expect(hit.total).toBe(1);
  });

  it('短语查询仍然命中整句(事件标题)', async () => {
    const store = makeStore();
    await put(store, slot('polymarket:prediction', 'polymarket', 'prediction'), [
      row('1', { eventId: 'e1', eventTitle: 'Next Prime Minister of Sweden' }),
      row('2', { eventTitle: 'Another thing' }),
    ]);
    expect(store.search({ q: 'prime minister' }).rows.map((one) => one.ticker)).toEqual(['1']);
  });

  it('短查询退回 LIKE,匹配行为不变', async () => {
    const store = makeStore();
    await put(store, slot(), [row('BTCUSDT', { base: 'BTC' })]);
    expect(store.search({ q: 'BT' }).rows.map((one) => one.ticker)).toEqual(['BTCUSDT']);
  });

  it('FTS 语法字符不会让查询报错', async () => {
    const store = makeStore();
    await put(store, slot(), [row('BTC*USDT', { base: 'BTC' })]);
    for (const q of ['btc*', 'btc-du', 'btc"x', 'btc (', 'btc]']) {
      expect(() => store.search({ q })).not.toThrow();
    }
  });

  it('v2 的库打开时回填索引(目录不丢)', async () => {
    const store = makeStore();
    await put(store, slot(), [row('1000PEPEUSDT', { base: '1000PEPE' })]);
    store.close();
    // 模拟升级前的库:索引表不存在,user_version = 2。
    const file = join(dirs[dirs.length - 1]!, 'catalog.sqlite');
    const raw = new DatabaseSync(file);
    raw.exec('DROP TABLE instrument_fts');
    raw.exec('PRAGMA user_version = 2');
    raw.close();
    const reopened = createCatalogStore({
      file,
      archiveFile: join(dirs[dirs.length - 1]!, 'catalog-archive.sqlite'),
      now: () => clock,
      warn: () => {},
    });
    expect(reopened.search({ q: 'pepe' }).rows.map((one) => one.ticker)).toEqual(['1000PEPEUSDT']);
    reopened.close();
  });
});

it('目录更新同时替换行业、产品、别名和 ISIN 的索引，保留原始名称与说明', async () => {
  const store = makeStore();
  const profile = {
    description: 'Parts', industry: '半導體業', industryCode: '24', products: '반도체 CMP slurry',
    aliases: '晶圆科技', exchange: 'KOSDAQ', isin: 'KR0000000001',
  };
  await put(store, slot(), [row('1234', profile), row('5678', { industryCode: '42' })]);
  for (const q of ['CMP', '半導', '반도체', '晶圆科', 'KR0000000001', 'kosdaq', '24']) {
    const result = store.search({ q, venues: ['sse'], market: 'etf', tickers: ['1234'], industryCode: '24' });
    expect(result.total).toBe(1);
    expect(result.rows[0]).toMatchObject(profile);
  }
  expect(store.search({ q: 'NONE', alternatives: ['CMP', '晶圆科技', 'a" OR *'] }).total).toBe(1);
  expect(() => store.search({ q: 'CMP', alternatives: ['a'] })).toThrow(RangeError);
  expect(store.search({ q: '', industryCode: '24', tickers: ['5678'] }).total).toBe(0);
  expect(store.search({ q: '', tickers: [] }).total).toBe(0);
  await put(store, slot(), [row('1234', { ...profile, products: 'probe cards' })]);
  expect(store.search({ q: 'CMP' }).total).toBe(0);
  expect(store.searchAll({ q: 'probe' }).rows[0]?.products).toBe('probe cards');
  store.close();
});

it('v6 原地迁移可搜索旧行，新一代补齐产品字段', async () => {
  const old = makeStore();
  const stock = slot('market:stock', 'market', 'stock');
  const instrument = row('OLD', { market: 'stock', assetClass: 'equity' });
  await put(old, stock, [instrument]);
  await put(old, slot(), [row('OTHER')]);
  old.close();
  const file = join(dirs.at(-1)!, 'catalog.sqlite');
  const db = new DatabaseSync(file);
  db.exec('DROP INDEX active_industry_code');
  for (const table of ['active_instrument', 'previous_instrument', 'staging_instrument']) {
    for (const column of ['industry', 'industry_code', 'products', 'exchange', 'aliases', 'isin']) {
      db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
    }
  }
  db.exec('PRAGMA user_version = 6');
  db.close();
  const store = createCatalogStore({ file, archiveFile: join(dirs.at(-1)!, 'catalog-archive.sqlite'), now: () => clock });
  expect(store.search({ q: 'OLD' }).total).toBe(1);
  expect(store.due(clock).map((s) => s.id)).toEqual([stock.id]);
  await put(store, stock, [{ ...instrument, products: '光刻胶', industryCode: '24' }]);
  expect(store.search({ q: '光刻胶' }).total).toBe(1);
  store.close();
  const next = createCatalogStore({ file, archiveFile: join(dirs.at(-1)!, 'catalog-archive.sqlite'), now: () => clock });
  expect(next.due(clock)).toHaveLength(0);
  expect(next.search({ q: '', venues: ['market'], industryCode: '24' }).rows[0]?.products).toBe('光刻胶');
  next.close();
});
