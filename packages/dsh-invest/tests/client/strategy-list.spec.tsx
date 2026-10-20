import { describe, expect, test, vi } from 'vitest';
import { StrategyList } from '../../src/client/components/strategy-list.tsx';
import type { StrategyView } from '../../src/client/trading-workspace.ts';
import type { RunSummary, TradingRun } from '../../src/shared/trading/index.ts';
import { flush, mount } from './helpers/kit.ts';

const t = (key: string, params?: Record<string, string | number>): string => params === undefined ? key : `${key}:${String(params['count'])}:${String(params['runs'])}`;

/** 2026-10-19T00:00:00Z:固定到天,断言才不会随运行日漂移。 */
const DAY = Date.UTC(2026, 9, 19);

const account = { id: 'a1', label: 'Paper', dataProviderId: 'binance', executorId: 'paper', mode: 'paper', limits: {}, defaultRiskMode: 'autonomous', riskPolicyIds: [], createdAt: 1, updatedAt: 1 };
const run = (overrides: Partial<TradingRun> = {}): TradingRun => ({
  id: 'r1', slug: 'r1', name: 'Run 1', portfolioId: 's1', accountId: 'a1', executionMode: 'paper',
  sessionId: '', status: 'running', riskMode: 'autonomous', riskPolicies: [], createdAt: 2, ...overrides,
} as TradingRun);
const summary = (overrides: Partial<RunSummary> = {}): RunSummary => ({
  runId: 'r1', pnl: 12, pnlPct: 1.2, orders: 2, trades: 1, fees: 0.1, durationMs: 723_000, ...overrides,
});

const strategy = {
  id: 's1',
  slug: 's1',
  name: 'Main',
  portfolio: { id: 's1', slug: 's1', name: 'Main', accountIds: ['a1'], createdAt: 1, updatedAt: DAY },
  accounts: [account],
  runs: [run()],
  dataProviderIds: ['binance'],
  status: 'running',
  lastActivityAt: DAY,
} as unknown as StrategyView;

const empty = {
  ...strategy,
  id: 'empty',
  slug: 'empty',
  name: 'Empty',
  portfolio: { id: 'empty', slug: 'empty', name: 'Empty', accountIds: [], createdAt: 1, updatedAt: 0 },
  accounts: [],
  runs: [],
  dataProviderIds: [],
  status: 'created',
  lastActivityAt: 0,
} as StrategyView;

/** 全量 props:用例只覆盖自己关心的那几个。 */
function props(overrides: Record<string, unknown> = {}) {
  return {
    t,
    strategies: [strategy],
    onOpenStrategy: vi.fn(),
    onOpenRun: vi.fn(),
    onRunStrategy: vi.fn(),
    onNewStrategy: vi.fn(),
    ...overrides,
  } as Parameters<typeof StrategyList>[0];
}

