/**
 * 标的目录的落盘副本:重启之后不必再把几 MB 的 exchangeInfo 重下一遍。
 *
 * @module tests/host/feed/symbols-cache
 */

import { mkdtemp, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSymbolsDiskCache } from '../../../src/host/feed/symbols-cache.ts';
import type { VenueSymbol } from '../../../src/host/feed/index.ts';

const SYMBOLS: VenueSymbol[] = [
  { ticker: 'BTCUSDT', description: 'BTC / USDT', mintick: 0.1 },
  { ticker: 'ETHUSDT', description: 'ETH / USDT' },
];

/** 一个临时根目录。 */
async function tempRoot(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'dsh-symbols-'));
}

describe('symbols disk cache', () => {
  it('写进去、换一个实例还能读回来(模拟重启)', async () => {
    const root = await tempRoot();
    await createSymbolsDiskCache({ root }).write('binancefutures', SYMBOLS, 1_700_000_000_000);
    const hit = await createSymbolsDiskCache({ root }).read('binancefutures');
    expect(hit?.fetchedAt).toBe(1_700_000_000_000);
    expect(hit?.symbols.map((one) => one.ticker)).toEqual(['BTCUSDT', 'ETHUSDT']);
    expect(hit?.symbols[0]?.mintick).toBe(0.1);
  });

  it('没有文件时返回 undefined,坏文件也不抛', async () => {
    const root = await tempRoot();
    const cache = createSymbolsDiskCache({ root });
    expect(await cache.read('binance')).toBeUndefined();

    const dir = join(root, '.dsh-invest', 'cache', 'symbols');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'binance.json'), '{ not json', 'utf8');
    expect(await cache.read('binance')).toBeUndefined();
  });

  it('venue id 里的斜杠与冒号不会变成目录分隔符', async () => {
    const root = await tempRoot();
    const cache = createSymbolsDiskCache({ root });
    await cache.write('ccxt:binance/perpetual', SYMBOLS, 1);
    const hit = await cache.read('ccxt:binance/perpetual');
    expect(hit?.symbols).toHaveLength(2);
  });
});
