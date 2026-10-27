import { afterEach, describe, expect, test, vi } from 'vitest';
import { TradingHeader } from '../../src/client/components/trading-header.tsx';
import { setSessionId } from '../../src/client/shell.ts';
import type { StrategyView } from '../../src/client/trading-workspace.ts';
import type { TradingRun } from '../../src/shared/trading/index.ts';
import { flush, mount } from './helpers/kit.ts';

const t = (key: string): string => key;
const strategy = {
  id: 'main', slug: 'main', name: 'Main',
  strategy: { id: 'main', slug: 'main', name: 'Main', createdAt: 1, updatedAt: 1 },
  accounts: [], runs: [
    { id: 'r1', slug: 'r1', name: 'Run 1', strategyId: 'main', execution: { kind: 'paper', accountId: 'paper' }, sessionId: '', status: 'running', riskRuleId: 'full-access',  createdAt: 1 },
  ], dataProviderIds: ['binance'],
} as unknown as StrategyView;
const run = strategy.runs[0]!;

/** 造第 index 个策略;runs 用来把 Run 菜单也堆到阈值以上。 */
function strategyAt(index: number, runs: TradingRun[] = []): StrategyView {
  const id = `s${index}`;
  const name = `Strategy ${index}`;
  return {
    ...strategy,
    id,
    slug: id,
    name,
    strategy: { ...strategy.strategy, id, slug: id, name },
    runs,
  };
}

/** 造第 index 条 Run。 */
function runAt(index: number): TradingRun {
  return { ...run, id: `r${index}`, slug: `r${index}`, name: `Run ${index}` };
}

/**
 * 往搜索框里输入。
 * @param view - 已挂载的 Header。
 * @param value - 搜索词。
 */
