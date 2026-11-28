/**
 * 「成交趋势」卡与详情的浏览器半行为。
 *
 * 断言的是**卡片 body 的契约**：五态各有可读文本、走势按点画柱、最新值/日期/
 * 相对前一交易日的变化、详情是放大图 + 逐日列表。整卡打开由首页的 `CardFrame`
 * 实现，这里不测。
 *
 * @module tests/client/cards
 */

import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  HomeCardData,
  HomeCardDetailProps,
  HomeCardProps,
  HomeCardView,
} from 'dsh-invest-home/client/service';
import { apply } from '../../src/client/index.tsx';
import {
  TurnoverCard,
  TurnoverDetail,
  formatAmount,
  formatPct,
  pointsOf,
} from '../../src/client/cards/turnover.tsx';
import { TENCENT_CSS } from '../../src/client/styles.ts';
import { GLOBAL_CARD_ID } from '../../src/shared/datasets.ts';

const TURNOVER_ID = 'tencent:turnover';
const FULL_TURNOVER_ID = 'dsh-invest-provider-tencent-finance:turnover';
const FULL_GLOBAL_ID = 'dsh-invest-provider-tencent-finance:global';

/* ── 渲染工具 ─────────────────────────────────────────────────────── */

const mounted: Array<{ root: Root; container: HTMLElement }> = [];

afterEach(() => {
  act(() => {
    for (const { root } of mounted) root.unmount();
  });
  for (const { container } of mounted) container.remove();
  mounted.length = 0;
});

/** 挂进 jsdom，返回容器。 */
function mount(element: ReactElement): HTMLElement {
  const container = document.createElement('div');
  document.body.appendChild(container);
  let root: Root | undefined;
  act(() => {
    root = createRoot(container);
    root.render(element);
  });
  mounted.push({ root: root as Root, container });
  return container;
}

/** 找一个纯文本节点（避免匹配到包含子元素的父节点）。 */
function byText(container: HTMLElement, text: string): HTMLElement {
  for (const element of container.querySelectorAll<HTMLElement>('*')) {
    if (element.children.length === 0 && element.textContent === text) return element;
  }
  throw new Error(`没有找到文本「${text}」：${container.textContent ?? ''}`);
}

