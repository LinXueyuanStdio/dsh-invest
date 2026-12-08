/**
 * 导航「自选」悬停浮层:分组列表、计数、选中态、切组与失败重试。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import type { WatchlistDocument } from 'dsh-invest/client/service';
import { NavGroupsPopover } from '../../src/client/components/nav-groups-popover.tsx';
import { createWatchlistNavGroups } from '../../src/client/nav-groups.ts';
import { DICT_EN, fallbackTranslate } from '../../src/client/i18n.ts';
import { GROUP_ALL } from '../../src/client/query.ts';
import { flush, mount } from './helpers/kit.ts';

const t = fallbackTranslate;

/** 一份两层的分组文档。 */
function baseDocument(): WatchlistDocument {
  return {
    schemaVersion: 3,
    revision: 1,
    createdAt: 1,
    updatedAt: 1,
    groups: [
      { id: 'g1', name: '核心', parentId: null, order: 0 },
      { id: 'g2', name: '科技', parentId: null, order: 1 },
      { id: 'g3', name: '半导体', parentId: 'g2', order: 0 },
    ],
    items: [
      { id: 'i-0', venue: 'cn', ticker: '0', groupId: 'g1', order: 0, addedAt: 1 },
      { id: 'i-1', venue: 'cn', ticker: '1', groupId: 'g2', order: 0, addedAt: 1 },
      { id: 'i-2', venue: 'cn', ticker: '2', groupId: 'g2', order: 1, addedAt: 1 },
      { id: 'i-3', venue: 'cn', ticker: '3', groupId: 'g3', order: 0, addedAt: 1 },
      { id: 'i-4', venue: 'cn', ticker: '4', groupId: 'g3', order: 1, addedAt: 1 },
      { id: 'i-5', venue: 'cn', ticker: '5', groupId: 'g3', order: 2, addedAt: 1 },
    ],
  };
}

/** 一个只回自选文档的 fetch。 */
function stubFetch(document: WatchlistDocument = baseDocument()) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const fetch = vi.fn(async (url: string, init?: { headers?: Record<string, string> }) => {
    calls.push({ url, headers: init?.headers ?? {} });
    return {
      ok: true,
      status: 200,
      json: async () => ({ document, revision: document.revision ?? 1, source: 'file' }),
    };
  });
  vi.stubGlobal('fetch', fetch);
  return { fetch, calls };
}

/** 渲染浮层。 */
function render(options: {
  document?: WatchlistDocument;
  active?: boolean;
  sessionId?: string;
  workspace?: string;
  groups?: ReturnType<typeof createWatchlistNavGroups>;
} = {}) {
  const groups = options.groups ?? createWatchlistNavGroups();
  const close = vi.fn();
  const navigate = vi.fn();
  const view = mount(createElement(NavGroupsPopover, {
    t,
    active: options.active ?? false,
    close,
    navigate,
    groups,
    ...(options.sessionId === undefined ? {} : { sessionId: options.sessionId }),
    ...(options.workspace === undefined ? {} : { workspace: options.workspace }),
  }));
  return { view, groups, close, navigate };
}

