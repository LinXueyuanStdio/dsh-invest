/**
 * 简况渲染器:段落折叠只影响自己的正文,展开后表格才进 DOM。
 */

import { act, createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { DetailSectionBody } from '../../src/client/detail-section-body.tsx';
import type { ProfileDocument, ProfileLink } from '../../src/shared/detail.ts';
import { mount } from './helpers/kit.ts';

const doc: ProfileDocument = {
  title: '测试',
  subtitle: '603986 · 半导体',
  sections: [
    { id: 'overview', title: '公司概况', kind: 'facts', facts: [{ label: '行业', value: '半导体' }] },
    {
      id: 'financials',
      title: '主要财务指标',
      kind: 'table',
      columns: ['报告期', '营业收入', '营收同比'],
      rows: [['2025三季报', '1.5亿', '12.3%']],
    },
    { id: 'review', title: '经营评述', kind: 'text', text: '评述正文。' },
  ],
};

/**
 * 挂一份简况。
 * @param profile - 简况文档。
 * @returns 挂载句柄。
 */
function render(profile: ProfileDocument, onOpen?: (link: ProfileLink) => void) {
  return mount(createElement(DetailSectionBody, {
    tab: 'profile',
    onOpen,
    state: { status: 'ready', data: profile },
    locale: 'zh',
    onRetry: () => {},
    onMore: () => {},
  }));
}

/**
 * 点一段的折叠头。
 * @param view - 挂载句柄。
 * @param sectionId - 段的 id。
 */
function toggle(view: ReturnType<typeof render>, sectionId: string): void {
  const button = view.query(`[data-testid="stock-detail-section-${sectionId}"] button`);
  expect(button).not.toBeNull();
  act(() => { button?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
}

describe('DetailSectionBody 简况', () => {
  it('默认展开前三段,收起后表格与正文从 DOM 里消失', () => {
    const view = render(doc);
    const section = (): Element | null => view.query('[data-testid="stock-detail-section-financials"]');

    expect(section()?.getAttribute('data-open')).toBe('1');
    expect(section()?.querySelector('table')).not.toBeNull();
    expect(view.text()).toContain('2025三季报');

    toggle(view, 'financials');

    expect(section()?.getAttribute('data-open')).toBe('0');
    expect(section()?.querySelector('table')).toBeNull();
    // 折叠态仍给一行摘要,否则 15 段在展开前只能看标题。
    expect(section()?.querySelector('.dsh-invest-detail-section-digest')?.textContent).toContain('2025三季报');
    view.unmount();
  });

  it('数字列右对齐:营收与同比是数字,报告期不是', () => {
    const view = render(doc);
    const cells = [...view.queryAll('[data-testid="stock-detail-section-financials"] tbody td')];
    expect(cells.map((cell) => cell.classList.contains('is-numeric'))).toEqual([false, true, true]);
    view.unmount();
  });

  it('行业路径和表格保留原文，只有已标注的标的可点', () => {
    const onOpen = vi.fn();
    const board = { text: '半导体', venue: 'test.board', ticker: 'S1', name: '半导体' };
    const fund = { text: '行业基金', venue: 'test.fund', ticker: 'F1', name: '行业基金' };
    const view = render({ ...doc, sections: [
      { id: 'overview', title: '公司', kind: 'facts', facts: [
        { label: '所属行业', value: '电子-半导体', links: [board] },
        { label: '其他', value: '无关联', links: [fund] },
      ] },
      { id: 'holders', title: '股东', kind: 'table', columns: ['名称'], rows: [['1 行业基金'], ['2 其他']], rowLinks: [fund, null] },
    ] }, onOpen);
    expect(view.query('dd')?.textContent).toBe('电子-半导体');
    expect(view.queryAll('dd button')).toHaveLength(1);
    expect(view.queryAll('td button')).toHaveLength(1);
    act(() => {
      view.query('dd button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      view.query('td button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onOpen.mock.calls).toEqual([[board], [fund]]);
    view.unmount();
  });

  it('财务图按金额单位共用零线，亏损柱从零线向下，缺项不画柱', () => {
    const view = render({ ...doc, sections: [{
      id: 'financials', kind: 'table', title: '财务', columns: ['报告期', '营收', '同比', '净利'],
      rows: [['2025年报', '1亿', '—', '-2500万'], ['2024年报', '5000万', '—', '—']],
    }] });
    const bars = view.queryAll('[data-testid="stock-detail-financial-chart"] rect');
    expect(bars.map((bar) => Number(bar.getAttribute('height')))).toEqual([40, 80, 20]);
    expect(Number(bars[2]?.getAttribute('y'))).toBe(80);
    view.unmount();
  });

  it('主营构成按口径分别绘制，缺项不补齐、超出 100% 只显示原表', () => {
    const view = render({ ...doc, sections: [{
      id: 'business', kind: 'table', title: '主营', columns: ['类型', '项目', '收入', '占比'],
      rows: [['产品', '甲', '—', '75%'], ['地区', '乙', '—', '80%'], ['行业', '丙', '—', '65%'], ['行业', '丁', '—', '50%']],
    }] });
    expect(view.queryAll('circle[stroke-dasharray]').map((node) => node.getAttribute('stroke-dasharray'))).toEqual(['75 25', '80 20']);
    expect(view.queryAll('tbody tr')).toHaveLength(4);
    view.unmount();
  });
});
