import { describe, expect, it } from 'vitest';
import { curatedMetricOf, WORLD_LENSES } from '../../src/shared/metrics.ts';
import { WORLD_TOUR_SCENES } from '../../src/client/tour.ts';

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
});
