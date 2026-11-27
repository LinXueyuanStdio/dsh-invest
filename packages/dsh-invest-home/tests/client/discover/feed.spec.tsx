/**
 * 发现页 7×24 信息流:标题就是原文链接,没有原文地址时退回纯文本。
 *
 * @module tests/client/discover/feed
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import { DiscoverFeed } from '../../../src/client/discover/feed.tsx';
import { flush, mount, type Mounted } from '../helpers/kit.ts';

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
});

/** 订阅时立刻推一帧;其余方法用不到。 */
function dataOf(items: readonly unknown[]): InvestDataApi {
  return {
    subscribe: (_dataset: string, _params: unknown, onData: (frame: { readonly data: unknown }) => void) => {
      onData({ data: { items } });
      return () => undefined;
    },
  } as unknown as InvestDataApi;
}

describe('发现页信息流', () => {
  it('标题就是原文链接:新标签页打开,不再另挂「查看原文」', async () => {
    vi.useFakeTimers();
    mounted = mount(createElement(DiscoverFeed, {
      data: dataOf([{ id: 'n1', title: '快讯标题', time: '2026-11-20 09:30:00', url: 'https://example.com/n1' }]),
      active: true,
      locale: 'zh',
    }));
    await flush(() => { vi.advanceTimersByTime(300); });

    const title = mounted.query('.dsh-invest-home-feed-item-title a');
    expect(title?.getAttribute('href')).toBe('https://example.com/n1');
    expect(title?.getAttribute('target')).toBe('_blank');
    expect(title?.textContent).toBe('快讯标题');
    expect(mounted.query('.dsh-invest-home-feed-link')).toBeNull();
  });

  it('没有原文地址的行退回纯文本', async () => {
    vi.useFakeTimers();
    mounted = mount(createElement(DiscoverFeed, {
      data: dataOf([{ id: 'n2', title: '无链接快讯', time: '2026-11-20 09:31:00' }]),
      active: true,
    }));
    await flush(() => { vi.advanceTimersByTime(300); });

    expect(mounted.query('.dsh-invest-home-feed-item-title a')).toBeNull();
    expect(mounted.query('.dsh-invest-home-feed-item-title')?.textContent).toBe('无链接快讯');
  });
});
