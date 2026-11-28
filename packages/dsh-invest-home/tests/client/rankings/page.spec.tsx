import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ReactElement } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import { RankingPage } from '../../../src/client/rankings/page.tsx';
import type { RankingEntry, RankingPanelComponent, RankingPanelProps } from '../../../src/client/rankings/types.ts';
import { HOME_RANKINGS_SLOT } from '../../../src/client/constants.ts';
import { DICT_ZH } from '../../../src/client/i18nZh.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.restoreAllMocks();
});

function entry(id: string, category: string, order: number): RankingEntry {
  return {
    id,
    label: { zh: id, en: id },
    order,
    category,
    dataset: { id: `demo:${id}` },
    itemsPath: 'items',
    row: { idPath: 'id', namePath: 'name' },
    columns: [{ key: 'c', label: { zh: '涨跌', en: 'Change' }, path: 'changePct', kind: 'percent' }],
  };
}

function contribution(spec: RankingEntry): { options: Record<string, unknown>; component: RankingPanelComponent } {
  return {
    options: { id: spec.id, order: spec.order },
    component: Object.assign((props: RankingPanelProps): ReactElement => props.renderDefault(), { ranking: spec }),
  };
}

function makeSlots(entries: unknown[]): {
  readonly slots: {
    entries(name: string): unknown;
    subscribe(name: string, listener: () => void): () => void;
  };
  push(next: unknown): void;
} {
  const listeners = new Set<() => void>();
  return {
    slots: {
      entries: (name) => (name === HOME_RANKINGS_SLOT ? [...entries] : []),
      subscribe: (_name, listener) => {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
      },
    },
    push(next) {
      entries.push(next);
      for (const listener of [...listeners]) listener();
    },
  };
}

function makeData(): InvestDataApi {
  return {
    subscribe: ((dataset: string, _params: unknown, onData: (event: { data: unknown; asOf: number }) => void) => {
      onData({ data: { items: [{ id: `${dataset}-1`, name: dataset, changePct: 1 }] }, asOf: 1 });
      return () => undefined;
    }) as unknown as InvestDataApi['subscribe'],
    refresh: vi.fn(),
    peek: vi.fn(),
    status: () => 'live' as const,
  };
}

function render(slots: unknown, data: InvestDataApi = makeData()): Mounted {
  return mount(createElement(RankingPage, {
    slots: slots as never,
    data,
    active: true,
    locale: 'zh',
    openInstrument: () => undefined,
  }));
}

describe('榜单页', () => {
  it('两个类目出二级 tablist，切换后另一个面板可见', async () => {
    const host = makeSlots([
      contribution(entry('a', 'a-share', 10)),
      contribution(entry('e', 'etf', 10)),
    ]);
    mounted = render(host.slots);
    expect(mounted.queryAll('[role="tab"]').map((node) => node.textContent)).toEqual(['A股', 'ETF']);
    const panels = mounted.queryAll('.dsh-invest-home-ranking-catpanel');
    expect(panels[0]?.hasAttribute('hidden')).toBe(false);
    expect(panels[1]?.hasAttribute('hidden')).toBe(true);
    await flush(() => { (mounted!.queryAll('[role="tab"]')[1] as HTMLElement).click(); });
    const next = mounted.queryAll('.dsh-invest-home-ranking-catpanel');
    expect(next[0]?.hasAttribute('hidden')).toBe(true);
    expect(next[1]?.hasAttribute('hidden')).toBe(false);
  });

  it('一个类目有多条榜时出 chips，并默认第一条', () => {
    const host = makeSlots([
      contribution(entry('a', 'a-share', 10)),
      contribution(entry('e1', 'etf', 10)),
      contribution(entry('e2', 'etf', 20)),
    ]);
    mounted = render(host.slots);
    const chips = mounted.queryAll('.dsh-invest-home-ranking-chip');
    expect(chips.map((node) => node.textContent)).toEqual(['e1', 'e2']);
    expect(chips[0]?.getAttribute('aria-pressed')).toBe('true');
  });

  it('没有榜单条目时说还没有榜单', () => {
    mounted = render(makeSlots([]).slots);
    expect(mounted.text()).toContain(DICT_ZH['ranking.empty']);
  });

  it('晚注册的条目会在下一帧出现', async () => {
    const host = makeSlots([contribution(entry('a', 'a-share', 10))]);
    mounted = render(host.slots);
    expect(mounted.queryAll('[role="tab"]')).toHaveLength(0);
    await flush(() => { host.push(contribution(entry('e', 'etf', 10))); });
    expect(mounted.queryAll('[role="tab"]').map((node) => node.textContent)).toEqual(['A股', 'ETF']);
  });

  it('不可见的类目不订阅，切过去才订阅', async () => {
    const subscribed: string[] = [];
    const data = {
      subscribe: ((dataset: string, _params: unknown, onData: (event: { data: unknown; asOf: number }) => void) => {
        subscribed.push(dataset);
        onData({ data: { items: [{ id: `${dataset}-1`, name: dataset, changePct: 1 }] }, asOf: 1 });
        return () => undefined;
      }) as unknown as InvestDataApi['subscribe'],
      refresh: vi.fn(),
      peek: vi.fn(),
      status: () => 'live' as const,
    };
    const host = makeSlots([
      contribution(entry('a', 'a-share', 10)),
      contribution(entry('e', 'etf', 10)),
    ]);
    mounted = render(host.slots, data);
    await flush();
    expect(subscribed.filter((id) => id !== 'dsh-invest-home:rankings')).toEqual(['demo:a']);
    await flush(() => { (mounted!.queryAll('[role="tab"]')[1] as HTMLElement).click(); });
    expect(subscribed.filter((id) => id !== 'dsh-invest-home:rankings')).toEqual(['demo:a', 'demo:e']);
  });
});
