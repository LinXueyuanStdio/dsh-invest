/**
 * 宿主服务形状再证与二次挂载守卫。
 */

import { describe, expect, it } from 'vitest';
import {
  asRecord,
  commandUiOf,
  commandsOf,
  configFormsFaceOf,
  entrySeated,
  investOf,
  localeFaceOf,
  notificationsOf,
  shortcutsOf,
  sidebarTabsOf,
  slotsOf,
} from '../../src/client/services.ts';

describe('asRecord', () => {
  it('普通对象才算,数组/null/原始值不算', () => {
    expect(asRecord({})).toEqual({});
    expect(asRecord([])).toBeNull();
    expect(asRecord(null)).toBeNull();
    expect(asRecord('x')).toBeNull();
  });
});

describe('entrySeated', () => {
  const ctx = (entries: unknown) => ({ effect() { /* noop */ }, slots: { inject() { return () => undefined; }, register() { return () => undefined; }, entries: () => entries } });

  it('命中 id 或 key 都算;失败开放', () => {
    const seated = ctx([{ options: { key: 'k' } }, { options: { id: 'i' } }]);
    expect(entrySeated(seated, 'tab', 'k')).toBe(true);
    expect(entrySeated(seated, 'tab', 'i')).toBe(true);
    expect(entrySeated(seated, 'tab', 'x')).toBe(false);
    expect(entrySeated(ctx([null, 1, { options: null }]), 'tab', 'x')).toBe(false);
    expect(entrySeated(ctx(undefined), 'tab', 'x')).toBe(false);
    expect(entrySeated({ effect() { /* noop */ }, slots: { inject() { return () => undefined; }, register() { return () => undefined; }, entries: () => { throw new Error('boom'); } } }, 'tab', 'x')).toBe(false);
    expect(entrySeated({ effect() { /* noop */ } }, 'tab', 'x')).toBe(false);
  });
});

describe('slotsOf', () => {
  it('有 inject/register 才认', () => {
    expect(slotsOf({ effect() { /* noop */ }, slots: { inject() { return () => undefined; }, register() { return () => undefined; } } }))
      .toBeDefined();
    expect(slotsOf({ effect() { /* noop */ }, slots: { inject: 1, register() { return () => undefined; } } } as never)).toBeUndefined();
    expect(slotsOf({ effect() { /* noop */ } })).toBeUndefined();
  });
});

describe('各服务面', () => {
  it('sidebarRightTabs / commands / shortcuts / notifications', () => {
    expect(sidebarTabsOf({ register() { return () => undefined; } })).toBeDefined();
    expect(sidebarTabsOf({ register: 1 })).toBeUndefined();
    expect(commandsOf({ register() { return () => undefined; } })).toBeDefined();
    expect(commandsOf({})).toBeUndefined();
    expect(commandUiOf({ register() { return () => undefined; } })).toBeDefined();
    expect(commandUiOf({})).toBeUndefined();
    expect(shortcutsOf({ register() { return () => undefined; } })).toBeDefined();
    expect(shortcutsOf({})).toBeUndefined();
    expect(notificationsOf({ notify() { return undefined; } })).toBeDefined();
    expect(notificationsOf({})).toBeUndefined();
  });

  it('locale 四个方法都在才认', () => {
    const face = {
      register() { return () => undefined; },
      bind() { return () => ''; },
      getSnapshot() { return { active: 'en' }; },
      subscribe() { return () => undefined; },
    };
    expect(localeFaceOf(face)).toBeDefined();
    expect(localeFaceOf({ ...face, bind: 1 })).toBeUndefined();
    expect(localeFaceOf({ ...face, getSnapshot: 1 })).toBeUndefined();
    expect(localeFaceOf({ ...face, subscribe: 1 })).toBeUndefined();
    expect(localeFaceOf({ ...face, register: 1 })).toBeUndefined();
  });

  it('configForms 两个方法都在才认', () => {
    expect(configFormsFaceOf({ get() { return {}; }, whileServed() { return () => undefined; } })).toBeDefined();
    expect(configFormsFaceOf({ get() { return {}; } })).toBeUndefined();
  });

  it('invest 至少要有窗口/联动方法与 features 数组', () => {
    const face = {
      features: ['windowType'],
      registerWindowType() { return () => undefined; },
      openWindow() { return 'w'; },
      setActiveInstrument() { /* noop */ },
    };
    expect(investOf(face)).toBeDefined();
    expect(investOf({ ...face, features: 'x' })).toBeUndefined();
    expect(investOf({ ...face, openWindow: 1 })).toBeUndefined();
    expect(investOf({ ...face, setActiveInstrument: 1 })).toBeUndefined();
    expect(investOf({ ...face, registerWindowType: 1 })).toBeUndefined();
  });
});
