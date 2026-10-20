import { describe, expect, test, vi } from 'vitest';
import { TradingHeader } from '../../src/client/components/trading-header.tsx';
import type { StrategyView } from '../../src/client/trading-workspace.ts';
import { flush, mount } from './helpers/kit.ts';

const t = (key: string): string => key;
const strategy = {
  id: 'main', slug: 'main', name: 'Main',
  portfolio: { id: 'main', slug: 'main', name: 'Main', accountIds: [], createdAt: 1, updatedAt: 1 },
  accounts: [], runs: [
    { id: 'r1', slug: 'r1', name: 'Run 1', portfolioId: 'main', accountId: 'paper', executionMode: 'paper', sessionId: '', status: 'running', riskMode: 'autonomous', riskPolicies: [], createdAt: 1 },
  ], dataProviderIds: ['binance'],
} as unknown as StrategyView;
const run = strategy.runs[0]!;

describe('TradingHeader', () => {
  test('list shows a root breadcrumb and the new-strategy action', () => {
    const onAction = vi.fn();
    const view = mount(<TradingHeader t={t} view={{ kind: 'list' }} strategies={[strategy]} onNavigate={vi.fn()} onAction={onAction} />);
    expect(view.text()).toContain('trading.workspace.root');
    (view.query('[data-testid="trading-new-strategy"]') as HTMLButtonElement).click();
    expect(onAction).toHaveBeenCalledWith('new-strategy');
  });

  test('detail shows the strategy menu and session only when attached', () => {
    const view = mount(<TradingHeader t={t} view={{ kind: 'strategy', strategyId: 'main' }} strategies={[strategy]} strategy={strategy} onNavigate={vi.fn()} onAction={vi.fn()} />);
    expect(view.text()).not.toContain('trading.session.attached');
    expect(view.query('[data-testid="trading-run-strategy"]')).not.toBeNull();
  });

  test('the breadcrumb is a labelled navigation and marks the current crumb', () => {
    const list = mount(<TradingHeader t={t} view={{ kind: 'list' }} strategies={[strategy]} onNavigate={vi.fn()} onAction={vi.fn()} />);
    expect(list.query('nav')?.getAttribute('aria-label')).toBe('trading.breadcrumb');
    // 列表页只有根这一粒,它就是当前位置。
    expect(list.query('[data-testid="trading-breadcrumb-root"]')?.getAttribute('aria-current')).toBe('page');
    list.unmount();

    const detail = mount(<TradingHeader t={t} view={{ kind: 'strategy', strategyId: 'main' }} strategies={[strategy]} strategy={strategy} onNavigate={vi.fn()} onAction={vi.fn()} />);
    expect(detail.query('[data-testid="trading-breadcrumb-root"]')?.getAttribute('aria-current')).toBeNull();
    const segment = detail.query('[data-testid="trading-strategy-segment"]')!;
    expect(segment.getAttribute('aria-current')).toBe('page');
    expect(segment.getAttribute('aria-haspopup')).toBe('menu');
    detail.unmount();

    const runView = mount(<TradingHeader t={t} view={{ kind: 'run', strategyId: 'main', runId: 'r1' }} strategies={[strategy]} strategy={strategy} run={run} onNavigate={vi.fn()} onAction={vi.fn()} />);
    // 两级都在时,当前粒是最后那粒 Run,策略粒不再标当前。
    expect(runView.query('[data-testid="trading-strategy-segment"]')?.getAttribute('aria-current')).toBeNull();
    expect(runView.query('[data-testid="trading-run-segment"]')?.getAttribute('aria-current')).toBe('page');
    expect(runView.query('[data-testid="trading-run-segment"]')?.getAttribute('aria-haspopup')).toBe('menu');
    runView.unmount();
  });

  test('the attached-session indicator carries a text label, not just a colour', () => {
    const attached = { ...strategy, portfolio: { ...strategy.portfolio, attachedSessionId: 's1' } } as StrategyView;
    const view = mount(<TradingHeader t={t} view={{ kind: 'strategy', strategyId: 'main' }} strategies={[attached]} strategy={attached} onNavigate={vi.fn()} onAction={vi.fn()} />);
    const session = view.query('.dsh-invest-workspace-session')!;
    expect(session.textContent).toContain('trading.session.attached');
    const dot = session.querySelector('.dsh-invest-workspace-session-dot')!;
    // 圆点是装饰;可读文本已在旁边,颜色不是唯一信息。
    expect(dot.getAttribute('aria-hidden')).toBe('true');
    view.unmount();
  });

  test('menus get the overflow-safe list class', async () => {
    const view = mount(<TradingHeader t={t} view={{ kind: 'run', strategyId: 'main', runId: 'r1' }} strategies={[strategy]} strategy={strategy} run={run} onNavigate={vi.fn()} onAction={vi.fn()} />);
    await flush(() => { (view.query('[data-testid="trading-strategy-segment"]') as HTMLButtonElement).click(); });
    expect(view.query('[role="menu"]')?.className).toBe('dsh-invest-workspace-menu-card');
    view.unmount();
  });

  test('a whole segment opens the strategy menu and an option navigates to detail', async () => {
    const onNavigate = vi.fn();
    const attached = { ...strategy, portfolio: { ...strategy.portfolio, attachedSessionId: 's1' } } as StrategyView;
    const view = mount(<TradingHeader t={t} view={{ kind: 'run', strategyId: 'main', runId: 'r1' }} strategies={[attached]} strategy={attached} run={run} onNavigate={onNavigate} onAction={vi.fn()} />);
    expect(view.text()).toContain('trading.session.attached');
    await flush(() => { (view.query('[data-testid="trading-strategy-segment"]') as HTMLButtonElement).click(); });
    expect(view.query('[role="menu"]')).not.toBeNull();
    await flush(() => { (view.query('[data-testid="trading-strategy-segment"]') as HTMLButtonElement).click(); });
    expect(view.query('[role="menu"]')).toBeNull();
    await flush(() => { (view.query('[data-testid="trading-strategy-segment"]') as HTMLButtonElement).click(); });
    await flush(() => { ([...view.queryAll('[role="menuitem"]')].find((item) => item.textContent?.includes('Main')) as HTMLButtonElement).click(); });
    expect(onNavigate).toHaveBeenCalledWith({ kind: 'strategy', strategyId: 'main' });
    await flush(() => { (view.query('[data-testid="trading-run-segment"]') as HTMLButtonElement).click(); });
    expect(view.query('[role="menu"]')).not.toBeNull();
    await flush(() => { (view.query('[data-testid="trading-run-segment"]') as HTMLButtonElement).click(); });
    expect(view.query('[role="menu"]')).toBeNull();
    await flush(() => { (view.query('[data-testid="trading-run-segment"]') as HTMLButtonElement).click(); });
    await flush(() => { ([...view.queryAll('[role="menuitem"]')].find((item) => item.textContent?.includes('Run 1')) as HTMLButtonElement).click(); });
    expect(onNavigate).toHaveBeenCalledWith({ kind: 'run', strategyId: 'main', runId: 'r1' });
    view.unmount();
  });

  test('hides the manual order action on a backtest run', () => {
    // 回测已经结束:手工下单会去碰一个没有订单门的 Run。
    const backtest = { ...run, kind: 'backtest' } as typeof run;
    const view = mount(<TradingHeader t={t} view={{ kind: 'run', strategyId: 'main', runId: 'r1' }} strategies={[strategy]} strategy={strategy} run={backtest} onNavigate={vi.fn()} onAction={vi.fn()} />);
    expect(view.query('[data-testid="trading-manual-order"]')).toBeNull();
    expect(view.query('[data-testid="trading-activity"]')).not.toBeNull();
    view.unmount();
  });
});
