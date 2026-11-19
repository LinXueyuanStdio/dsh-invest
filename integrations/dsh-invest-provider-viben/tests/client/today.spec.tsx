/**
 * 「今天炒什么」卡片与详情的浏览器半行为。
 *
 * 断言的是**卡片 body 的契约**:五态各有可读文本、行点击让给整卡外框、代码 chip
 * 进标的详情且不触发整卡打开、详情是更大的同一份列表。整卡打开由首页的 `CardFrame`
 * 实现,这里用一个同规则的极简外框复现它的冒泡判据(`[data-card-interactive]` /
 * 原生控件让路)。
 *
 * @module tests/client/today
 */

import { act, type MouseEvent as ReactMouseEvent } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ReactElement } from 'react';
import type {
  HomeCardData,
  HomeCardDetailProps,
  HomeCardProps,
  HomeCardView,
} from 'dsh-invest-home/client/service';
import { TodayCard, TodayDetail } from '../../src/client/cards/today.tsx';
import { apply } from '../../src/client/index.tsx';
import type { TodayPayload } from '../../src/shared/datasets.ts';
import { mount, type Mounted } from './helpers/kit.ts';

const ID = 'viben:today';

const mounted: Mounted[] = [];

function render(element: ReactElement): Mounted {
  const one = mount(element);
  mounted.push(one);
  return one;
}

afterEach(() => {
  for (const one of mounted.splice(0)) one.unmount();
});

/** 一张卡片在布局里的视图。 */
function cardView(): HomeCardView {
  return {
    id: ID,
    name: { zh: '今天炒什么', en: "What's hot today" },
    description: { zh: '社区热议与今日话题', en: "Community buzz and today's talking points" },
    defaultSpan: 2,
    dataset: { id: ID, params: { limit: 20 } },
    available: true,
    enabled: true,
    position: 0,
    span: 2,
  };
}

/** 卡片 props;只覆盖用例关心的字段。 */
function props(overrides: Partial<HomeCardProps> = {}): HomeCardProps {
  return {
    id: ID,
    locale: 'zh',
    active: true,
    card: cardView(),
    data: { status: 'loading' },
    open: vi.fn(),
    openInstrument: vi.fn(),
    openPage: vi.fn(),
    ...overrides,
  };
}

/** 详情 props。 */
function detailProps(overrides: Partial<HomeCardDetailProps> = {}): HomeCardDetailProps {
  return {
    card: cardView(),
    locale: 'zh',
    data: { status: 'loading' },
    close: vi.fn(),
    openInstrument: vi.fn(),
    openPage: vi.fn(),
    ...overrides,
  };
}

/** `ready` 数据视图。 */
function ready(value: unknown, stale = false): HomeCardData {
  return { status: 'ready', value, asOf: 1, ...(stale ? { stale: true as const } : {}) };
}

/** 一行话题。 */
function row(index: number, overrides: Partial<TodayPayload['rows'][number]> = {}) {
  return {
    id: `m${index}`,
    title: `今天在讨论的第 ${index} 个话题`,
    author: `作者${index}`,
    heat: index * 3,
    createdAt: new Date(Date.now() - 3_600_000).toISOString(),
    href: `https://viben.test/moment/m${index}`,
    ...overrides,
  };
}

const PAYLOAD: TodayPayload = {
  rows: Array.from({ length: 12 }, (_, index) => row(index + 1, index === 0
    ? {
      title: '今天只做了一笔 BTC 的日内。',
      summary: '复盘:仓位降到 2 成。',
      tickers: ['600519', '000001'],
      author: '兮尘',
      heat: 42,
    }
    : {})),
};

/**
 * 首页 CardFrame 的交互让路判据(与本包测试同一条)。
 *
 * 值必须与 `packages/dsh-invest-home/src/client/discover/card-frame.tsx` 的
 * `INTERACTIVE_SELECTOR` 一致;本包只能 `import type` 首页,拿不到那个值,所以这里抄一份。
 */
const FRAME_INTERACTIVE_SELECTOR = 'button, a, input, select, textarea, [role="button"], [data-card-interactive]';

