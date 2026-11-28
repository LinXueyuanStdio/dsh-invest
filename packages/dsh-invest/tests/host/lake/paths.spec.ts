import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  instrumentKeyOf, isPortableSegment, lakeRoot, listParts, parsePartName, parseSeriesId, partName, seriesDir, seriesIdOf, seriesKeyOf, tailPath,
} from '../../../src/host/lake/paths.ts';
import type { SeriesKey } from '../../../src/host/lake/types.ts';

const key: SeriesKey = { venue: 'binance', marketType: 'usdm', symbol: 'BTCUSDT', kind: 'trade', tf: '5m' };

let root = '';
afterEach(async () => {
  if (root !== '') await rm(root, { recursive: true, force: true });
  root = '';
});

describe('lake paths', () => {
  it('拒绝会逃出湖根的路径段', () => {
    for (const bad of ['..', '.', '', 'a/b', 'a\\b', 'a:b', 'a\u0000b']) {
      expect(() => seriesDir('/lake', { ...key, symbol: bad })).toThrow(/非法路径段/);
    }
  });

  it('Windows 保留名与尾随空格不可移植', () => {
    expect(isPortableSegment('CON', 'win32')).toBe(false);
    expect(isPortableSegment('nul.txt', 'win32')).toBe(false);
    expect(isPortableSegment('abc ', 'win32')).toBe(false);
    expect(isPortableSegment('CON', 'darwin')).toBe(true);
    expect(isPortableSegment('BTCUSDT', 'win32')).toBe(true);
  });

  it('接受中文 venue', () => {
    expect(seriesDir('/lake', { ...key, venue: '上交所', marketType: '股票', symbol: '600519' }))
      .toBe(['', 'lake', '上交所', '股票', '600519', 'trade', '5m'].join('/'));
  });

  it('seriesId 恒 5 段且可往返', () => {
    const id = seriesIdOf(key);
    expect(id.split(':')).toHaveLength(5);
    expect(parseSeriesId(id)).toEqual(key);
    expect(() => parseSeriesId('binance:usdm:BTCUSDT:5m')).toThrow();
    expect(() => parseSeriesId('binance:usdm:BTCUSDT:foo:5m')).toThrow();
  });

  it('instrumentKey 不解析 id', () => {
    expect(instrumentKeyOf(key)).toBe('binance:usdm:BTCUSDT');
  });

  it('part 名可往返', () => {
    const name = partName(1_577_836_800_000, 1_609_458_900_000);
    expect(name).toBe('part-20200101T000000000_20201231T235500000.parquet');
    expect(parsePartName(name)).toEqual({ firstTs: 1_577_836_800_000, lastTs: 1_609_458_900_000 });
    expect(parsePartName('part-2020-x.parquet')).toBeUndefined();
    expect(parsePartName('part-20201231T2355_20200101T0000-a1b2c3d4.parquet')).toBeUndefined();
  });

  it('listParts 排序并跳过坏名', async () => {
    root = await mkdtemp(join(tmpdir(), 'lake-paths-'));
    const dir = join(root, 'series');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, partName(1_609_459_200_000, 1_614_556_800_000)), '');
    await writeFile(join(dir, partName(1_577_836_800_000, 1_583_020_800_000)), '');
    await writeFile(join(dir, 'not-a-part.parquet'), '');
    const parts = await listParts(dir);
    expect(parts.map((p) => p.firstTs)).toEqual([1_577_836_800_000, 1_609_459_200_000]);
    expect(parts[0]?.path.endsWith('.parquet')).toBe(true);
  });

  it('工作区里有 .dsh/invest/lake 时优先', async () => {
    root = await mkdtemp(join(tmpdir(), 'lake-ws-'));
    const local = join(root, '.dsh', 'invest', 'lake');
    await mkdir(local, { recursive: true });
    expect(lakeRoot(root)).toBe(local);
    await rm(local, { recursive: true, force: true });
    const saved = process.env.DSH_HOME;
    process.env.DSH_HOME = '/tmp/dsh-home';
    try {
      expect(lakeRoot(root)).toBe('/tmp/dsh-home/invest/lake');
    } finally {
      if (saved === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = saved;
    }
  });

  it('lakeRoot 跟随 DSH_HOME', () => {
    const saved = process.env.DSH_HOME;
    process.env.DSH_HOME = '/tmp/dsh-home';
    try {
      expect(lakeRoot()).toBe('/tmp/dsh-home/invest/lake');
      expect(tailPath('/lake', key)).toBe('/lake/binance/usdm/BTCUSDT/trade/5m/tail.jsonl');
    } finally {
      if (saved === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = saved;
    }
  });
});


it('身份列与 seriesId 冲突时回退到解析 id', () => {
  const row = {
    seriesId: seriesIdOf({ venue: 'binance', marketType: 'spot', symbol: 'BTCUSDT', kind: 'trade', tf: '1m' }),
    venue: 'okx', marketType: 'spot', symbol: 'ETHUSDT', kind: 'trade', tf: '5m',
  };
  expect(seriesKeyOf(row)).toEqual({ venue: 'binance', marketType: 'spot', symbol: 'BTCUSDT', kind: 'trade', tf: '1m' });
});
