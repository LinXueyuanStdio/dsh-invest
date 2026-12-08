/**
 * 「全球机会」卡与详情的浏览器半行为。
 *
 * 断言的是**卡片 body 的契约**：七个资产按固定顺序排、标签按 id 由 i18n 给（载荷
 * 没有中文名）、值 + 涨跌 + asOf、来源标注是新浪；五态各有可读文本、失败可重试；
 * 详情是更大的表（多出今开/最高/最低/行情时间）；卡片与详情都**没有标的行**。
 * 整卡打开由首页的 `CardFrame` 实现，这里不测。
 *
 * @module tests/client/global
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
import { GlobalCard, GlobalDetail, snapshotOf } from '../../src/client/cards/global.tsx';
import { TENCENT_CSS } from '../../src/client/styles.ts';
import {
  GLOBAL_CARD_ID,
  SINA_GLOBAL_DATASET,
  type GlobalQuote,
} from '../../src/shared/datasets.ts';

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
function cardView(): HomeCardView {
  return {
    id: GLOBAL_CARD_ID,
    local: 'global',
    variants: [],
    name: { zh: '全球机会', en: 'Global opportunities' },
    description: { zh: '全球市场与跨境机会', en: 'Global markets and cross-border opportunities' },
    defaultSpan: 1,
    // seed 里写的是卡片的兼容 id 与 {limit:20}；注册覆盖成新浪的 dataset，且不带参数。
    dataset: { id: SINA_GLOBAL_DATASET },
    available: true,
    enabled: true,
    position: 6,
    span: 2,
  };
}

/** 卡片 props；只覆盖用例关心的字段。 */
function props(overrides: Partial<HomeCardProps> = {}): HomeCardProps {
  return {
    id: GLOBAL_CARD_ID,
    locale: 'zh',
    active: true,
    card: cardView(),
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
  return {
    status: 'ready',
    value,
    asOf: Date.UTC(2026, 10, 18, 7, 35, 59),
    source: 'sina:global',
    ...(stale ? { stale: true as const } : {}),
  };
}

/** 七个资产的一份 fixture；与 `sina:global` 的载荷同形。 */
const QUOTES: readonly GlobalQuote[] = [
  {
    id: 'sse',
    price: 3587.8317,
    previousClose: 3584.5794,
    open: 3596.5501,
    high: 3596.5501,
    low: 3560.4494,
    change: 3.2523,
    changePct: 0.09073,
    marketTime: '2026-11-18 15:35:59',
  },
  {
    id: 'hangSeng',
    price: 26_000,
    previousClose: 25_800,
    open: null,
    high: null,
    low: null,
    change: 200,
    changePct: 0.775,
  },
  {
    id: 'nasdaq',
    price: 19_850.5,
    previousClose: 19_900,
    open: null,
    high: null,
    low: null,
    change: -49.5,
    changePct: -0.2487,
  },
  {
    id: 'kospi',
    price: 3990.2,
    previousClose: 3975,
    open: 3981,
    high: 4002,
    low: 3970,
    change: 15.2,
    changePct: 0.3824,
    marketTime: '2026-11-18 14:30:00',
  },
  {
    id: 'nikkei',
    price: 50_000.1,
    previousClose: 49_800,
    open: 49_900,
    high: 50_100,
    low: 49_850,
    change: 200.1,
    changePct: 0.4018,
    marketTime: '2026-11-18 14:00:00',
  },
  {
    id: 'brent',
    price: 64.75,
    previousClose: 65.2,
    open: 65.1,
    high: 65.3,
    low: 64.5,
    change: -0.45,
    changePct: -0.6902,
    marketTime: '2026-11-18 06:00:00',
  },
  {
    id: 'newYorkGold',
    price: 4066.8,
    previousClose: 4050,
    open: 4052,
    high: 4070,
    low: 4048,
    change: 16.8,
    changePct: 0.4148,
    marketTime: '2026-11-18 05:00:00',
  },
];

const PAYLOAD = { quotes: QUOTES, unavailable: [] as const };

/** 中文资产标签；卡片与详情都按 id 取。 */
const ZH_LABELS = ['上证指数', '恒生指数', '纳斯达克', '韩国综合', '日经 225', '布伦特原油', '纽约黄金'];
/** 英文资产标签。 */
const EN_LABELS = ['SSE Composite', 'Hang Seng', 'Nasdaq', 'KOSPI', 'Nikkei 225', 'Brent crude', 'New York gold'];

/* ── 卡片 ─────────────────────────────────────────────────────────── */

describe('全球机会卡', () => {
  it('loading / static / empty 各有可断言的文本；空载荷也是空态', () => {
    expect(mount(createElement(GlobalCard, props())).textContent).toContain('加载中…');
    const staticCard = mount(createElement(GlobalCard, props({ data: { status: 'static' } })));
    expect(staticCard.textContent).toContain('暂无数据');
    expect(staticCard.textContent).toContain('稍后自动刷新');
    expect(mount(createElement(GlobalCard, props({ data: { status: 'empty' } }))).textContent)
      .toContain('暂无数据');
    expect(mount(createElement(GlobalCard, props({ data: ready({ quotes: [], unavailable: [] }) }))).textContent)
      .toContain('暂无数据');
    expect(mount(createElement(GlobalCard, props({ data: ready({ series: [] }) }))).textContent)
      .toContain('暂无数据');
  });

  it('ready：七个资产按固定顺序、标签来自 i18n，值 + 涨跌 + asOf + 新浪来源', () => {
    const container = mount(createElement(GlobalCard, props({ data: ready(PAYLOAD) })));
    expect(container.querySelector('[data-tencent-card="global"]')).not.toBeNull();
    const rows = [...container.querySelectorAll<HTMLElement>('[data-global-asset]')];
    expect(rows).toHaveLength(7);
    expect(rows.map((row) => row.getAttribute('data-global-asset'))).toEqual([
      'sse', 'hangSeng', 'nasdaq', 'kospi', 'nikkei', 'brent', 'newYorkGold',
    ]);
    for (const [index, label] of ZH_LABELS.entries()) {
      expect(rows[index]!.textContent).toContain(label);
    }
    expect(rows[0]!.textContent).toContain('3,587.83');
    expect(rows[0]!.textContent).toContain('+3.25');
    expect(rows[0]!.textContent).toContain('+0.09%');
    expect(rows[2]!.textContent).toContain('-49.50');
    expect(rows[2]!.textContent).toContain('-0.25%');
    expect(container.querySelector('[data-global-asof]')?.textContent).toContain('更新于');
    expect(container.querySelector('[data-global-asof]')?.textContent).toMatch(/\d{2}:\d{2}:\d{2}/);
    expect(container.querySelector('[data-global-source]')?.textContent).toContain('数据来源：新浪财经');
    // 整卡点击归首页外框；卡里没有标的行/按钮。
    expect(container.querySelectorAll('button')).toHaveLength(0);
    expect(container.querySelector('[data-card-interactive]')).toBeNull();
  });

  it('分组、涨跌家数与表头：没有横条，表头与数据列同一套轨道', () => {
    const container = mount(createElement(GlobalCard, props({ data: ready(PAYLOAD) })));
    const groups = [...container.querySelectorAll<HTMLElement>('.dsh-invest-tencent-global-group-head')];
    expect(groups).toHaveLength(2);
    expect(groups[0]!.textContent).toContain('全球指数');
    expect(groups[0]!.textContent).toContain('5');
    expect(groups[1]!.textContent).toContain('商品');
    expect(groups[1]!.textContent).toContain('2');

    const breadth = container.querySelector('[data-global-breadth]')?.textContent ?? '';
    expect(breadth).toContain('5 涨');
    expect(breadth).toContain('2 跌');
    expect(breadth).not.toContain('平');

    const header = container.querySelector('[data-global-head]');
    for (const label of ['资产', '最新', '涨跌', '涨跌幅']) {
      expect(header?.textContent).toContain(label);
    }
    // 横条已移除：卡片行里只剩名称与三个数值。
    expect(container.querySelector('.dsh-invest-tencent-global-quote-bar')).toBeNull();
    expect(container.querySelector('.dsh-invest-tencent-global-quote-fill')).toBeNull();
    const quotes = [...container.querySelectorAll<HTMLElement>('[data-global-asset]')];
    expect(quotes[0]!.children).toHaveLength(4);
    expect(quotes[0]!.textContent).toContain('3,587.83');
    expect(quotes[2]!.querySelector('.dsh-invest-tencent-global-quote-pct')?.textContent)
      .toBe('-0.25%');
  });

  it('unavailable：缺失的资产画灰行，不把整张卡说成失败', () => {
    const container = mount(createElement(GlobalCard, props({
      data: ready({ quotes: QUOTES.slice(0, 6), unavailable: ['newYorkGold'] }),
    })));
    const rows = [...container.querySelectorAll<HTMLElement>('[data-global-asset]')];
    expect(rows).toHaveLength(7);
    expect(rows[6]!.textContent).toContain('纽约黄金');
    expect(rows[6]!.textContent).toContain('暂无行情');
  });

  it('error：说明 + 重试走 data.retry', () => {
    const retry = vi.fn();
    const container = mount(createElement(GlobalCard, props({
      data: { status: 'error', code: 'upstream-error', message: '上游不可用', retry },
    })));
    expect(container.textContent).toContain('上游不可用');
    expect(container.textContent).toContain('上游不可用');
    click(byText(container, '重试'));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('stale：照画旧值，提示交给外框状态章', () => {
    const container = mount(createElement(GlobalCard, props({ data: ready(PAYLOAD, true) })));
    expect(container.textContent).not.toContain('行情可能已过期');
    expect(container.textContent).toContain('上证指数');
  });

  it('英文：资产标签、来源与 asOf 都是英文', () => {
    const container = mount(createElement(GlobalCard, props({ locale: 'en', data: ready(PAYLOAD) })));
    for (const label of EN_LABELS) expect(container.textContent).toContain(label);
    expect(container.textContent).toContain('Source: Sina Finance');
    expect(container.textContent).toContain('As of');
    expect(container.textContent).toContain('Global markets');
  });
});

/* ── 详情 ─────────────────────────────────────────────────────────── */

describe('全球机会详情', () => {
  it('更大的表：七行 + 今开/最高/最低/行情时间，仍没有标的行', () => {
    const container = mount(createElement(GlobalDetail, detailProps({ data: ready(PAYLOAD) })));
    expect(container.querySelector('[data-tencent-detail="global"]')).not.toBeNull();
    const rows = [...container.querySelectorAll<HTMLElement>('[data-global-detail-index]')];
    expect(rows).toHaveLength(7);
    expect(rows[0]!.textContent).toContain('上证指数');
    expect(rows[0]!.textContent).toContain('3,587.83');
    // 列里只放 MM-DD HH:MM，完整时间进 title。
    expect(rows[0]!.textContent).toContain('11-18 15:35');
    expect(rows[0]!.querySelector('.dsh-invest-tencent-global-time')?.getAttribute('title'))
      .toBe('2026-11-18 15:35:59');
    expect(rows[0]!.textContent).toContain('3,596.55');
    for (const header of ['资产', '最新', '涨跌', '涨跌幅', '今开', '最高', '最低', '行情时间']) {
      expect(container.textContent).toContain(header);
    }
    expect(container.textContent).toContain('数据来源：新浪财经');
    expect(container.querySelectorAll('button')).toHaveLength(0);
    expect(container.querySelector('[data-card-interactive]')).toBeNull();
  });

  it('缺失的字段画 —，不拿 0 顶替', () => {
    const container = mount(createElement(GlobalDetail, detailProps({ data: ready(PAYLOAD) })));
    const rows = [...container.querySelectorAll<HTMLElement>('[data-global-detail-index]')];
    // 恒生/纳指没有今开/最高/最低/行情时间（上游不给），详情不编造。
    expect(rows[1]!.textContent).toContain('—');
    expect(rows[1]!.textContent).not.toContain('2026-11-18');
  });

  it('空载荷画空态；错误有重试', () => {
    expect(mount(createElement(GlobalDetail, detailProps({ data: ready({ quotes: [] }) }))).textContent)
      .toContain('暂无数据');

    const retry = vi.fn();
    const failed = mount(createElement(GlobalDetail, detailProps({
      data: { status: 'error', code: 'upstream-error', message: 'boom', retry },
    })));
    click(byText(failed, '重试'));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('详情页 header 的状态章已经表达,body 不再画过期提示', () => {
    const container = mount(createElement(GlobalDetail, detailProps({ data: ready(PAYLOAD, true) })));
    expect(container.textContent).not.toContain('行情可能已过期');
  });
});

/* ── 解析 ─────────────────────────────────────────────────────────── */

describe('snapshotOf', () => {
  it('只认 { quotes: [{ id: 七个之一, price/change/changePct: 有限数 }], unavailable }', () => {
    expect(snapshotOf(PAYLOAD)).toEqual(PAYLOAD);
    expect(snapshotOf(null)).toBeUndefined();
    expect(snapshotOf({})).toBeUndefined();
    expect(snapshotOf({ quotes: [] })).toBeUndefined();
    expect(snapshotOf({ series: [] })).toBeUndefined();
  });

  it('丢掉未知 id 与坏行；可选字段缺失是 null/省略，不补 0', () => {
    const snapshot = snapshotOf({
      quotes: [
        ...QUOTES,
        { id: 'unknown', price: 1, change: 0, changePct: 0 },
        { id: 'sse', price: '3587', change: 0, changePct: 0 },
      ],
      unavailable: ['kospi', 'unknown'],
    });
    expect(snapshot?.quotes).toHaveLength(7);
    expect(snapshot?.unavailable).toEqual(['kospi']);
    const hangSeng = snapshot?.quotes.find((one) => one.id === 'hangSeng');
    expect(hangSeng?.open).toBeNull();
    expect(hangSeng?.marketTime).toBeUndefined();
  });
});

/* ── 样式 ─────────────────────────────────────────────────────────── */

describe('全球机会样式', () => {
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
    collect(createElement(GlobalCard, props({ data: ready(PAYLOAD) })));
    collect(createElement(GlobalCard, props({ data: ready(PAYLOAD, true) })));
    collect(createElement(GlobalCard, props({ data: ready({ quotes: QUOTES.slice(0, 6), unavailable: ['newYorkGold'] }) })));
    collect(createElement(GlobalCard, props({ data: { status: 'loading' } })));
    collect(createElement(GlobalCard, props({ data: { status: 'empty' } })));
    collect(createElement(GlobalCard, props({
      data: { status: 'error', code: 'upstream-error', message: '上游不可用', retry: () => {} },
    })));
    collect(createElement(GlobalDetail, detailProps({ data: ready(PAYLOAD) })));

    expect(classNames.size).toBeGreaterThan(8);
    const missing = [...classNames].filter((name) => !TENCENT_CSS.includes(`.${name}`));
    expect(missing).toEqual([]);
  });

  it('全局机会用到的每个顶层选择器都在 dsh-invest 命名空间里', () => {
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
