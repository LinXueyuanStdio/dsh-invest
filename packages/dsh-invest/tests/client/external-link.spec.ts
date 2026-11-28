/**
 * 外部链接的打开策略（偏好 `externalLinkOpening`）。
 *
 * 钉的是三条行为：默认开到系统浏览器、`in-app` 时交给应用内落点、应用内落不下时
 * 退回系统浏览器 —— 以及点击拦截的边界（只拦普通左键、只拦 http(s)、只拦本工作台的
 * 链接）。边界比「能开」更容易写错，也更容易在用户那里表现为「点了没反应」。
 * @module tests/client/external-link
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyExternalLinkOpening,
  currentExternalLinkOpening,
  httpUrlOf,
  installExternalLinkClicks,
  installExternalLinkTargets,
  isSameOriginUrl,
  isWorkbenchLink,
  openExternalLink,
  openInSystemBrowser,
} from '../../src/client/external-link.ts';

let restore: (() => void) | undefined;

beforeEach(() => {
  applyExternalLinkOpening('browser');
});

afterEach(() => {
  restore?.();
  restore = undefined;
  installExternalLinkTargets(undefined);
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

/** 注入两条落点，返回可断言的替身。 */
function targets(): { inApp: ReturnType<typeof vi.fn>; external: ReturnType<typeof vi.fn> } {
  const inApp = vi.fn(() => true);
  const external = vi.fn();
  restore = installExternalLinkTargets({ inApp, external });
  return { inApp, external };
}

/** 在 body 里挂一个链接，可选包一层带 `dsh-invest-*` 类的祖先。 */
function anchor(href: string, text = '原文', insideWorkbench = true): HTMLAnchorElement {
  const host = document.createElement('div');
  if (insideWorkbench) host.className = 'dsh-invest-board';
  const link = document.createElement('a');
  link.setAttribute('href', href);
  link.setAttribute('target', '_blank');
  link.rel = 'noreferrer';
  link.textContent = text;
  host.appendChild(link);
  document.body.appendChild(host);
  return link;
}

/** 派发一次鼠标点击。 */
function click(link: Element, init: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init });
  link.dispatchEvent(event);
  return event;
}

describe('httpUrlOf', () => {
  it('只认绝对的 http(s) 地址', () => {
    expect(httpUrlOf('https://example.com/a?b=1#c')).toBe('https://example.com/a?b=1#c');
    expect(httpUrlOf('  http://example.com  ')).toBe('http://example.com');
    expect(httpUrlOf('mailto:a@example.com')).toBeUndefined();
    expect(httpUrlOf('file:///etc/passwd')).toBeUndefined();
    expect(httpUrlOf('dsh-resource://files/x')).toBeUndefined();
    expect(httpUrlOf('/relative')).toBeUndefined();
    expect(httpUrlOf('#top')).toBeUndefined();
    expect(httpUrlOf('')).toBeUndefined();
    expect(httpUrlOf(undefined)).toBeUndefined();
  });
});

describe('打开方式', () => {
  it('默认开到系统浏览器，且偏好值不认识时退回默认', () => {
    const { inApp, external } = targets();
    expect(currentExternalLinkOpening()).toBe('browser');
    openExternalLink('https://example.com/a', '标题');
    expect(inApp).not.toHaveBeenCalled();
    expect(external).toHaveBeenCalledWith('https://example.com/a');

    applyExternalLinkOpening('sidebar');
    expect(currentExternalLinkOpening()).toBe('browser');
    applyExternalLinkOpening(undefined);
    expect(currentExternalLinkOpening()).toBe('browser');
  });

  it('应用内打开把地址与标题交给落点，不再开系统浏览器', () => {
    const { inApp, external } = targets();
    applyExternalLinkOpening('in-app');
    openExternalLink('https://example.com/a', '标题');
    expect(inApp).toHaveBeenCalledWith('https://example.com/a', '标题');
    expect(external).not.toHaveBeenCalled();
  });

  it('应用内落点做不到时退回系统浏览器（点了没反应是最坏的失败）', () => {
    const inApp = vi.fn(() => false);
    const external = vi.fn();
    restore = installExternalLinkTargets({ inApp, external });
    applyExternalLinkOpening('in-app');
    openExternalLink('https://example.com/a');
    expect(inApp).toHaveBeenCalled();
    expect(external).toHaveBeenCalledWith('https://example.com/a');
  });

  it('非 http(s) 一律不处理', () => {
    const { inApp, external } = targets();
    applyExternalLinkOpening('in-app');
    openExternalLink('mailto:a@example.com');
    expect(inApp).not.toHaveBeenCalled();
    expect(external).not.toHaveBeenCalled();
  });

  it('「在浏览器打开」无视偏好，直接开系统浏览器', () => {
    const { inApp, external } = targets();
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    applyExternalLinkOpening('in-app');
    openInSystemBrowser('https://example.com/a');
    // 注入的 external 不参与这条动作：它的语义就是「换个地方」，不能递归。
    expect(inApp).not.toHaveBeenCalled();
    expect(external).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledWith('https://example.com/a', '_blank', 'noopener,noreferrer');
  });
});

