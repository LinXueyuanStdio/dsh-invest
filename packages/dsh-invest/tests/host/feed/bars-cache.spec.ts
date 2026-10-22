/**
 * 行情落盘缓存:`cache/<source>/<SYMBOL>/<SYMBOL>_<tf>.parquet` + `_info.json`。
 *
 * 这一层只钉三件事:布局(路径与文件名是用户要求的形状)、上限(超限裁最旧的)、
 * 以及**失败不抛出**(缓存坏掉只该少一段历史,不该让行情链路失败)。
 * @module tests/host/feed/bars-cache
 */

import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createBarsDiskCache, timeframeLabel } from '../../../src/host/feed/bars-cache.ts';
import type { FeedBar } from '../../../src/host/feed/index.ts';

let root = '';

afterEach(async () => {
  if (root !== '') await rm(root, { recursive: true, force: true });
  root = '';
});

async function makeCache(options: { readonly maxBars?: number } = {}) {
  const warned: string[] = [];
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-bars-cache-'));
  const cache = createBarsDiskCache({
    root,
    warn: (message) => warned.push(message),
    ...(options.maxBars === undefined ? {} : { maxBars: options.maxBars }),
  });
  return { cache, warned };
}

function bar(time: number, close: number): FeedBar {
  return { time, open: close - 1, high: close + 1, low: close - 2, close, volume: 10 };
}

const key = { source: 'binance', symbol: 'BTCUSDT', timeframe: '60' } as const;

describe('bars disk cache', () => {
  it('writes the requested layout: <source>/<SYMBOL>/<SYMBOL>_1h.parquet + _info.json', async () => {
    const { cache } = await makeCache();
    await cache.write(key, [bar(3_600_000, 100)], 5_000);

    const dir = join(root, 'binance', 'BTCUSDT');
    expect((await readdir(dir)).sort()).toEqual(['BTCUSDT_1h.parquet', 'BTCUSDT_info.json']);

    const info = await cache.info('binance', 'BTCUSDT');
    expect(info).toMatchObject({
      schemaVersion: 1,
      source: 'binance',
      symbol: 'BTCUSDT',
      updatedAt: 5_000,
      timeframes: { '1h': { bars: 1, from: 3_600_000, to: 3_600_000, updatedAt: 5_000 } },
    });
    expect(JSON.parse(await readFile(join(dir, 'BTCUSDT_info.json'), 'utf8'))).toMatchObject({ schemaVersion: 1 });
  });

  it('reads back the same bars and normalises the symbol to one path segment', async () => {
    const { cache } = await makeCache();
    const bars = [bar(3_600_000, 100), bar(7_200_000, 101)];
    // 上游写法的两种形态(BTC/USDT 与 btcusdt)必须落到同一个目录。
    await cache.write({ ...key, symbol: 'BTC/USDT' }, bars);
    const entry = await cache.read({ ...key, symbol: 'btcusdt' });
    expect(entry?.bars.map((one) => one.close)).toEqual([100, 101]);
    expect(await cache.read(key)).toBeDefined();
  });

  it('merges by time, lets the newer value win, and keeps only the newest maxBars', async () => {
    const { cache } = await makeCache({ maxBars: 3 });
    await cache.write(key, [bar(1, 10), bar(2, 11), bar(3, 12)], 1_000);
    // 2 号桶被修正,并追加 4 号:合并后只留最近 3 根(2/3/4)。
    await cache.write(key, [bar(2, 99), bar(4, 13)], 2_000);
    const entry = await cache.read(key);
    expect(entry?.bars.map((one) => [one.time, one.close])).toEqual([[2, 99], [3, 12], [4, 13]]);
    // 上限在 info.json 里如实披露,不是静默截断。
    expect((await cache.info('binance', 'BTCUSDT'))?.timeframes['1h']?.bars).toBe(3);
  });

  it('derives marks from bar closes at the bar close time, across sources', async () => {
    const { cache } = await makeCache();
    await cache.write(key, [bar(3_600_000, 100)], 1);
    await cache.write({ source: 'coinbase', symbol: 'BTCUSDT', timeframe: '1' }, [bar(3_600_000, 100.5)], 1);
    const marks = await cache.marks('BTC/USDT');
    // 1h 的收盘落在 3_600_000 + 1h;1m 的收盘落在 3_600_000 + 1m —— 各按自己的周期。
    expect(marks.map((one) => [one.at, one.price])).toEqual([
      [3_660_000, 100.5],
      [7_200_000, 100],
    ]);
  });

  it('answers a cache miss with undefined and never throws on a corrupt file', async () => {
    const { cache, warned } = await makeCache();
    expect(await cache.read(key)).toBeUndefined();
    expect(await cache.marks('BTCUSDT')).toEqual([]);

    await mkdir(join(root, 'binance', 'BTCUSDT'), { recursive: true });
    await writeFile(join(root, 'binance', 'BTCUSDT', 'BTCUSDT_1h.parquet'), 'not parquet', 'utf8');
    expect(await cache.read(key)).toBeUndefined();
    expect(warned.join('\n')).toContain('读行情缓存失败');
    // 坏文件不该阻止后续写入:它是缓存,不是权威。
    await cache.write(key, [bar(3_600_000, 100)], 1);
    expect((await cache.read(key))?.bars.length).toBe(1);
  });

  it('maps Vela timeframes to file labels, including unknown minute counts', () => {
    expect(timeframeLabel('1')).toBe('1m');
    expect(timeframeLabel('60')).toBe('1h');
    expect(timeframeLabel('240')).toBe('4h');
    expect(timeframeLabel('D')).toBe('1d');
    expect(timeframeLabel('W')).toBe('1w');
    // 未知周期按分钟数兜底,而不是全部挤进同一个 custom 文件互相覆盖。
    expect(timeframeLabel('7')).toBe('7m');
  });
});