/** 用同一条判据复现外框点击:原生控件与 `[data-card-interactive]` 让路,其余冒泡到外框。 */
function FrameHarness(props: { readonly open: () => void; readonly children: ReactElement }): ReactElement {
  const onClick = (event: ReactMouseEvent<HTMLDivElement>): void => {
    const target = event.target;
    if (target instanceof Element && target.closest(FRAME_INTERACTIVE_SELECTOR) !== null) return;
    props.open();
  };
  return createElement('div', { onClick, 'data-frame': 'true' }, props.children);
}

/** 找一个纯文本节点。 */
function byText(container: HTMLElement, text: string): HTMLElement {
  for (const element of container.querySelectorAll<HTMLElement>('*')) {
    if (element.children.length === 0 && element.textContent === text) return element;
  }
  throw new Error(`没有找到文本「${text}」:${container.textContent ?? ''}`);
}

/** 在 act 里点一下。 */
function click(element: Element): void {
  act(() => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
}

describe('今天炒什么卡片', () => {
  it('卡片 body 挂上卡片标记,最多画 8 行', () => {
    const view = render(createElement(TodayCard, props({ data: ready(PAYLOAD) })));
    expect(view.query('[data-viben-card="today"]')).not.toBeNull();
    expect(view.queryAll('[data-viben-index]')).toHaveLength(8);
    expect(view.text()).toContain('今天只做了一笔 BTC 的日内。');
    expect(view.text()).toContain('兮尘');
    expect(view.text()).toContain('42 赞');
  });

  it('加载 / 空 / 静态 / 失败 四态各有可断言的文本,失败带重试', () => {
    const loading = render(createElement(TodayCard, props({ data: { status: 'loading' } })));
    expect(loading.text()).toContain('正在读取…');

    const empty = render(createElement(TodayCard, props({ data: { status: 'empty' } })));
    expect(empty.text()).toContain('今天还没有讨论');

    const staticData = render(createElement(TodayCard, props({ data: { status: 'static' } })));
    expect(staticData.text()).toContain('今天还没有讨论');

    const retry = vi.fn();
    const failed = render(createElement(TodayCard, props({
      data: { status: 'error', code: 'upstream-error', message: '上游 502', retry },
    })));
    expect(failed.text()).toContain('动态读取失败');
    expect(failed.text()).toContain('上游 502');
    click(byText(failed.container, '重试'));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('载荷为空数组时画空态,不画 0 行', () => {
    const view = render(createElement(TodayCard, props({ data: ready({ rows: [] }) })));
    expect(view.text()).toContain('今天还没有讨论');
    expect(view.queryAll('[data-viben-index]')).toHaveLength(0);
  });

  it('旧数据带 stale 提示,但行照画', () => {
    const view = render(createElement(TodayCard, props({ data: ready(PAYLOAD, true) })));
    expect(view.text()).toContain('显示的是缓存数据');
    expect(view.queryAll('[data-viben-index]').length).toBeGreaterThan(0);
  });

  it('整卡点击打开详情:点行文本冒泡到外框', () => {
    const open = vi.fn();
    const view = render(createElement(FrameHarness, {
      open,
      children: createElement(TodayCard, props({ data: ready(PAYLOAD) })),
    }));
    click(byText(view.container, '今天只做了一笔 BTC 的日内。'));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('代码 chip 打开 eastmoney 标的详情,且不触发整卡打开', () => {
    const open = vi.fn();
    const openInstrument = vi.fn();
    const view = render(createElement(FrameHarness, {
      open,
      children: createElement(TodayCard, props({
        data: ready(PAYLOAD),
        openInstrument,
      })),
    }));
    const chips = view.queryAll('[data-viben-ticker]');
    expect(chips).toHaveLength(2);
    click(chips[0] as Element);
    expect(openInstrument).toHaveBeenCalledWith('eastmoney.sh.stock:600519');
    expect(open).not.toHaveBeenCalled();
  });

  it('没有代码话题时没有 chip,行仍然可读', () => {
    const view = render(createElement(TodayCard, props({
      data: ready({ rows: [row(1, { tickers: undefined })] }),
    })));
    expect(view.queryAll('[data-viben-ticker]')).toHaveLength(0);
    expect(view.text()).toContain('第 1 个话题');
  });

  it('英文界面用英文字典', () => {
    const view = render(createElement(TodayCard, props({
      locale: 'en',
      data: ready({ rows: [row(1, { tickers: ['600519'] })] }),
    })));
    expect(view.text()).toContain('3 likes');
    const empty = render(createElement(TodayCard, props({
      locale: 'en',
      data: ready({ rows: [] }),
    })));
    expect(empty.text()).toContain('No community posts yet today');
  });

  it('语言缺省时正文与相对时间都落中文,不出现英文时间', () => {
    const view = render(createElement(TodayCard, props({
      locale: undefined,
      data: ready({ rows: [row(1, { heat: 3 })] }),
    })));
    expect(view.text()).toContain('3 赞');
    expect(view.text()).toContain('小时前');
  });
});

describe('今天炒什么详情', () => {
  it('详情画完整列表(不止 8 行),带主题说明与原文入口', () => {
    const view = render(createElement(TodayDetail, detailProps({ data: ready(PAYLOAD) })));
    expect(view.query('[data-viben-detail="today"]')).not.toBeNull();
    expect(view.queryAll('[data-viben-index]')).toHaveLength(12);
    expect(view.text()).toContain('社区热议');
    expect(view.text()).toContain('复盘:仓位降到 2 成。');
    expect(view.queryAll('a[href^="https://viben.test/moment/"]')).toHaveLength(12);
  });

  it('详情最多画 20 行(卡片 dataset 的缺省 limit)', () => {
    const payload: TodayPayload = { rows: Array.from({ length: 25 }, (_, index) => row(index + 1)) };
    const view = render(createElement(TodayDetail, detailProps({ data: ready(payload) })));
    expect(view.queryAll('[data-viben-index]')).toHaveLength(20);
  });

  it('详情的代码 chip 也开标的详情;关闭/失败态有可断言文本', () => {
    const openInstrument = vi.fn();
    const view = render(createElement(TodayDetail, detailProps({
      data: ready(PAYLOAD),
      openInstrument,
    })));
    click(view.queryAll('[data-viben-ticker]')[0] as Element);
    expect(openInstrument).toHaveBeenCalledWith('eastmoney.sh.stock:600519');

    const failed = render(createElement(TodayDetail, detailProps({
      data: { status: 'error', code: 'upstream-error', message: 'x', retry: vi.fn() },
    })));
    expect(failed.text()).toContain('动态读取失败');
  });
});

/** 一个只记账的宿主替身(验证两个席位都注册了同一张卡)。 */
function hostHarness(): {
  readonly ctx: unknown;
  readonly registrations: Array<{ name: string; spec: Record<string, unknown> }>;
} {
  const registrations: Array<{ name: string; spec: Record<string, unknown> }> = [];
  const slots = {
    inject(_name: string, fn: () => (() => void) | void) {
      const off = fn();
      return () => { if (typeof off === 'function') off(); };
    },
    register(spec: Record<string, unknown>) {
      const entry = { name: String(spec['name']), spec };
      registrations.push(entry);
      return () => {
        const at = registrations.indexOf(entry);
        if (at >= 0) registrations.splice(at, 1);
      };
    },
    entries: () => [],
  };
  return {
    registrations,
    ctx: {
      slots,
      effect(fn: () => (() => void) | void) { fn(); },
      inject() { return undefined; },
    },
  };
}

describe('浏览器半注册', () => {
  it('卡片与详情都按 viben:today 注册到首页两个席位', () => {
    const host = hostHarness();
    apply(host.ctx as never);
    expect(host.registrations.filter((one) => one.name === 'dsh-invest-home.cards').map((one) => one.spec['id']))
      .toEqual([ID]);
    expect(host.registrations.filter((one) => one.name === 'dsh-invest-home.card-details').map((one) => one.spec['id']))
      .toEqual([ID]);
  });
});
