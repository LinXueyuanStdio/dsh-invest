/**
 * 分时入口的支持表：只按 host 记结论，查不到的 host fail closed。
 *
 * @module tests/client/chart/intraday-entry
 */

import { describe, expect, it, vi } from 'vitest';
import {
  hostSupportsIntraday,
  OPEN_INTRADAY_EVENT,
  requestIntraday,
  setIntradaySupport,
} from '../../../src/client/chart/intraday-entry.ts';

describe('intraday entry', () => {
  it('按 host 记支持状态，未知 host 为 false', () => {
    const host = document.createElement('div');
    const other = document.createElement('div');
    expect(hostSupportsIntraday(host)).toBe(false);
    setIntradaySupport(host, true);
    expect(hostSupportsIntraday(host)).toBe(true);
    expect(hostSupportsIntraday(other)).toBe(false);
    setIntradaySupport(host, false);
    expect(hostSupportsIntraday(host)).toBe(false);
  });

  it('undefined host 不抛；requestIntraday 派发冒泡事件', () => {
    expect(() => { setIntradaySupport(undefined, true); }).not.toThrow();
    const host = document.createElement('div');
    const listener = vi.fn();
    host.addEventListener(OPEN_INTRADAY_EVENT, listener);
    requestIntraday(host);
    expect(listener).toHaveBeenCalledTimes(1);
    expect((listener.mock.calls[0]?.[0] as Event).bubbles).toBe(true);
  });
});
