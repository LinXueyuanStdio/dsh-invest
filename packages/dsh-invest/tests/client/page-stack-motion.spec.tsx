import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { createPages } from '../../src/client/invest/pages.ts';
import { PageStackView } from '../../src/client/pages/page-stack-view.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('motion/react', () => {
  const { createElement: h } = require('react') as typeof import('react');
  const passthrough = ({ children }: { children?: unknown }) => children;
  const wrap = (tag: string) => (props: Record<string, unknown>) => h(tag, props);
  return {
    motion: { section: wrap('section'), h2: wrap('h2'), h3: wrap('h3'), button: wrap('button'), span: wrap('span'), div: wrap('div') },
    AnimatePresence: passthrough,
    LayoutGroup: passthrough,
    MotionConfig: passthrough,
    useReducedMotion: () => false,
  };
});

const t = (key: string) => key;

describe('PageStackView motion', () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => { root.unmount(); });
    container.remove();
  });
  const renderView = (element: ReactElement): void => { act(() => { root.render(element); }); };

  it('页面 header 带上 entry 的 sharedId 作为 layoutId', () => {
    const pages = createPages();
    pages.register({ kind: 'x', title: () => 'T', component: () => null });
    act(() => { pages.open({ kind: 'x', params: {}, sharedId: 'card-x-title' }); pages.setSeat('tab'); });
    renderView(createElement(PageStackView, { pages, t, seat: 'tab' }));
    const heading = container.querySelector('#dsh-invest-page-stack-title');
    expect(heading?.getAttribute('layoutId') ?? heading?.getAttribute('layoutid')).toBe('card-x-title');
  });

  it('rapid open/back 之后栈清空且页面层消失', () => {
    const pages = createPages();
    pages.register({ kind: 'x', title: () => 'T', component: () => null });
    act(() => { pages.open({ kind: 'x', params: {} }); pages.setSeat('tab'); });
    renderView(createElement(PageStackView, { pages, t, seat: 'tab' }));
    expect(container.querySelector('[data-dsh-invest-page-stack]')).toBeTruthy();
    act(() => { pages.back(); });
    renderView(createElement(PageStackView, { pages, t, seat: 'tab' }));
    expect(pages.stack()).toEqual([]);
    expect(container.querySelector('[data-dsh-invest-page-stack]')).toBeNull();
  });
});