async function search(view: ReturnType<typeof mount>, value: string): Promise<void> {
  const input = view.query('input[aria-label="trading.strategies.search"]') as HTMLInputElement;
  await flush(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('StrategyList', () => {
  test('renders the derived status pill on every parent row and expands runs on demand', async () => {
    const onOpenRun = vi.fn();
    const view = mount(<StrategyList {...props({ strategies: [strategy, empty], onOpenRun })} />);
    expect(view.queryAll('[data-testid^="strategy-row-"]')).toHaveLength(2);
    // 状态由 Run 推导:有运行的策略是运行中,没有运行的策略是待启动。
    expect(view.query('[data-testid="strategy-row-s1"] .dsh-invest-status')?.getAttribute('data-tone')).toBe('ok');
    expect(view.query('[data-testid="strategy-row-s1"] .dsh-invest-status')?.textContent).toContain('trading.run.status.running');
    expect(view.query('[data-testid="strategy-row-empty"] .dsh-invest-status')?.getAttribute('data-tone')).toBe('idle');
    expect(view.query('[data-testid="run-row-r1"]')).toBeNull();
    await flush(() => { (view.query('[data-testid="strategy-row-s1"] button') as HTMLButtonElement).click(); });
    expect(view.query('[data-testid="run-row-r1"]')).not.toBeNull();
    await flush(() => { (view.query('[data-testid="run-open-r1"]') as HTMLButtonElement).click(); });
    expect(onOpenRun).toHaveBeenCalledWith('s1', 'r1');
    await flush(() => { (view.query('[data-testid="strategy-row-s1"] button') as HTMLButtonElement).click(); });
    expect(view.query('[data-testid="run-row-r1"]')).toBeNull();
    view.unmount();
  });

  test('run rows carry duration, signed PnL and an open action', async () => {
    const onOpenRun = vi.fn();
    const view = mount(<StrategyList {...props({ summaries: { r1: summary() }, onOpenRun })} />);
    await flush(() => { (view.query('[data-testid="strategy-row-s1"] button') as HTMLButtonElement).click(); });
    const row = view.query('[data-testid="run-row-r1"]')!;
    expect(row.textContent).toContain('12m 03s');
    expect(row.textContent).toContain('+$12.00');
    expect(row.querySelector('.dsh-invest-strategy-pnl')?.getAttribute('data-tone')).toBe('up');
    expect(view.query('[data-testid="run-action-r1"]')?.textContent).toBe('trading.run.open');
    await flush(() => { (view.query('[data-testid="run-action-r1"]') as HTMLButtonElement).click(); });
    expect(onOpenRun).toHaveBeenCalledWith('s1', 'r1');
    view.unmount();
  });

  test('a zero PnL is flat and a missing summary is a dash, not a zero', async () => {
    const flat = { ...strategy, runs: [run({ id: 'r2' }), run({ id: 'r3', name: 'Run 3' })] } as StrategyView;
    const view = mount(<StrategyList {...props({ strategies: [flat], summaries: { r2: summary({ runId: 'r2', pnl: 0 }) } })} />);
    await flush(() => { (view.query('[data-testid="strategy-row-s1"] button') as HTMLButtonElement).click(); });
    const zero = view.query('[data-testid="run-row-r2"]')!;
    expect(zero.textContent).toContain('$0.00');
    expect(zero.querySelector('.dsh-invest-strategy-pnl')?.getAttribute('data-tone')).toBe('flat');
    const missing = view.query('[data-testid="run-row-r3"]')!;
    expect(missing.querySelector('[data-col="last"]')?.textContent).toBe('—');
    expect(missing.textContent).not.toContain('$');
    view.unmount();
  });

  test('search auto-expands the parent row whose run matched, and the toggle still collapses it', async () => {
    const view = mount(<StrategyList {...props({ strategies: [strategy, empty] })} />);
    await search(view, 'r1');
    expect(view.queryAll('[data-testid^="strategy-row-"]')).toHaveLength(1);
    expect(view.query('[data-testid="run-row-r1"]')).not.toBeNull();
    await flush(() => { (view.query('[data-testid="strategy-row-s1"] button') as HTMLButtonElement).click(); });
    expect(view.query('[data-testid="run-row-r1"]')).toBeNull();
    view.unmount();
  });

  test('opens a strategy and runs the strategy whose row action was clicked', async () => {
    const onOpenStrategy = vi.fn();
    const onRunStrategy = vi.fn();
    const view = mount(<StrategyList {...props({ onOpenStrategy, onRunStrategy })} />);
    await flush(() => { (view.query('[data-testid="strategy-open-s1"]') as HTMLButtonElement).click(); });
    expect(onOpenStrategy).toHaveBeenCalledWith('s1');
    // 行内动作必须传自己那条策略的 id:组件里没有「当前策略」这种东西。
    await flush(() => { (view.query('[data-testid="strategy-run-s1"]') as HTMLButtonElement).click(); });
    expect(onRunStrategy).toHaveBeenCalledWith('s1');
    expect(onRunStrategy).toHaveBeenCalledTimes(1);
    view.unmount();
  });

  test('refresh calls onRefresh once and is absent when the page gives no handler', async () => {
    const onRefresh = vi.fn();
    const view = mount(<StrategyList {...props({ onRefresh })} />);
    await flush(() => { (view.query('[data-testid="trading-refresh"]') as HTMLButtonElement).click(); });
    expect(onRefresh).toHaveBeenCalledTimes(1);
    view.unmount();

    const bare = mount(<StrategyList {...props()} />);
    expect(bare.query('[data-testid="trading-refresh"]')).toBeNull();
    bare.unmount();
  });

  test('sorts by last activity and restores the data order on the second click', async () => {
    const view = mount(<StrategyList {...props({ strategies: [empty, strategy] })} />);
    const order = () => view.queryAll('[data-testid^="strategy-row-"]').map((row) => row.getAttribute('data-testid'));
    expect(order()).toEqual(['strategy-row-empty', 'strategy-row-s1']);
    await flush(() => { (view.query('[data-testid="trading-sort-activity"]') as HTMLButtonElement).click(); });
    expect(order()).toEqual(['strategy-row-s1', 'strategy-row-empty']);
    await flush(() => { (view.query('[data-testid="trading-sort-activity"]') as HTMLButtonElement).click(); });
    expect(order()).toEqual(['strategy-row-empty', 'strategy-row-s1']);
    view.unmount();
  });

  test('a query that matches nothing says so instead of claiming there are no strategies', async () => {
    const view = mount(<StrategyList {...props({ strategies: [strategy, empty] })} />);
    await search(view, 'zzz');
    expect(view.text()).toContain('trading.strategies.noMatch');
    expect(view.text()).not.toContain('trading.strategies.empty');
    view.unmount();
  });

  test('renders the last-activity day in the given locale, ISO otherwise', () => {
    const iso = mount(<StrategyList {...props()} />);
    expect(iso.query('[data-testid="strategy-row-s1"] [data-col="last"]')?.textContent).toBe('2026-10-19');
    iso.unmount();

    // 只钉 ja-JP 会漏掉 en/zh 的分隔符差异;这两条是真实界面最常出现的两种。
    const en = mount(<StrategyList {...props({ locale: 'en' })} />);
    expect(en.query('[data-testid="strategy-row-s1"] [data-col="last"]')?.textContent).toBe('10/19/2026');
    en.unmount();

    const zh = mount(<StrategyList {...props({ locale: 'zh' })} />);
    expect(zh.query('[data-testid="strategy-row-s1"] [data-col="last"]')?.textContent).toBe('2026/10/19');
    zh.unmount();
  });

  test('renders human-approval risk and searches run slugs', async () => {
    const human = { ...strategy, runs: [run({ riskMode: 'human-approval', slug: 'r1' })] } as StrategyView;
    const view = mount(<StrategyList {...props({ strategies: [human] })} />);
    expect(view.text()).toContain('trading.risk.human');
    await search(view, 'r1');
    expect(view.queryAll('[data-testid^="strategy-row-"]')).toHaveLength(1);
    view.unmount();
  });

  test('search filters strategies by their own names, slugs and run names', async () => {
    const slugged = {
      ...empty,
      id: 'slugged',
      slug: 'beta',
      name: 'Alpha',
      portfolio: { id: 'slugged', slug: 'beta', name: 'Alpha', accountIds: [], createdAt: 1, updatedAt: DAY },
    } as StrategyView;
    const view = mount(<StrategyList {...props({ strategies: [strategy, slugged] })} />);
    await search(view, 'main');
    expect(view.queryAll('[data-testid^="strategy-row-"]')).toHaveLength(1);
    // 名字里没有、别名里有的策略也要能被搜到。
    await search(view, 'beta');
    expect(view.queryAll('[data-testid^="strategy-row-"]')).toHaveLength(1);
    expect(view.query('[data-testid="strategy-row-slugged"]')).not.toBeNull();
    // Run 名(而不是别名)同样要能命中。
    await search(view, 'run 1');
    expect(view.query('[data-testid="strategy-row-s1"]')).not.toBeNull();
    view.unmount();
  });

  test('每条 th/td 都带 data-col,窄面板才藏得掉低优先级列', () => {
    const view = mount(<StrategyList {...props()} />);
    // 列名是 CSS 容器查询与后续任务的共同契约:th 与 td 必须一一对上。
    expect(view.queryAll('thead [data-col]').map((cell) => cell.getAttribute('data-col')))
      .toEqual(['sources', 'accounts', 'risk', 'last', 'actions']);
    const cells = view.queryAll('[data-testid="strategy-row-s1"] [data-col]')
      .map((cell) => cell.getAttribute('data-col'));
    expect(cells).toEqual(['sources', 'accounts', 'risk', 'last', 'actions']);
    view.unmount();
  });

  test('shows an honest empty state', () => {
    const view = mount(<StrategyList {...props({ strategies: [] })} />);
    expect(view.text()).toContain('trading.strategies.empty');
    expect(view.text()).not.toContain('trading.strategies.noMatch');
    view.unmount();
  });
});
