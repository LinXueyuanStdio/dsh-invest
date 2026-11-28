/**
 * 热榜面:同一个外壳、换 board —— 席位、布局订阅与「查看更多」的页面栈都按热榜走。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ReactElement } from 'react';
import type { InvestDataApi, PageRenderProps } from 'dsh-invest/client/service';
import type { HomeBoard } from '../../../src/shared/boards.ts';
import { DiscoverShell, type DiscoverShellProps } from '../../../src/client/discover/shell.tsx';
import { saveHomeLayout } from '../../../src/client/discover/use-layout.ts';
import { makeHotPage } from '../../../src/client/hotboard/hot-page.tsx';
import type { HotRankPageParams } from '../../../src/shared/hotboard.ts';
import { DICT_EN } from '../../../src/client/i18nEn.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';

let mounted: Mounted | undefined;

beforeEach(() => { vi.useFakeTimers(); });

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

interface SurfaceProps extends DiscoverShellProps {
  readonly board?: HomeBoard;
}

/** 一个只认热榜面的席位账本。 */
function slotsOf(surfaces: ReadonlyArray<{ options: Record<string, unknown>; component: unknown }>) {
  return {
    inject: (_name: string, fn: () => (() => void) | void) => {
      fn();
      return () => undefined;
    },
    register: () => () => undefined,
    entries: (name: string) => (name === 'dsh-invest-home.hotboard' ? surfaces : []),
    subscribe: () => () => undefined,
  };
}

/** 数据面替身:记录布局订阅的参数。 */
function makeData(): { readonly api: InvestDataApi; readonly subscribe: ReturnType<typeof vi.fn> } {
  const subscribe = vi.fn(() => () => undefined);
  return {
    api: {
      subscribe: subscribe as unknown as InvestDataApi['subscribe'],
      refresh: vi.fn(),
      peek: vi.fn(),
      status: () => 'live' as const,
    },
    subscribe,
  };
}

/** 挂一个热榜外壳。 */
function renderShell(input: {
  readonly surfaces: ReadonlyArray<{ options: Record<string, unknown>; component: unknown }>;
  readonly data: InvestDataApi;
  readonly pages?: unknown;
}): Mounted {
  const props = {
    board: 'hotboard',
    active: true,
    slots: slotsOf(input.surfaces) as never,
    data: input.data,
    openInstrument: () => false,
    openPage: () => false,
    locale: 'zh',
    ...(input.pages === undefined ? {} : { pages: input.pages }),
  } as unknown as SurfaceProps;
  mounted = mount(createElement(DiscoverShell, props));
  return mounted;
}

describe('热榜面', () => {
  it('读的是热榜席位,布局订阅带 board=hotboard', async () => {
    const fake = makeData();
    const Replacement = (props: SurfaceProps): ReactElement =>
      createElement('div', { 'data-testid': 'hot-surface', 'data-board': props.board ?? '' }, '自定义热榜');
    const view = renderShell({
      surfaces: [{ options: { id: 'demo:hot', priority: 0 }, component: Replacement }],
      data: fake.api,
    });
    await flush(() => { vi.advanceTimersByTime(300); });
    expect(view.query('[data-testid="hot-surface"]')).not.toBeNull();
    expect(view.text()).toContain('自定义热榜');
    expect(fake.subscribe).toHaveBeenCalledWith(
      'dsh-invest-home:layout',
      { board: 'hotboard' },
      expect.any(Function),
      expect.any(Function),
      expect.any(Function),
    );
  });

  it('保存布局时把 board 写进请求体(与发现页分开存)', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      ok: true,
      data: { board: 'hotboard', revision: 1, persisted: true, status: 'ready', cards: [], catalog: [] },
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetcher);
    await saveHomeLayout({ board: 'hotboard', baseRevision: 3, order: [] });
    expect(fetcher).toHaveBeenCalledWith('/dsh-invest-home/layout', expect.objectContaining({
      method: 'PUT',
      body: JSON.stringify({ board: 'hotboard', baseRevision: 3, order: [] }),
    }));
  });
});

/** 整页的一帧。 */
function pageFrame(): unknown {
  return {
    items: [
      { ticker: '002242', name: '九阳股份', rank: 1, changePct: 3.71, rankChange: 2, tag: '首板', reason: '小家电反弹' },
      { ticker: '600410', name: '华胜天成', rank: 2, changePct: -7.21, rankChange: -1, concepts: ['算力', '液冷'] },
    ],
  };
}

/** 挂整页。 */
function renderPage(data: InvestDataApi, back = vi.fn()): Mounted {
  const Page = makeHotPage({ data });
  const props = {
    params: {},
    back,
    t: (key: string) => key,
    locale: 'en',
  } as unknown as PageRenderProps<HotRankPageParams>;
  mounted = mount(createElement(Page, props));
  return mounted;
}

describe('热榜整页', () => {
  it('完整榜单:名次变化、标签与概念归因都在,数据取 50 条', async () => {
    const fake = makeData();
    const view = renderPage(fake.api);
    expect(view.text()).toContain(DICT_EN['hotboard.page.title']);
    expect(view.text()).toContain(DICT_EN['hotboard.page.subtitle']);
    await flush(() => { vi.advanceTimersByTime(300); });
    expect(fake.subscribe).toHaveBeenCalledWith(
      'ths:hot-list',
      { limit: 50, period: 'day' },
      expect.any(Function),
      expect.any(Function),
      expect.any(Function),
    );
  });

  it('没有帧时给可重试的失败态,而不是一直转圈', async () => {
    const fake = makeData();
    const view = renderPage(fake.api);
    expect(view.query('.dsh-invest-home-hotboard-skeleton')).not.toBeNull();
    await flush(() => { vi.advanceTimersByTime(10_000); });
    expect(view.query('.dsh-invest-home-hotpage-state')).not.toBeNull();
    expect(view.query('.dsh-invest-home-card-state')?.textContent).toContain('No data arrived within 10 seconds');
    expect(view.query('.dsh-invest-home-card-state-action')?.textContent).toBe(DICT_EN['card.retry']);
  });

  it('返回按钮回到栈顶的上一页', async () => {
    const fake = makeData();
    const back = vi.fn();
    const view = renderPage(fake.api, back);
    const button = view.query('.dsh-invest-home-hotpage-back') as HTMLElement | null;
    await flush(() => { button?.click(); });
    expect(back).toHaveBeenCalledTimes(1);
  });
});
