/**
 * 图表实时订阅的可见性闸门。
 *
 * 判据是行为:不可见立刻退订、回到可见重新订阅、隐藏时挂载不订阅。
 * @module tests/client/chart/live-gate
 */

import { describe, expect, it } from 'vitest';
import type { DataProvider } from '@luxalgo/vela';
import { bindVisibilitySuspend, createLiveGate, gateProvider } from '../../../src/client/chart/live-gate.ts';
import type { PanelVisibility } from '../../../src/client/panel-visibility.ts';

/** 可手动置位的可见性面。 */
function fakeVisibility(initial: boolean): PanelVisibility & { set(visible: boolean): void } {
  let visible = initial;
  const listeners = new Set<(visible: boolean) => void>();
  return {
    isVisible: () => visible,
    subscribe(listener) {
      listeners.add(listener);
      listener(visible);
      return () => { listeners.delete(listener); };
    },
    dispose() { listeners.clear(); },
    set(next) {
      visible = next;
      for (const listener of [...listeners]) listener(next);
    },
  };
}

/** 记录订阅次数的 provider。 */
function recordingProvider(): {
  provider: DataProvider;
  opened(): number;
  closed(): number;
  emit(bar: unknown): void;
} {
  let opens = 0;
  let closes = 0;
  let push: ((bar: never) => void) | undefined;
  const provider = {
    subscribe(_ticker: string, _timeframe: string, onBar: (bar: never) => void) {
      opens += 1;
      push = onBar;
      return () => { closes += 1; };
    },
  } as unknown as DataProvider;
  return {
    provider,
    opened: () => opens,
    closed: () => closes,
    emit: (bar) => { push?.(bar as never); },
  };
}

describe('图表实时订阅的可见性闸门', () => {
  it('不可见立刻退订,回到可见重新订阅', () => {
    const visibility = fakeVisibility(true);
    const gate = createLiveGate(visibility);
    const rec = recordingProvider();
    const gated = gateProvider(rec.provider, gate);
    const got: unknown[] = [];
    const stop = gated.subscribe!('600519', '1m', (bar) => got.push(bar));

    expect(rec.opened()).toBe(1);
    visibility.set(false);
    expect(rec.closed()).toBe(1);
    expect(gate.isVisible()).toBe(false);

    visibility.set(true);
    expect(rec.opened()).toBe(2);
    rec.emit({ time: 1, open: 1, high: 1, low: 1, close: 1, volume: 0 });
    expect(got).toHaveLength(1);

    stop();
    expect(rec.closed()).toBe(2);
    visibility.set(true);
    expect(rec.opened()).toBe(2);
    gate.dispose();
  });

  it('隐藏时订阅不打开,可见后才打开', () => {
    const visibility = fakeVisibility(false);
    const gate = createLiveGate(visibility);
    const rec = recordingProvider();
    const gated = gateProvider(rec.provider, gate);
    const stop = gated.subscribe!('600519', '1m', () => {});
    expect(rec.opened()).toBe(0);

    visibility.set(true);
    expect(rec.opened()).toBe(1);
    stop();
    gate.dispose();
  });
});

describe('Vela 挂起跟随可见性', () => {
  it('隐藏时挂起一次,可见时恢复一次,重复通知不重复调用', () => {
    const visibility = fakeVisibility(true);
    const gate = createLiveGate(visibility);
    let suspends = 0;
    let resumes = 0;
    const target = {
      suspend() { suspends += 1; },
      resume() { resumes += 1; },
    };

    const off = bindVisibilitySuspend(target, gate);
    expect([suspends, resumes]).toEqual([0, 0]);

    visibility.set(false);
    expect([suspends, resumes]).toEqual([1, 0]);
    visibility.set(false);
    expect([suspends, resumes]).toEqual([1, 0]);

    visibility.set(true);
    expect([suspends, resumes]).toEqual([1, 1]);
    visibility.set(true);
    expect([suspends, resumes]).toEqual([1, 1]);

    off();
    visibility.set(false);
    expect([suspends, resumes]).toEqual([1, 1]);
    gate.dispose();
  });

  it('一开始就不可见时立即挂起', () => {
    const visibility = fakeVisibility(false);
    const gate = createLiveGate(visibility);
    const calls: string[] = [];
    const target = {
      suspend() { calls.push('suspend'); },
      resume() { calls.push('resume'); },
    };

    const off = bindVisibilitySuspend(target, gate);
    expect(calls).toEqual(['suspend']);

    visibility.set(true);
    expect(calls).toEqual(['suspend', 'resume']);
    off();
    gate.dispose();
  });
});
