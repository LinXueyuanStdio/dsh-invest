/**
 * Trending(热榜)面板与整页:两段数据态、行排版、查看更多与页面栈里的完整榜单。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import type { InvestDataApi, PageRenderProps } from 'dsh-invest/client/service';
import { makeHotPage, type HotPageParams } from '../../src/client/hot-page.tsx';
import { makeTrendingPanel } from '../../src/client/trending-panel.tsx';
import { parseHot, summaryAddsInfo } from '../../src/client/dataset-rows.ts';
import { createLocaleSource, DICT_EN } from '../../src/client/i18n.ts';
import { flush, mount, settle, type Mounted } from './helpers/kit.ts';

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

interface Handler {
  readonly onData: (event: { readonly data: unknown; readonly asOf: number }) => void;
  readonly onError?: (error: unknown) => void;
}

interface FakeData {
  readonly api: InvestDataApi;
  readonly subscribe: ReturnType<typeof vi.fn>;
  emit(dataset: string, data: unknown): void;
  emitError(dataset: string, error: unknown): void;
}

/** 一份只有推送的数据面替身。 */
function makeData(): FakeData {
  const handlers = new Map<string, Set<Handler>>();
  const subscribe = vi.fn((
    dataset: string,
    _params: unknown,
    onData: Handler['onData'],
    onError?: (error: unknown) => void,
  ) => {
    const entry: Handler = { onData, ...(onError === undefined ? {} : { onError }) };
    const set = handlers.get(dataset) ?? new Set<Handler>();
    handlers.set(dataset, set);
    set.add(entry);
    return () => { set.delete(entry); };
  });
  return {
    api: {
      subscribe: subscribe as unknown as InvestDataApi['subscribe'],
      refresh: vi.fn() as unknown as InvestDataApi['refresh'],
      peek: vi.fn(),
      status: () => 'live' as const,
    },
    subscribe,
    emit(dataset, data) {
      for (const entry of [...(handlers.get(dataset) ?? [])]) entry.onData({ data, asOf: Date.now() });
    },
    emitError(dataset, error) {
      for (const entry of [...(handlers.get(dataset) ?? [])]) entry.onError?.(error);
    },
  };
}

/** 一份人气榜载荷。 */
function hotPayload(): unknown {
  return {
    period: 'day',
    items: [
      {
        ticker: '002242',
        name: '九阳股份',
        rank: 1,
        changePct: -7.21,
        reason: '此前涨幅较大+小家电板块下跌',
        concepts: ['净水概念', '绿色电力'],
        tag: '持续上榜',
        rankChange: 2,
      },
      {
        ticker: '600410',
        name: '华胜天成',
        rank: 2,
        changePct: 3.71,
        concepts: ['云计算'],
        tag: '6天3板',
      },
      { ticker: '000530', name: '冰山冷热', rank: 3, changePct: 10.01 },
    ],
  };
}

/** 一份快讯载荷。 */
function wirePayload(): unknown {
  return {
    items: [
      {
        id: 'n1',
        title: '恐慌指数升破 32 点',
        time: '2026-11-21 03:41:00',
        summary: '恐慌指数升破 32 点',
        url: 'https://example.test/n1',
      },
      {
        id: 'n2',
        title: '美联储理事库克讲话',
        time: '2026-11-21 03:36:00',
        summary: '库克表示当前金融条件过于宽松',
        url: 'https://example.test/n2',
      },
    ],
  };
}

/** 挂载一个 Trending 面板。 */
function renderPanel(deps: { data: InvestDataApi; openMore?: () => void }, active = true): Mounted {
  const Panel = makeTrendingPanel({
    data: deps.data,
    localeSource: createLocaleSource(),
    ...(deps.openMore === undefined ? {} : { openMore: deps.openMore }),
  });
  mounted = mount(createElement(Panel, { active, search: '', locale: 'en' }));
  return mounted;
}

