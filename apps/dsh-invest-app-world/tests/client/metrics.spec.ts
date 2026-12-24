import { describe, expect, it } from 'vitest';
import {
  COMPARE_METRIC_IDS,
  CURATED_METRICS,
  DEFAULT_METRIC_ID,
  PROFILE_GROUPS,
  PROFILE_METRIC_IDS,
  WORLD_LENSES,
  WORLD_PULSE_IDS,
  curatedMetricOf,
} from '../../src/shared/metrics.ts';

describe('策展指标表', () => {
  it('十个议题、七十个指标、代码不重复', () => {
    expect(WORLD_LENSES).toHaveLength(10);
    expect(CURATED_METRICS).toHaveLength(70);
    const ids = CURATED_METRICS.map((one) => one.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const lens of WORLD_LENSES) {
      expect(lens.metrics.length).toBeGreaterThan(0);
      for (const metric of lens.metrics) {
        expect(metric.lens).toBe(lens.id);
        expect(metric.name.zh.length).toBeGreaterThan(0);
        expect(metric.name.en.length).toBeGreaterThan(0);
      }
    }
  });

  it('默认指标、画像、对比与世界脉搏都来自策展表', () => {
    expect(curatedMetricOf(DEFAULT_METRIC_ID)).toBeDefined();
    expect(PROFILE_GROUPS.flatMap((one) => one.ids).sort()).toEqual([...PROFILE_METRIC_IDS].sort());
    expect(PROFILE_METRIC_IDS).toHaveLength(12);
    expect(COMPARE_METRIC_IDS.every((id) => curatedMetricOf(id) !== undefined)).toBe(true);
    expect(WORLD_PULSE_IDS.every((id) => curatedMetricOf(id) !== undefined)).toBe(true);
  });

  it('每个指标只有一个归属议题；lensIcon 是已知集合', () => {
    const allowedIcons = new Set(['Coins', 'Users', 'HeartPulse', 'GraduationCap', 'Briefcase', 'Wheat', 'Leaf', 'Wifi', 'Building2', 'Scale']);
    const owners = new Map<string, string>();
    for (const lens of WORLD_LENSES) {
      expect(allowedIcons.has(lens.icon)).toBe(true);
      for (const metric of lens.metrics) owners.set(metric.id, lens.id);
    }
    expect(owners.size).toBe(70);
  });
});
