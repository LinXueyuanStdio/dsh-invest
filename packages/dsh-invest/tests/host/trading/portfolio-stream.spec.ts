/**
 * 组合订阅：首帧立即、变更按节流下限合并、手动刷新绕过节流。
 * @module tests/host/trading/portfolio-stream
 */

import { describe, expect, test } from 'vitest';
import { changesPortfolios, createPortfolioSubscription } from '../../../src/host/trading/portfolio-stream.ts';
import type { PortfolioView } from '../../../src/shared/trading/portfolio.ts';

const SNAPSHOT = { portfolios: [] as readonly PortfolioView[], failures: [] as readonly { id: string; message: string }[] };

interface Harness {
  readonly emit: Array<{ asOf: number }>;
  readonly errors: string[];
  changed(): void;
  readonly reads: number;
  advance(ms: number): Promise<void>;
  refresh(): void;
  stop(): void;
}

function harness(read: () => Promise<typeof SNAPSHOT> = async () => SNAPSHOT): Harness {
  let now = 1_000;
  const timers: Array<{ at: number; fn: () => void; cancelled: boolean }> = [];
  const emitted: Array<{ asOf: number }> = [];
  const errors: string[] = [];
  let changed: () => void = () => {};
  let reads = 0;
  const subscription = createPortfolioSubscription({
    read: () => { reads += 1; return read(); },
    watchChanges: (listener) => { changed = listener; return () => { changed = () => {}; }; },
    refreshSec: 5,
    emit: (_frame, meta) => { emitted.push(meta); },
    error: (code) => { errors.push(code); },
    schedule: (fn, ms) => {
      const timer = { at: now + ms, fn, cancelled: false };
      timers.push(timer);
      return () => { timer.cancelled = true; };
    },
    now: () => now,
  });
  return {
    emit: emitted,
    errors,
    changed: () => { changed(); },
    get reads() { return reads; },
    async advance(ms) {
      now += ms;
      for (const timer of timers) {
        if (timer.cancelled || timer.at > now) continue;
        timer.cancelled = true;
        timer.fn();
      }
      await flush();
    },
    refresh: () => { subscription.refresh(); },
    stop: () => { subscription.stop(); },
  };
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('首帧与节流', () => {
  test('订阅即读一次并立刻发帧', async () => {
    const h = harness();
    await flush();
    expect(h.reads).toBe(1);
    expect(h.emit).toHaveLength(1);
  });

  test('节流期内的多次变更合并成一次尾随重算', async () => {
    const h = harness();
    await flush();
    h.changed();
    h.changed();
    h.changed();
    expect(h.reads).toBe(1);
    await h.advance(4_999);
    expect(h.reads).toBe(1);
    await h.advance(1);
    expect(h.reads).toBe(2);
    expect(h.emit).toHaveLength(2);
  });

  test('距离上次落定已超过下限时立即重算', async () => {
    const h = harness();
    await flush();
    await h.advance(5_000);
    h.changed();
    await flush();
    expect(h.reads).toBe(2);
  });

  test('手动刷新绕过节流', async () => {
    const h = harness();
    await flush();
    h.changed();
    h.refresh();
    await flush();
    expect(h.reads).toBe(2);
    // 尾随那一次已被取消：不再补一发。
    await h.advance(5_000);
    expect(h.reads).toBe(2);
  });
});

describe('失败与停止', () => {
  test('读失败只报一次可重试错误；下一次成功恢复', async () => {
    let fail = true;
    const h = harness(async () => {
      if (fail) throw new Error('upstream down');
      return SNAPSHOT;
    });
    await flush();
    expect(h.errors).toEqual(['upstream-error']);
    expect(h.emit).toHaveLength(0);
    await h.advance(5_000);
    h.changed();
    await flush();
    expect(h.errors).toEqual(['upstream-error']);
    fail = false;
    h.refresh();
    await flush();
    expect(h.emit).toHaveLength(1);
  });

  test('读的过程中手动刷新，落定后立刻再读一次', async () => {
    let release: (() => void) | undefined;
    let gate = true;
    const h = harness(async () => {
      if (gate) {
        gate = false;
        await new Promise<void>((resolve) => { release = resolve; });
      }
      return SNAPSHOT;
    });
    await flush();
    expect(h.reads).toBe(1);
    h.refresh();
    release?.();
    await flush();
    expect(h.reads).toBe(2);
    expect(h.emit).toHaveLength(2);
  });

  test('stop 之后变更与刷新都不再读', async () => {
    const h = harness();
    await flush();
    h.stop();
    h.changed();
    h.refresh();
    await h.advance(5_000);
    expect(h.reads).toBe(1);
  });
});

describe('变更判定', () => {
  test('只有成交会改变组合视图', () => {
    expect(changesPortfolios('fill/fill')).toBe(true);
    expect(changesPortfolios('order/filled')).toBe(false);
    expect(changesPortfolios('checkpoint/created')).toBe(false);
  });
});
