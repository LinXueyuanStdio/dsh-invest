/**
 * 字典本身能守住的与守不住的两件事。
 *
 * key 集合的奇偶性是**编译期**不变量(`DICT_EN` 声明为 `satisfies Record<DictKey, string>`),
 * 所以这里不重复测它。类型看不见的是:值非空、占位符一致、以及本地回退翻译
 * 与 harness 的 translate 给出同样的结果 —— 后者决定「装没装 locale 插件」会不会
 * 改变文案的渲染。
 * @module tests/client/i18n
 */

import { describe, expect, test } from 'vitest';
import { DICT_EN, DICT_ZH, fallbackTranslate, interpolate } from '../../src/client/i18n.ts';
import { TestLocale } from './helpers/harness.ts';

/** 抽出一段模板里的占位符名。 */
function placeholders(template: string): string[] {
  return [...template.matchAll(/\{(\w+)\}/g)].map((one) => one[1]!).sort();
}

describe('字典', () => {
  test('两个语言的值都是非空字符串', () => {
    for (const dict of [DICT_ZH, DICT_EN]) {
      for (const [key, value] of Object.entries(dict)) {
        expect(typeof value, key).toBe('string');
        expect(value.trim().length, key).toBeGreaterThan(0);
      }
    }
  });

  test('两个语言的 key 集合一致(编译期已保证,这里留一条运行时兜底)', () => {
    expect(Object.keys(DICT_EN).sort()).toEqual(Object.keys(DICT_ZH).sort());
  });

  test('每条文案的插值占位符在两种语言之间一致', () => {
    // 不一致的表现是「英文文案里少了一个数字」,而类型看不出来。
    for (const key of Object.keys(DICT_ZH) as Array<keyof typeof DICT_ZH>) {
      expect(placeholders(DICT_ZH[key]), key).toEqual(placeholders(DICT_EN[key]));
    }
  });

  test('带占位符的 key 确实存在(避免测试变成空转)', () => {
    const withPlaceholders = Object.entries(DICT_ZH).filter(([, value]) => placeholders(value).length > 0);
    expect(withPlaceholders.length).toBeGreaterThan(0);
  });
});

describe('interpolate', () => {
  test('替换已知占位符', () => {
    expect(interpolate('v{v} · 静态数据', { v: '0.1.0' })).toBe('v0.1.0 · 静态数据');
  });

  test('同一个占位符出现多次时全部替换', () => {
    expect(interpolate('{a}-{a}', { a: 'x' })).toBe('x-x');
  });

  test('未知占位符原样保留(便于一眼看出漏传)', () => {
    expect(interpolate('v{v} · {missing}', { v: '0.1.0' })).toBe('v0.1.0 · {missing}');
  });

  test('没有参数时原样返回', () => {
    expect(interpolate('无占位符')).toBe('无占位符');
    expect(interpolate('有 {v} 但没传')).toBe('有 {v} 但没传');
  });

  test('数字参数被转成字符串', () => {
    expect(interpolate('{n} 项', { n: 3 })).toBe('3 项');
  });

  test('不匹配原型链上的属性(hostile key 不会读出 Object.prototype)', () => {
    expect(interpolate('{toString}', {})).toBe('{toString}');
  });
});

describe('fallbackTranslate', () => {
  test('取默认语言(英文)的值', () => {
    expect(fallbackTranslate('tab.invest')).toBe(DICT_EN['tab.invest']);
  });

  test('保留插值', () => {
    expect(fallbackTranslate('page.chip', { v: '9.9.9' })).toBe('v9.9.9 · static data');
  });

  test('未知 key 返回 key 本身(不返回空串)', () => {
    expect(fallbackTranslate('nope.missing')).toBe('nope.missing');
  });
});

describe('本地回退与 harness 的 translate 给出同样的结果', () => {
  test('注册了字典且活动语言是英文时,两条路径一致', () => {
    const locale = new TestLocale();
    locale.register('dsh-invest', { zh: DICT_ZH, en: DICT_EN });
    const t = locale.bind('dsh-invest');
    for (const key of Object.keys(DICT_EN)) {
      expect(t(key), key).toBe(fallbackTranslate(key));
    }
  });

  test('同一条带占位符的文案也一致', () => {
    const locale = new TestLocale();
    locale.register('dsh-invest', { zh: DICT_ZH, en: DICT_EN });
    const t = locale.bind('dsh-invest');
    expect(t('page.chip', { v: '1.2.3' })).toBe(fallbackTranslate('page.chip', { v: '1.2.3' }));
  });
});
