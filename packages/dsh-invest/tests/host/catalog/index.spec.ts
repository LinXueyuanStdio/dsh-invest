/**
 * 标的目录索引:所有 venue 的 symbol 行落一份 SQLite,供自选搜索一次查询。
 *
 * 索引是**缓存**:可丢、可重建;坏库改名后重建,绝不让一个打不开的缓存挡住搜索。
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createCatalogIndex, splitCatalogSymbol } from '../../../src/host/catalog/index.ts';
import type { VenueSymbol } from '../../../src/host/feed/index.ts';

/** 用例创建的临时目录,跑完删掉。 */
const roots: string[] = [];

/** 一个临时库路径。 */
async function tempFile(name = 'catalog.sqlite'): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-catalog-'));
  roots.push(root);
  return join(root, name);
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const BINANCE: VenueSymbol[] = [
  { ticker: 'BTCUSDT', market: 'spot', description: 'BTC / USDT', type: 'crypto' },
  { ticker: 'ETHUSDT', market: 'spot', description: 'ETH / USDT', type: 'crypto' },
  { ticker: 'linear-usdt:BTCUSDT', market: 'linear-usdt', description: 'BTC / USDT Perpetual', type: 'futures' },
];

const COINBASE: VenueSymbol[] = [
  { ticker: 'BTC/USDT', market: 'spot', description: 'BTC / USDT', type: 'crypto' },
];

describe('splitCatalogSymbol', () => {
  it('描述里有 A / B 就拆成 base/quote;没有就把 ticker 当 base', () => {
    expect(splitCatalogSymbol('BTCUSDT', 'BTC / USDT')).toMatchObject({ base: 'BTC', quote: 'USDT' });
    expect(splitCatalogSymbol('BTC/USDT', 'BTC / USDT')).toMatchObject({ base: 'BTC', quote: 'USDT' });
    expect(splitCatalogSymbol('BTCUSDT', 'BTCUSDT', 'crypto')).toMatchObject({ base: 'BTC', quote: 'USDT' });
    expect(splitCatalogSymbol('BTCUSDT', 'BTCUSDT')).toMatchObject({ base: 'BTCUSDT', quote: '' });
    expect(splitCatalogSymbol('EURUSD', 'EURUSD', 'fx')).toMatchObject({ base: 'EURUSD', quote: '' });
    expect(splitCatalogSymbol('600519', '600519', 'stock')).toMatchObject({ base: '600519', quote: '' });
    expect(splitCatalogSymbol('BTC-USDT', 'BTC-USDT', 'crypto')).toMatchObject({ base: 'BTC', quote: 'USDT' });
    expect(splitCatalogSymbol('600519', '贵州茅台')).toMatchObject({ base: '600519', quote: '', name: '贵州茅台' });
    // 永续的 description 带 Perpetual;base 仍是 BTC,quote 保留原文(与自选旧解析一致)。
    expect(splitCatalogSymbol('linear-usdt:BTCUSDT', 'BTC / USDT Perpetual'))
      .toMatchObject({ base: 'BTC', quote: 'USDT Perpetual' });
  });
});

