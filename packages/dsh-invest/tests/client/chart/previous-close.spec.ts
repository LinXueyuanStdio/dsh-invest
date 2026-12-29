/**
 * 分时昨收：只取「当地日期早于当前场」的最后一根日线。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readPreviousCloseOf } from '../../../src/client/chart/previous-close.ts';

const A_SHARE = {
  timezone: 'Asia/Shanghai',
  sessions: [
    { open: '09:30', close: '11:30' },
    { open: '13:00', close: '15:00' },
  ],
} as const;

afterEach(() => { vi.unstubAllGlobals(); });

describe('readPreviousCloseOf', () => {
  it('跳过当天日线，取上一交易日收盘', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        data: {
          bars: [
            { time: Date.UTC(2026, 11, 2, 0, 0), close: 90 },
            { time: Date.UTC(2026, 11, 3, 0, 0), close: 100 },
            { time: Date.UTC(2026, 11, 4, 0, 0), close: 110 },
          ],
        },
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    const value = await readPreviousCloseOf('sina.cn', 'sh600519', A_SHARE, {
      market: 'stock',
      now: Date.UTC(2026, 11, 4, 2, 0),
    });
    expect(value).toBe(100);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/router/history?venue=sina.cn&ticker=sh600519&timeframe=1d'),
      expect.anything(),
    );
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toContain('market=stock');
  });

  it('美股按交易日标签排除当天，休市和周末跳过，缓存按市场隔离', async () => {
    const clock = { timezone: 'America/New_York', sessions: [{ open: '09:30', close: '16:00' }], holidays: ['2026-12-07'] };
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      json: async () => ({ ok: true, data: { bars: [
        { time: Date.UTC(2026, 11, 3), close: 90 },
        { time: Date.UTC(2026, 11, 4), close: url.includes('market=stock') ? 100 : 50 },
        { time: Date.UTC(2026, 11, 8), close: 110 },
      ] } }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    const read = (market: string, day: number) => readPreviousCloseOf('ny', 'TEST', clock, {
      market, now: Date.UTC(2026, 11, day, 16),
    });
    // 周一休市，图表展示周五，昨收为周四。
    expect(await read('stock', 7)).toBe(90);
    expect(await read('stock', 8)).toBe(100);
    expect(await read('stock', 8)).toBe(100);
    expect(await read('fund', 8)).toBe(50);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('缺上一场时不返回更早的日线或未收盘价格', async () => {
    vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => ({ ok: true, data: { bars: [
      { time: Date.UTC(2026, 11, 2), close: 80 }, { time: Date.UTC(2026, 11, 3), close: NaN },
      { time: Date.UTC(2026, 11, 4), close: 99 },
    ] } }) }));
    expect(await readPreviousCloseOf('cn', 'MISS', A_SHARE, { now: Date.UTC(2026, 11, 4, 2) })).toBeUndefined();
  });

  it('日线网络错误不让已到达的分钟线一起失败', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await expect(readPreviousCloseOf('sina.cn', 'sh600000', A_SHARE, {
      now: Date.UTC(2026, 11, 4, 2, 0),
    })).resolves.toBeUndefined();
  });

  it('没有时钟不请求', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(readPreviousCloseOf('sina.cn', 'sh600519', undefined)).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
