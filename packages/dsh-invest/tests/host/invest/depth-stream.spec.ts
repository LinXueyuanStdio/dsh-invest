import { describe, expect, it, vi } from 'vitest';
import { createDepthStreamFacet } from '../../../src/host/invest/depth-stream.ts';
import type { DepthSnapshot, DetailResult } from '../../../src/shared/detail.ts';
import type { StreamSpec } from '../../../src/shared/invest/stream.ts';

const snapshot = (last: number): DepthSnapshot => ({
  last,
  bids: [{ price: last - 1, volume: 2 }],
  asks: [{ price: last + 1, volume: 3 }],
});

const spec = (key = 'k1', timeframe = '1m'): StreamSpec => ({
  key,
  series: { venue: 'x', family: 'spot', symbol: 'BTCUSDT', timeframe: timeframe as StreamSpec['series']['timeframe'] },
  channel: 'orderbook',
});

function init(specs: readonly StreamSpec[]) {
  return { connKey: 'x#depth', venue: 'x', specs, port: {} as never, signal: new AbortController().signal };
}

async function nextFrame(iterator: AsyncIterator<unknown>, timeoutMs = 200): Promise<unknown> {
  const result = await Promise.race([
    iterator.next(),
    new Promise<never>((_resolve, reject) => {
      setTimeout(() => { reject(new Error('等待盘口帧超时')); }, timeoutMs);
    }),
  ]);
  return result.value;
}

describe('createDepthStreamFacet', () => {
  it('休市后的下一拍改用长间隔，不再 3 秒一次', async () => {
    const delays: number[] = [];
    const timers: Array<() => void> = [];
    const facet = createDepthStreamFacet({
      accepts: () => true,
      live: async () => undefined,
      read: async () => ({ ...snapshot(100), marketClosed: true }),
      schedule: (fn, ms) => { timers.push(fn); delays.push(ms); return () => {}; },
    });
    const driver = await facet.connect(init([spec()]));
    const iterator = driver.frames[Symbol.asyncIterator]();
    expect(await nextFrame(iterator)).toMatchObject({ kind: 'frame', payload: { marketClosed: true } });
    expect(await nextFrame(iterator)).toEqual({ kind: 'status', state: 'live' });
    expect(delays).toEqual([5 * 60_000]);
    await driver.close();
  });

  it('没有原生推送时按间隔读快照，并先发 live 状态', async () => {
    const reads: string[] = [];
    const timers: Array<() => void> = [];
    const facet = createDepthStreamFacet({
      accepts: () => true,
      live: async () => undefined,
      read: async (one) => {
        reads.push(one.key);
        return snapshot(100 + reads.length);
      },
      schedule: (fn) => { timers.push(fn); return () => {}; },
    });
    const driver = await facet.connect(init([spec()]));
    const iterator = driver.frames[Symbol.asyncIterator]();

    expect(await nextFrame(iterator)).toEqual({ kind: 'frame', key: 'k1', payload: snapshot(101) });
    expect(await nextFrame(iterator)).toEqual({ kind: 'status', state: 'live' });
    expect(reads).toEqual(['k1']);
    expect(timers).toHaveLength(1);

    // 窗口到点再读一次；状态没变就不重复发 status。
    timers.shift()!();
    expect(await nextFrame(iterator)).toEqual({ kind: 'frame', key: 'k1', payload: snapshot(102) });
    expect(reads).toEqual(['k1', 'k1']);

    await driver.close();
  });

  it('有原生推送时不再轮询，unsubscribe 会关闭推送句柄', async () => {
    let emit: ((result: DetailResult<DepthSnapshot>) => void) | undefined;
    const close = vi.fn();
    const read = vi.fn(async () => snapshot(1));
    const facet = createDepthStreamFacet({
      accepts: () => true,
      live: async (_spec, onResult) => {
        emit = onResult;
        return { close };
      },
      read,
    });
    const driver = await facet.connect(init([spec()]));
    const iterator = driver.frames[Symbol.asyncIterator]();
    // 等 live 句柄挂上。
    await vi.waitFor(() => expect(emit).toBeDefined());

    emit!({ ok: true, data: snapshot(55), asOf: 1 });
    expect(await nextFrame(iterator)).toEqual({ kind: 'frame', key: 'k1', payload: snapshot(55) });
    expect(await nextFrame(iterator)).toEqual({ kind: 'status', state: 'live' });
    expect(read).not.toHaveBeenCalled();

    driver.unsubscribe?.(spec());
    expect(close).toHaveBeenCalledTimes(1);
    await driver.close();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('没有 depth provider 的标的不建连接，直接 not-covered', async () => {
    const facet = createDepthStreamFacet({
      accepts: () => false,
      live: async () => undefined,
      read: async () => undefined,
    });
    await expect(facet.connect(init([spec()]))).rejects.toMatchObject({ code: 'not-covered' });
  });

  it('轮询失败只把状态降为 retrying，下一拍仍会重试', async () => {
    let attempt = 0;
    const timers: Array<() => void> = [];
    const facet = createDepthStreamFacet({
      accepts: () => true,
      live: async () => undefined,
      read: async () => {
        attempt += 1;
        if (attempt === 1) throw new Error('upstream 502');
        return snapshot(9);
      },
      schedule: (fn) => { timers.push(fn); return () => {}; },
      warn: () => {},
    });
    const driver = await facet.connect(init([spec()]));
    const iterator = driver.frames[Symbol.asyncIterator]();
    expect(await nextFrame(iterator)).toEqual({ kind: 'status', state: 'retrying' });
    timers.shift()!();
    expect(await nextFrame(iterator)).toEqual({ kind: 'frame', key: 'k1', payload: snapshot(9) });
    expect(await nextFrame(iterator)).toEqual({ kind: 'status', state: 'live' });
    await driver.close();
  });
});