describe('isSameOriginUrl', () => {
  it('同源/不同源/坏 origin 的判断', () => {
    expect(isSameOriginUrl('http://127.0.0.1:54847/chat', 'http://127.0.0.1:54847')).toBe(true);
    expect(isSameOriginUrl('https://example.com/a', 'http://127.0.0.1:54847')).toBe(false);
    expect(isSameOriginUrl('https://example.com/a', undefined)).toBe(false);
    expect(isSameOriginUrl('https://example.com/a', 'null')).toBe(false);
    expect(isSameOriginUrl('https://example.com/a', 'not an origin')).toBe(false);
  });
});

describe('点击拦截', () => {
  it('本工作台的 http 链接被接管：默认行为被取消，按偏好打开', () => {
    const { inApp, external } = targets();
    const off = installExternalLinkClicks();
    try {
      applyExternalLinkOpening('in-app');
      const link = anchor('https://example.com/news');
      const event = click(link);
      expect(event.defaultPrevented).toBe(true);
      expect(inApp).toHaveBeenCalledWith('https://example.com/news', '原文');
      expect(external).not.toHaveBeenCalled();
    } finally {
      off();
    }
  });

  it('弹窗内容挂在 body 下也认得出（祖先带 dsh-invest- 类名即可）', () => {
    const { inApp } = targets();
    const off = installExternalLinkClicks();
    try {
      applyExternalLinkOpening('in-app');
      const link = anchor('https://example.com/about', 'GitHub');
      expect(isWorkbenchLink(link)).toBe(true);
      click(link);
      expect(inApp).toHaveBeenCalledTimes(1);
    } finally {
      off();
    }
  });

  it('宿主自己的链接不抢：没有 dsh-invest- 祖先就不算我们的', () => {
    const off = installExternalLinkClicks();
    try {
      const ours = anchor('https://example.com/ours');
      const theirs = anchor('https://example.com/theirs', '宿主', false);
      expect(isWorkbenchLink(ours)).toBe(true);
      expect(isWorkbenchLink(theirs)).toBe(false);
      // 判据是同一个函数，这里直接断言它（点宿主链接会触发 jsdom 的导航噪音）。
      expect(isWorkbenchLink(theirs.parentElement!)).toBe(false);
    } finally {
      off();
    }
  });

  it('修饰键与中键留给浏览器：那是用户明确要「在外边开」的手势', () => {
    const { inApp, external } = targets();
    const off = installExternalLinkClicks();
    try {
      applyExternalLinkOpening('in-app');
      const link = anchor('https://example.com/a');
      for (const init of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
        const event = click(link, init);
        expect(event.defaultPrevented, JSON.stringify(init)).toBe(false);
      }
      expect(inApp).not.toHaveBeenCalled();
      expect(external).not.toHaveBeenCalled();
    } finally {
      off();
    }
  });

  it('同源链接原样放行（界面内部导航不归「外部链接」管）', () => {
    const { inApp, external } = targets();
    const off = installExternalLinkClicks({ selfOrigin: 'http://127.0.0.1:54847' });
    try {
      applyExternalLinkOpening('in-app');
      const link = anchor('http://127.0.0.1:54847/settings');
      const event = click(link);
      expect(event.defaultPrevented).toBe(false);
      expect(inApp).not.toHaveBeenCalled();
      expect(external).not.toHaveBeenCalled();
    } finally {
      off();
    }
  });

  it('相对地址按文档 base 解析后再判：解析成本应用 origin 的不拦', () => {
    const { inApp } = targets();
    const off = installExternalLinkClicks({ selfOrigin: window.location.origin });
    try {
      applyExternalLinkOpening('in-app');
      const link = anchor('/settings');
      const event = click(link);
      expect(event.defaultPrevented).toBe(false);
      expect(inApp).not.toHaveBeenCalled();
    } finally {
      off();
    }
  });

  it('非 http(s) 链接不碰', () => {
    const { inApp, external } = targets();
    const off = installExternalLinkClicks();
    try {
      applyExternalLinkOpening('in-app');
      const link = anchor('mailto:a@example.com');
      click(link);
      expect(inApp).not.toHaveBeenCalled();
      expect(external).not.toHaveBeenCalled();
    } finally {
      off();
    }
  });

  it('摘掉监听之后不再接管', () => {
    const { inApp } = targets();
    applyExternalLinkOpening('in-app');
    const off = installExternalLinkClicks();
    off();
    const link = anchor('https://example.com/a');
    const event = click(link);
    expect(event.defaultPrevented).toBe(false);
    expect(inApp).not.toHaveBeenCalled();
  });
});
