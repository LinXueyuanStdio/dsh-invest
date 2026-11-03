/**
 * 读即订阅:读过的序列进订阅文件,十分钟不读就退订。
 *
 * @module tests/host/lake/auto-subscribe
 */

import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createAutoSubscriptions } from '../../../src/host/lake/auto-subscribe.ts';
import { readScope, writeScope } from '../../../src/host/lake/scope.ts';
import type { SeriesKey } from '../../../src/host/lake/types.ts';

const BTC: SeriesKey = { venue: 'binance', marketType: 'usdm', symbol: 'BTCUSDT', kind: 'trade', tf: '5m' };
const ETH: SeriesKey = { ...BTC, symbol: 'ETHUSDT' };

async function tempRoot(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'dsh-lake-auto-'));
}

describe('auto subscriptions', () => {
  it('读一下就订阅,用户手写的条目原样保留', async () => {
    const root = await tempRoot();
    await writeScope(root, {
      version: 1,
      revision: 1,
      subscriptions: [{ venue: 'binance', marketType: 'usdm', symbols: ['ETHUSDT'], kinds: ['trade'], tf: ['1h'], since: '-30d' }],
    });
    const auto = createAutoSubscriptions({ root, now: () => 1_000 });
    await auto.touch(BTC, 90 * 86_400_000);
    const scope = await readScope(root);
    expect(scope.subscriptions).toHaveLength(2);
    expect(scope.subscriptions[0]).toMatchObject({ symbols: ['ETHUSDT'], tf: ['1h'] });
    expect(scope.subscriptions[1]).toMatchObject({ auto: true, symbols: ['BTCUSDT'], tf: ['5m'] });
    expect(scope.subscriptions[1]?.auto).toBe(true);
    expect(scope.subscriptions[1]?.since).toBe('-90d');
  });

  it('同一序列重复读只留一条;不同序列并进同一个 auto 条目', async () => {
    const root = await tempRoot();
    const auto = createAutoSubscriptions({ root, now: () => 0 });
    await auto.touch(BTC, 86_400_000);
    await auto.touch(BTC, 86_400_000);
    await auto.touch(ETH, 86_400_000);
    const scope = await readScope(root);
    expect(scope.subscriptions).toHaveLength(1);
    expect(scope.subscriptions[0]?.symbols).toEqual(['BTCUSDT', 'ETHUSDT']);
    expect(scope.subscriptions[0]?.tf).toEqual(['5m']);
  });

  it('十分钟没读就退订,且只删 auto 的', async () => {
    let now = 0;
    const root = await tempRoot();
    await writeScope(root, {
      version: 1,
      revision: 1,
      subscriptions: [{ venue: 'binance', marketType: 'usdm', symbols: ['SOLUSDT'], kinds: ['trade'], tf: ['5m'], since: '-30d' }],
    });
    const auto = createAutoSubscriptions({ root, now: () => now, idleMs: 600_000 });
    await auto.touch(BTC, 86_400_000);
    now = 599_000;
    await auto.sweep();
    expect((await readScope(root)).subscriptions).toHaveLength(2);
    now = 601_000;
    await auto.sweep();
    const scope = await readScope(root);
    expect(scope.subscriptions).toHaveLength(1);
    expect(scope.subscriptions[0]?.symbols).toEqual(['SOLUSDT']);
  });
});

describe('重启之后的残留', () => {
  it('新进程第一次 sweep 会清掉上一次会话留下的 auto 条目', async () => {
    const root = await tempRoot();
    await writeScope(root, {
      version: 1,
      revision: 5,
      subscriptions: [
        { venue: 'binance', marketType: 'usdm', symbols: ['BTCUSDT'], kinds: ['trade'], tf: ['5m'], since: '-90d', auto: true },
        { venue: 'binance', marketType: 'spot', symbols: ['ETHUSDT'], kinds: ['trade'], tf: ['1h'], since: '-30d' },
      ],
    });
    const auto = createAutoSubscriptions({ root, now: () => 0 });
    await auto.sweep();
    const scope = await readScope(root);
    expect(scope.subscriptions).toHaveLength(1);
    expect(scope.subscriptions[0]?.symbols).toEqual(['ETHUSDT']);
  });
});
