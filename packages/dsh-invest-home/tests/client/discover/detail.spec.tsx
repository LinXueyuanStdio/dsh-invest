/**
 * 发现页详情栈:详情组件按卡 id 从 `dsh-invest-home.card-details` 取(priority 最低),
 * push/pop、Esc/返回按钮、焦点与滚动恢复、target 回退、无详情不打开,以及详情打开
 * 期间发现面 `active: false` 且 shell 为详情保持一份 card dataset demand。
 *
 * 断言的是渲染结果、订阅面与焦点/滚动值,不碰 DOM 实现细节以外的内部状态。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ComponentType, type ReactElement } from 'react';
import type { InvestDataApi } from 'dsh-invest/client/service';
import type {
  HomeCardData,
  HomeCardDatasetRef,
  HomeCardProps,
  HomeCardTarget,
  HomeCardView,
} from '../../../src/shared/cards.ts';
import type { HomeLayoutSnapshot } from '../../../src/host/registry.ts';
import type { SlotsLike } from '../../../src/client/types.ts';
import {
  HOME_CARD_DETAILS_SLOT,
  HOME_CARDS_SLOT,
  HOME_DISCOVER_SLOT,
} from '../../../src/client/constants.ts';
import { DiscoverContainer } from '../../../src/client/discover/container.tsx';
import {
  DEFAULT_DISCOVER_SURFACE_PRIORITY,
  DiscoverShell,
  type DiscoverShellProps,
  type DiscoverSurfaceProps,
} from '../../../src/client/discover/shell.tsx';
import {
  DetailStack,
  type HomeCardDetailProps,
} from '../../../src/client/discover/detail-stack.tsx';
import { DICT_ZH } from '../../../src/client/i18nZh.ts';
import { flush, mount, type Mounted } from '../helpers/kit.ts';

const CARD_ID = 'eastmoney:hot-stocks';

let mounted: Mounted | undefined;

beforeEach(() => {
  mounted = undefined;
});

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** 一张可渲染的布局视图。 */
function cardOf(options: {
  readonly target?: HomeCardTarget;
  readonly dataset?: HomeCardDatasetRef;
  readonly name?: string;
} = {}): HomeCardView {
  return {
    id: CARD_ID,
    name: { zh: options.name ?? '热门股票', en: 'Hot stocks' },
    description: { zh: '热门股票列表', en: 'Hot stocks list' },
    defaultOrder: 1,
    defaultSpan: 1,
    ...(options.dataset === undefined ? {} : { dataset: options.dataset }),
    provider: 'eastmoney',
    available: true,
    ...(options.target === undefined ? {} : { target: options.target }),
    enabled: true,
    position: 0,
    span: 1,
  };
}

/** 一份只含这张卡的布局快照。 */
function snapshotOf(card: HomeCardView, revision = 1): HomeLayoutSnapshot {
  return {
    revision,
    persisted: true,
    status: 'ready',
    cards: [{ id: card.id, enabled: true, span: 1 }],
    catalog: [card],
  };
}

interface Handler {
  readonly onData: (event: { readonly data: unknown; readonly asOf: number; readonly stale?: true }) => void;
  readonly onError?: (error: unknown) => void;
}

interface FakeData {
  readonly api: InvestDataApi;
  readonly subscribe: ReturnType<typeof vi.fn>;
  emit(dataset: string, event: { readonly data: unknown; readonly asOf: number; readonly stale?: true }): void;
  /** 直接往 store 放一帧(模拟卡片此前已经收到数据),不通知订阅者。 */
  seed(dataset: string, event: { readonly data: unknown; readonly asOf: number; readonly stale?: true }): void;
  /** 这个 dataset 现在还有几个订阅者(退订断言用)。 */
  sinks(dataset: string): number;
}

/**
 * 一份只有推送的数据面替身:按 dataset 记录全部订阅者,并模仿 store 保留「最后一帧」
 * —— 新订阅者拿不到重放,只能靠 `peek` 补(详情打开时就是这条路径)。
 */