/** 行文本。 */
function rowText(view: ReturnType<typeof mount>): string[] {
  return view.queryAll('.dsh-invest-nav-popover-item').map((one) => one.textContent ?? '');
}

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('导航自选浮层', () => {
  it('按分组树列出「全部」与各组,计数含子分组', async () => {
    const { calls } = stubFetch();
    const { view } = render();
    await flush(() => { /* 等读取 */ });

    expect(calls[0]?.url).toContain('/dsh-invest/watchlist');
    expect(calls[0]?.url).toContain('scope=global');
    expect(view.queryAll('.dsh-invest-nav-popover-item').map((one) => one.getAttribute('data-group-id')))
      .toEqual(['__all__', 'g1', 'g2', 'g3']);
    expect(rowText(view)).toEqual([
      `${DICT_EN['group.all']}6 symbols`,
      '核心1 symbols',
      '科技5 symbols',
      '半导体3 symbols',
    ]);
    // 子分组缩进,层级不丢。
    expect((view.query('[data-group-id="g3"]') as HTMLElement).style.paddingLeft).toBe('21px');
    view.unmount();
  });

  it('自选页已经交过分组时直接画,不再发请求', async () => {
    const { fetch } = stubFetch();
    const groups = createWatchlistNavGroups();
    groups.publishGroups({
      groups: [
        { id: 'g1', name: '核心', parentId: null, order: 0 },
        { id: 'g2', name: '科技', parentId: null, order: 1 },
      ],
      stats: new Map([
        [GROUP_ALL, { count: 2 }],
        ['g1', { count: 1 }],
        ['g2', { count: 1 }],
      ]),
    });
    const { view } = render({ groups });
    await flush(() => { /* 不需要等 */ });
    expect(fetch).not.toHaveBeenCalled();
    expect(view.queryAll('.dsh-invest-nav-popover-item').map((one) => one.getAttribute('data-group-id')))
      .toEqual(['__all__', 'g1', 'g2']);
    view.unmount();
  });

  it('有会话时按工作区那份读', async () => {
    const { calls } = stubFetch();
    const { view } = render({ sessionId: 's-1', workspace: '/w' });
    await flush(() => { /* 等读取 */ });
    expect(calls[0]?.url).not.toContain('scope=global');
    expect(calls[0]?.headers['x-dsh-invest-session']).toBe('s-1');
    expect(calls[0]?.headers['x-dsh-invest-workspace']).toBe('/w');
    view.unmount();
  });

  it('点一行:请求切组、切页并关闭浮层', async () => {
    stubFetch();
    const { view, groups, close, navigate } = render();
    await flush(() => { /* 等读取 */ });
    await flush(() => {
      view.query('[data-group-id="g2"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(groups.activeGroup()).toBe('g2');
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    expect(groups.consume()).toBe('g2');
    view.unmount();
  });

  it('已经在自选页时只切组,不再切页', async () => {
    stubFetch();
    const { view, navigate } = render({ active: true });
    await flush(() => { /* 等读取 */ });
    await flush(() => {
      view.query('[data-group-id="g1"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(navigate).not.toHaveBeenCalled();
    view.unmount();
  });

  it('选中态来自自选页的回报', async () => {
    stubFetch();
    const groups = createWatchlistNavGroups();
    groups.publishActive('g2');
    const { view } = render({ groups });
    await flush(() => { /* 等读取 */ });
    expect(view.query('[data-group-id="g2"]')?.getAttribute('aria-current')).toBe('true');
    expect(view.query('[data-group-id="g2"] .dsh-invest-nav-popover-check')).not.toBeNull();
    expect(view.query('[data-group-id="g1"]')?.getAttribute('aria-current')).toBeNull();
    view.unmount();
  });

  it('只有一个分组时不单独画「全部」', async () => {
    stubFetch({
      ...baseDocument(),
      groups: [{ id: 'g1', name: '核心', parentId: null, order: 0 }],
      items: [{ id: 'i-0', venue: 'cn', ticker: '0', groupId: 'g1', order: 0, addedAt: 1 }],
    });
    const groups = createWatchlistNavGroups();
    groups.publishActive('g1');
    const { view } = render({ groups });
    await flush(() => { /* 等读取 */ });
    expect(view.queryAll('.dsh-invest-nav-popover-item').map((one) => one.getAttribute('data-group-id')))
      .toEqual(['g1']);
    expect(view.query('[data-group-id="g1"]')?.getAttribute('aria-current')).toBe('true');
    view.unmount();
  });

  it('读取失败给可重试的说明;重试成功后画出列表', async () => {
    let attempts = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      attempts += 1;
      if (attempts === 1) {
        return {
          ok: false,
          status: 500,
          json: async () => ({ code: 'read-failed', message: '自选文件损坏' }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ document: baseDocument(), revision: 1, source: 'file' }),
      };
    }));
    const { view } = render();
    await flush(() => { /* 等失败 */ });
    expect(view.text()).toContain(t('nav.groupsFailed'));
    expect(view.text()).toContain('自选文件损坏');

    await flush(() => {
      view.query('.dsh-invest-nav-popover-retry')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(view.queryAll('.dsh-invest-nav-popover-item')).toHaveLength(4);
    view.unmount();
  });
});
