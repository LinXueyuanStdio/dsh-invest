import { expect, it, vi } from 'vitest';
import type { ExecutorSessionView, StrategyLink } from 'dsh-invest-executor-api';
import { translatorFor } from '../src/i18n.ts';
import { SessionShell } from '../src/SessionShell.tsx';
import { createSessionUiState, reduceSessionUi } from '../src/state.ts';
import { StrategyView } from '../src/StrategyView.tsx';
import { flush, mount, sessionView } from './helpers.ts';

const first: StrategyLink = { kind: 'strategy', strategyId: 'momentum', strategySessionId: 'instance-A', version: 'v1', expectedMode: 'paper' };
const second: StrategyLink = { ...first, strategySessionId: 'instance-B', version: 'v2' };

function linked(): ExecutorSessionView {
  const view = sessionView();
  const submitted = { ...view.inbox[0]!, actor: 'strategy' as const, strategySessionId: first.strategySessionId };
  return {
    ...view,
    strategies: [first, second],
    inbox: [
      { ...submitted, result: 'rejected', reason: 'no-cash', actionId: 'failed', time: 99 },
      { ...submitted, actionId: 'entry', time: 80 },
      { ...submitted, actionId: 'other-instance', strategySessionId: second.strategySessionId, time: 75 },
      { ...view.inbox[1]!, actor: 'strategy', strategySessionId: first.strategySessionId },
      { ...submitted, actionId: 'unconfirmed', result: 'unknown' },
      ...view.inbox.slice(0, 1),
      { ...submitted, actionId: 'old', strategySessionId: 'detached' },
    ],
  };
}

it('switches from trade to strategies without changing the dock or dropping approval', async () => {
  const view = linked();
  const base = createSessionUiState({ executorIds: view.executors.map(entry => entry.executorId) });
  const onUi = vi.fn();
  const shell = mount(<SessionShell view={view} ui={base} onUi={onUi} />);
  try {
    expect(shell.query('[data-view-tab="trade"]')?.getAttribute('aria-selected')).toBe('true');
    const strategy = shell.query('[data-view-tab="strategy"]') as HTMLButtonElement;
    expect(strategy.textContent).toBe('策略');
    await flush(() => strategy.click());
    expect(onUi).toHaveBeenCalledWith({ type: 'select-view', view: 'strategy' });
    const ui = reduceSessionUi(base, { type: 'select-view', view: 'strategy' });
    expect(ui).toEqual({ ...base, activeView: 'strategy' });
    shell.rerender(<SessionShell view={view} ui={ui} onUi={onUi} automationCard={<section data-test-automation="" />} />);
    expect(strategy.getAttribute('aria-selected')).toBe('true');
    expect(shell.query('[data-strategies] [data-test-automation]')).not.toBeNull();
    expect(shell.query('[data-approval-composer]')).not.toBeNull();
  } finally { shell.unmount(); }
});

it('attributes receipts to individual instances, filters issues and recovers on unlink', async () => {
  const view = linked();
  const page = mount(<StrategyView view={view} />);
  const actions = () => page.queryAll('[data-strategy-receipt]').map(row => row.getAttribute('data-strategy-receipt'));
  try {
    expect(actions()).toEqual(['failed', 'entry', 'act-2', 'unconfirmed']);
    expect(page.query('[data-strategy-receipt="act-2"]')?.getAttribute('data-outcome')).toBe('approval');
    expect(page.query('[data-strategy-receipt="failed"]')?.textContent).toContain('no-cash');
    await flush(() => (page.query('[data-strategy-toolbar] button:last-child') as HTMLButtonElement).click());
    expect(actions()).toEqual(['failed', 'act-2', 'unconfirmed']);
    await flush(() => (page.query('[data-strategy-instance="instance-B"]') as HTMLButtonElement).click());
    expect(actions()).toEqual(['other-instance']);
    expect(page.query('[data-strategy-info]')?.textContent).toContain('v2');
    page.rerender(<StrategyView view={{ ...view, strategies: [first] }} />);
    expect(actions()).toContain('entry');
    page.rerender(<StrategyView view={{ ...view, strategies: [] }} />);
    expect(page.query('[data-strategy-empty]')).not.toBeNull();
    expect(actions()).toHaveLength(0);
  } finally { page.unmount(); }
});

