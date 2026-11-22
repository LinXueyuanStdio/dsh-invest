/**
 * 浏览器半入口:两个页签的注册、语言切换重注册、二次挂载与清理。
 */

import { executorSessionTabs } from 'dsh-invest-executor-ui';
import { describe, expect, it } from 'vitest';
import { apply } from '../../src/client/index.tsx';
import { ACTIONS_TAB_ID, TAB_ID } from '../../src/client/constants.ts';
import type { ClientCtx, LocaleFace } from '../../src/client/types.ts';
import { makeLocaleFace } from './helpers.tsx';

/** 一个够真的宿主替身。 */
function makeCtx(options: { readonly locale?: LocaleFace } = {}) {
  const cleanups: Array<() => void> = [];
  const ctx: ClientCtx = {
    effect(fn) {
      const off = fn();
      if (typeof off === 'function') cleanups.push(off);
    },
    inject(deps, fn) {
      if (!deps.includes('locale') || options.locale === undefined) return undefined;
      const off = fn({ get: (name) => name === 'locale' ? options.locale : undefined });
      if (typeof off === 'function') cleanups.push(off);
      return { dispose: () => off?.() };
    },
  };
  return {
    ctx,
    dispose(): void {
      while (cleanups.length > 0) cleanups.pop()?.();
    },
  };
}

function tab(id: string = TAB_ID) {
  return executorSessionTabs().find((entry) => entry.id === id);
}

describe('交易动态插件入口', () => {
  it('注册两个页签与样式;卸载后都撤掉', () => {
    for (const element of document.querySelectorAll('[data-dsh-invest-executor-context]')) element.remove();
    const host = makeCtx();
    apply(host.ctx);
    expect(tab()).toBeDefined();
    expect(tab()?.order).toBe(15);
    expect(tab(ACTIONS_TAB_ID)).toBeDefined();
    expect(tab(ACTIONS_TAB_ID)?.order).toBe(17);
    // 没有语言面时回退英文(与核心 shared/locale 的缺省一致)。
    expect(tab()?.label).toBe('Trade dynamics');
    expect(tab(ACTIONS_TAB_ID)?.label).toBe('Actions');
    expect(document.getElementById('dsh-invest-executor-context')).not.toBeNull();
    host.dispose();
    expect(tab()).toBeUndefined();
    expect(tab(ACTIONS_TAB_ID)).toBeUndefined();
  });

  it('语言面到达后用宿主语言,切换时重注册两个标题但组件身份不变', async () => {
    const { face, setLocale } = makeLocaleFace();
    const host = makeCtx({ locale: face });
    apply(host.ctx);
    expect(tab()?.label).toBe('交易动态');
    expect(tab(ACTIONS_TAB_ID)?.label).toBe('动作');
    const dynamics = tab()?.component;
    const actions = tab(ACTIONS_TAB_ID)?.component;
    setLocale('en');
    expect(tab()?.label).toBe('Trade dynamics');
    expect(tab(ACTIONS_TAB_ID)?.label).toBe('Actions');
    expect(tab()?.component).toBe(dynamics);
    expect(tab(ACTIONS_TAB_ID)?.component).toBe(actions);
    host.dispose();
    expect(tab()).toBeUndefined();
    expect(tab(ACTIONS_TAB_ID)).toBeUndefined();
  });

  it('二次挂载不重复注册;先撤的那份不能删掉后来者', () => {
    const first = makeCtx();
    apply(first.ctx);
    const second = makeCtx();
    apply(second.ctx);
    expect(executorSessionTabs().filter((entry) => entry.id === TAB_ID)).toHaveLength(1);
    expect(executorSessionTabs().filter((entry) => entry.id === ACTIONS_TAB_ID)).toHaveLength(1);
    second.dispose();
    expect(tab()).toBeDefined();
    expect(tab(ACTIONS_TAB_ID)).toBeDefined();
    first.dispose();
    expect(tab()).toBeUndefined();
    expect(tab(ACTIONS_TAB_ID)).toBeUndefined();
  });
});