/** 挂载整页榜单。 */
function renderPage(data: InvestDataApi, back = vi.fn()): Mounted {
  const Page = makeHotPage({ data, localeSource: createLocaleSource() });
  const props = {
    params: {},
    back,
    t: (key: string) => key,
    locale: 'en',
  } as unknown as PageRenderProps<HotPageParams>;
  mounted = mount(createElement(Page, props));
  return mounted;
}

describe('热榜解析', () => {
  it('按名次排序,缺代码/名称的行跳过,其余字段原样保留', () => {
    const rows = parseHot({
      items: [
        { ticker: '000530', name: '第三', rank: 3 },
        { ticker: '', name: '缺代码', rank: 1 },
        { ticker: '002242', name: '第一', rank: 1, changePct: 1.2, rankChange: 2, concepts: ['a', 'b'], tag: '首板' },
        { name: '缺代码2', rank: 2 },
        { ticker: '600410', name: '第二', rank: 2, reason: '归因' },
      ],
    });
    expect(rows.map((row) => row.ticker)).toEqual(['002242', '600410', '000530']);
    expect(rows[0]).toMatchObject({ rankChange: 2, tag: '首板', concepts: ['a', 'b'] });
    expect(rows[1]?.reason).toBe('归因');
    // 缺的字段不拿 0 顶替。
    expect(rows[2]?.changePct).toBeUndefined();
  });

  it('与标题重复的摘要不再画第二遍', () => {
    expect(summaryAddsInfo('恐慌指数升破 32 点。', '恐慌指数升破 32 点')).toBe(false);
    expect(summaryAddsInfo('标题', '另一个完全不同的摘要')).toBe(true);
    expect(summaryAddsInfo('标题', undefined)).toBe(false);
  });
});

describe('热榜面板', () => {
  it('先画骨架,再画两段内容;摘要重复时不画第二行', async () => {
    const fake = makeData();
    const view = renderPanel({ data: fake.api });
    expect(view.queryAll('.dsh-invest-viben-trending-skel').length).toBeGreaterThan(0);
    expect(view.text()).toContain(DICT_EN['trending.loading']);
    await flush(() => {
      fake.emit('ths:hot-list', hotPayload());
      fake.emit('eastmoney:flash', wirePayload());
    });
    await settle();
    // 榜单:前三名有层级,行里有名称、代码、归因;涨跌幅按方向着色。
    expect(view.queryAll('.dsh-invest-viben-trending-row')).toHaveLength(3);
    expect(view.queryAll('.dsh-invest-viben-trending-rank[data-tier="top"]')).toHaveLength(3);
    expect(view.text()).toContain('九阳股份');
    expect(view.text()).toContain('002242');
    expect(view.text()).toContain('此前涨幅较大+小家电板块下跌');
    expect(view.query('.dsh-invest-viben-trending-pct.is-down')?.textContent).toBe('-7.21%');
    expect(view.query('.dsh-invest-viben-trending-pct.is-up')?.textContent).toBe('+3.71%');
    // 快讯:标题是链接;第 1 条的摘要与标题重复,只留第 2 条的摘要。
    const links = view.queryAll('.dsh-invest-viben-trending-wire-link');
    expect(links).toHaveLength(2);
    expect(links[0]?.getAttribute('href')).toBe('https://example.test/n1');
    expect(view.text()).toContain('03:41');
    expect(view.queryAll('.dsh-invest-viben-trending-wire-summary')).toHaveLength(1);
    expect(view.text()).toContain('库克表示当前金融条件过于宽松');
  });

  it('查看更多只在有页面入口时出现,点了就打开整页', async () => {
    const fake = makeData();
    const openMore = vi.fn();
    const view = renderPanel({ data: fake.api, openMore });
    await flush(() => { fake.emit('ths:hot-list', hotPayload()); });
    await settle();
    const more = view.query('[data-testid="trending-more"]') as HTMLElement | null;
    expect(more?.textContent).toContain(DICT_EN['trending.more']);
    await flush(() => { more?.click(); });
    expect(openMore).toHaveBeenCalledTimes(1);

    // 没有页面栈时不画入口。
    view.unmount();
    mounted = undefined;
    const plain = renderPanel({ data: fake.api });
    await flush(() => { fake.emit('ths:hot-list', hotPayload()); });
    await settle();
    expect(plain.query('[data-testid="trending-more"]')).toBeNull();
  });

  it('一段失败不拖垮另一段;失败时不画「查看更多」;重试后恢复', async () => {
    const fake = makeData();
    const view = renderPanel({ data: fake.api, openMore: vi.fn() });
    await flush(() => {
      fake.emit('eastmoney:flash', wirePayload());
      fake.emitError('ths:hot-list', new Error('boom'));
    });
    await settle();
    expect(view.query('[data-testid="trending-hot"]')?.textContent).toContain(DICT_EN['trending.unavailable']);
    expect(view.query('[data-testid="trending-wire"]')?.textContent).toContain('恐慌指数升破 32 点');
    expect(view.query('[data-testid="trending-more"]')).toBeNull();
    const retry = view.query('[data-testid="trending-hot"] .dsh-invest-viben-trending-retry') as HTMLElement | null;
    expect(retry).not.toBeNull();
    await flush(() => { retry?.click(); });
    await flush(() => { fake.emit('ths:hot-list', hotPayload()); });
    await settle();
    expect(view.text()).toContain('九阳股份');
  });

  it('非当前 tab 不订阅,切回来才订阅', async () => {
    const fake = makeData();
    const view = renderPanel({ data: fake.api }, false);
    expect(fake.subscribe).not.toHaveBeenCalled();
    view.rerender(createElement(makeTrendingPanel({
      data: fake.api,
      localeSource: createLocaleSource(),
    }), { active: true, search: '', locale: 'en' }));
    await flush();
    expect(fake.subscribe).toHaveBeenCalledTimes(2);
  });
});