it('keeps compose receipts and membership when an account is filtered out', () => {
  const view = linked();
  const message = { ...view.inbox[1]!, name: 'message.send', actionId: 'signal', target: { kind: 'compose' as const } };
  const { accountId: _account, ...sessionMessage } = message;
  const page = mount(<StrategyView view={{ ...view, inbox: [sessionMessage, ...view.inbox] }} selectedAccountIds={['a3']} />);
  try {
    expect(page.queryAll('[data-strategy-instance]')).toHaveLength(2);
    expect(page.queryAll('[data-strategy-receipt]').map(row => row.getAttribute('data-strategy-receipt'))).toEqual(['signal', 'act-2']);
  } finally { page.unmount(); }
});

it('shows the actual mode in the connection guide and copies only the session identifier', async () => {
  const base = sessionView();
  const view = { ...base, accounts: base.accounts.slice(0, 1), strategies: [] };
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const page = mount(<StrategyView t={translatorFor('en')} view={view} />);
  try {
    expect(page.text()).toContain('No linked strategies');
    await flush(() => (page.query('[data-strategy-empty] button') as HTMLButtonElement).click());
    expect(writeText).toHaveBeenCalledWith(view.executorSessionId);
    await flush(() => (page.query('[data-strategies] > header button') as HTMLButtonElement).click());
    expect(page.text()).toContain('/dsh-invest/executor-sessions/es_1/link');
    expect(page.text()).toContain('X-Strategy-Session-Id: sample-01');
    expect(page.text()).toContain('"expectedMode": "paper"');
    page.rerender(<StrategyView view={{ ...view, accounts: [...view.accounts, { ...base.accounts[1]!, mode: 'live' }] }} />);
    expect(page.text()).toContain('当前会话不可接入');
    expect(page.text()).not.toContain('executor.link');
  } finally { page.unmount(); vi.unstubAllGlobals(); }
});

it('renders fills by executor, account and client order ID, independent of the action ID', () => {
  const base = linked();
  const order = { ...base.orders[0]!, status: 'filled', filledQty: '0.05' };
  const fill = { ...base.fills[0]!, clientOrderId: order.clientOrderId, accountId: order.accountId,
    executorId: order.executorId, qty: '0.05', price: '63781.1' };
  const receipt = { ...base.inbox[1]!, clientOrderId: order.clientOrderId };
  const page = mount(<StrategyView view={{ ...base, inbox: [receipt],
    orders: [order, { ...order, accountId: 'a2', qty: '999' }],
    fills: [fill, { ...fill, accountId: 'a2', price: '998' }] }} />);
  try {
    const row = page.query('[data-strategy-receipt="entry"]')!;
    expect(row.textContent).toContain(order.instrument!.ticker);
    expect(row.textContent).toContain('63781.1');
    expect(row.textContent).not.toContain('998');
    expect(row.textContent).not.toContain('999');
    expect(row.querySelector('strong')?.textContent).toBe('已成交');
  } finally { page.unmount(); }
});

it('shows only reports from the chosen instance and keeps source time distinct from receipt time', async () => {
  const observation = { strategySessionId: first.strategySessionId, seq: 23, receivedAt: 1700000000000,
    kind: 'decision' as const, summary: 'Keep cash', observedAt: 1000, cycleId: 'tick-12',
    metrics: [{ name: 'drawdown', value: -3, unit: '%' }] };
  const page = mount(<StrategyView view={{ ...linked(), strategyReports: [
    observation, { ...observation, seq: 22, summary: 'Previous' },
    { ...observation, seq: 20, strategySessionId: second.strategySessionId, summary: 'Another strategy' },
  ] }} />);
  try {
    const section = page.query('[data-strategy-reports]')!;
    expect(section.textContent).toContain('Keep cash');
    expect(section.textContent).toContain('-3 %');
    expect(section.textContent).toContain('1970');
    expect(section.textContent).not.toContain('Another strategy');
    expect(section.textContent).not.toContain('Previous');
    await flush(() => section.querySelector('button')!.click());
    expect(section.textContent).toContain('Previous');
    await flush(() => (page.query('[data-strategy-instance="instance-B"]') as HTMLButtonElement).click());
    expect(page.query('[data-strategy-reports]')?.textContent).toContain('Another strategy');
    expect(page.text()).not.toContain('Keep cash');
  } finally { page.unmount(); }
});
