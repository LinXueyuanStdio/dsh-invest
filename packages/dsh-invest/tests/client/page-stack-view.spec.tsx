import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { createPages } from '../../src/client/invest/pages.ts';
import { PageStackView } from '../../src/client/pages/page-stack-view.tsx';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const t = (key: string) => key;

describe('PageStackView', () => {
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
  const renderView = (element: ReactElement): void => {
    act(() => { root.render(element); });
  };

  it('空栈不渲染；非活动席位不渲染', () => {
    const pages = createPages();
    renderView(createElement(PageStackView, { pages, t, seat: 'tab' }));
    expect(container.firstChild).toBeNull();
    act(() => { pages.setSeat('main'); });
    renderView(createElement(PageStackView, { pages, t, seat: 'tab' }));
    expect(container.firstChild).toBeNull();
  });

  it('打开后整页渲染 header（back+标题）与页面内容，back 弹栈', () => {
    const pages = createPages();
    pages.register({ kind: 'x', title: (p: { id: string }) => `T:${p.id}`, component: (props) => createElement('div', null, `body:${props.params.id}`) });
    act(() => { pages.open({ kind: 'x', params: { id: 'a' } }); pages.setSeat('tab'); });
    renderView(createElement(PageStackView, { pages, t, seat: 'tab' }));
    expect(container.querySelector('[data-dsh-invest-page-stack]')).toBeTruthy();
    expect(container.textContent).toContain('T:a');
    expect(container.textContent).toContain('body:a');
    const back = container.querySelector<HTMLButtonElement>('[data-dsh-invest-page-stack-back]');
    expect(back).toBeTruthy();
    act(() => { back!.click(); });
    expect(pages.stack()).toEqual([]);
  });

  it('Esc 只弹栈顶；焦点落在 back 上', () => {
    const pages = createPages();
    pages.register({ kind: 'x', title: () => 'T', component: () => null });
    act(() => { pages.open({ kind: 'x', params: {} }); pages.setSeat('tab'); });
    renderView(createElement(PageStackView, { pages, t, seat: 'tab' }));
    const back = container.querySelector<HTMLButtonElement>('[data-dsh-invest-page-stack-back]');
    expect(document.activeElement).toBe(back);
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(pages.stack()).toEqual([]);
  });
});
