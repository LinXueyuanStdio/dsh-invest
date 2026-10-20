import { describe, expect, test, vi } from 'vitest';
import { StrategyList } from '../../src/client/components/strategy-list.tsx';
import type { StrategyView } from '../../src/client/trading-workspace.ts';
import { flush, mount } from './helpers/kit.ts';

const t = (key: string, params?: Record<string, string | number>): string => params === undefined ? key : `${key}:${String(params['count'])}:${String(params['runs'])}`;
const portfolio = { id: 'main', slug: 'main', name: 'Main', accountIds: ['paper'], createdAt: 1, updatedAt: 10 };
const strategy = {
  id: 'main', slug: 'main', name: 'Main', portfolio,
  accounts: [{ id: 'paper', label: 'Paper', dataProviderId: 'binance', executorId: 'paper', mode: 'paper', limits: {}, defaultRiskMode: 'autonomous', riskPolicyIds: [], createdAt: 1, updatedAt: 1 }],
  runs: [{ id: 'r1', slug: 'r1', name: 'Run 1', portfolioId: 'main', accountId: 'paper', executionMode: 'paper', sessionId: '', status: 'running', riskMode: 'autonomous', riskPolicies: [], createdAt: 2 }],
  dataProviderIds: ['binance'],
} as unknown as StrategyView;
const empty = { ...strategy, id: 'empty', slug: 'empty', name: 'Empty', portfolio: { ...portfolio, id: 'empty', slug: 'empty', name: 'Empty', accountIds: [] }, accounts: [], runs: [], dataProviderIds: [] } as StrategyView;

describe('StrategyList', () => {
  test('renders parent rows and expands runs on demand', async () => {
    const onOpenRun = vi.fn();
    const view = mount(<StrategyList t={t} strategies={[strategy, empty]} onOpenStrategy={vi.fn()} onOpenRun={onOpenRun} onRunStrategy={vi.fn()} onNewStrategy={vi.fn()} />);
    expect(view.queryAll('[data-testid^="strategy-row-"]')).toHaveLength(2);
    expect(view.query('[data-testid="run-row-r1"]')).toBeNull();
    await flush(() => { (view.query('[data-testid="strategy-row-main"] button') as HTMLButtonElement).click(); });
    expect(view.query('[data-testid="run-row-r1"]')).not.toBeNull();
    await flush(() => { (view.query('[data-testid="run-open-r1"]') as HTMLButtonElement).click(); });
    expect(onOpenRun).toHaveBeenCalledWith('main', 'r1');
    await flush(() => { (view.query('[data-testid="strategy-row-main"] button') as HTMLButtonElement).click(); });
    expect(view.query('[data-testid="run-row-r1"]')).toBeNull();
    view.unmount();
  });

  test('opens a strategy and starts a run from the row action', async () => {
    const onOpenStrategy = vi.fn();
    const onRunStrategy = vi.fn();
    const view = mount(<StrategyList t={t} strategies={[strategy]} onOpenStrategy={onOpenStrategy} onOpenRun={vi.fn()} onRunStrategy={onRunStrategy} onNewStrategy={vi.fn()} />);
    await flush(() => { (view.query('[data-testid="strategy-open-main"]') as HTMLButtonElement).click(); });
    expect(onOpenStrategy).toHaveBeenCalledWith('main');
    await flush(() => { (view.query('[data-testid="strategy-run-main"]') as HTMLButtonElement).click(); });
    expect(onRunStrategy).toHaveBeenCalledWith('main');
    view.unmount();
  });

  test('renders human-approval risk and searches run slugs', async () => {
    const human = { ...strategy, runs: [{ ...strategy.runs[0]!, riskMode: 'human-approval', slug: 'r1' }] } as StrategyView;
    const view = mount(<StrategyList t={t} strategies={[human]} onOpenStrategy={vi.fn()} onOpenRun={vi.fn()} onRunStrategy={vi.fn()} onNewStrategy={vi.fn()} />);
    expect(view.text()).toContain('trading.risk.human');
    const input = view.query('input[aria-label="trading.strategies.search"]') as HTMLInputElement;
    await flush(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'r1');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(view.queryAll('[data-testid^="strategy-row-"]')).toHaveLength(1);
    view.unmount();
  });

  test('search filters and collapses rows', async () => {
    const onNew = vi.fn();
    const view = mount(<StrategyList t={t} strategies={[strategy, empty]} onOpenStrategy={vi.fn()} onOpenRun={vi.fn()} onRunStrategy={vi.fn()} onNewStrategy={onNew} />);
    const input = view.query('input[aria-label="trading.strategies.search"]') as HTMLInputElement;
    await flush(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'run 1');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(view.queryAll('[data-testid^="strategy-row-"]')).toHaveLength(1);
    view.unmount();
  });

  test('每条 th/td 都带 data-col,窄面板才藏得掉低优先级列', () => {
    const view = mount(<StrategyList t={t} strategies={[strategy]} onOpenStrategy={vi.fn()} onOpenRun={vi.fn()} onRunStrategy={vi.fn()} onNewStrategy={vi.fn()} />);
    // 列名是 CSS 容器查询与后续任务的共同契约:th 与 td 必须一一对上。
    expect(view.queryAll('thead [data-col]').map((cell) => cell.getAttribute('data-col')))
      .toEqual(['sources', 'accounts', 'risk', 'last', 'actions']);
    const cells = view.queryAll('[data-testid="strategy-row-main"] [data-col]')
      .map((cell) => cell.getAttribute('data-col'));
    expect(cells).toEqual(['sources', 'accounts', 'risk', 'last', 'actions']);
    view.unmount();
  });

  test('shows an honest empty state', () => {
    const view = mount(<StrategyList t={t} strategies={[]} onOpenStrategy={vi.fn()} onOpenRun={vi.fn()} onRunStrategy={vi.fn()} onNewStrategy={vi.fn()} />);
    expect(view.text()).toContain('trading.strategies.empty');
    view.unmount();
  });
});
