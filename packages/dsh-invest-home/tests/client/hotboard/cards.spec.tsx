/**
 * 热榜的两张卡片(人气榜 / 7×24 快讯)作为**普通卡片 body**:数据来自容器折好的五态,
 * 「查看更多」就是卡片的 `open()`(宿主半把 target 指到页面栈)。
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import type { HomeCardData, HomeCardProps, HomeCardView } from '../../../src/shared/cards.ts';
import { HotRankCard } from '../../../src/client/hotboard/cards/hot-rank.tsx';
import { HotWireCard } from '../../../src/client/hotboard/cards/hot-wire.tsx';
import { DICT_EN } from '../../../src/client/i18nEn.ts';
import { DICT_ZH } from '../../../src/client/i18nZh.ts';
import { mount, type Mounted } from '../helpers/kit.ts';

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

function view(id: string): HomeCardView {
  return {
    id,
    name: { zh: id, en: id },
    description: { zh: id, en: id },
    available: true,
    enabled: true,
    position: 0,
    span: 1,
  };
}

/** 一张卡片的 props(只给卡片 body 真正用到的字段)。 */
function propsOf(data: HomeCardData, options: { locale?: string; open?: () => void } = {}): HomeCardProps {
  return {
    id: 'dsh-invest-home:hot',
    card: view('dsh-invest-home:hot'),
    data,
    active: true,
    open: options.open ?? (() => undefined),
    openInstrument: () => false,
    openPage: () => false,
    ...(options.locale === undefined ? {} : { locale: options.locale }),
  } as unknown as HomeCardProps;
}

/** 人气榜的一帧。 */
function hotData(): HomeCardData {
  return {
    status: 'ready',
    asOf: Date.now(),
    value: {
      items: [
        { ticker: '002242', name: '九阳股份', rank: 1, changePct: 3.71, reason: '小家电板块反弹' },
        { ticker: '600410', name: '华胜天成', rank: 2, changePct: -7.21 },
      ],
    },
  };
}

/** 快讯的一帧(第 1 条的摘要与标题重复)。 */
function wireData(): HomeCardData {
  return {
    status: 'ready',
    asOf: Date.now(),
    value: {
      items: [
        { id: 'n1', title: '恐慌指数升破 32 点', time: '2026-11-21 03:41:00', summary: '恐慌指数升破 32 点', url: 'https://example.test/n1' },
        { id: 'n2', title: '美联储理事库克讲话', time: '2026-11-21 03:36:00', summary: '库克表示当前金融条件过于宽松' },
      ],
    },
  };
}

describe('人气榜卡片', () => {
  it('名次/名称/代码/归因/涨跌幅都在,方向按涨跌着色', () => {
    mounted = mount(createElement(HotRankCard, propsOf(hotData())));
    expect(mounted.queryAll('.dsh-invest-home-hotrank-row')).toHaveLength(2);
    expect(mounted.queryAll('.dsh-invest-home-hotrank-rank[data-tier="top"]')).toHaveLength(2);
    expect(mounted.text()).toContain('九阳股份');
    expect(mounted.text()).toContain('002242');
    expect(mounted.text()).toContain('小家电板块反弹');
    expect(mounted.query('.dsh-invest-home-hotrank-pct.is-up')?.textContent).toBe('+3.71%');
    expect(mounted.query('.dsh-invest-home-hotrank-pct.is-down')?.textContent).toBe('-7.21%');
  });

  it('底部「查看更多」走卡片的 open(),不另开一条打开路径', () => {
    const open = vi.fn();
    mounted = mount(createElement(HotRankCard, propsOf(hotData(), { open, locale: 'en' })));
    const more = mounted.query('.dsh-invest-home-hotrank-more') as HTMLElement | null;
    expect(more?.textContent).toBe(DICT_EN['hotboard.more']);
    more?.click();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('失败态给原因与重试,不再把状态词画一遍在 body 里', () => {
    const retry = vi.fn();
    mounted = mount(createElement(HotRankCard, propsOf({
      status: 'error',
      code: 'upstream-error',
      message: '上游限速，5 秒后重试',
      retry,
    }, { locale: 'zh' })));
    expect(mounted.text()).toContain('上游限速，5 秒后重试');
    expect(mounted.text()).toContain(DICT_ZH['card.retry']);
    (mounted.query('.dsh-invest-home-card-state-action') as HTMLElement).click();
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('读取中画骨架,不说「暂无数据」', () => {
    mounted = mount(createElement(HotRankCard, propsOf({ status: 'loading' }, { locale: 'zh' })));
    expect(mounted.query('.dsh-invest-home-card-skeleton')).not.toBeNull();
    expect(mounted.text()).toContain(DICT_ZH['card.loading']);
    expect(mounted.text()).not.toContain(DICT_ZH['card.empty']);
  });

  it('空数据说「暂无数据」,不画空列表', () => {
    mounted = mount(createElement(HotRankCard, propsOf({ status: 'empty' }, { locale: 'zh' })));
    expect(mounted.query('.dsh-invest-home-hotrank')).toBeNull();
    expect(mounted.text()).toContain(DICT_ZH['card.empty']);
  });
});

describe('7×24 快讯卡片', () => {
  it('时钟 + 标题,标题是原文链接;与标题重复的摘要不画第二遍', () => {
    mounted = mount(createElement(HotWireCard, propsOf(wireData())));
    const links = mounted.queryAll('.dsh-invest-home-hotwire-link');
    expect(links).toHaveLength(2);
    expect(links[0]?.getAttribute('href')).toBe('https://example.test/n1');
    expect(links[0]?.getAttribute('target')).toBe('_blank');
    expect(mounted.text()).toContain('03:41');
    expect(mounted.queryAll('.dsh-invest-home-hotwire-summary')).toHaveLength(1);
    expect(mounted.text()).toContain('库克表示当前金融条件过于宽松');
  });

  it('失败态与榜单卡同一套:原因 + 重试', () => {
    const retry = vi.fn();
    mounted = mount(createElement(HotWireCard, propsOf({
      status: 'error',
      code: 'upstream-error',
      message: '数据源不可用',
      retry,
    }, { locale: 'zh' })));
    expect(mounted.text()).toContain('数据源不可用');
    const action = mounted.query('.dsh-invest-home-card-state-action') as HTMLElement;
    expect(action.textContent).toBe(DICT_ZH['card.retry']);
    action.click();
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('没有原文地址的行退回纯文本', () => {
    mounted = mount(createElement(HotWireCard, propsOf(wireData())));
    const second = mounted.queryAll('.dsh-invest-home-hotwire-link')[1];
    expect(second?.tagName.toLowerCase()).toBe('span');
  });
});