function makeData(): FakeData {
  const handlers = new Map<string, Set<Handler>>();
  const last = new Map<string, { readonly data: unknown; readonly asOf: number; readonly stale?: true }>();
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
      refresh: vi.fn(),
      peek: vi.fn((dataset: string) => last.get(dataset)),
      status: () => 'live' as const,
    },
    subscribe,
    emit(dataset, event) {
      last.set(dataset, event);
      for (const entry of [...(handlers.get(dataset) ?? [])]) entry.onData(event);
    },
    seed(dataset, event) {
      last.set(dataset, event);
    },
    sinks: (dataset) => (handlers.get(dataset) ?? new Set<Handler>()).size,
  };
}

/** 一条席位记录(与宿主 `entries(name)` 的投影同形)。 */
interface Seed {
  readonly options: Record<string, unknown>;
  readonly component: unknown;
}

/** 暴露详情账本、卡片账本与一个发现面的席位替身。 */
function slotsOf(options: {
  readonly details?: readonly Seed[];
  readonly surface?: ComponentType<DiscoverSurfaceProps>;
  readonly surfacePriority?: number;
  readonly cards?: readonly Seed[];
}): SlotsLike {
  const byName: Record<string, readonly Seed[]> = {
    [HOME_CARD_DETAILS_SLOT]: options.details ?? [],
    [HOME_CARDS_SLOT]: options.cards ?? [],
    [HOME_DISCOVER_SLOT]: options.surface === undefined
      ? []
      : [{
        options: { id: 'test-surface', priority: options.surfacePriority ?? 0 },
        component: options.surface,
      }],
  };
  return {
    inject(_name, fn) {
      const off = fn();
      return () => { if (typeof off === 'function') off(); };
    },
    register() { return () => undefined; },
    entries: (name: string) => byName[name] ?? [],
    subscribe: (_name: string, _listener: () => void) => () => undefined,
  };
}

/** 外壳基础 props(详情栈归外壳,不再从外部注入 openCardDetail)。 */
function baseProps(data: InvestDataApi, slots: SlotsLike): DiscoverShellProps {
  return {
    active: true,
    slots,
    data,
    openInstrument: () => false,
    openPage: () => false,
  };
}

/** 观测替换面收到的 props 与每次打开动作的返回值。 */
interface SurfaceProbe {
  readonly active: boolean[];
  readonly opened: boolean[];
}

/** 一个假装是「默认容器 + 卡框」的替换面:标题按钮按卡 id 调 openCardDetail。 */
function surfaceOf(
  card: HomeCardView,
  probe: SurfaceProbe,
  label = '热门股票',
): ComponentType<DiscoverSurfaceProps> {
  return function Surface(props: DiscoverSurfaceProps): ReactElement {
    probe.active.push(props.active);
    return createElement('article', { 'data-card-id': card.id },
      createElement('button', {
        type: 'button',
        className: 'dsh-invest-home-card-title',
        onClick: () => { probe.opened.push(props.openCardDetail(card.id)); },
      }, label));
  };
}

/** 观测详情组件收到的 props。 */
interface DetailProbe {
  readonly props: HomeCardDetailProps[];
}

/** 一个详情组件:自己的标题 + 关闭按钮。 */
function detailOf(label: string, probe?: DetailProbe): ComponentType<HomeCardDetailProps> {
  return function Detail(props: HomeCardDetailProps): ReactElement {
    probe?.props.push(props);
    return createElement('div', { 'data-detail-body': 'true' },
      createElement('h2', { className: 'dsh-invest-home-detail-spec-title' }, label),
      createElement('p', { 'data-detail-state': props.data.status },
        props.data.status),
      createElement('button', {
        type: 'button',
        'data-detail-close': 'true',
        onClick: props.close,
      }, '关闭详情'));
  };
}

/** 详情账本里同一个 id 的一条注册。 */
function detailSeed(component: ComponentType<HomeCardDetailProps>, priority = 0): Seed {
  return { options: { id: CARD_ID, priority }, component };
}

/** 挂载外壳,并让它处在一个真实的 `.dsh-invest-home-root` 滚动容器里。 */
function mountShell(props: DiscoverShellProps): Mounted {
  return mount(createElement('div', { className: 'dsh-invest-home-root' },
    createElement(DiscoverShell, props)));
}