describe('热榜整页', () => {
  it('画出完整榜单:标题、名次变化、标签与归因;back 交回页面栈', async () => {
    const fake = makeData();
    const back = vi.fn();
    const view = renderPage(fake.api, back);
    await flush(() => { fake.emit('ths:hot-list', hotPayload()); });
    await settle();
    expect(view.text()).toContain(DICT_EN['trending.hotPage.title']);
    expect(view.text()).toContain(DICT_EN['trending.hotPage.subtitle']);
    expect(view.queryAll('.dsh-invest-viben-page-row')).toHaveLength(3);
    expect(view.text()).toContain('持续上榜');
    // 有归因时归因优先;没有归因的行退回概念标签。
    expect(view.text()).toContain('此前涨幅较大+小家电板块下跌');
    expect(view.text()).toContain('云计算');
    // 排名变化有可读的 aria 文案,不只是箭头。
    const delta = view.query('.dsh-invest-viben-page-delta');
    expect(delta?.textContent).toBe('↑2');
    expect(delta?.getAttribute('aria-label')).toBe(DICT_EN['trending.rank.up'].replace('{count}', '2'));
    const button = view.query('.dsh-invest-viben-page-back') as HTMLElement | null;
    await flush(() => { button?.click(); });
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('整页向 dataset 要 50 行,面板只要 10 行', async () => {
    const fake = makeData();
    renderPage(fake.api);
    await flush();
    const pageParams = fake.subscribe.mock.calls[0]?.[1] as { limit?: number; period?: string };
    expect(pageParams).toMatchObject({ limit: 50, period: 'day' });
    mounted?.unmount();
    mounted = undefined;

    const panelFake = makeData();
    renderPanel({ data: panelFake.api });
    await flush();
    const panelParams = panelFake.subscribe.mock.calls[0]?.[1] as { limit?: number };
    expect(panelParams.limit).toBe(10);
  });
});
