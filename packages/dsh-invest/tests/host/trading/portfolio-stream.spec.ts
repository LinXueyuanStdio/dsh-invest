/**
 * 组合订阅：首帧立即、按周期重读、手动刷新绕过节流。
 * @module tests/host/trading/portfolio-stream
 */

import { describe, expect, test } from 'vitest';
import { createPortfolioSubscription } from '../../../src/host/trading/portfolio-stream.ts';
import type { PortfolioView } from '../../../src/shared/trading/portfolio.ts';

const SNAPSHOT = { portfolios: [] as readonly PortfolioView[], failures: [] as readonly { id: string; message: string }[] };

interface Harness {
  readonly emit: Array<{ asOf: number }>;
  readonly errors: string[];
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
  let reads = 0;
  const subscription = createPortfolioSubscription({
    read: () => { reads += 1; return read(); },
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

describe('首帧与周期', () => {
  test('订阅即读一次并立刻发帧', async () => {
    const h = harness();
    await flush();
    expect(h.reads).toBe(1);
    expect(h.emit).toHaveLength(1);
  });

  test('没有变更也按周期重读,数字跟着行情走', async () => {
    const h = harness();
    await flush();
    await h.advance(4_999);
    expect(h.reads).toBe(1);
    await h.advance(1);
    expect(h.reads).toBe(2);
    expect(h.emit).toHaveLength(2);
    await h.advance(5_000);
    expect(h.reads).toBe(3);
    expect(h.emit).toHaveLength(3);
  });

  test('手动刷新绕过节流,并重置下一拍', async () => {
    const h = harness();
    await flush();
    h.refresh();
    await flush();
    expect(h.reads).toBe(2);
    await h.advance(4_999);
    expect(h.reads).toBe(2);
    await h.advance(1);
    expect(h.reads).toBe(3);
  });
});

describe('失败与停止', () => {
  test('读失败只报一次可重试错误；下一拍成功恢复', async () => {
    let fail = true;
    const h = harness(async () => {
      if (fail) throw new Error('upstream down');
      return SNAPSHOT;
    });
    await flush();
    expect(h.errors).toEqual(['upstream-error']);
    expect(h.emit).toHaveLength(0);
    await h.advance(5_000);
    expect(h.reads).toBe(2);
    expect(h.errors).toEqual(['upstream-error']);
    fail = false;
    await h.advance(5_000);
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

  test('stop 之后刷新与下一拍都不再读', async () => {
    const h = harness();
    await flush();
    h.stop();
    h.refresh();
    await h.advance(5_000);
    expect(h.reads).toBe(1);
  });
});