/** 等布局首帧到达。 */
async function emitLayout(data: FakeData, snapshot: HomeLayoutSnapshot): Promise<void> {
  await flush(() => { data.emit('dsh-invest-home:layout', { data: snapshot, asOf: 1 }); });
}

/** 按文本找一个按钮。 */
function buttonNamed(view: Mounted, name: string): HTMLButtonElement | undefined {
  return view.queryAll('button').find((one) => one.textContent === name) as HTMLButtonElement | undefined;
}

/** 按 aria-label 找一个按钮(只有图标的返回键用)。 */
function buttonLabelled(view: Mounted, label: string): HTMLButtonElement | undefined {
  return view.queryAll('button').find((one) => one.getAttribute('aria-label') === label) as
    | HTMLButtonElement
    | undefined;
}

/** 按 Escape(挂在 document 上)。 */
async function pressEscape(): Promise<void> {
  await flush(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
}

describe('DiscoverShell:详情栈', () => {
  it('pushes a detail, focuses it, and restores focus and scroll on Esc', async () => {
    const data = makeData();
    const card = cardOf({ target: { kind: 'detail' } });
    const surfaceProbe: SurfaceProbe = { active: [], opened: [] };
    const detailProbe: DetailProbe = { props: [] };
    mounted = mountShell(baseProps(data.api, slotsOf({
      surface: surfaceOf(card, surfaceProbe),
      details: [detailSeed(detailOf('热门股票详情', detailProbe))],
    })));
    await emitLayout(data, snapshotOf(card));

    const root = mounted.query('.dsh-invest-home-root') as HTMLElement;
    root.scrollTop = 240;
    const title = buttonNamed(mounted!, '热门股票');
    expect(title).toBeDefined();
    await flush(() => { title?.click(); });

    // 详情渲染、面收到 active:false 且整块发现面被 hidden、焦点进详情、内容区回到顶部。
    expect(mounted.text()).toContain('热门股票详情');
    expect(mounted.query('.dsh-invest-home-discover')?.getAttribute('data-detail-open')).toBe('true');
    const main = mounted.query('.dsh-invest-home-discover-main');
    expect(main?.hasAttribute('hidden')).toBe(true);
    expect(main?.querySelector('[data-card-id="eastmoney:hot-stocks"]')).not.toBeNull();
    expect(surfaceProbe.opened.at(-1)).toBe(true);
    expect(surfaceProbe.active.at(-1)).toBe(false);
    const back = buttonLabelled(mounted!, DICT_ZH['detail.back']);
    expect(back).toBeDefined();
    expect(document.activeElement).toBe(back);
    expect(root.scrollTop).toBe(0);

    // 详情拿到的是同一张卡、同一份数据视图与可用的 close/openers。
    const received = detailProbe.props.at(-1);
    expect(received?.card.id).toBe(CARD_ID);
    expect(received?.data.status).toBe('static');
    await flush(() => { received?.close(); });

    // pop:详情消失、发现面取消 hidden 并恢复 active、焦点回到打开它的标题、滚动位置还原。
    expect(mounted.text()).not.toContain('热门股票详情');
    expect(mounted.query('.dsh-invest-home-discover')?.getAttribute('data-detail-open')).toBe('false');
    expect(mounted.query('.dsh-invest-home-discover-main')?.hasAttribute('hidden')).toBe(false);
    expect(surfaceProbe.active.at(-1)).toBe(true);
    expect(document.activeElement).toBe(title);
    expect(root.scrollTop).toBe(240);
  });

  it('closes through the back button and keeps Esc limited to the stack top', async () => {
    const data = makeData();
    const card = cardOf({ target: { kind: 'detail' } });
    const surfaceProbe: SurfaceProbe = { active: [], opened: [] };
    mounted = mountShell(baseProps(data.api, slotsOf({
      surface: surfaceOf(card, surfaceProbe),
      details: [detailSeed(detailOf('热门股票详情'))],
    })));
    await emitLayout(data, snapshotOf(card));

    const title = buttonNamed(mounted!, '热门股票');
    await flush(() => { title?.click(); });
    expect(mounted.text()).toContain('热门股票详情');

    const back = buttonLabelled(mounted!, DICT_ZH['detail.back']);
    await flush(() => { back?.click(); });
    expect(mounted.text()).not.toContain('热门股票详情');
    expect(document.activeElement).toBe(title);

    // 关掉之后再按 Esc 不会打开/关闭任何东西(监听已随详情卸载)。
    await pressEscape();
    expect(mounted.text()).not.toContain('热门股票详情');
    expect(document.activeElement).toBe(title);
  });

  it('leaves Escape to a host modal that is open above the detail', async () => {
    const data = makeData();
    const card = cardOf({ target: { kind: 'detail' } });
    mounted = mountShell(baseProps(data.api, slotsOf({
      surface: surfaceOf(card, { active: [], opened: [] }),
      details: [detailSeed(detailOf('热门股票详情'))],
    })));
    await emitLayout(data, snapshotOf(card));

    const title = buttonNamed(mounted!, '热门股票');
    await flush(() => { title?.click(); });
    expect(mounted.text()).toContain('热门股票详情');

    // 搜索/自定义首页这类宿主 Modal 打开时,一次 Esc 只能关那一层。
    const modal = document.createElement('div');
    modal.setAttribute('aria-modal', 'true');
    document.body.appendChild(modal);
    await pressEscape();
    expect(mounted.text()).toContain('热门股票详情');
    modal.remove();

    // 模态层关掉后,Esc 重新归详情栈。
    await pressEscape();
    expect(mounted.text()).not.toContain('热门股票详情');
  });

  it('picks the lowest-priority detail component for a card id', async () => {
    const data = makeData();
    const card = cardOf({ target: { kind: 'detail' } });
    mounted = mountShell(baseProps(data.api, slotsOf({
      surface: surfaceOf(card, { active: [], opened: [] }),
      details: [
        detailSeed(detailOf('高优先级详情'), 10),
        detailSeed(detailOf('低优先级详情'), 0),
      ],
    })));
    await emitLayout(data, snapshotOf(card));

    await flush(() => { buttonNamed(mounted!, '热门股票')?.click(); });
    expect(mounted.text()).toContain('低优先级详情');
    expect(mounted.text()).not.toContain('高优先级详情');
  });

  it('falls back to the instrument target when no detail component exists', async () => {
    const data = makeData();
    const card = cardOf({ target: { kind: 'instrument', instrumentId: 'eastmoney:600519' } });
    const openInstrument = vi.fn(() => true);
    mounted = mountShell({
      ...baseProps(data.api, slotsOf({ surface: surfaceOf(card, { active: [], opened: [] }) })),
      openInstrument,
    });
    await emitLayout(data, snapshotOf(card));

    await flush(() => { buttonNamed(mounted!, '热门股票')?.click(); });
    expect(openInstrument).toHaveBeenCalledWith('eastmoney:600519', undefined);
    // 没有详情组件就不该出现详情栈。
    expect(mounted.text()).not.toContain('热门股票详情');
  });

  it('falls back to the page target when no detail component exists', async () => {
    const data = makeData();
    const card = cardOf({ target: { kind: 'page', pageId: 'limit-up' } });
    const openPage = vi.fn(() => true);
    mounted = mountShell({
      ...baseProps(data.api, slotsOf({ surface: surfaceOf(card, { active: [], opened: [] }) })),
      openPage,
    });
    await emitLayout(data, snapshotOf(card));

    await flush(() => { buttonNamed(mounted!, '热门股票')?.click(); });
    expect(openPage).toHaveBeenCalledWith('limit-up');
    expect(mounted.text()).not.toContain('热门股票详情');
  });

  it('does not open anything (and reports false) without a detail and a target', async () => {
    const data = makeData();
    const card = cardOf();
    const probe: SurfaceProbe = { active: [], opened: [] };
    const openInstrument = vi.fn(() => true);
    const openPage = vi.fn(() => true);
    mounted = mountShell({
      ...baseProps(data.api, slotsOf({ surface: surfaceOf(card, probe) })),
      openInstrument,
      openPage,
    });
    await emitLayout(data, snapshotOf(card));

    await flush(() => { buttonNamed(mounted!, '热门股票')?.click(); });
    expect(probe.opened).toEqual([false]);
    expect(openInstrument).not.toHaveBeenCalled();
    expect(openPage).not.toHaveBeenCalled();
    expect(probe.active.at(-1)).toBe(true);
  });

  it('keeps one card dataset demand for the open detail and stops it on close', async () => {
    vi.useFakeTimers();
    const data = makeData();
    const card = cardOf({
      target: { kind: 'detail' },
      dataset: { id: 'eastmoney:hot-stocks', params: { limit: 20 } },
    });
    const detailProbe: DetailProbe = { props: [] };
    mounted = mountShell(baseProps(data.api, slotsOf({
      surface: surfaceOf(card, { active: [], opened: [] }),
      details: [detailSeed(detailOf('热门股票详情', detailProbe))],
    })));
    await emitLayout(data, snapshotOf(card));

    // 详情没开:外壳不为这张卡保留 demand(面自己也不订阅)。
    await flush(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(data.subscribe.mock.calls.filter((call) => call[0] === 'eastmoney:hot-stocks')).toHaveLength(0);

    await flush(() => { buttonNamed(mounted!, '热门股票')?.click(); });
    await flush(async () => { await vi.advanceTimersByTimeAsync(300); });
    const calls = data.subscribe.mock.calls.filter((call) => call[0] === 'eastmoney:hot-stocks');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.[1]).toEqual({ limit: 20 });
    expect(data.sinks('eastmoney:hot-stocks')).toBe(1);

    // 详情拿到的是同一份数据视图:帧一到它就 ready。
    await flush(() => { data.emit('eastmoney:hot-stocks', { data: { rows: [1] }, asOf: 7 }); });
    const received = detailProbe.props.at(-1);
    expect(received?.data.status).toBe('ready');
    if (received?.data.status === 'ready') expect(received.data.value).toEqual({ rows: [1] });

    // 关掉详情:这份 demand 结束。
    await flush(() => { received?.close(); });
    await flush(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(data.sinks('eastmoney:hot-stocks')).toBe(0);
  });

  it('keeps the detail when the tab turns inactive and ignores Esc there', async () => {
    const data = makeData();
    const card = cardOf({ target: { kind: 'detail' } });
    const slots = slotsOf({
      surface: surfaceOf(card, { active: [], opened: [] }),
      details: [detailSeed(detailOf('热门股票详情'))],
    });
    /** 同一个外壳,只换 active。 */
    const tree = (active: boolean): ReactElement => createElement('div', { className: 'dsh-invest-home-root' },
      createElement(DiscoverShell, { ...baseProps(data.api, slots), active }));

    mounted = mount(tree(true));
    await emitLayout(data, snapshotOf(card));
    await flush(() => { buttonNamed(mounted!, '热门股票')?.click(); });
    expect(mounted.text()).toContain('热门股票详情');

    // 切到别的 tab:详情仍挂载(切回来还在),但 Esc 不该在这里弹掉它。
    mounted.rerender(tree(false));
    await flush();
    await pressEscape();
    expect(mounted.text()).toContain('热门股票详情');

    // 切回发现 tab:Esc 恢复作用。
    mounted.rerender(tree(true));
    await flush();
    await pressEscape();
    expect(mounted.text()).not.toContain('热门股票详情');
  });

  it('drops the pushed detail when its component is unloaded', async () => {
    const data = makeData();
    const card = cardOf({ target: { kind: 'detail' } });
    const surfaceProbe: SurfaceProbe = { active: [], opened: [] };
    const surface = surfaceOf(card, surfaceProbe);
    const tree = (withDetail: boolean): ReactElement => createElement('div', { className: 'dsh-invest-home-root' },
      createElement(DiscoverShell, baseProps(data.api, slotsOf({
        surface,
        ...(withDetail ? { details: [detailSeed(detailOf('热门股票详情'))] } : {}),
      }))));

    mounted = mount(tree(true));
    await emitLayout(data, snapshotOf(card));
    await flush(() => { buttonNamed(mounted!, '热门股票')?.click(); });
    expect(mounted.text()).toContain('热门股票详情');
    expect(surfaceProbe.active.at(-1)).toBe(false);

    // 插件卸载:详情组件没了,栈里那条静默弹掉,发现面回到 active。
    mounted.rerender(tree(false));
    await flush();
    expect(mounted.text()).not.toContain('热门股票详情');
    expect(surfaceProbe.active.at(-1)).toBe(true);
    expect(mounted.query('[data-detail-open="true"]')).toBeNull();
  });

  it('opens the detail already ready from the store cache (no timer, no emit)', async () => {
    vi.useFakeTimers();
    const data = makeData();
    const card = cardOf({
      target: { kind: 'detail' },
      dataset: { id: 'eastmoney:hot-stocks', params: { limit: 20 } },
    });
    const detailProbe: DetailProbe = { props: [] };
    // 卡片此前已经收到过一帧;store 保留它,但不会向新的订阅者重放。
    data.seed('eastmoney:hot-stocks', { data: { rows: [1] }, asOf: 7 });
    mounted = mountShell(baseProps(data.api, slotsOf({
      surface: surfaceOf(card, { active: [], opened: [] }),
      details: [detailSeed(detailOf('热门股票详情', detailProbe))],
    })));
    await emitLayout(data, snapshotOf(card));

    await flush(() => { buttonNamed(mounted!, '热门股票')?.click(); });
    // 打开的那一帧就是 ready:没有推进时钟,也没有 emit。
    const received = detailProbe.props.at(-1);
    expect(received?.data.status).toBe('ready');
    if (received?.data.status === 'ready') {
      expect(received.data.value).toEqual({ rows: [1] });
      expect(received.data.asOf).toBe(7);
    }
    expect(data.subscribe.mock.calls.filter((call) => call[0] === 'eastmoney:hot-stocks')).toHaveLength(0);

    // 安静的数据源:订阅随后建立,但不会在 10s 后把有数据的详情翻成错误。
    await flush(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(data.subscribe.mock.calls.filter((call) => call[0] === 'eastmoney:hot-stocks').length).toBe(1);
    expect(detailProbe.props.at(-1)?.data.status).toBe('ready');
  });

  it('contains a throwing detail behind a boundary with a way back', async () => {
    // React 的错误边界会往 console.error 打一份;这里只静音预期噪声。
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const data = makeData();
    const card = cardOf({ target: { kind: 'detail' } });
    const surfaceProbe: SurfaceProbe = { active: [], opened: [] };
    const Boom = (): ReactElement => { throw new Error('detail boom'); };
    mounted = mountShell(baseProps(data.api, slotsOf({
      surface: surfaceOf(card, surfaceProbe),
      details: [detailSeed(Boom as unknown as ComponentType<HomeCardDetailProps>)],
    })));
    await emitLayout(data, snapshotOf(card));

    await flush(() => { buttonNamed(mounted!, '热门股票')?.click(); });
    // 第三方详情抛错不能把投资 tab 带走:边界给出说明与出口。
    expect(mounted.text()).toContain('详情出错');
    expect(mounted.text()).toContain('返回发现页');

    await flush(() => { buttonNamed(mounted!, '返回发现页')?.click(); });
    expect(mounted.text()).not.toContain('详情出错');
    expect(surfaceProbe.active.at(-1)).toBe(true);
    errorSpy.mockRestore();
  });
});

describe('DetailStack', () => {
  const card = cardOf({ target: { kind: 'detail' } });
  const data: HomeCardData = { status: 'ready', value: { rows: [] }, asOf: 3 };

  it('renders the card title, hands card/data/openers to the detail, and Esc closes it', async () => {
    const close = vi.fn();
    const openInstrument = vi.fn();
    const openPage = vi.fn();
    const probe: DetailProbe = { props: [] };
    mounted = mount(createElement(DetailStack, {
      card,
      detail: detailOf('热门股票详情', probe),
      data,
      close,
      openInstrument,
      openPage,
    }));

    const region = mounted.query('[role="region"]');
    expect(region?.getAttribute('data-card-id')).toBe(CARD_ID);
    expect(mounted.query('h2')?.textContent).toBe('热门股票');
    expect(probe.props.at(-1)?.card).toBe(card);
    expect(probe.props.at(-1)?.data).toBe(data);

    await pressEscape();
    expect(close).toHaveBeenCalledTimes(1);

    await flush(() => { probe.props.at(-1)?.openInstrument('probe:1'); });
    expect(openInstrument).toHaveBeenCalledWith('probe:1', undefined);
    await flush(() => { probe.props.at(-1)?.openPage('data-center'); });
    expect(openPage).toHaveBeenCalledWith('data-center');

    await flush(() => { buttonLabelled(mounted!, DICT_ZH['detail.back'])?.click(); });
    expect(close).toHaveBeenCalledTimes(2);
  });

  it('renders nothing without a detail component', () => {
    mounted = mount(createElement(DetailStack, {
      card,
      data,
      close: () => undefined,
      openInstrument: () => undefined,
      openPage: () => undefined,
    }));
    expect(mounted.text()).toBe('');
  });
});

describe('DetailStack:本地化', () => {
  it('keeps the detail heading Chinese for regional English locales (CardFrame rule)', () => {
    const card = cardOf({ target: { kind: 'detail' } });
    mounted = mount(createElement(DetailStack, {
      card,
      detail: detailOf('详情 body'),
      data: { status: 'static' },
      locale: 'en-US',
      close: () => undefined,
      openInstrument: () => undefined,
      openPage: () => undefined,
    }));

    // 卡片标题由 CardFrame 画,规则只认 `en`;详情标题必须与它一致,不能各认一套。
    expect(mounted.query('h2')?.textContent).toBe('热门股票');
    expect(buttonLabelled(mounted!, DICT_ZH['detail.back'])).toBeDefined();
  });
});

describe('DiscoverShell + DiscoverContainer:详情集成', () => {
  /** 真卡 body:只需要可断言文本。 */
  function CardBody(props: HomeCardProps): ReactElement {
    return createElement('div', { 'data-card-body': props.id }, `状态:${props.data.status}`);
  }

  /** 把默认发现面换成真的容器(priority 1000,外壳会把 config/components 交给它)。 */
  function containerSlots(card: HomeCardView, details: readonly Seed[]): SlotsLike {
    return slotsOf({
      surface: DiscoverContainer as unknown as ComponentType<DiscoverSurfaceProps>,
      surfacePriority: DEFAULT_DISCOVER_SURFACE_PRIORITY,
      cards: [{ options: { id: card.id, priority: 0 }, component: CardBody }],
      details,
    });
  }

  it('restores focus to the card title and scroll to the discover root', async () => {
    const data = makeData();
    const card = cardOf({ target: { kind: 'detail' } });
    mounted = mountShell(baseProps(data.api, containerSlots(card, [detailSeed(detailOf('热门股票详情'))])));
    await emitLayout(data, snapshotOf(card));

    const root = mounted.query('.dsh-invest-home-root') as HTMLElement;
    root.scrollTop = 180;
    const title = buttonNamed(mounted, '热门股票');
    expect(title).toBeDefined();
    await flush(() => { title?.click(); });
    expect(mounted.text()).toContain('热门股票详情');
    expect(mounted.query('.dsh-invest-home-discover-main')?.hasAttribute('hidden')).toBe(true);
    expect(document.activeElement).toBe(buttonLabelled(mounted!, DICT_ZH['detail.back']));

    await pressEscape();
    expect(mounted.text()).not.toContain('热门股票详情');
    expect(document.activeElement).toBe(title);
    expect(root.scrollTop).toBe(180);
  });

  it('renders a non-clickable title when a detail target has no detail component', async () => {
    const data = makeData();
    const card = cardOf({ target: { kind: 'detail' } });
    mounted = mountShell(baseProps(data.api, containerSlots(card, [])));
    await emitLayout(data, snapshotOf(card));

    expect(buttonNamed(mounted, '热门股票')).toBeUndefined();
    expect(mounted.query('h3.dsh-invest-home-card-title')?.textContent).toBe('热门股票');
  });
});
