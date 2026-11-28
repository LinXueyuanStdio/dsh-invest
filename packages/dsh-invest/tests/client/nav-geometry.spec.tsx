/**
 * 导航几何从浮层量到页面 props。
 *
 * 导航条是浮层：`InvestApp` 量自己的矩形，`ShellBody` 转成 `navGeometry` 交给一级页面
 * —— 两层都容易在重构里被断开（量到了却不传、传了却不随尺寸变），这里钉住整条线。
 *
 * @module tests/client/nav-geometry
 */

import { createElement } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { InvestTab } from '../../src/client/components/invest-tab.tsx';
import type { NavGeometry } from '../../src/client/invest/nav-geometry.ts';
import { createInvestNav } from '../../src/client/invest/nav.ts';
import { createLocaleSource } from '../../src/client/locale-source.ts';
import { getShell, mountShell } from '../../src/client/shell.ts';
import type { SessionsSelectorLike } from '../../src/client/types.ts';
import { TestCtx } from './helpers/harness.ts';
import { flush, mount } from './helpers/kit.ts';

/** 最小 socket 替身：几何不经过通道。 */
class NoopSocket {
  addEventListener(): void { /* no-op */ }
  send(): void { /* no-op */ }
  close(): void { /* no-op */ }
}

/** 造一份 DOMRect 形状。 */
function rect(x: number, y: number, width: number, height: number): DOMRect {
  return {
    x, y, width, height,
    top: y, left: x, right: x + width, bottom: y + height,
    toJSON: () => ({}),
  } as DOMRect;
}

/** 只给 app 与 nav 两份真实矩形；其余元素（含 body）给零。 */
function withRects(app: DOMRect, nav: DOMRect): void {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.classList.contains('dsh-invest-nav')) return nav;
    if (this.classList.contains('dsh-invest-app')) return app;
    return rect(0, 0, 0, 0);
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  getShell()?.dispose();
});

describe('导航几何透传', () => {
  test('一级页面拿到与 CSS 变量同一份几何；竖栏让左', async () => {
    withRects(rect(0, 0, 900, 800), rect(8, 0, 60, 800));
    const ctx = new TestCtx();
    const nav = createInvestNav();
    const shell = mountShell(ctx, { WebSocketImpl: NoopSocket as never, nav });
    const detach = nav.attachHost({
      setPage: (id, component) => { shell.setPage(id, component); },
      activate: (id) => { shell.setPath(id); },
    });
    const seen: Array<NavGeometry | undefined> = [];
    nav.register({
      id: 'home',
      title: 'Home',
      component: (props) => {
        seen.push(props.navGeometry);
        return createElement('div', { 'data-page': '' }, 'home');
      },
    });
    shell.setPath('home');

    const view = mount(createElement(InvestTab, { localeSource: createLocaleSource() }));
    try {
      await flush(() => { /* 等 layout effect 量完并回报 */ });
      const app = view.query('.dsh-invest-app') as HTMLElement;
      expect(app.style.getPropertyValue('--dsh-invest-nav-inset-left')).toBe('68px');
      expect(app.style.getPropertyValue('--dsh-invest-nav-inset-bottom')).toBe('0px');
      expect(seen[seen.length - 1]).toMatchObject({
        dock: 'rail',
        thickness: 60,
        inset: { top: 0, right: 0, bottom: 0, left: 68 },
      });
    } finally {
      view.unmount();
      detach();
    }
  });

  test('底部横栏让下，页面 props 与 CSS 变量一起换档', async () => {
    withRects(rect(0, 0, 520, 800), rect(8, 736, 504, 56));
    const ctx = new TestCtx();
    const nav = createInvestNav();
    const shell = mountShell(ctx, { WebSocketImpl: NoopSocket as never, nav });
    const detach = nav.attachHost({
      setPage: (id, component) => { shell.setPage(id, component); },
      activate: (id) => { shell.setPath(id); },
    });
    const seen: Array<NavGeometry | undefined> = [];
    nav.register({
      id: 'home',
      title: 'Home',
      component: (props) => {
        seen.push(props.navGeometry);
        return createElement('div', { 'data-page': '' }, 'home');
      },
    });
    shell.setPath('home');

    const view = mount(createElement(InvestTab, { localeSource: createLocaleSource() }));
    try {
      await flush(() => { /* 换档要等第二次量 */ });
      const app = view.query('.dsh-invest-app') as HTMLElement;
      expect(app.getAttribute('data-layout')).toBe('bottom');
      expect(app.style.getPropertyValue('--dsh-invest-nav-inset-bottom')).toBe('64px');
      expect(app.style.getPropertyValue('--dsh-invest-nav-inset-left')).toBe('0px');
      expect(seen[seen.length - 1]).toMatchObject({
        dock: 'bottom',
        thickness: 56,
        inset: { top: 0, right: 0, bottom: 64, left: 0 },
      });
    } finally {
      view.unmount();
      detach();
    }
  });

  test('一级页面拿到会话与工作区（不透传时画布永远停在「没有工作区」）', async () => {
    withRects(rect(0, 0, 900, 800), rect(8, 0, 60, 800));
    const ctx = new TestCtx();
    const nav = createInvestNav();
    const shell = mountShell(ctx, { WebSocketImpl: NoopSocket as never, nav });
    const detach = nav.attachHost({
      setPage: (id, component) => { shell.setPage(id, component); },
      activate: (id) => { shell.setPath(id); },
    });
    const seen: Array<{ sessionId?: string; workspace?: string }> = [];
    nav.register({
      id: 'home',
      title: 'Home',
      component: (props) => {
        seen.push({
          ...(props.sessionId === undefined ? {} : { sessionId: props.sessionId }),
          ...(props.workspace === undefined ? {} : { workspace: props.workspace }),
        });
        return createElement('div', { 'data-page': '' }, 'home');
      },
    });
    shell.setPath('home');
    const useSessions: SessionsSelectorLike = (selector) => selector({ byId: { s1: { cwd: '/ws/a' } } });

    const view = mount(createElement(InvestTab, {
      localeSource: createLocaleSource(),
      sessionId: 's1',
      useSessions,
    }));
    try {
      await flush(() => { /* 等页面拿到 props */ });
      expect(seen[seen.length - 1]).toEqual({ sessionId: 's1', workspace: '/ws/a' });
    } finally {
      view.unmount();
      detach();
    }
  });
});
