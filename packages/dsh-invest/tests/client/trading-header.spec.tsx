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

  test('a whole segment opens the strategy menu and an option navigates to detail', async () => {
    const onNavigate = vi.fn();
    const attached = { ...strategy, portfolio: { ...strategy.portfolio, attachedSessionId: 's1' } } as StrategyView;
    const view = mount(<TradingHeader t={t} view={{ kind: 'run', strategyId: 'main', runId: 'r1' }} strategies={[attached]} strategy={attached} run={run} onNavigate={onNavigate} onAction={vi.fn()} />);
    expect(view.text()).toContain('trading.session.attached');
    await flush(() => { (view.query('[data-testid="trading-strategy-segment"]') as HTMLButtonElement).click(); });
    expect(view.query('[data-testid="trading-strategy-menu"]')).not.toBeNull();
    await flush(() => { (view.query('[data-testid="trading-strategy-segment"]') as HTMLButtonElement).click(); });
    expect(view.query('[data-testid="trading-strategy-menu"]')).toBeNull();
    await flush(() => { (view.query('[data-testid="trading-strategy-segment"]') as HTMLButtonElement).click(); });
    await flush(() => { (view.query('[data-testid="trading-strategy-option-main"]') as HTMLButtonElement).click(); });
    expect(onNavigate).toHaveBeenCalledWith({ kind: 'strategy', strategyId: 'main' });
    await flush(() => { (view.query('[data-testid="trading-run-segment"]') as HTMLButtonElement).click(); });
    expect(view.query('[data-testid="trading-run-menu"]')).not.toBeNull();
    await flush(() => { (view.query('[data-testid="trading-run-segment"]') as HTMLButtonElement).click(); });
    expect(view.query('[data-testid="trading-run-menu"]')).toBeNull();
    await flush(() => { (view.query('[data-testid="trading-run-segment"]') as HTMLButtonElement).click(); });
    await flush(() => { (view.query('[data-testid="trading-run-option-r1"]') as HTMLButtonElement).click(); });
    expect(onNavigate).toHaveBeenCalledWith({ kind: 'run', strategyId: 'main', runId: 'r1' });
    view.unmount();
  });
});
