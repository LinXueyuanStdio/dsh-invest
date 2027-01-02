import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ReactElement } from 'react';
import type { DatasetEvent, InvestDataApi } from 'dsh-invest/client/service';
import { RankingPanel } from '../../../src/client/rankings/panel.tsx';
import { homeRankingBuiltins } from '../../../src/client/rankings/builtin.ts';
import type { RankingEntry, RankingPanelComponent, RankingPanelProps } from '../../../src/client/rankings/types.ts';
import { DICT_ZH } from '../../../src/client/i18nZh.ts';
import type { HomeRankingView } from '../../../src/shared/rankings.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.restoreAllMocks();
});

class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = [];
  readonly observe = vi.fn();
  readonly disconnect = vi.fn();
  private readonly callback: IntersectionObserverCallback;
  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
    FakeIntersectionObserver.instances.push(this);
  }
  trigger(): void {
    this.callback([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
}

const ENTRY: RankingEntry = {
  id: 'demo:rows',
  scene: 'home:ranking:demo.rows',
  label: { zh: '涨幅', en: 'Gainers' },
  category: 'a-share',
  itemsPath: 'items',
  row: { idPath: 'id', namePath: 'name' },
  columns: [{ key: 'c', label: { zh: '涨跌', en: 'Change' }, path: 'changePct', kind: 'percent', tone: 'change' }],
  instrumentOf: (row) => ({ id: `inst:${String(row['id'])}`, target: { venue: 'inst', ticker: String(row['id']) }, name: String(row['name']) }),
};

const COMPONENT: RankingPanelComponent = Object.assign(
  (props: RankingPanelProps) => props.renderDefault(),
  { ranking: ENTRY },
);

interface Fake {
  readonly api: InvestDataApi;
  readonly subscribe: ReturnType<typeof vi.fn>;
  readonly subscribeScene: ReturnType<typeof vi.fn>;
  readonly off: ReturnType<typeof vi.fn>;
  emit(data: unknown): void;
  fail(error: unknown): void;
}

function makeData(options: {
  readonly peek?: (dataset: string, params: unknown) => DatasetEvent | undefined;
  readonly peekScene?: (dataset: string, params: unknown) => DatasetEvent | undefined;
} = {}): Fake {
  let onData: ((event: { data: unknown; asOf: number }) => void) | undefined;
  let onError: ((error: unknown) => void) | undefined;
  const off = vi.fn();
  const recorder = () =>
    vi.fn((_d: string, _p: unknown, next: typeof onData, error?: typeof onError) => {
      onData = next;
      onError = error;
      return off;
    });
  const subscribe = recorder();
  const subscribeScene = recorder();
  return {
    api: {
      subscribe: subscribe as unknown as InvestDataApi['subscribe'],
      refresh: vi.fn(),
      peek: vi.fn(options.peek ?? (() => undefined)),
      ready: async (): Promise<void> => {},
      scene: {
        subscribe: subscribeScene as unknown as InvestDataApi['subscribe'],
        refresh: vi.fn(),
        peek: vi.fn(options.peekScene ?? (() => undefined)),
      },
      status: () => 'live' as const,
    },
    subscribe,
    subscribeScene,
    off,
    emit(data) { onData?.({ data, asOf: Date.now() }); },
    fail(error) { onError?.(error); },
  };
}

function render(fake: Fake, options: {
  readonly entry?: RankingEntry;
  readonly component?: RankingPanelComponent;
  readonly openInstrument?: (id: string, template?: string, name?: string) => void;
  readonly view?: HomeRankingView;
} = {}): Mounted {
  return mount(createElement(RankingPanel, {
    entry: options.entry ?? ENTRY,
    component: options.component ?? COMPONENT,
    pageActive: true,
    categoryActive: true,
    locale: 'zh',
    data: fake.api,
    ...(options.view === undefined ? {} : { view: options.view }),
    openInstrument: (options.openInstrument ?? (() => undefined)) as never,
  }));
}

describe('榜单面板', () => {
  beforeEach(() => {
    FakeIntersectionObserver.instances = [];
    (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = FakeIntersectionObserver;
  });

  it('最新的短榜显示名次、名称和涨跌，不挂状态栏', async () => {
    const fake = makeData();
    mounted = render(fake);
    await flush(() => {
      fake.emit({ items: [
        { id: 'a', name: '九阳股份', changePct: 3.7 },
        { id: 'b', name: '华胜天成', changePct: -1.2 },
      ] });
    });
    expect(mounted.queryAll('.dsh-invest-home-ranking-row')).toHaveLength(2);
    expect(mounted.text()).toContain('九阳股份');
    expect(mounted.text()).toContain('+3.70%');
    expect(mounted.query('.dsh-invest-home-ranking-foot')).toBeNull();
  });

  it('行点击走 openInstrument', async () => {
    const fake = makeData();
    const open = vi.fn();
    mounted = render(fake, { openInstrument: open });
    await flush(() => { fake.emit({ items: [{ id: 'a', name: 'A', changePct: 1 }] }); });
    (mounted.query('.dsh-invest-home-ranking-row') as HTMLElement).click();
    expect(open).toHaveBeenCalledWith({ venue: 'inst', ticker: 'a' }, undefined, 'A');
  });

  it('人气榜从旧快照到实时帧，缺名称和价格也能点击打开行情', async () => {
    const hot = homeRankingBuiltins().find(one => one.entry.id === 'dsh-invest-home:ths-hot')!;
    const fake = makeData({
      peekScene: () => ({ data: { items: [{ ticker: '601360', rank: 1 }] }, asOf: 1, stale: true }),
    });
    const open = vi.fn();
    mounted = render(fake, { ...hot, openInstrument: open });
    await flush(() => undefined);
    (mounted.query('.dsh-invest-home-ranking-row') as HTMLElement).click();
    expect(open).toHaveBeenLastCalledWith({ venue: 'tencent', ticker: 'sh601360' }, undefined, undefined);
    await flush(() => { fake.emit({ items: [{ ticker: '000938', market: 'sz', rank: 1 }] }); });
    (mounted.query('.dsh-invest-home-ranking-row') as HTMLElement).click();
    expect(open).toHaveBeenLastCalledWith({ venue: 'tencent', ticker: 'sz000938' }, undefined, undefined);
  });

  it('没有标的映射的行不是按钮,也不画成可点', async () => {
    const fake = makeData();
    const plain: RankingEntry = { ...ENTRY, instrumentOf: undefined };
    mounted = render(fake, { entry: plain });
    await flush(() => { fake.emit({ items: [{ id: 'a', name: 'A', changePct: 1 }] }); });
    expect(mounted.queryAll('button.dsh-invest-home-ranking-row')).toHaveLength(0);
    expect(mounted.query('li.dsh-invest-home-ranking-row[data-static="true"]')).not.toBeNull();
  });

  it('首帧未到时画骨架，不画空列表', () => {
    const fake = makeData();
    mounted = render(fake);
    expect(mounted.query('.dsh-invest-home-ranking-skeleton')).not.toBeNull();
    expect(mounted.text()).toContain(DICT_ZH['ranking.loading']);
  });

  it('失败且有重试', async () => {
    const fake = makeData();
    mounted = render(fake);
    await flush(() => { fake.fail(new Error('上游限速')); });
    expect(mounted.text()).toContain('上游限速');
    expect(mounted.text()).toContain(DICT_ZH['card.retry']);
    await flush(() => { (mounted!.query('.dsh-invest-home-ranking-retry') as HTMLElement).click(); });
    expect(fake.api.scene.refresh).toHaveBeenCalledTimes(1);
    expect(fake.subscribeScene).toHaveBeenCalledTimes(1);
  });

  it('行标识丢失可重试，有数据后再失败保留旧行并提示', async () => {
    const fake = makeData();
    mounted = render(fake);
    await flush(() => fake.emit({ items: [{ ticker: 'bad' }] }));
    expect(mounted.query('[role="alert"]')?.textContent).toContain('榜单数据格式异常');
    expect(mounted.text()).not.toContain(DICT_ZH['ranking.noData']);
    await flush(() => { (mounted!.query('.dsh-invest-home-ranking-retry') as HTMLElement).click(); });
    expect(fake.api.scene.refresh).toHaveBeenCalledOnce();
    await flush(() => fake.emit({ items: [{ id: 'a', name: '有效行' }] }));
    await flush(() => fake.emit({ items: [null] }));
    expect(mounted.text()).toContain('有效行');
    expect(mounted.text()).toContain(DICT_ZH['ranking.stale']);
    await flush(() => fake.emit({ items: [{ id: 'b', name: '新行' }] }));
    expect(mounted.text()).toContain('新行');
    expect(mounted.text()).not.toContain(DICT_ZH['ranking.stale']);
  });

  it('空数据说暂无数据', async () => {
    const fake = makeData();
    mounted = render(fake);
    await flush(() => { fake.emit({ items: [] }); });
    expect(mounted.text()).toContain(DICT_ZH['ranking.noData']);
  });

  it('载荷点名 unavailable 时说数据暂不可用', async () => {
    const fake = makeData();
    const entry: RankingEntry = {
      ...ENTRY,
      itemsPath: 'industry',
      unavailablePath: 'unavailable',
      section: 'industry',
    };
    const component: RankingPanelComponent = Object.assign(
      (props: RankingPanelProps) => props.renderDefault(),
      { ranking: entry },
    );
    mounted = render(fake, { entry, component });
    await flush(() => { fake.emit({ industry: [], unavailable: ['industry'] }); });
    expect(mounted.text()).toContain(DICT_ZH['ranking.unavailable']);
  });

  it('超过一段时先画一段，滚到底再补到全部', async () => {
    const fake = makeData();
    mounted = render(fake);
    await flush(() => {
      fake.emit({ items: Array.from({ length: 25 }, (_, index) => ({
        id: `s${index}`, name: `S${index}`, changePct: index,
      })) });
    });
    expect(mounted.queryAll('.dsh-invest-home-ranking-row')).toHaveLength(20);
    expect(mounted.text()).not.toContain(DICT_ZH['ranking.allLoaded'].replace('{count}', '25'));
    await flush(() => { FakeIntersectionObserver.instances.at(-1)?.trigger(); });
    expect(mounted.queryAll('.dsh-invest-home-ranking-row')).toHaveLength(25);
    expect(mounted.text()).toContain(DICT_ZH['ranking.allLoaded'].replace('{count}', '25'));
  });

  it('先吃持久层的旧数据，再被第一帧覆盖', async () => {
    const fake = makeData({
      peekScene: () => ({
        data: { items: [{ id: 'cached', name: '缓存行', changePct: 1.2 }] },
        // 本地墙钟时间：`clockOf` 按 getHours/getMinutes 渲染，写死 +08:00 的瞬间会在
        // UTC runner 上显示成 06:00。
        asOf: new Date(2026, 10, 28, 14, 0, 0).getTime(),
        stale: true,
      }),
    });
    mounted = render(fake);
    await flush(() => undefined);
    expect(mounted.text()).toContain('缓存行');
    const overlay = '.dsh-invest-home-ranking-sources .dsh-invest-home-card-status';
    expect(mounted.query(overlay + ' small')?.getAttribute('title')).toContain(DICT_ZH['ranking.cachedAt'].replace('{time}', '14:00'));
    expect(mounted.query('.dsh-invest-home-ranking-foot')).toBeNull();
    await flush(() => { (mounted!.query(overlay + ' button') as HTMLElement).click(); });
    expect(fake.api.scene.refresh).toHaveBeenCalledOnce();
    expect(mounted.text()).toContain('缓存行');
    await flush(() => { fake.emit({ items: [{ id: 'live', name: '实时行', changePct: 2 }] }); });
    expect(mounted.text()).toContain('实时行');
    expect(mounted.query(overlay)).toBeNull();
    expect(mounted.query('.dsh-invest-home-ranking-foot')).toBeNull();
    await flush(() => fake.fail({ code: 'upstream-error', message: '连接断开' }));
    expect(mounted.text()).toContain(DICT_ZH['ranking.stale']);
  });

  it('空数据的兼容列不画，剩下的列按优先级给唯一档位', async () => {
    const fake = makeData();
    const entry: RankingEntry = {
      ...ENTRY,
      columns: [
        { key: 'mainNet', label: { zh: '主力净额', en: 'Main net' }, path: 'mainNet', kind: 'money' },
        { key: 'netAmount', label: { zh: '净额', en: 'Net' }, path: 'netAmount', kind: 'money', tier: 'secondary' },
        { key: 'changePct', label: { zh: '涨跌', en: 'Change' }, path: 'changePct', kind: 'percent', tone: 'change', tier: 'secondary' },
      ],
    };
    mounted = render(fake, { entry });
    await flush(() => {
      fake.emit({ items: [{ id: 'a', name: 'A', netAmount: 1200, changePct: 1 }] });
    });
    const head = mounted.queryAll('.dsh-invest-home-ranking-head .dsh-invest-home-ranking-metric');
    expect(head.map((one) => one.textContent)).toEqual(['净额', '涨跌']);
    expect(head.map((one) => one.getAttribute('data-tier'))).toEqual(['primary', 'secondary']);
    const row = mounted.queryAll('.dsh-invest-home-ranking-row .dsh-invest-home-ranking-metric');
    expect(row.map((one) => one.getAttribute('data-col'))).toEqual(['netAmount', 'changePct']);
  });

  it('宿主视图把订阅切到场景身份', async () => {
    const fake = makeData();
    const view: HomeRankingView = {
      id: 'demo:rows',
      category: 'a-share',
      label: ENTRY.label,
      order: 10,
      itemsPath: 'items',
      dataset: { id: 'demo:rows', params: { limit: 100 } },
      available: true,
      resolved: { id: 'home:ranking:demo.rows', params: { limit: 5 }, via: 'scene' },
    };
    mounted = render(fake, { view });
    expect(fake.subscribeScene).toHaveBeenCalledWith('home:ranking:demo.rows', { limit: 5 }, expect.any(Function), expect.any(Function), expect.any(Function));
    expect(fake.subscribe).not.toHaveBeenCalled();
    await flush(() => { fake.emit({ items: [{ id: 'a', name: 'A', changePct: 1 }] }); });
    expect(mounted.text()).toContain('A');
  });
});
