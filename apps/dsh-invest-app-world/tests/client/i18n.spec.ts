import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOCALE,
  DICT_EN,
  DICT_ZH,
  boundTranslate,
  createLocaleSource,
  currentLocaleOf,
  fallbackTranslate,
  interpolate,
  localeOf,
  translateWith,
  translatorFor,
  type LocaleSource,
} from '../../src/client/i18n.ts';

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]!).sort();
}

describe('双语字典', () => {
  it('中英 key 完全一致，占位符一一对应', () => {
    expect(Object.keys(DICT_ZH).sort()).toEqual(Object.keys(DICT_EN).sort());
    for (const key of Object.keys(DICT_ZH)) {
      expect(placeholders(DICT_ZH[key as keyof typeof DICT_ZH])).toEqual(placeholders(DICT_EN[key as keyof typeof DICT_EN]));
    }
  });

  it('占位符未给时原样保留，给了才替换', () => {
    expect(interpolate('共 {count} 个', { count: 3 })).toBe('共 3 个');
    expect(interpolate('共 {count} 个')).toBe('共 {count} 个');
    expect(interpolate('共 {count} 个', { other: 1 })).toBe('共 {count} 个');
  });

  it('离线翻译与未知 key 回退', () => {
    expect(fallbackTranslate('nav.title')).toBe(DICT_EN['nav.title']);
    expect(translatorFor('zh')('nav.title')).toBe('世界');
    expect(translatorFor('zh')('missing.key')).toBe('missing.key');
    expect(DEFAULT_LOCALE).toBe('en');
    expect(localeOf('zh')).toBe('zh');
    expect(localeOf('ja')).toBe('en');
  });

  it('语言面晚到与切换：可订阅、可读当前语言、可翻译导航标题', () => {
    const source: LocaleSource = createLocaleSource();
    expect(boundTranslate(undefined)('nav.title')).toBe('World');
    expect(translateWith(source, 'nav.title')).toBe('World');
    let notified = 0;
    const off = source.subscribe(() => { notified += 1; });
    const face = {
      register: () => () => {},
      bind: () => (key: string) => key === 'nav.title' ? '世界' : key,
      getSnapshot: () => ({ active: 'zh', revision: 1 }),
      subscribe: () => () => {},
    };
    source.set(face);
    expect(notified).toBe(1);
    expect(currentLocaleOf(source.getSnapshot())).toBe('zh');
    expect(boundTranslate(source.getSnapshot())('nav.title')).toBe('世界');
    expect(translateWith(source, 'nav.title')).toBe('世界');
    source.set(undefined);
    expect(notified).toBe(2);
    expect(source.getSnapshot()).toBeUndefined();
    off();
  });
});