/** 在 act 里点一下。 */
function click(element: Element): void {
  act(() => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
}

/* ── 替身 props ───────────────────────────────────────────────────── */

/** 一张卡片在布局里的视图。 */
function cardView(id: string): HomeCardView {
  return {
    id,
    local: id.split(':').at(-1) ?? id,
    variants: [],
    name: { zh: '成交趋势', en: 'Turnover trend' },
    description: { zh: '两市成交额趋势', en: 'Market turnover trend' },
    defaultSpan: 1,
    dataset: { id, params: { limit: 30 } },
    available: true,
    enabled: true,
    position: 0,
    span: 2,
  };
}

/** 卡片 props；只覆盖用例关心的字段。 */
function props(overrides: Partial<HomeCardProps> = {}): HomeCardProps {
  return {
    id: TURNOVER_ID,
    locale: 'zh',
    active: true,
    card: cardView(TURNOVER_ID),
    data: { status: 'loading' },
    useDataNeed: vi.fn() as never,
    usePrice: vi.fn() as never,
    useQuoteBatch: vi.fn() as never,
    useDataJournal: vi.fn() as never,
    open: vi.fn(),
    openInstrument: vi.fn(),
    openPage: vi.fn(),
    ...overrides,
  };
}

/** 详情 props。 */
function detailProps(overrides: Partial<HomeCardDetailProps> = {}): HomeCardDetailProps {
  return {
    card: cardView(TURNOVER_ID),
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
  return {
    status: 'ready',
    value,
    asOf: 1,
    ...(stale ? { stale: true as const } : {}),
  };
}

/** 30 个交易日的连续 fixture：金额从 1.00 万亿缓慢升到 1.29 万亿。 */
const POINTS = Array.from({ length: 30 }, (_, index) => ({
  date: new Date(Date.UTC(2026, 9, 2 + index)).toISOString().slice(0, 10),
  amount: 1_000_000_000_000 + index * 10_000_000_000,
}));

const LATEST = POINTS[POINTS.length - 1]!;
const PREVIOUS = POINTS[POINTS.length - 2]!;
const CHANGE = (LATEST.amount - PREVIOUS.amount) / PREVIOUS.amount * 100;

/* ── 卡片 ─────────────────────────────────────────────────────────── */

describe('成交趋势卡', () => {
  it('loading / static / empty 各有可断言的文本；空态带一句下一步', () => {
    expect(mount(createElement(TurnoverCard, props())).textContent).toContain('加载中…');
    const staticCard = mount(createElement(TurnoverCard, props({ data: { status: 'static' } })));
    expect(staticCard.textContent).toContain('暂无数据');
    expect(staticCard.textContent).toContain('稍后自动刷新');
    expect(mount(createElement(TurnoverCard, props({ data: { status: 'empty' } }))).textContent)
      .toContain('暂无数据');
    const emptyPayload = mount(createElement(TurnoverCard, props({ data: ready({ points: [] }) })));
    expect(emptyPayload.textContent).toContain('暂无数据');
    expect(emptyPayload.textContent).toContain('稍后自动刷新');
    expect(mount(createElement(TurnoverCard, props({ data: ready({ series: [] }) }))).textContent)
      .toContain('暂无数据');
  });

  it('ready：最新成交额/日期、较前一交易日的变化、30 根柱与说明', () => {
    const container = mount(createElement(TurnoverCard, props({ data: ready({ points: POINTS }) })));
    expect(container.querySelector('[data-tencent-card="turnover"]')).not.toBeNull();
    expect(container.querySelector('.dsh-invest-tencent-latest-label')?.textContent).toBe('最新');
    expect(container.querySelector('.dsh-invest-tencent-amount')?.textContent)
      .toBe(formatAmount(LATEST.amount, 'zh'));
    expect(container.textContent).toContain(LATEST.date);
    expect(container.textContent).toContain(formatPct(CHANGE));
    expect(container.querySelectorAll('[data-turnover-bar]')).toHaveLength(30);
    expect(container.querySelector('[data-turnover-chart]')?.getAttribute('data-turnover-chart')).toBe('card');
    expect(container.textContent).toContain('30 日');
    expect(container.textContent).toContain('两市成交额（沪 + 深）');
    expect(container.querySelector('[data-turnover-delta]')?.textContent).toContain(formatPct(CHANGE));
    expect(container.querySelector('[data-turnover-average]')).not.toBeNull();
    // 盘中口径提示留在详情里,卡片只保留摘要行(排版更紧凑)。
    expect(container.textContent).not.toContain('盘中最新一根为部分成交额');
    // 最后一根是「最新」，用高亮类。
    expect(container.querySelector('[data-turnover-bar="29"]')?.classList)
      .toContain('dsh-invest-tencent-bar-latest');
  });

  it('坏点丢掉：缺日期/金额不是有限非负数的点不画，也不编造 0', () => {
    const container = mount(createElement(TurnoverCard, props({
      data: ready({
        points: [
          { date: '2026-11-17', amount: 1_000 },
          { date: 'bad', amount: 2_000 },
          { date: '2026-11-18', amount: -1 },
          { date: '2026-11-19' },
        ],
      }),
    })));
    expect(container.querySelectorAll('[data-turnover-bar]')).toHaveLength(1);
    expect(container.textContent).toContain('1 日');
    expect(container.textContent).toContain('两市成交额（沪 + 深）');
  });

  it('error：说明 + 重试走 data.retry', () => {
    const retry = vi.fn();
    const container = mount(createElement(TurnoverCard, props({
      data: { status: 'error', code: 'upstream-error', message: '上游不可用', retry },
    })));
    expect(container.textContent).toContain('上游不可用');
    expect(container.textContent).toContain('上游不可用');
    click(byText(container, '重试'));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('stale：照画旧值，提示交给外框状态章', () => {
    const container = mount(createElement(TurnoverCard, props({ data: ready({ points: POINTS }, true) })));
    expect(container.textContent).not.toContain('行情可能已过期');
    expect(container.textContent).toContain(LATEST.date);
  });

  it('英文：日期不变，金额用 B/M/K', () => {
    const container = mount(createElement(TurnoverCard, props({
      locale: 'en',
      data: ready({ points: POINTS }),
    })));
    expect(container.textContent).toContain(formatAmount(LATEST.amount, 'en'));
    expect(container.textContent).toContain(`${LATEST.date}`);
    expect(container.textContent).toContain('30 days');
    expect(container.textContent).toContain('Shanghai + Shenzhen turnover');
  });
});

/* ── 详情 ─────────────────────────────────────────────────────────── */

describe('成交趋势详情', () => {
  it('放大图 + 逐日列表（新在前），最后一行是最早的交易日', () => {
    const container = mount(createElement(TurnoverDetail, detailProps({ data: ready({ points: POINTS }) })));
    expect(container.querySelector('[data-tencent-detail="turnover"]')).not.toBeNull();
    expect(container.querySelector('[data-turnover-chart="detail"]')).not.toBeNull();
    const rows = container.querySelectorAll('[data-turnover-index]');
    expect(rows).toHaveLength(30);
    const first = rows[0] as HTMLElement;
    expect(first.textContent).toContain(LATEST.date);
    expect(first.textContent).toContain(formatAmount(LATEST.amount, 'zh'));
    expect(first.textContent).toContain(formatPct(CHANGE));
    const last = rows[rows.length - 1] as HTMLElement;
    expect(last.textContent).toContain(POINTS[0]!.date);
    // 最早的一行没有前一日，不编造涨跌幅。
    expect(last.textContent).toContain('—');
    expect(container.textContent).toContain('日期');
    expect(container.textContent).toContain('成交额（元）');
    expect(container.textContent).toContain('较前日');
    expect(container.textContent).toContain('盘中最新一根为部分成交额');
  });

  it('空载荷画空态；错误有重试', () => {
    expect(mount(createElement(TurnoverDetail, detailProps({ data: ready({ points: [] }) }))).textContent)
      .toContain('暂无数据');

    const retry = vi.fn();
    const failed = mount(createElement(TurnoverDetail, detailProps({
      data: { status: 'error', code: 'upstream-error', message: 'boom', retry },
    })));
    click(byText(failed, '重试'));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('详情页 header 的状态章已经表达,body 不再画过期提示', () => {
    const container = mount(createElement(TurnoverDetail, detailProps({ data: ready({ points: POINTS }, true) })));
    expect(container.textContent).not.toContain('行情可能已过期');
  });
});

/* ── 解析 ─────────────────────────────────────────────────────────── */

describe('pointsOf', () => {
  it('只认 { points: [{ date: YYYY-MM-DD, amount: 有限非负数 }] }', () => {
    expect(pointsOf({ points: [{ date: '2026-11-18', amount: 1 }] }))
      .toEqual([{ date: '2026-11-18', amount: 1 }]);
    expect(pointsOf({ series: [] })).toBeUndefined();
    expect(pointsOf(null)).toBeUndefined();
    expect(pointsOf({ points: [{ date: '2026/11/18', amount: 1 }] })).toEqual([]);
  });
});

/* ── 样式 ─────────────────────────────────────────────────────────── */

describe('样式表', () => {
  it('卡片与详情渲染出的每个 tencent 类都在样式表里有定义', () => {
    const classNames = new Set<string>();
    const collect = (element: ReactElement): void => {
      const container = mount(element);
      for (const node of container.querySelectorAll<HTMLElement>('[class]')) {
        for (const name of node.classList) {
          if (name.startsWith('dsh-invest-tencent-')) classNames.add(name);
        }
      }
    };
    collect(createElement(TurnoverCard, props({ data: ready({ points: POINTS }) })));
    collect(createElement(TurnoverCard, props({ data: ready({ points: POINTS }, true) })));
    collect(createElement(TurnoverCard, props({ data: { status: 'loading' } })));
    collect(createElement(TurnoverCard, props({ data: { status: 'empty' } })));
    collect(createElement(TurnoverCard, props({
      data: { status: 'error', code: 'upstream-error', message: '上游不可用', retry: () => {} },
    })));
    collect(createElement(TurnoverDetail, detailProps({ data: ready({ points: POINTS }) })));

    expect(classNames.size).toBeGreaterThan(8);
    const missing = [...classNames].filter((name) => !TENCENT_CSS.includes(`.${name}`));
    expect(missing).toEqual([]);
  });

  it('每个顶层选择器都在 dsh-invest 命名空间里', () => {
    const css = TENCENT_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors = css.split('{')
      .slice(0, -1)
      .map((chunk) => chunk.slice(chunk.lastIndexOf('}') + 1).trim())
      .filter((selector) => selector !== '' && !selector.startsWith('@'));
    expect(selectors.length).toBeGreaterThan(8);
    for (const selector of selectors) {
      for (const one of selector.split(',')) {
        expect(one.trim().startsWith('.dsh-invest-')).toBe(true);
      }
    }
  });
});

/* ── 注册面 ───────────────────────────────────────────────────────── */

describe('client 半注册', () => {
  it('卡片与详情按同一个 id 注册到首页席位；第二次挂载不重复', () => {
    const registered = new Map<string, string[]>();
    const slots = {
      inject(_name: string, fn: () => (() => void) | void): () => void {
        fn();
        return () => {};
      },
      register(spec: Record<string, unknown>, _component: unknown): () => void {
        const name = String(spec['name']);
        const id = String(spec['id']);
        const list = registered.get(name) ?? [];
        list.push(id);
        registered.set(name, list);
        return () => {};
      },
      entries(): unknown {
        return [];
      },
    };
    const ctx = {
      effect(fn: () => (() => void) | void): unknown {
        return fn();
      },
      slots,
    };

    apply(ctx);

    expect(registered.get('dsh-invest-home.cards')).toEqual([FULL_TURNOVER_ID, FULL_GLOBAL_ID]);
    expect(registered.get('dsh-invest-home.card-details')).toEqual([FULL_TURNOVER_ID, FULL_GLOBAL_ID]);

    apply(ctx);
    expect(registered.get('dsh-invest-home.cards')).toHaveLength(2);
    expect(registered.get('dsh-invest-home.card-details')).toHaveLength(2);
  });

  it('账本里已经坐着的 id 不再注册', () => {
    const registered = new Map<string, string[]>();
    const slots = {
      inject(_name: string, fn: () => (() => void) | void): () => void {
        fn();
        return () => {};
      },
      register(spec: Record<string, unknown>, _component: unknown): () => void {
        const name = String(spec['name']);
        const id = String(spec['id']);
        const list = registered.get(name) ?? [];
        list.push(id);
        registered.set(name, list);
        return () => {};
      },
      entries(name: string): unknown {
        return name === 'dsh-invest-home.cards' ? [{ options: { id: FULL_TURNOVER_ID } }] : [];
      },
    };

    apply({ effect: (fn) => fn(), slots });

    expect(registered.get('dsh-invest-home.cards')).toEqual([FULL_GLOBAL_ID]);
    expect(registered.get('dsh-invest-home.card-details')).toEqual([FULL_TURNOVER_ID, FULL_GLOBAL_ID]);
  });

  it('没有 slots 时什么都不做，也不抛', () => {
    expect(() => apply({ effect: (fn) => fn() })).not.toThrow();
  });
});
