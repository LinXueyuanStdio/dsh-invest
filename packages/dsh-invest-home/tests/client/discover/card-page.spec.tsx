import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ComponentType, type ReactElement } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import type { HomeCardView } from '../../../src/shared/cards.ts';
import type { HomeLayoutSnapshot } from '../../../src/host/registry.ts';
import type { SlotsLike } from '../../../src/client/types.ts';
import type { HomeCardDetailProps } from '../../../src/client/discover/detail-props.ts';
import { HOME_CARD_DETAILS_SLOT } from '../../../src/client/constants.ts';
import { createHomeCardPage } from '../../../src/client/pages/card-page.tsx';
import { flush, mount, type Mounted } from '../helpers/kit.ts';

interface Seed { readonly options: Record<string, unknown>; readonly component: unknown; }
interface Handler { readonly onData: (event: { readonly data: unknown; readonly asOf: number }) => void; }

function makeData(): { api: InvestDataApi; emit(dataset: string, event: { data: unknown; asOf: number }): void } {
  const handlers = new Map<string, Set<Handler>>();
  return {
    api: {
      subscribe: ((dataset: string, _params: unknown, onData: Handler['onData']) => {
        const set = handlers.get(dataset) ?? new Set<Handler>();
        handlers.set(dataset, set);
        set.add({ onData });
        return () => { set.delete({ onData } as unknown as Handler); };
      }) as unknown as InvestDataApi['subscribe'],
      refresh: vi.fn(),
      peek: vi.fn(() => undefined),
      status: () => 'live' as const,
    },
    emit(dataset, event) {
      for (const handler of [...(handlers.get(dataset) ?? [])]) handler.onData(event);
    },
  };
}

function slotsOf(details: readonly Seed[]): SlotsLike {
  return {
    inject(_name, fn) { const off = fn(); return () => { if (typeof off === 'function') off(); }; },
    register() { return () => undefined; },
    entries: (name: string) => (name === HOME_CARD_DETAILS_SLOT ? details : []),
    subscribe: () => () => undefined,
  };
}

function cardOf(): HomeCardView {
  return {
    id: 'eastmoney:hot-stocks',
    name: { zh: '热门股票', en: 'Hot stocks' },
    description: { zh: '热门股票', en: 'Hot stocks' },
    available: true,
    enabled: true,
    position: 0,
    span: 1,
    target: { kind: 'detail' },
  } as HomeCardView;
}

function snapshotOf(card: HomeCardView): HomeLayoutSnapshot {
  return { revision: 1, persisted: true, status: 'ready', cards: [{ id: card.id, enabled: true, span: 1 }], catalog: [card] };
}

function detailOf(label: string, probe?: { props: HomeCardDetailProps[] }): ComponentType<HomeCardDetailProps> {
  return function Detail(props: HomeCardDetailProps): ReactElement {
    probe?.props.push(props);
    return createElement('div', null, label);
  };
}

let mounted: Mounted | undefined;
beforeEach(() => { mounted = undefined; });
afterEach(() => { mounted?.unmount(); mounted = undefined; vi.restoreAllMocks(); });

const t = (key: string) => key;

describe('HomeCardPage', () => {
  it('按 cardId 渲染详情组件，close 走页面 back', async () => {
    const data = makeData();
    const card = cardOf();
    const probe = { props: [] as HomeCardDetailProps[] };
    const page = createHomeCardPage({
      slots: slotsOf([{ options: { id: card.id, priority: 0 }, component: detailOf('热门股票详情', probe) }]),
      data: data.api,
      openInstrument: () => true,
      openPage: () => true,
    });
    const back = vi.fn();
    mounted = mount(createElement(page, { params: { cardId: card.id }, back, t }));
    await flush(() => { data.emit('dsh-invest-home:layout', { data: snapshotOf(card), asOf: 1 }); });
    expect(mounted.text()).toContain('热门股票详情');
    expect(probe.props.at(-1)?.card.id).toBe(card.id);
    probe.props.at(-1)?.close();
    expect(back).toHaveBeenCalled();
  });

  it('没有详情组件时渲染空态而不是抛错', async () => {
    const data = makeData();
    const card = cardOf();
    const page = createHomeCardPage({
      slots: slotsOf([]),
      data: data.api,
      openInstrument: () => true,
      openPage: () => true,
    });
    mounted = mount(createElement(page, { params: { cardId: card.id }, back: () => undefined, t }));
    await flush(() => { data.emit('dsh-invest-home:layout', { data: snapshotOf(card), asOf: 1 }); });
    expect(mounted.text()).toContain('暂无详情');
  });
});
