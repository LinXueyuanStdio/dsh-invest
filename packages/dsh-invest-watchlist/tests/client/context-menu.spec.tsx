/**
 * 右键菜单:层级、点击执行并关闭、Escape/点外部关闭。
 */

import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { ContextMenu } from '../../src/client/components/context-menu.tsx';
import { mount } from './helpers/kit.ts';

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
    const items = view.queryAll('[role="menuitem"]');
    expect(items).toHaveLength(3);
    expect(items[2]?.getAttribute('data-level')).toBe('1');
    items[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(run).toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
    items[2]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(runChild).toHaveBeenCalled();
    view.unmount();
  });

  it('Escape 与外部 pointerdown 关闭', () => {
    const close = vi.fn();
    const view = mount(createElement(ContextMenu, {
      x: 0, y: 0, label: 'm', items: [], onClose: close,
    }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(close).toHaveBeenCalledTimes(1);
    // 点在菜单内部不关闭 —— 否则 click 永远到不了菜单项。
    const item = view.query('[role="menuitem"]');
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
