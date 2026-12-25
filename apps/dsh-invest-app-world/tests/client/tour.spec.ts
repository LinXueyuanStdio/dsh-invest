import { describe, expect, it } from 'vitest';
import { curatedMetricOf, WORLD_LENSES } from '../../src/shared/metrics.ts';
import { moveTour, startTour, WORLD_TOUR_SCENES } from '../../src/client/tour.ts';

describe('默认自动播放场景', () => {
  it('覆盖十个议题，场景 id 唯一', () => {
    expect(new Set(WORLD_TOUR_SCENES.map((scene) => scene.id)).size).toBe(WORLD_TOUR_SCENES.length);
    expect(new Set(WORLD_TOUR_SCENES.map((scene) => scene.lens))).toEqual(new Set(WORLD_LENSES.map((lens) => lens.id)));
  });

  it('每幕都指向策展指标，并与其议题一致', () => {
    for (const scene of WORLD_TOUR_SCENES) {
      const metric = curatedMetricOf(scene.indicator);
      expect(metric, scene.id).toBeDefined();
      expect(metric?.lens, scene.id).toBe(scene.lens);
      if (scene.country !== null) expect(scene.country, scene.id).toMatch(/^[A-Z]{3}$/);
    }
  });

  it('每轮随机无重复，持续播放只保留最近 50 条历史与确定的下一幕', () => {
    const first = startTour(() => 0);
    expect(first.upcoming[0]).not.toBe(startTour(() => .9).upcoming[0]);
    let queue = first;
    for (let round = 0; round < 60; round++) {
      const ids = new Set<string>();
      for (let i = 0; i < WORLD_TOUR_SCENES.length; i++) {
        ids.add(queue.current.id);
        const next = queue.upcoming[0]!;
        expect(next.id).not.toBe(queue.current.id);
        queue = moveTour(queue, 1, []);
        expect(queue.current).toBe(next);
      }
      expect(ids.size).toBe(WORLD_TOUR_SCENES.length);
    }
    expect(queue.history.length).toBe(50);
    expect(queue.upcoming.length).toBe(1);
  });

  it('预定的行情失效时跳过，不影响下一轮的宏观场景', () => {
    const market = { market: 'fx', id: 'fx-USD', quote: 'USD', country: 'USA' } as const;
    let queue = startTour(() => 0);
    for (let i = 0; i < 2; i++) queue = moveTour(queue, 1, [market], () => 0);
    expect(queue.upcoming[0]).toBe(market);
    queue = moveTour(queue, 1, [], () => 0);
    expect(queue.current).toBe(WORLD_TOUR_SCENES[3]);
    expect(queue.upcoming[0]).toBe(WORLD_TOUR_SCENES[4]);
  });

  it('有足够行情时交替穿插指数和汇率，避免连续抽到同一报价', () => {
    const markets = [
      { market: 'fx', id: 'fx-USD', quote: 'USD', country: 'USA' },
      { market: 'fx', id: 'fx-AUD', quote: 'AUD', country: 'AUS' },
      { market: 'indices', id: 'indices-hsi', quote: 'hsi', country: 'HKG' },
      { market: 'indices', id: 'indices-ftse', quote: 'ftse', country: 'GBR' },
    ] as const;
    let queue = startTour(() => 0);
    const shown: string[] = [];
    for (let step = 0; step < 12; step++) {
      queue = moveTour(queue, 1, markets, () => 0);
      if ('market' in queue.current) shown.push(queue.current.quote);
    }
    expect(shown).toEqual(['USD', 'hsi', 'AUD', 'ftse']);
  });

  it('有可用行情时穿插市场，支持沿原路径后退再前进', () => {
    const market = { market: 'fx', id: 'fx-USD', quote: 'USD', country: 'USA' } as const;
    let queue = startTour(() => 0);
    for (let i = 0; i < 3; i++) queue = moveTour(queue, 1, [market], () => 0);
    expect(queue.current).toBe(market);
    const past = moveTour(queue, -1, []);
    expect(moveTour(past, 1, []).current).toBe(market);
  });
});
