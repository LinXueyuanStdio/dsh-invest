/**
 * 分时前端缓存：命中/未命中、坏数据、localStorage 不可用。
 *
 * @module tests/client/chart/intraday-cache
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { readIntradayCache, writeIntradayCache } from '../../../src/client/chart/intraday-cache.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('intraday cache', () => {
  it('写入后可读回', () => {
    writeIntradayCache('dsh-invest:intraday:v1:v:t:2026-11-05', {
      date: '2026-11-05',
      previousClose: 100,
      points: [{ time: 1, price: 101, average: 100.5, volume: 10, amount: 1010 }],
      savedAt: 5,
    });
    expect(readIntradayCache('dsh-invest:intraday:v1:v:t:2026-11-05')).toMatchObject({
      date: '2026-11-05',
      previousClose: 100,
      savedAt: 5,
    });
  });

  it('坏数据丢弃', () => {
    localStorage.setItem('k', '{bad');
    expect(readIntradayCache('k')).toBeUndefined();
    localStorage.setItem('k', JSON.stringify({ date: 'x', savedAt: 1, points: [{ time: 1 }] }));
    expect(readIntradayCache('k')).toBeUndefined();
  });

  it('超过 20 条时丢最旧的一条', () => {
    for (let index = 0; index < 21; index += 1) {
      writeIntradayCache(`dsh-invest:intraday:v1:v:t:${index}`, {
        date: String(index),
        points: [],
        savedAt: index,
      });
    }
    expect(readIntradayCache('dsh-invest:intraday:v1:v:t:0')).toBeUndefined();
    expect(readIntradayCache('dsh-invest:intraday:v1:v:t:20')).toBeDefined();
  });

  it('localStorage 不可用时不抛', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(readIntradayCache('k')).toBeUndefined();
    expect(() => writeIntradayCache('k', { date: 'x', points: [], savedAt: 1 })).not.toThrow();
  });
});
