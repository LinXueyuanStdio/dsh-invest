import { describe, expect, it } from 'vitest';
import { createBroadcastPool } from '../../../../src/host/invest/hub/topics.ts';

const latest = (key: string) => ({ key, delivery: 'latest' as const });

describe('latest topics', () => {
  it('一个 sink 收到后续帧；stop 之后不再收', () => {
    const pool = createBroadcastPool();
    const got: unknown[] = [];
    const sub = pool.subscribe(latest('t1'), { push: (frame) => got.push(frame) });
    pool.publish('t1', { n: 1 });
    pool.publish('t1', { n: 2 });
    sub.stop();
    pool.publish('t1', { n: 3 });
    expect(got).toEqual([{ n: 1 }, { n: 2 }]);
  });

  it('peek 给迟到者最后一帧；没有帧时 undefined', () => {
    const pool = createBroadcastPool();
    expect(pool.peek(latest('t1'))).toBeUndefined();
    pool.publish('t1', { n: 1 });
    expect(pool.peek(latest('t1'))).toEqual({ n: 1 });
    pool.publish('t1', { n: 2 });
    expect(pool.peek(latest('t1'))).toEqual({ n: 2 });
  });

  it('一个 sink 抛错不影响其它 sink，并计入 dropped', () => {
    const pool = createBroadcastPool();
    const got: unknown[] = [];
    pool.subscribe(latest('t1'), { push: () => { throw new Error('boom'); } });
    pool.subscribe(latest('t1'), { push: (frame) => got.push(frame) });
    pool.publish('t1', { n: 1 });
    expect(got).toEqual([{ n: 1 }]);
    expect(pool.stats().find((one) => one.key === 't1')?.dropped).toBe(1);
  });

  it('stop 幂等；没有订阅者的 topic 不出现在 stats', () => {
    const pool = createBroadcastPool();
    const sub = pool.subscribe(latest('t1'), { push: () => {} });
    expect(pool.stats().map((one) => one.key)).toEqual(['t1']);
    sub.stop();
    sub.stop();
    expect(pool.stats()).toEqual([]);
  });

  it('同一 key 的多种 delivery 不能混用', () => {
    const pool = createBroadcastPool();
    pool.subscribe(latest('t1'), { push: () => {} });
    expect(() => pool.subscribe({ key: 't1', delivery: 'journal' }, { push: () => {} }))
      .toThrow(/delivery/);
  });
});

describe('journal topics', () => {
  const journal = (key: string, overflow?: 'reset' | 'disconnect') => ({ key, delivery: 'journal' as const, maxQueue: 2, ...(overflow === undefined ? {} : { overflow }) });

  it('顺序投递所有帧', () => {
    const pool = createBroadcastPool();
    const got: unknown[] = [];
    pool.subscribe(journal('j1'), { push: (frame) => got.push(frame) });
    pool.publish('j1', 1);
    pool.publish('j1', 2);
    expect(got).toEqual([1, 2]);
  });

  it('overflow:reset 丢掉最旧的并调用 reset(last)', () => {
    const pool = createBroadcastPool();
    const pushed: unknown[] = [];
    const reset: unknown[] = [];
    pool.subscribe(journal('j1', 'reset'), { push: (f) => pushed.push(f), reset: (f) => reset.push(f) });
    for (const n of [1, 2, 3, 4]) pool.publish('j1', n);
    expect(pushed).toEqual([1, 2]);
    expect(reset).toEqual([3, 4]);
  });

  it('overflow:disconnect 调 status(down) 并停止投递', () => {
    const pool = createBroadcastPool();
    const states: string[] = [];
    const pushed: unknown[] = [];
    pool.subscribe(journal('j1', 'disconnect'), { push: (f) => pushed.push(f), status: (s) => states.push(s) });
    for (const n of [1, 2, 3]) pool.publish('j1', n);
    expect(pushed).toEqual([1, 2]);
    expect(states).toEqual(['down']);
  });
});