describe('catalog index', () => {
  it('写入两个 venue 后,按 ticker 精确命中排第一;行带 base/quote', () => {
    const index = createCatalogIndex({ file: tempFileSync() });
    try {
      expect(index.replaceVenue('binance', BINANCE, 1_000)).toBe(true);
      expect(index.replaceVenue('coinbase', COINBASE, 1_000)).toBe(true);
      const result = index.search({ q: 'BTCUSDT', limit: 10 });
      expect(result.rows[0]).toMatchObject({
        venue: 'binance', ticker: 'BTCUSDT', market: 'spot', base: 'BTC', quote: 'USDT',
      });
      // 同一个 base 的其他行按 base 搜索仍能命中。
      expect(index.search({ q: 'BTC', limit: 10 }).rows.map((row) => `${row.venue}:${row.ticker}`))
        .toEqual(expect.arrayContaining(['binance:BTCUSDT', 'coinbase:BTC/USDT']));
    } finally {
      index.close();
    }
  });

  it('symbol 按 venue + ticker 精确取一行，大小写不敏感，可带 market', () => {
    const index = createCatalogIndex({ file: tempFileSync() });
    try {
      index.replaceVenue('binance', BINANCE, 1_000);
      expect(index.symbol('binance', 'btcusdt')).toMatchObject({
        venue: 'binance', ticker: 'BTCUSDT', market: 'spot', type: 'crypto',
      });
      expect(index.symbol('binance', 'linear-usdt:BTCUSDT', 'linear-usdt')).toMatchObject({
        ticker: 'linear-usdt:BTCUSDT', market: 'linear-usdt',
      });
      expect(index.symbol('binance', 'BTCUSDT', 'linear-usdt')).toBeUndefined();
      expect(index.symbol('binance', 'NOPE')).toBeUndefined();
      expect(index.symbol('nope', 'BTCUSDT')).toBeUndefined();
    } finally {
      index.close();
    }
  });

  it('空查询按 base 稳定排序,offset 翻页不重不漏', () => {
    const index = createCatalogIndex({ file: tempFileSync() });
    try {
      index.replaceVenue('binance', BINANCE, 1_000);
      index.replaceVenue('coinbase', COINBASE, 1_000);
      const all = index.search({ q: '', limit: 100 }).rows;
      // 多个源的标的都在,不会被第一个源刷满。
      expect(new Set(all.map((row) => row.venue))).toEqual(new Set(['binance', 'coinbase']));
      // 顺序按 base;同一个 base 的行相邻(自选弹窗按 base 聚合,不能被拆到两页)。
      expect(all.map((row) => row.base)).toEqual([...all.map((row) => row.base)].sort());
      // 逐页取和一次取完完全一致 —— 第二页不会把 base 更小的行插到前面。
      const paged = [0, 1, 2, 3].flatMap((offset) => index.search({ q: '', limit: 1, offset }).rows);
      expect(paged).toEqual(all);
      expect(index.search({ q: '', limit: 1, offset: 4 }).rows).toEqual([]);
    } finally {
      index.close();
    }
  });

  it('按 venue 过滤:浏览与搜索都只落在给定源里,total 同步收窄', () => {
    const index = createCatalogIndex({ file: tempFileSync() });
    try {
      index.replaceVenue('binance', BINANCE, 1_000);
      index.replaceVenue('coinbase', COINBASE, 1_000);
      const browse = index.search({ q: '', limit: 100, venues: ['coinbase'] });
      expect(browse.rows.map((row) => row.venue)).toEqual(['coinbase']);
      expect(browse.total).toBe(1);

      const search = index.search({ q: 'BTC', limit: 100, venues: ['binance'] });
      expect(search.rows.every((row) => row.venue === 'binance')).toBe(true);
      expect(search.total).toBe(search.rows.length);

      // 显式空列表 = 一个源都没有(资产类别 tab 没有对应源时直接空页)。
      expect(index.search({ q: '', limit: 100, venues: [] })).toMatchObject({ rows: [], total: 0 });
      // 不传 = 全部源。
      expect(index.search({ q: '', limit: 100 }).total).toBe(4);
    } finally {
      index.close();
    }
  });

  it('搜索也接受 offset:页与页不重叠,翻到没有就回空页', () => {
    const index = createCatalogIndex({ file: tempFileSync() });
    try {
      index.replaceVenue('binance', BINANCE, 1_000);
      index.replaceVenue('coinbase', COINBASE, 1_000);
      const first = index.search({ q: 'BTC', limit: 1, offset: 0 }).rows;
      const second = index.search({ q: 'BTC', limit: 1, offset: 1 }).rows;
      expect(first).toHaveLength(1);
      expect(second).toHaveLength(1);
      expect(second[0]).not.toEqual(first[0]);
      expect(index.search({ q: 'BTC', limit: 2, offset: 4 }).rows).toEqual([]);
    } finally {
      index.close();
    }
  });

  it('重写一个 venue 会清掉它的旧行;status 给出 venue/行数/最后写入', () => {
    const index = createCatalogIndex({ file: tempFileSync() });
    try {
      index.replaceVenue('binance', BINANCE, 1_000);
      index.replaceVenue('coinbase', COINBASE, 1_000);
      index.replaceVenue('binance', [{ ticker: 'SOLUSDT', market: 'spot', description: 'SOL / USDT' }], 2_000);
      const status = index.status();
      expect(status.available).toBe(true);
      expect(status.rows).toBe(2);
      expect(status.venues).toHaveLength(2);
      expect(index.venueFetchedAt('binance')).toBe(2_000);
      expect(index.search({ q: 'BTCUSDT', limit: 10 }).rows).toHaveLength(0);
    } finally {
      index.close();
    }
  });

  it('LIKE 的通配符按字面处理', () => {
    const index = createCatalogIndex({ file: tempFileSync() });
    try {
      index.replaceVenue('binance', BINANCE, 1_000);
      expect(index.search({ q: '%', limit: 10 }).rows).toHaveLength(0);
      expect(index.search({ q: 'BT', limit: 10 }).rows.length).toBeGreaterThan(0);
    } finally {
      index.close();
    }
  });

  it('坏库改名后重建,不会抛给搜索', async () => {
    const file = await tempFile();
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, 'not a sqlite database', 'utf8');
    const index = createCatalogIndex({ file });
    try {
      expect(index.status().available).toBe(true);
      expect(index.search({ q: 'BTC', limit: 10 }).rows).toEqual([]);
    } finally {
      index.close();
    }
  });
});

/** 同步临时文件路径(用例里只关心路径,临时目录由 OS 清)。 */
function tempFileSync(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-catalog-'));
  roots.push(root);
  return join(root, 'catalog.sqlite');
}
