import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCatalogStore, type CatalogStore } from '../../../src/host/catalog/store.ts';
import type { CatalogRow, CatalogSlotDecl } from '../../../src/shared/invest/catalog.ts';
import type { SymbolSearchSource } from '../../../src/shared/invest/symbol-search.ts';

const cleanup: Array<() => void> = [];
afterEach(() => { for (const close of cleanup.splice(0).reverse()) close(); });

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'catalog-symbol-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'catalog.sqlite');
  const sources = new Map<string, SymbolSearchSource>();
  const register = (id: string, order: number, zh = '港股', assetClass = 'equity') =>
    sources.set(id, { id, order, label: { zh, en: zh }, assetClass });
  register('first', 1);
  register('second', 2);
  register('third', 3);
  register('cn', 1, 'A 股');
  register('us', 1, '美股');
  register('coins', 1, '币', 'crypto');
  const open = () => {
    const store = createCatalogStore({
      file, archiveFile: join(dir, 'archive.sqlite'), symbolSource: (id) => sources.get(id),
    });
    cleanup.push(() => store.close());
    return store;
  };
  return { store: open(), open, register, file };
}

type Input = Partial<CatalogRow> & { ticker: string };
async function put(store: CatalogStore, venue: string, rows: Input[]) {
  const id = venue + ':stock';
  const slot: CatalogSlotDecl = {
    id, venue, market: 'stock', version: 1, title: { zh: id, en: id }, needs: ['ticker'],
    cadence: { kind: 'interval', softTtlMs: 1_000 }, merge: { mode: 'single' },
    retention: { softTtlMs: 1_000, hardTtlMs: 10_000, keepGenerations: 1 },
    limits: { maxRows: 5000, maxBytes: 5_000_000, minRows: 1 },
  };
  store.claim(id, 'owner', 60_000, Date.now());
  await store.commit({
    slot, owner: 'owner', source: venue, contributors: [], asOf: Date.now(),
    rows: rows.map((row) => ({ market: 'stock', assetClass: 'equity', ...row })),
  });
}

