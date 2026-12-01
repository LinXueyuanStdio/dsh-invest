/**
 * 右键菜单:层级、点击执行并关闭、Escape/点外部关闭。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { ContextMenu } from '../../src/client/components/context-menu.tsx';
import { mount } from './helpers/kit.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** 菜单 portal 到 body,不在挂载容器里。 */
function menuNode(): HTMLElement | null {
  return document.querySelector('[role="menu"]');
}

/** 菜单项也一起从 body 下取。 */
function menuItems(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
}

describe('ContextMenu', () => {
  it('顶层与子项都渲染;点击执行并关闭', () => {
    const run = vi.fn();
    const runChild = vi.fn();
    const close = vi.fn();
    const view = mount(createElement(ContextMenu, {
      x: 10,
      y: 20,
      label: '菜单',
      onClose: close,
      items: [
        { id: 'a', label: 'A', run },
        { id: 'b', label: 'B', run: () => undefined, children: [{ id: 'b1', label: 'B1', run: runChild }] },
      ],
    }));
    // portal 到 body:fixed 坐标才是视口坐标(面板根是 container-type 包含块)。
    expect(view.query('[role="menu"]')).toBeNull();
    expect(menuNode()?.parentElement).toBe(document.body);
    const items = menuItems();
    expect(items).toHaveLength(3);
    expect(items[2]?.getAttribute('data-level')).toBe('1');
    items[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(run).toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
    items[2]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(runChild).toHaveBeenCalled();
    view.unmount();
  });

  it('内建动作画图标;没有图标的动作只画文字,标签仍是这一项的全部文本', () => {
    const view = mount(createElement(ContextMenu, {
      x: 0,
      y: 0,
      label: '菜单',
      onClose: () => undefined,
      items: [
        { id: 'pin', label: 'Pin', icon: 'pin', run: () => undefined },
        { id: 'ext', label: 'Ext', run: () => undefined },
      ],
    }));
    const items = menuItems();
    expect(items[0]?.querySelector('svg.dsh-invest-watchlist-menu-icon')).not.toBeNull();
    expect(items[1]?.querySelector('svg')).toBeNull();
    expect(items[0]?.textContent).toBe('Pin');
    expect(items[1]?.textContent).toBe('Ext');
    view.unmount();
  });

  it('打开即聚焦第一项;↑/↓/Home/End 在菜单项之间移动', () => {
    const view = mount(createElement(ContextMenu, {
      x: 0,
      y: 0,
      label: 'm',
      onClose: () => undefined,
      items: Array.from({ length: 3 }, (_, index) => ({
        id: `a-${index}`,
        label: `A${index}`,
        run: () => undefined,
      })),
    }));
    const menu = menuNode() as HTMLElement;
    const items = menuItems();
    expect(document.activeElement).toBe(items[0]);

    const press = (key: string): void => {
      menu.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    };
    press('ArrowDown');
    expect(document.activeElement).toBe(items[1]);
    press('ArrowDown');
    expect(document.activeElement).toBe(items[2]);
    // 到底回卷到第一项。
    press('ArrowDown');
    expect(document.activeElement).toBe(items[0]);
    press('ArrowUp');
    expect(document.activeElement).toBe(items[2]);
    press('Home');
    expect(document.activeElement).toBe(items[0]);
    press('End');
    expect(document.activeElement).toBe(items[2]);
    // 菜单项不进入页面的 Tab 序列(Tab 是离开菜单,不是在项之间绕圈)。
    for (const item of items) expect(item.getAttribute('tabindex')).toBe('-1');
    view.unmount();
  });

  it('靠近视口右下角时把菜单夹回视口内', () => {
    vi.stubGlobal('innerWidth', 300);
    vi.stubGlobal('innerHeight', 200);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, right: 200, bottom: 150, width: 200, height: 150, x: 0, y: 0,
      toJSON: () => ({}),
    } as DOMRect);
    const view = mount(createElement(ContextMenu, {
      x: 200,
      y: 150,
      label: 'm',
      onClose: () => undefined,
      items: [{ id: 'a', label: 'A', run: () => undefined }],
    }));
    const menu = menuNode() as HTMLElement;
    // 右/下都放不下:左边贴住右边界(300 - 200 - 8),上方翻不过去就贴住底边。
    expect(menu.style.left).toBe('92px');
    expect(menu.style.top).toBe('42px');
    view.unmount();
  });

  it('紧凑密度带 is-compact(portal 后靠它拿到面板字号)', () => {
    const view = mount(createElement(ContextMenu, {
      x: 0, y: 0, label: 'm', items: [], onClose: () => undefined, compact: true,
    }));
    expect(menuNode()?.className).toContain('is-compact');
    view.unmount();
    // 默认(舒适密度)不带:13px 是菜单自己的基准,不是从宿主 body 继承来的。
    const normal = mount(createElement(ContextMenu, {
      x: 0, y: 0, label: 'm', items: [], onClose: () => undefined,
    }));
    expect(menuNode()?.className).not.toContain('is-compact');
    normal.unmount();
  });

  it('Escape 与外部 pointerdown 关闭', () => {
    const close = vi.fn();
    const view = mount(createElement(ContextMenu, {
      x: 0, y: 0, label: 'm', items: [], onClose: close,
    }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(close).toHaveBeenCalledTimes(1);
    // 点在菜单内部不关闭 —— 否则 click 永远到不了菜单项。
    const item = menuNode()?.querySelector('[role="menuitem"]') ?? null;
    if (item !== null) {
      const inside = new Event('pointerdown', { bubbles: true });
      item.dispatchEvent(inside);
      // 冒泡到 document 时 target 仍是菜单项;捕获监听器在 document 上,靠 contains 判断。
      expect(close).toHaveBeenCalledTimes(1);
    }
    document.dispatchEvent(new Event('pointerdown'));
    expect(close).toHaveBeenCalledTimes(2);
    view.unmount();
    // 卸载后监听器解绑。
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(close).toHaveBeenCalledTimes(2);
  });
});
