import { act } from 'react';
import { describe, expect, it } from 'vitest';
import { DynamicsTab } from '../../src/client/components/dynamics-tab.tsx';
import { createLocaleHub, DICT_EN, DICT_ZH, NAMESPACE } from '../../src/client/i18n.ts';
import { flush, makeLocaleFace, mount, sessionView, singleCurrencyView } from './helpers.tsx';

const STATS = {
  a1: { equity: 11100, pnl: 130.5, dayPnl: 8, positionsValue: 7000, startingEquity: 11000 },
  a2: { equity: 42500, pnl: -80, dayPnl: -5, positionsValue: 37900 },
};

describe('交易动态页签', () => {
  it('状态条 / KPI / 交易流 / 权益构成 / 持仓一次画全', () => {
    const view = singleCurrencyView();
    const hub = createLocaleHub('zh');
    const tree = mount(<DynamicsTab view={view} selectedAccountIds={[]} stats={{ a1: STATS.a1 }} hub={hub} />);
    expect(tree.query('[data-executor-dynamics]')?.getAttribute('data-status')).toBe('running');
    for (const text of ['交易动态', '运行中', '组合权益', '未实现盈亏', '持仓市值', '待处理', '交易流', '权益构成', '持仓', '待处理']) {
      expect(tree.text()).toContain(text);
    }
    expect(tree.text()).toContain('11,100.00 USDT');
    expect(tree.text()).toContain('+130.50 USDT');
    expect(tree.queryAll('[data-kpi]')).toHaveLength(4);
    expect(tree.queryAll('[data-tape-row]')).toHaveLength(7);
    expect(tree.queryAll('[data-position]')).toHaveLength(1);
    expect(tree.queryAll('[data-segment]')).toHaveLength(1);
    // 单币种视图里剩下的审批只有已决策的那条。
    expect(tree.query('[data-empty]')).not.toBeNull();
    tree.unmount();
  });

  it('embedded 模式只画动态卡片，不重复页头/KPI', () => {
    const view = singleCurrencyView();
    const hub = createLocaleHub('zh');
    const tree = mount(<DynamicsTab view={view} selectedAccountIds={[]} stats={{ a1: STATS.a1 }} hub={hub} embedded />);
    expect(tree.query('[data-executor-dynamics]')?.getAttribute('data-embedded')).toBe('true');
    expect(tree.query('[data-embedded-status]')?.textContent).toMatch(/\d{2}:\d{2}/);
    expect(tree.query('[data-embedded-pending]')?.textContent).not.toBe('');
    expect(tree.queryAll('[data-kpi]')).toHaveLength(0);
    expect(tree.queryAll('[data-tape-row]')).toHaveLength(7);
    expect(tree.queryAll('[data-position]')).toHaveLength(1);
    tree.unmount();
  });

  it('交易流筛选只改列表,并回到第一页', async () => {
    const view = singleCurrencyView();
    const hub = createLocaleHub('zh');
    const tree = mount(<DynamicsTab view={view} selectedAccountIds={[]} hub={hub} />);
    await flush(() => { (tree.query('[data-filter="fills"]') as HTMLButtonElement).click(); });
    expect(tree.queryAll('[data-tape-row]')).toHaveLength(1);
    expect(tree.query('[data-tape-row]')?.getAttribute('data-kind')).toBe('fill');
    await flush(() => { (tree.query('[data-filter="orders"]') as HTMLButtonElement).click(); });
    expect(tree.queryAll('[data-tape-row]').map((row) => row.getAttribute('data-kind'))).toEqual(['order', 'order']);
    await flush(() => { (tree.query('[data-filter="actions"]') as HTMLButtonElement).click(); });
    expect(tree.queryAll('[data-tape-row]').some((row) => row.getAttribute('data-kind') === 'order')).toBe(false);
    tree.unmount();
  });

  it('searches the tape and keeps filter counts in the searched scope', async () => {
    const view = singleCurrencyView();
    const hub = createLocaleHub('zh');
    const tree = mount(<DynamicsTab view={view} selectedAccountIds={[]} hub={hub} />);
    const allCount = Number(tree.query('[data-tape-filter-count="all"]')?.textContent);
    expect(allCount).toBeGreaterThan(0);
    const search = tree.query('[data-tape-search]') as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setValue.call(search, 'BTC');
    await flush(() => { search.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(Number(tree.query('[data-tape-filter-count="all"]')?.textContent)).toBeLessThan(allCount);
    expect(tree.queryAll('[data-tape-row]').every((row) => row.textContent?.includes('BTC'))).toBe(true);
    await flush(() => { (tree.query('[data-tape-search]') as HTMLInputElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect((tree.query('[data-tape-search]') as HTMLInputElement).value).toBe('');
    tree.unmount();
  });

  it('多币种账户不做合并汇总', () => {
    const view = sessionView();
    const hub = createLocaleHub('zh');
    const tree = mount(<DynamicsTab view={view} selectedAccountIds={[]} hub={hub} />);
    expect(tree.text()).toContain('多币种');
    expect(tree.query('[data-composition-mixed]')?.textContent).toContain('多币种账户，不做合并汇总');
    expect(tree.queryAll('[data-segment]')).toHaveLength(0);
    tree.unmount();
  });

  it('审批不随账户筛选消失', () => {
    const hub = createLocaleHub('zh');
    const tree = mount(<DynamicsTab view={sessionView()} selectedAccountIds={['a1']} hub={hub} />);
    expect(tree.text()).toContain('BUY 100 0700.HK');
    expect(tree.text()).toContain('01:30 后到期');
    tree.unmount();
  });

  it('空态有可断言文本', () => {
    const hub = createLocaleHub('zh');
    const base = singleCurrencyView();
    const view = { ...base, activity: [], inbox: [], orders: [], fills: [], positions: [], approvals: [], reconcile: [] };
    const tree = mount(<DynamicsTab view={view} selectedAccountIds={[]} hub={hub} />);
    expect(tree.text()).toContain('还没有交易动态');
    expect(tree.text()).toContain('暂无持仓');
    expect(tree.text()).toContain('没有待处理的委托或审批');
    tree.unmount();
  });

  it('windows a long trade tape and keeps keyboard focus in the window', async () => {
    const base = singleCurrencyView();
    const template = base.activity.find((entry) => entry.type === 'fill/fill')!;
    const activity = Array.from({ length: 80 }, (_, index) => ({
      ...template,
      seq: 1000 + index,
      time: template.time + index * 1000,
    }));
    const view = { ...base, activity };
    const hub = createLocaleHub('zh');
    const tree = mount(<DynamicsTab view={view} selectedAccountIds={[]} hub={hub} />);
    expect(tree.queryAll('[data-tape-row]').length).toBeGreaterThan(0);
    expect(tree.queryAll('[data-tape-row]').length).toBeLessThan(80);
    expect(tree.query('[data-more]')).toBeNull();

    const scroller = tree.query('[data-tape-scroll]') as HTMLElement;
    const first = tree.query('[data-tape-row]') as HTMLElement;
    await act(async () => {
      first.focus();
      first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 120));
    });
    expect(document.activeElement?.hasAttribute('data-tape-row')).toBe(true);
    expect(scroller.scrollTop).toBeGreaterThanOrEqual(0);
    tree.unmount();
  });

  it('语言面切换后标题与文案跟着变', async () => {
    const { face, setLocale } = makeLocaleFace();
    face.register(NAMESPACE, { zh: DICT_ZH, en: DICT_EN });
    const hub = createLocaleHub('en');
    hub.attach(face);
    const view = singleCurrencyView();
    const tree = mount(<DynamicsTab view={view} selectedAccountIds={[]} hub={hub} />);
    expect(tree.text()).toContain('交易动态');
    await flush(() => { setLocale('en'); });
    expect(tree.text()).toContain('Trade dynamics');
    expect(tree.text()).toContain('Trade tape');
    expect(tree.text()).not.toContain('交易流');
    tree.unmount();
  });
});