describe('SQLite 跨源分组搜索', () => {
  it('按当前场所找同组成员，跨代码分页，不串同名异地标的', async () => {
    const { store } = fixture();
    await put(store, 'first', [{ ticker: '00700' }, { ticker: '00981' }]);
    await put(store, 'second', [{ ticker: 'hk00700' }]);
    await put(store, 'us', [{ ticker: '00700' }]);
    const member = { venue: 'second', market: 'stock', ticker: 'hk00700' };
    expect(store.searchSymbols({ q: '', member, limit: 1 })).toMatchObject({
      total: 2, rows: [{ venue: 'first', ticker: '00700', groupKey: 'hk:700' }],
    });
    expect(store.searchSymbols({ q: '', member, offset: 1 }).rows).toMatchObject([member]);
    expect(store.searchSymbols({ q: '', member: { ...member, market: 'spot' } }).total).toBe(0);
  });

  it('最大值按字段跨源聚合，先按来源顺序列组员，按成员行跨页', async () => {
    const { store } = fixture();
    await put(store, 'first', [{ ticker: '00700', name: '腾讯控股' }, { ticker: '00981', marketCap: 50, turnover: 9 }]);
    await put(store, 'second', [{ ticker: 'hk00700', marketCap: 50 }]);
    await put(store, 'third', [{ ticker: '0700.HK', turnover: 12 }]);
    const page = store.searchSymbols({ q: '', limit: 2 });
    expect(page.rows.map((r) => [r.groupKey, r.venue])).toEqual([['hk:700', 'first'], ['hk:700', 'second']]);
    expect(page.total).toBe(4);
    expect(store.searchSymbols({ q: '', offset: 2 }).rows.map((r) => r.ticker)).toEqual(['0700.HK', '00981']);
    expect(store.searchSymbols({ q: '', offset: 4 })).toMatchObject({ total: 4, rows: [] });
    expect(store.searchSymbols({ q: '', venues: ['first', 'second'] }).rows.map((r) => r.ticker))
      .toEqual(['00981', '00700', 'hk00700']);
    expect(store.searchSymbols({ q: '', venues: [] }).total).toBe(0);
  });

  it('先精确过滤匹配行再分组，中文、FTS、别名及结构化过滤共用分页口径', async () => {
    const { store } = fixture();
    await put(store, 'first', [{ ticker: '00700', name: '腾讯控股', aliases: 'TENCENT', industryCode: '24' }]);
    await put(store, 'second', [{ ticker: '700.HK', name: 'Other' }]);
    for (const q of ['腾讯', '腾讯控', 'tencent']) {
      const hit = store.searchSymbols({ q, classes: ['equity'], market: 'stock', venues: ['first', 'second'] });
      expect(hit.total).toBe(1);
      expect(hit.rows[0]).toMatchObject({ ticker: '00700', groupKey: 'hk:700' });
    }
    expect(store.searchSymbols({ q: 'none', alternatives: ['tencent'], industryCode: '24', tickers: ['00700'] }).total).toBe(1);
    expect(store.searchSymbols({ q: '腾讯', tickers: ['700.HK'] }).total).toBe(0);
    expect(store.searchSymbols({ q: '700', offset: 1, limit: 1 }).rows[0]?.venue).toBe('second');
    expect(store.searchSymbols({ q: '700', offset: 2 })).toMatchObject({ total: 2, rows: [] });
  });

  it('混合市场按成员地区过滤后计数、排序和分页', async () => {
    const { store, register } = fixture();
    register('mixed', 1, '港美股');
    await put(store, 'mixed', [
      { ticker: 'AAPL.US', marketCap: 100 }, { ticker: '700.HK', marketCap: 80 }, { ticker: '5.HK' },
    ]);
    expect(store.searchSymbols({ q: '', venues: ['mixed'], region: 'hk', offset: 1, limit: 1 }))
      .toMatchObject({ total: 2, rows: [{ ticker: '5.HK' }] });
    expect(store.searchSymbols({ q: 'AAPL', region: 'hk' }).total).toBe(0);
    expect(store.searchSymbols({ q: 'AAPL', region: 'us' }).total).toBe(1);
  });

  it('搜索优先精确、前缀、包含、名称，再按行情和数字代码排序', async () => {
    const { store } = fixture();
    await put(store, 'us', [
      { ticker: 'Q', name: 'ETH', marketCap: 900 }, { ticker: 'XETH', marketCap: 500 },
      { ticker: 'ETH10' }, { ticker: 'ETH2' }, { ticker: 'ETH' },
    ]);
    expect(store.searchSymbols({ q: 'ETH' }).rows.map((r) => r.ticker))
      .toEqual(['ETH', 'ETH2', 'ETH10', 'XETH', 'Q']);
    expect(store.searchSymbols({ q: 'ET', offset: 1, limit: 2 }).rows.map((r) => r.ticker))
      .toEqual(['ETH2', 'ETH10']);
  });

  it('币种优先级、计价币、名称自然排序、特殊处理股票和市值降级', async () => {
    const { store } = fixture();
    await put(store, 'cn', [
      { ticker: '002', name: '*ST测试', marketCap: 999 }, { ticker: '003', price: 20 },
      { ticker: '004', turnover: 2 }, { ticker: '005', floatMarketCap: 1 }, { ticker: '006', marketCap: 1 },
      { ticker: '007', volume: 3 }, { ticker: '001' },
    ]);
    await put(store, 'coins', [
      { ticker: 'ADAUSD', base: 'ADA' }, { ticker: 'BTCUSD', base: 'BTC', quote: 'USD' },
      { ticker: 'BTCUSDT', base: 'BTC', quote: 'USDT' }, { ticker: 'ETHUSD', base: 'ETH' },
      { ticker: 'AAA', name: '代币10' }, { ticker: 'ZZZ', name: '代币2' },
    ]);
    expect(store.searchSymbols({ q: '' }).rows.map((r) => r.ticker)).toEqual([
      '006', '005', '004', '007', '003', '001', 'BTCUSDT', 'BTCUSD', 'ETHUSD', 'ADAUSD', 'ZZZ', 'AAA', '002',
    ]);
  });

  it('事件按 venue + eventId 聚合，事件标题可搜', async () => {
    const { store } = fixture();
    await put(store, 'first', [
      { ticker: 'YES', eventId: 'x', eventTitle: 'Who wins?' }, { ticker: 'NO', eventId: 'x', eventTitle: 'Who wins?' },
    ]);
    await put(store, 'second', [{ ticker: 'YES', eventId: 'x', eventTitle: 'Who wins?' }]);
    expect(store.searchSymbols({ q: 'wins' }).rows.map((r) => r.groupKey))
      .toEqual(['event:first:x', 'event:first:x', 'event:second:x']);
  });

  it('换代只更新受影响的组，删除、换组和代表来源变化均可见', async () => {
    const { store, register, file } = fixture();
    await put(store, 'first', [{ ticker: '00700', marketCap: 100 }, { ticker: '00981', marketCap: 50 }, { ticker: '00123' }]);
    await put(store, 'second', [{ ticker: '700.HK' }]);
    const db = new DatabaseSync(file);
    db.exec(`CREATE TRIGGER untouched BEFORE DELETE ON symbol_group WHEN OLD.group_key = 'hk:981'
      BEGIN SELECT RAISE(ABORT, 'unrelated group'); END`);
    await put(store, 'first', [{ ticker: '00700', base: '00005', marketCap: 10 }, { ticker: '00981', marketCap: 50 }]);
    expect(store.searchSymbols({ q: '' }).rows.map((r) => r.groupKey)).toEqual(['hk:981', 'hk:5', 'hk:700']);
    expect(db.prepare('SELECT count(*) AS n FROM symbol_group').get()?.['n']).toBe(3);
    db.close();
    register('second', 0, '币', 'crypto');
    store.indexVenue('second');
    await vi.waitFor(() => expect(store.searchSymbols({ q: '' }).rows.at(-1)?.groupKey).toBe('crypto:700'));
  });

  it('发布失败时目录、全文检索和分组一起回滚，重试可正常发布', async () => {
    const { store, file } = fixture();
    await put(store, 'us', [{ ticker: 'OLD', aliases: 'former' }]);
    const revision = store.revision();
    const db = new DatabaseSync(file);
    db.exec(`CREATE TRIGGER fail_group BEFORE INSERT ON symbol_group
      BEGIN SELECT RAISE(ABORT, 'index failure'); END`);
    const update = () => put(store, 'us', [{ ticker: 'NEW', aliases: 'current' }]);
    await expect(update()).rejects.toThrow('index failure');
    expect(store.searchSymbols({ q: 'former' })).toMatchObject({ revision, rows: [{ groupKey: 'us:OLD' }] });
    expect(store.searchSymbols({ q: 'current' }).total).toBe(0);
    db.exec('DROP TRIGGER fail_group');
    db.close();
    await update();
    expect(store.searchSymbols({ q: 'former' }).total).toBe(0);
    expect(store.searchSymbols({ q: 'current' }).rows[0]?.groupKey).toBe('us:NEW');
  });

  it('仅修改资料能更新全文检索，行情变化不重写全文索引', async () => {
    const { store, file } = fixture();
    await put(store, 'us', [{ ticker: 'XYZ', aliases: 'before' }, { ticker: 'ABC' }]);
    const db = new DatabaseSync(file);
    const id = () => db.prepare("SELECT rowid FROM instrument_fts WHERE ticker='ABC'").get()?.['rowid'];
    const start = id();
    await put(store, 'us', [{ ticker: 'XYZ', aliases: 'after' }, { ticker: 'ABC', marketCap: 100 }]);
    expect(store.searchSymbols({ q: 'before' }).total).toBe(0);
    expect(store.searchSymbols({ q: 'after' }).rows[0]?.ticker).toBe('XYZ');
    expect(store.searchSymbols({ q: '' }).rows[0]?.ticker).toBe('ABC');
    expect(id()).toEqual(start);
    db.close();
  });

  it('后台回填已有目录并持久化，深分页与重启后结果一致', async () => {
    const { store, file, open } = fixture();
    await put(store, 'us', Array.from({ length: 2050 }, (_, i) => ({ ticker: 'X' + i })));
    store.close();
    const db = new DatabaseSync(file);
    db.exec('DROP TABLE symbol_slot; DROP TABLE symbol_member; DROP TABLE symbol_group; DROP TABLE symbol_term');
    db.close();
    const reopened = open();
    expect(reopened.available()).toBe(true);
    await new Promise<void>((resolve) => { setImmediate(resolve); });
    const partial = reopened.searchSymbols({ q: '', limit: 1 });
    expect(partial.total).toBeGreaterThan(0);
    expect(partial.total).toBeLessThan(2050);
    expect(partial.rows).toHaveLength(1);
    reopened.close();
    const resumed = open();
    expect(resumed.searchSymbols({ q: '' }).total).toBe(partial.total);
    await vi.waitFor(() => expect(resumed.searchSymbols({ q: '', limit: 1 }).total).toBe(2050), { timeout: 5000 });
    expect(resumed.searchSymbols({ q: '', offset: 2049 }).rows[0]?.ticker).toBe('X2049');
    resumed.close();
    expect(open().searchSymbols({ q: '', offset: 2020, limit: 1 }).rows[0]?.ticker).toBe('X2020');
  });
});