async function search(view: ReturnType<typeof mount>, value: string): Promise<void> {
  const input = view.query('.dsh-invest-workspace-menu-search-input') as HTMLInputElement;
  await flush(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

/* 会话是模块级持有者:一条用例设过之后必须清掉,否则后面的用例会「恰好」通过。 */
afterEach(() => { setSessionId(undefined); });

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
    setSessionId('s1');
    const attached = { ...strategy, strategy: { ...strategy.strategy, attachedSessionId: 's1' } } as StrategyView;
    const view = mount(<TradingHeader t={t} view={{ kind: 'strategy', strategyId: 'main' }} strategies={[attached]} strategy={attached} onNavigate={vi.fn()} onAction={vi.fn()} />);
    const session = view.query('.dsh-invest-workspace-session')!;
    expect(session.textContent).toContain('trading.session.attached');
    const dot = session.querySelector('.dsh-invest-workspace-session-dot')!;
    // 圆点是装饰;可读文本已在旁边,颜色不是唯一信息。
    expect(dot.getAttribute('aria-hidden')).toBe('true');
    view.unmount();
  });

  test('a strategy attached to another session does not claim to be attached here', () => {
    setSessionId('s1');
    const other = { ...strategy, strategy: { ...strategy.strategy, attachedSessionId: 's2' } } as StrategyView;
    const view = mount(<TradingHeader t={t} view={{ kind: 'strategy', strategyId: 'main' }} strategies={[other]} strategy={other} onNavigate={vi.fn()} onAction={vi.fn()} />);
    // 「attached」是「挂在我这个会话上」,不是「挂在某个会话上」。
    expect(view.text()).not.toContain('trading.session.attached');
    view.unmount();
  });

  test('menus portal out of the breadcrumb and keep the overflow-safe list class', async () => {
    const view = mount(<TradingHeader t={t} view={{ kind: 'run', strategyId: 'main', runId: 'r1' }} strategies={[strategy]} strategy={strategy} run={run} onNavigate={vi.fn()} onAction={vi.fn()} />);
    await flush(() => { (view.query('[data-testid="trading-strategy-segment"]') as HTMLButtonElement).click(); });
    const strategyMenu = view.query('[role="menu"]')!;
    expect(strategyMenu.className).toBe('dsh-invest-workspace-menu-card');
    // 面包屑在滚动容器里,弹层必须 portal 出去;否则会被 overflow 裁掉。
    expect(strategyMenu.getAttribute('data-portal')).toBe('true');
    // 两段都从按钮左缘展开(用户要求 Run 菜单也 align=start)。
    expect(strategyMenu.getAttribute('data-align')).toBeNull();
    await flush(() => { (view.query('[data-testid="trading-run-segment"]') as HTMLButtonElement).click(); });
    expect(view.query('[role="menu"]')?.getAttribute('data-align')).toBe('start');
    // 当前项有 data-current,宿主在右侧画勾(我们不再自己塞第二个 Check)。
    expect(view.query('.dsh-invest-workspace-option[data-current="true"]')).not.toBeNull();
    view.unmount();
  });

  test('exactly 20 strategies keep the plain menu: no search box until the list is longer', async () => {
    const strategies = Array.from({ length: 20 }, (_, index) => strategyAt(index));
    const view = mount(<TradingHeader t={t} view={{ kind: 'strategy', strategyId: 's0' }} strategies={strategies} strategy={strategies[0]} onNavigate={vi.fn()} onAction={vi.fn()} />);
    await flush(() => { (view.query('[data-testid="trading-strategy-segment"]') as HTMLButtonElement).click(); });
    expect(view.query('.dsh-invest-workspace-menu-search-input')).toBeNull();
    expect(view.queryAll('[role="menuitem"]')).toHaveLength(20);
    view.unmount();
  });

  test('21 strategies put a search box above the rows, and typing filters them', async () => {
    const strategies = Array.from({ length: 21 }, (_, index) => strategyAt(index));
    const onNavigate = vi.fn();
    const view = mount(<TradingHeader t={t} view={{ kind: 'strategy', strategyId: 's0' }} strategies={strategies} strategy={strategies[0]} onNavigate={onNavigate} onAction={vi.fn()} />);
    await flush(() => { (view.query('[data-testid="trading-strategy-segment"]') as HTMLButtonElement).click(); });

    const input = view.query('.dsh-invest-workspace-menu-search-input') as HTMLInputElement;
    expect(input).not.toBeNull();
    // 打开即聚焦:否则键盘用户按 Tab 会被 Menu 送进第一行,到不了搜索框。
    expect(document.activeElement).toBe(input);
    // 搜索框在列表顶部,不是排在 21 行之后:输入先于第一条 menuitem。
    const firstRow = view.query('[role="menuitem"]')!;
    expect(input.compareDocumentPosition(firstRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await search(view, 'Strategy 20');
    const rows = view.queryAll('[role="menuitem"]');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.textContent).toContain('Strategy 20');
    await flush(() => { (rows[0] as HTMLButtonElement).click(); });
    expect(onNavigate).toHaveBeenCalledWith({ kind: 'strategy', strategyId: 's20' });
    // 下次打开是完整列表:搜索词不跨这一次打开存活。
    await flush(() => { (view.query('[data-testid="trading-strategy-segment"]') as HTMLButtonElement).click(); });
    expect((view.query('.dsh-invest-workspace-menu-search-input') as HTMLInputElement).value).toBe('');
    expect(view.queryAll('[role="menuitem"]')).toHaveLength(21);
    view.unmount();
  });

  test('a search with no match says so instead of showing an empty card', async () => {
    const strategies = Array.from({ length: 21 }, (_, index) => strategyAt(index));
    const view = mount(<TradingHeader t={t} view={{ kind: 'strategy', strategyId: 's0' }} strategies={strategies} strategy={strategies[0]} onNavigate={vi.fn()} onAction={vi.fn()} />);
    await flush(() => { (view.query('[data-testid="trading-strategy-segment"]') as HTMLButtonElement).click(); });
    await search(view, 'no such strategy');
    expect(view.queryAll('[role="menuitem"]')).toHaveLength(0);
    expect(view.query('.dsh-invest-workspace-menu-empty')?.textContent).toBe('trading.breadcrumb.noMatch');
    view.unmount();
  });

  test('more than 20 runs get the same search and match by slug or status text', async () => {
    const runs = Array.from({ length: 21 }, (_, index) => runAt(index));
    const owner = strategyAt(0, runs);
    const onNavigate = vi.fn();
    const view = mount(<TradingHeader t={t} view={{ kind: 'run', strategyId: 's0', runId: 'r0' }} strategies={[owner]} strategy={owner} run={runs[0]} onNavigate={onNavigate} onAction={vi.fn()} />);
    await flush(() => { (view.query('[data-testid="trading-run-segment"]') as HTMLButtonElement).click(); });
    expect(view.query('.dsh-invest-workspace-menu-search-input')).not.toBeNull();

    await search(view, 'r20');
    const rows = view.queryAll('[role="menuitem"]');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.textContent).toContain('Run 20');
    await flush(() => { (rows[0] as HTMLButtonElement).click(); });
    expect(onNavigate).toHaveBeenCalledWith({ kind: 'run', strategyId: 's0', runId: 'r20' });
    view.unmount();
  });

  test('a whole segment opens the strategy menu and an option navigates to detail', async () => {
    setSessionId('s1');
    const onNavigate = vi.fn();
    const attached = { ...strategy, strategy: { ...strategy.strategy, attachedSessionId: 's1' } } as StrategyView;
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
    const backtest = { ...run, execution: { kind: 'backtest', initialCash: 10_000 } } as typeof run;
    const view = mount(<TradingHeader t={t} view={{ kind: 'run', strategyId: 'main', runId: 'r1' }} strategies={[strategy]} strategy={strategy} run={backtest} onNavigate={vi.fn()} onAction={vi.fn()} />);
    expect(view.query('[data-testid="trading-manual-order"]')).toBeNull();
    // 待审批与审计仍然可达:它属于工作区,不属于这个 Run。
    expect(view.query('[data-testid="trading-inbox"]')).not.toBeNull();
    view.unmount();
  });

  test('the inbox sits at the end of the breadcrumb and carries the pending count', () => {
    const onAction = vi.fn();
    const view = mount(<TradingHeader t={t} view={{ kind: 'list' }} strategies={[strategy]} pendingApprovals={2} onNavigate={vi.fn()} onAction={onAction} />);
    const inbox = view.query('[data-testid="trading-inbox"]') as HTMLButtonElement;
    // 面包屑末尾,不是右侧动作区:入口与「当前在哪」同一条线。
    expect(inbox.closest('nav')).not.toBeNull();
    expect(view.query('.dsh-invest-workspace-inbox-count')?.textContent).toBe('2');
    expect(inbox.getAttribute('aria-label')).toBe('trading.inbox.labelWithCount');
    inbox.click();
    expect(onAction).toHaveBeenCalledWith('activity');
    view.unmount();
  });

  test('an empty inbox keeps the button but drops the badge', () => {
    const view = mount(<TradingHeader t={t} view={{ kind: 'list' }} strategies={[strategy]} onNavigate={vi.fn()} onAction={vi.fn()} />);
    const inbox = view.query('[data-testid="trading-inbox"]') as HTMLButtonElement;
    expect(inbox.getAttribute('aria-label')).toBe('trading.inbox.label');
    expect(view.query('.dsh-invest-workspace-inbox-count')).toBeNull();
    view.unmount();
  });
});
