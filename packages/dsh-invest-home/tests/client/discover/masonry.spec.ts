/**
 * masonry 的纯函数、ResizeObserver 跨度与窄容器的 CSS 判据。
 *
 * 8px 行高是 CSS `grid-auto-rows` 的契约:跨度算小的表现是卡片互相重叠,算大的
 * 表现是网格里出现一条永远填不上的空行 —— 两者都只在真实浏览器里看得见,所以
 * 纯函数、测量与响应式规则分开钉。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, useRef, type ReactElement } from 'react';
import { spanOf, useMasonrySpan } from '../../../src/client/discover/masonry.ts';
import { HOME_CSS } from '../../../src/client/styles.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';

/** 可控的 ResizeObserver:记录观察目标,由用例手动触发回调。 */
class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];

  readonly observed: Element[] = [];
  disconnected = false;
  private readonly callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    FakeResizeObserver.instances.push(this);
  }

  observe(node: Element): void {
    this.observed.push(node);
  }

  unobserve(): void {
    /* 用例不关心单项取消 */
  }

  disconnect(): void {
    this.disconnected = true;
  }

  trigger(): void {
    this.callback([], this as unknown as ResizeObserver);
  }
}

let mounted: Mounted | undefined;

beforeEach(() => {
  FakeResizeObserver.instances = [];
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
});

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
});

/**
 * 把一个可变量测成网格跨度。
 * @param props - 量到的高度与是否启用测量。
 * @returns 一个带 `data-span` 的 div。
 */
function SpanProbe(props: { readonly height: number; readonly enabled?: boolean }): ReactElement {
  const ref = useRef<HTMLDivElement | null>(null);
  const span = useMasonrySpan(ref, props.enabled ?? true);
  return createElement('div', {
    'data-span': span,
    ref: (node: HTMLDivElement | null) => {
      ref.current = node;
      if (node === null) return;
      node.getBoundingClientRect = () => ({ height: props.height } as DOMRect);
    },
  });
}

describe('spanOf', () => {
  it('rounds a slot height up to 8px grid rows and never returns zero', () => {
    expect(spanOf(97)).toBe(13);
    expect(spanOf(8)).toBe(1);
    expect(spanOf(9)).toBe(2);
    expect(spanOf(1)).toBe(1);
    expect(spanOf(0)).toBe(1);
    expect(spanOf(-5)).toBe(1);
    expect(spanOf(Number.NaN)).toBe(1);
    expect(spanOf(Number.POSITIVE_INFINITY)).toBe(1);
  });
});

describe('useMasonrySpan', () => {
  it('measures the slot on commit and follows ResizeObserver updates', async () => {
    mounted = mount(createElement(SpanProbe, { height: 40 }));
    const probe = mounted.query('[data-span]');
    expect(probe?.getAttribute('data-span')).toBe('5');
    expect(FakeResizeObserver.instances).toHaveLength(1);
    expect(FakeResizeObserver.instances[0]?.observed).toHaveLength(1);

    mounted.rerender(createElement(SpanProbe, { height: 97 }));
    await flush(() => { FakeResizeObserver.instances[0]?.trigger(); });
    expect(mounted.query('[data-span]')?.getAttribute('data-span')).toBe('13');
  });

  it('does not observe while disabled and catches up when enabled', async () => {
    mounted = mount(createElement(SpanProbe, { height: 97, enabled: false }));
    expect(mounted.query('[data-span]')?.getAttribute('data-span')).toBe('1');
    expect(FakeResizeObserver.instances).toHaveLength(0);

    mounted.rerender(createElement(SpanProbe, { height: 97, enabled: true }));
    expect(FakeResizeObserver.instances).toHaveLength(1);
    await flush(() => { FakeResizeObserver.instances[0]?.trigger(); });
    expect(mounted.query('[data-span]')?.getAttribute('data-span')).toBe('13');
  });

  it('disconnects the observer on unmount', () => {
    mounted = mount(createElement(SpanProbe, { height: 40 }));
    const observer = FakeResizeObserver.instances[0];
    mounted.unmount();
    mounted = undefined;
    expect(observer?.disconnected).toBe(true);
  });
});

describe('masonry 样式', () => {
  it('uses 8px auto rows and a 12px slot gutter', () => {
    expect(HOME_CSS).toMatch(/\.dsh-invest-home-masonry\s*\{[^}]*grid-auto-rows:\s*8px/);
    expect(HOME_CSS).toMatch(/\.dsh-invest-home-masonry-item\s*\{[^}]*padding-bottom:\s*12px/);
  });

  it('is one column by default and two columns from a 520px container', () => {
    const narrow = HOME_CSS.slice(0, HOME_CSS.indexOf('@container (min-width: 520px)'));
    expect(narrow).toMatch(/\.dsh-invest-home-masonry\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/);

    const wide = HOME_CSS.slice(HOME_CSS.indexOf('@container (min-width: 520px)'));
    expect(wide).toMatch(/\.dsh-invest-home-masonry\s*\{[^}]*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
    // span 2 只写在宽容器的规则里:窄容器不靠覆盖,而是从没有这个规则。
    expect(wide).toMatch(/\.dsh-invest-home-masonry-item\[data-span='2'\]\s*\{[^}]*grid-column:\s*span 2/);
    expect(narrow).not.toContain(".dsh-invest-home-masonry-item[data-span='2']");
  });
});
