/**
 * `/health.mux` 的投影：判据是数，不是形容词。
 * @module tests/host/mux/health
 */

import { describe, expect, test } from 'vitest';
import { muxHealthOf } from '../../../src/host/mux/health.ts';

const BASE = {
  mode: 'auto' as const,
  sockets: 2,
  subscriptions: 37,
  shared: 9,
  refs: 12,
  dropped: 3,
  framesOut: 1_234,
  kinds: 9,
  kindIds: [],
  datasets: 14,
  legacy: { channel: 1, stream: 0, detail: 2 },
};

describe('mux health', () => {
  test('字段名与 next.html §21.4 对齐（logical 是逻辑订阅数）', () => {
    expect(muxHealthOf(BASE)).toEqual({
      mode: 'auto',
      sockets: 2,
      logical: 37,
      shared: 9,
      refs: 12,
      dropped: 3,
      framesOut: 1_234,
      kinds: 9,
      kindIds: [],
      datasets: 14,
      legacy: { channel: 1, stream: 0, detail: 2 },
    });
  });

  test('部署闸为 off：零计数但 mode 说清楚（不是「字段缺席」）', () => {
    expect(muxHealthOf({ ...BASE, mode: 'off', sockets: 0, subscriptions: 0, shared: 0, refs: 0 }))
      .toMatchObject({ mode: 'off', sockets: 0, logical: 0, shared: 0, refs: 0 });
  });

  test('legacy 是拷贝：调用方之后改传入对象不会污染已投影的那份', () => {
    const legacy = { channel: 1, stream: 1, detail: 1 };
    const health = muxHealthOf({ ...BASE, legacy });
    legacy.channel = 99;
    expect(health.legacy.channel).toBe(1);
  });
});
