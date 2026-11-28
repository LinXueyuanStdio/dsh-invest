/**
 * 应用内浏览器页（页面栈的 `browser` 页）。
 *
 * 钉的是「别离开工作台也能看原文」这一页真正要保证的东西：地址原样进 iframe、
 * 标题有兜底、back 回栈、以及站点禁止内嵌时那条「在浏览器打开」的出路。
 * @module tests/client/browser-page
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { BrowserPageView, BROWSER_PAGE_SANDBOX, browserPageTitle } from '../../src/client/pages/browser-page.tsx';
import { installExternalLinkTargets } from '../../src/client/external-link.ts';
import { mount, type Mounted } from './helpers/kit.ts';

const t = (key: string): string => (key === 'browserPage.title' ? '外部链接' : key);

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  installExternalLinkTargets(undefined);
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

/** 挂一页浏览器页。 */
function render(params: { url: string; title?: string }, back = vi.fn()): Mounted {
  mounted = mount(createElement(BrowserPageView, { params, back, t }));
  return mounted;
}

describe('browserPageTitle', () => {
  it('链接文字优先，其次是 host，最后是兜底文案', () => {
    expect(browserPageTitle({ url: 'https://example.com/a', title: ' 一条新闻 ' }, t)).toBe('一条新闻');
    expect(browserPageTitle({ url: 'https://example.com/a' }, t)).toBe('example.com');
    expect(browserPageTitle({ url: 'not a url', title: '  ' }, t)).toBe('外部链接');
  });
});

describe('浏览器页', () => {
  it('画标题、地址与 iframe，iframe 用与宿主一致的沙箱', () => {
    const view = render({ url: 'https://example.com/news/1', title: '一条新闻' });
    expect(view.query('.dsh-invest-page-title')?.textContent).toBe('一条新闻');
    expect(view.query('.dsh-invest-browser-page-address')?.textContent).toBe('example.com');
    const frame = view.query('iframe');
    expect(frame?.getAttribute('src')).toBe('https://example.com/news/1');
    expect(frame?.getAttribute('sandbox')).toBe(BROWSER_PAGE_SANDBOX);
    expect(frame?.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(frame?.getAttribute('title')).toBe('一条新闻');
  });

  it('没有链接文字时用 host 当标题', () => {
    const view = render({ url: 'https://example.com/x' });
    expect(view.query('.dsh-invest-page-title')?.textContent).toBe('example.com');
  });

  it('back 交给页面栈', () => {
    const back = vi.fn();
    const view = render({ url: 'https://example.com/x' }, back);
    (view.query('.dsh-invest-page-back') as HTMLButtonElement | null)?.click();
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('「在浏览器打开」无视偏好直接开系统浏览器（不会递归压第二页）', () => {
    const inApp = vi.fn(() => true);
    installExternalLinkTargets({ inApp });
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const view = render({ url: 'https://example.com/x', title: 'X' });
    const button = [...view.queryAll('button')].find((one) => one.textContent === 'browserPage.openExternal') as
      HTMLButtonElement | undefined;
    expect(button).toBeDefined();
    button?.click();
    expect(open).toHaveBeenCalledWith('https://example.com/x', '_blank', 'noopener,noreferrer');
    expect(inApp).not.toHaveBeenCalled();
  });
});
