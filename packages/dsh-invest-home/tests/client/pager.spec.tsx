/**
 * 手势判定与翻页器接线。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { decideSwipe, Pager, tallerOf } from '../../src/client/components/pager.tsx';
import { flush, mount, type Mounted } from './helpers/kit.ts';

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

/** 造一个带坐标的 pointer 事件(jsdom 没有 PointerEvent 构造器)。 */
function pointer(type: string, options: { clientX: number; clientY?: number; pointerId?: number }): Event {
  const event = new Event(type, { bubbles: true });
  Object.defineProperties(event, {
    clientX: { value: options.clientX },
    clientY: { value: options.clientY ?? 0 },
    pointerId: { value: options.pointerId ?? 1 },
    pointerType: { value: 'touch' },
    button: { value: 0 },
  });
  return event;
}

describe('decideSwipe', () => {
  it('位移超过页宽的 18% 就翻页', () => {
    expect(decideSwipe(-80, 400, 0)).toBe(1);
    expect(decideSwipe(80, 400, 0)).toBe(-1);
  });

  it('位移不够但甩得快也翻页', () => {
    expect(decideSwipe(-6, 400, -0.9)).toBe(1);
    expect(decideSwipe(6, 400, 0.9)).toBe(-1);
  });

  it('慢慢拖一点不翻页', () => {
    expect(decideSwipe(-20, 400, 0)).toBe(0);
    expect(decideSwipe(20, 400, 0)).toBe(0);
  });

  it('量不到宽度时用像素下限,不会一碰就翻', () => {
    expect(decideSwipe(-20, 0, 0)).toBe(0);
    expect(decideSwipe(-40, 0, 0)).toBe(1);
  });
});

describe('Pager', () => {
  it('横向拖动越过阈值时请求翻页,并清掉拖动样式', async () => {
    const onShift = vi.fn();
    mounted = mount(createElement(Pager, { index: 0, count: 2, onShift },
      createElement('div', null, 'page')));
    const viewport = mounted.query('.dsh-invest-home-pager-viewport') as HTMLElement;
    const track = mounted.query('.dsh-invest-home-pager') as HTMLElement;
    await flush(() => { viewport.dispatchEvent(pointer('pointerdown', { clientX: 200 })); });
    await flush(() => { viewport.dispatchEvent(pointer('pointermove', { clientX: 120, clientY: 2 })); });
    expect(track.dataset['dragging']).toBe('true');
    expect(track.style.getPropertyValue('--home-pager-drag')).toBe('-80.0px');
    await flush(() => { viewport.dispatchEvent(pointer('pointerup', { clientX: 120, clientY: 2 })); });
    expect(onShift).toHaveBeenCalledWith(1);
    expect(track.style.getPropertyValue('--home-pager-drag')).toBe('0px');
    expect(track.dataset['dragging']).toBe('false');
  });

  it('纵向手势不翻页', async () => {
    const onShift = vi.fn();
    mounted = mount(createElement(Pager, { index: 0, count: 3, onShift },
      createElement('div', null, 'page')));
    const viewport = mounted.query('.dsh-invest-home-pager-viewport') as HTMLElement;
    await flush(() => { viewport.dispatchEvent(pointer('pointerdown', { clientX: 100, clientY: 100 })); });
    await flush(() => { viewport.dispatchEvent(pointer('pointermove', { clientX: 104, clientY: 200 })); });
    await flush(() => { viewport.dispatchEvent(pointer('pointerup', { clientX: 104, clientY: 200 })); });
    expect(onShift).not.toHaveBeenCalled();
  });

  it('第一页继续往右拖有阻尼,而且不翻页', async () => {
    const onShift = vi.fn();
    mounted = mount(createElement(Pager, { index: 0, count: 2, onShift },
      createElement('div', null, 'page')));
    const viewport = mounted.query('.dsh-invest-home-pager-viewport') as HTMLElement;
    const track = mounted.query('.dsh-invest-home-pager') as HTMLElement;
    await flush(() => { viewport.dispatchEvent(pointer('pointerdown', { clientX: 100 })); });
    await flush(() => { viewport.dispatchEvent(pointer('pointermove', { clientX: 260 })); });
    // 阻尼后的位移远小于手指位移。
    expect(track.style.getPropertyValue('--home-pager-drag')).not.toBe('160.0px');
    await flush(() => { viewport.dispatchEvent(pointer('pointerup', { clientX: 260 })); });
    expect(onShift).not.toHaveBeenCalled();
  });

  it('拖向更高的邻居页时视口取两者的高度,松手回到当前页', async () => {
    const rect = (height: number): DOMRect => ({
      height, width: 400, top: 0, left: 0, right: 400, bottom: height, x: 0, y: 0,
      toJSON: () => ({}),
    } as DOMRect);
    const proto = HTMLElement.prototype as unknown as { getBoundingClientRect: () => DOMRect };
    const original = proto.getBoundingClientRect;
    proto.getBoundingClientRect = function (this: HTMLElement): DOMRect {
      return rect(Number(this.dataset['height'] ?? '0'));
    };
    try {
      const onShift = vi.fn();
      mounted = mount(createElement(Pager, { index: 0, count: 2, onShift },
        createElement('div', { 'data-height': '100' }, 'short'),
        createElement('div', { 'data-height': '300' }, 'tall')));
      const viewport = mounted.query('.dsh-invest-home-pager-viewport') as HTMLElement;
      await flush();
      expect(viewport.style.height).toBe('100px');
      await flush(() => { viewport.dispatchEvent(pointer('pointerdown', { clientX: 200 })); });
      await flush(() => { viewport.dispatchEvent(pointer('pointermove', { clientX: 120, clientY: 2 })); });
      expect(viewport.style.height).toBe('300px');
      await flush(() => { viewport.dispatchEvent(pointer('pointerup', { clientX: 120, clientY: 2 })); });
      expect(viewport.style.height).toBe('100px');
    } finally {
      proto.getBoundingClientRect = original;
    }
  });

  it('tallerOf 忽略量不到的页', () => {
    expect(tallerOf(120, 340)).toBe(340);
    expect(tallerOf(120, 0)).toBe(120);
    expect(tallerOf(Number.NaN, 80)).toBe(80);
    expect(tallerOf(0, 0)).toBe(0);
  });
});
