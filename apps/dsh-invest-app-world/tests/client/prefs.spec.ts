import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WORLD_PREFS,
  WORLD_PREF_KEY,
  applyFocusToPrefs,
  isCuratedMetricId,
  lensForIndicator,
  loadWorldPrefs,
  normalizeWorldPrefs,
  saveWorldPrefs,
  type PrefsStorage,
} from '../../src/client/prefs.ts';

function memoryStorage(initial: Record<string, string> = {}): PrefsStorage & { values: Map<string, string> } {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, value); },
  };
}

describe('世界偏好', () => {
  it('坏形状逐项回默认；指标、议题、模式、年份与对比都收窄', () => {
    expect(normalizeWorldPrefs(null)).toEqual(DEFAULT_WORLD_PREFS);
    expect(normalizeWorldPrefs({
      indicator: 'NY.GDP.MKTP.CD',
      lens: 'nope',
      mode: 'x',
      year: '24',
      autoRotate: false,
      showLabels: false,
      selectedCountry: 'chn',
      compare: ['usa', 'usa', 'bra', 'ind', 'can'],
    })).toMatchObject({
      indicator: 'NY.GDP.MKTP.CD',
      lens: 'growth',
      mode: 'level',
      year: null,
      autoRotate: false,
      showLabels: false,
      selectedCountry: 'CHN',
      compare: ['USA', 'BRA', 'IND'],
    });
    expect(normalizeWorldPrefs({ indicator: 'CUSTOM.X', lens: 'health' }).lens).toBe('health');
    expect(normalizeWorldPrefs({ selectedCountry: 'United States' }).selectedCountry).toBe('UNITED STATES');
  });

  it('读写 localStorage 替身；坏 JSON 回默认', () => {
    const storage = memoryStorage();
    const saved = { ...DEFAULT_WORLD_PREFS, indicator: 'SP.DYN.LE00.IN', lens: 'people' as const, selectedCountry: 'CHN', compare: ['USA', 'IND'] };
    saveWorldPrefs(saved, storage);
    expect(storage.values.has(WORLD_PREF_KEY)).toBe(true);
    expect(loadWorldPrefs(storage)).toMatchObject({ indicator: 'SP.DYN.LE00.IN', lens: 'people', selectedCountry: 'CHN', compare: ['USA', 'IND'] });
    storage.setItem(WORLD_PREF_KEY, '{oops');
    expect(loadWorldPrefs(storage)).toEqual(DEFAULT_WORLD_PREFS);
  });

  it('没有存储时不抛', () => {
    expect(loadWorldPrefs(undefined)).toEqual(DEFAULT_WORLD_PREFS);
    expect(() => saveWorldPrefs(DEFAULT_WORLD_PREFS, undefined)).not.toThrow();
  });

  it('applyFocus 合并动作 / 页面的聚焦，指标代码大小写不敏感', () => {
    const base = { ...DEFAULT_WORLD_PREFS, autoRotate: false };
    expect(applyFocusToPrefs(base, {
      country: 'china',
      indicator: 'ny.gdp.pcap.cd',
      mode: 'change',
      year: '2022',
      compare: ['USA', 'IND'],
    })).toMatchObject({
      indicator: 'NY.GDP.PCAP.CD',
      lens: 'growth',
      mode: 'change',
      year: '2022',
      selectedCountry: 'CHINA',
      compare: ['USA', 'IND'],
      autoRotate: false,
    });
    expect(applyFocusToPrefs(base, { year: null }).year).toBeNull();
    expect(applyFocusToPrefs(base, { lens: 'health' }).indicator).toBe(DEFAULT_WORLD_PREFS.indicator);
  });

  it('议题与策展判断', () => {
    expect(lensForIndicator('SH.DYN.MORT', 'growth')).toBe('health');
    expect(lensForIndicator('CUSTOM.X', 'cities')).toBe('cities');
    expect(isCuratedMetricId('NY.GDP.PCAP.CD')).toBe(true);
    expect(isCuratedMetricId('CUSTOM.X')).toBe(false);
  });
});
