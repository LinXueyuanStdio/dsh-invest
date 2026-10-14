/**
 * 入口配置 schema 与偏好解析。
 *
 * 这里钉的是**设置机制真正消费的元数据**(默认值 / volatile / loose)与
 * **字段名的一致性**,而不是「schema 长什么样」—— 前者错了界面就没有设置面板,
 * 后者错了就是「能点但没反应」。
 * @module tests/host/config
 */

import { describe, expect, test } from 'vitest';
import z from '@deepseek-ai/schemastery';
import { Config, resolvePrefs, volatileField } from '../../src/config.ts';
import { DEFAULT_PREFS, DENSITIES, PREF_FIELDS, SHOW_HIDE } from '../../src/shared/prefs.ts';

/** schema 实例是**可调用**的,所以 typeof 是 'function' 而不是 'object'。 */
const fields = (): Record<string, { meta?: Record<string, unknown> }> =>
  (Config as unknown as { dict: Record<string, { meta?: Record<string, unknown> }> }).dict;

describe('Config schema 的形态', () => {
  test('是对象 schema', () => {
    expect((Config as unknown as { type: string }).type).toBe('object');
  });

  test('字段名与顺序与共享的 PREF_FIELDS 完全一致', () => {
    // 客户端按字段名写、Host 按字段名校验;这条断言把「改名漏改一边」变成红灯。
    expect(Object.keys(fields())).toEqual([...PREF_FIELDS]);
  });

  test('每个字段都标了 volatile(可在线改而不重挂 entry)', () => {
    for (const field of PREF_FIELDS) {
      expect(fields()[field]?.meta?.volatile, field).toBe(true);
    }
  });

  test('每个字段都标了 loose(过期值降级为默认,而不是让 entry 加载失败)', () => {
    for (const field of PREF_FIELDS) {
      expect(fields()[field]?.meta?.loose, field).toBe(true);
    }
  });

  test('每个字段的默认值来自共享的 DEFAULT_PREFS', () => {
    for (const field of PREF_FIELDS) {
      expect(fields()[field]?.meta?.default, field).toBe(DEFAULT_PREFS[field]);
    }
  });

  test('二态字段的取值集合就是 SHOW_HIDE,密度字段就是 DENSITIES', () => {
    expect(SHOW_HIDE).toEqual(['show', 'hide']);
    expect(DENSITIES).toEqual(['comfortable', 'compact']);
  });
});

describe('schema 过一遍序列化再重建(harness 就是这么取表单的)', () => {
  /*
   * harness 的 `volatileForm` 会 `new z(schema.toJSON())` 重建一份 schema 再据此
   * 渲染表单。所以「设置面板能不能出现」取决于**元数据能否过这一趟往返** ——
   * 只断言原对象的 meta 不足以说明这一点。
   */
  test('往返后字段名、volatile、loose 与默认值都还在', () => {
    const rebuilt = new z(Config.toJSON() as never) as unknown as {
      dict: Record<string, { meta?: Record<string, unknown> }>;
    };
    expect(Object.keys(rebuilt.dict)).toEqual([...PREF_FIELDS]);
    for (const field of PREF_FIELDS) {
      expect(rebuilt.dict[field]?.meta?.volatile, field).toBe(true);
      expect(rebuilt.dict[field]?.meta?.loose, field).toBe(true);
      expect(rebuilt.dict[field]?.meta?.default, field).toBe(DEFAULT_PREFS[field]);
    }
  });
});

describe('volatileField 特征探测', () => {
  test('字段有 .volatile() 时调用它', () => {
    let calls = 0;
    const field = {
      volatile() {
        calls += 1;
        return this;
      },
    };
    expect(volatileField(field as never)).toBe(field);
    expect(calls).toBe(1);
  });

  test('字段没有 .volatile() 时原样返回(同一份产物能装在更老的 schemastery 上)', () => {
    const field = { type: 'string' };
    expect(volatileField(field as never)).toBe(field);
  });
});

describe('resolvePrefs', () => {
  test('未配置时用默认值', () => {
    expect(resolvePrefs(undefined)).toEqual(DEFAULT_PREFS);
    expect(resolvePrefs({})).toEqual(DEFAULT_PREFS);
  });

  test('普通值(没有 .volatile() 的 schemastery)直接读', () => {
    expect(resolvePrefs({ showArtifacts: 'hide', showPitfalls: 'show', density: 'compact' }))
      .toEqual({ showArtifacts: 'hide', showPitfalls: 'show', density: 'compact' });
  });

  test('Volatile 引用要穿过 get() 才读得到值', () => {
    // 这是本文件最重要的一条:直接读引用会得到 {},于是配置被当成不认识的值降级成默认,
    // 表现为「设置里选了隐藏,界面还是显示」。
    const resolved = Config({ showArtifacts: 'hide', showPitfalls: 'show', density: 'compact' });
    expect(typeof (resolved as { density: unknown }).density).toBe('object');
    expect(resolvePrefs(resolved as never)).toEqual({
      showArtifacts: 'hide',
      showPitfalls: 'show',
      density: 'compact',
    });
  });

  test('每一项都能独立取到 hide(三个字段的判据都真的走到了)', () => {
    expect(resolvePrefs(Config({ showPitfalls: 'hide' }) as never)).toEqual({
      ...DEFAULT_PREFS,
      showPitfalls: 'hide',
    });
    expect(resolvePrefs({ showPitfalls: 'hide' })).toEqual({
      ...DEFAULT_PREFS,
      showPitfalls: 'hide',
    });
  });

  test('只配了一项时其余项仍是默认值', () => {
    expect(resolvePrefs(Config({ density: 'compact' }) as never)).toEqual({
      ...DEFAULT_PREFS,
      density: 'compact',
    });
  });

  test('过期/非法值降级为默认值(loose 生效)', () => {
    // 过期值是运行时输入,schema 的类型收窄看不到它 —— 断言要的正是「跑起来也不炸」。
    expect(resolvePrefs(Config({ density: 'roomy', showArtifacts: 'bogus' } as never) as never))
      .toEqual(DEFAULT_PREFS);
  });

  test('引用的 get() 抛错时不抛出,退回默认值', () => {
    expect(resolvePrefs({
      density: {
        get() {
          throw new Error('hostile');
        },
      },
    })).toEqual(DEFAULT_PREFS);
  });

  test('值不是对象也不是字符串时退回默认值', () => {
    expect(resolvePrefs({ density: 42, showArtifacts: null, showPitfalls: [] })).toEqual(DEFAULT_PREFS);
  });
});
