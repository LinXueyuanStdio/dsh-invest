import { describe, expect, test, vi } from 'vitest';
import { StrategyDetail } from '../../src/client/components/strategy-detail.tsx';
import type { StrategyView } from '../../src/client/trading-workspace.ts';
import { flush, mount } from './helpers/kit.ts';

const t = (key: string): string => key;
const portfolio = { id: 'main', slug: 'main', name: 'Main', accountIds: [], createdAt: 1, updatedAt: 10 };
const strategy = {
  id: 'main', slug: 'main', name: 'Main', portfolio,
  accounts: [{ id: 'paper', label: 'Paper', executorId: 'paper', mode: 'paper', limits: {}, defaultRiskMode: 'autonomous', riskPolicyIds: [], createdAt: 1, updatedAt: 1 }],
  runs: [{ id: 'r1', slug: 'r1', name: 'Run 1', portfolioId: 'main', accountId: 'paper', executionMode: 'paper', sessionId: '', status: 'running', riskMode: 'autonomous', riskPolicies: [], createdAt: 2 }],
  dataProviderIds: ['binance'],
} as unknown as StrategyView;

describe('StrategyDetail', () => {
  test('runs are the first block and open a run', async () => {
    const onOpenRun = vi.fn();
    const view = mount(<StrategyDetail t={t} strategy={strategy} onOpenRun={onOpenRun} onRunStrategy={vi.fn()} onBack={vi.fn()} />);
    expect(view.text().indexOf('Run 1')).toBeLessThan(view.text().indexOf('strategy.md'));
    await flush(() => { (view.query('[data-testid="detail-run-r1"]') as HTMLButtonElement).click(); });
    expect(onOpenRun).toHaveBeenCalledWith('r1');
    view.unmount();
  });

  test('renders human risk mode, started date, and empty config', () => {
    const human = { ...strategy, accounts: [], dataProviderIds: [], runs: [{ ...strategy.runs[0]!, riskMode: 'human-approval', startedAt: 5 }] } as unknown as StrategyView;
    const view = mount(<StrategyDetail t={t} strategy={human} onOpenRun={vi.fn()} onRunStrategy={vi.fn()} onBack={vi.fn()} />);
    expect(view.text()).toContain('trading.risk.human');
    expect(view.text()).toContain('1970-01-01');
    expect(view.text()).toContain('trading.strategy.noAccounts');
    view.unmount();
  });

  test('renders strategy.md from the API when available', async () => {
    const api = { async readStrategyDocument() { return { path: 'strategies/main/strategy.md', markdown: '# Main plan\n' }; } } as never;
    const view = mount(<StrategyDetail t={t} strategy={strategy} onOpenRun={vi.fn()} onRunStrategy={vi.fn()} onBack={vi.fn()} api={api} />);
    await flush(() => {});
    expect(view.text()).toContain('# Main plan');
    view.unmount();
  });

  test('shows a strategy.md read failure', async () => {
    const failing = { async readStrategyDocument() { throw new Error('disk down'); } } as never;
    const view = mount(<StrategyDetail t={t} strategy={strategy} onOpenRun={vi.fn()} onRunStrategy={vi.fn()} onBack={vi.fn()} api={failing} />);
    await flush(() => {});
    expect(view.text()).toContain('disk down');
    view.unmount();
  });

  test('runs 表格的列带 data-col(窄面板藏掉低优先级列,而不是整块数据)', () => {
    const view = mount(<StrategyDetail t={t} strategy={strategy} onOpenRun={vi.fn()} onRunStrategy={vi.fn()} onBack={vi.fn()} />);
    expect(view.queryAll('.dsh-invest-strategy-table thead [data-col]').map((cell) => cell.getAttribute('data-col')))
      .toEqual(['name', 'status', 'started', 'risk']);
    view.unmount();
  });

  test('shows zero-run and unavailable strategy.md states honestly', () => {
    const empty = { ...strategy, runs: [] } as StrategyView;
    const view = mount(<StrategyDetail t={t} strategy={empty} onOpenRun={vi.fn()} onRunStrategy={vi.fn()} onBack={vi.fn()} />);
    expect(view.text()).toContain('trading.runs.empty');
    expect(view.text()).toContain('trading.files.unavailable');
    expect(view.text()).not.toContain('# ');
    view.unmount();
  });
});
