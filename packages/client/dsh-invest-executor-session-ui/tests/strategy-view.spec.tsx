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
    expect(shell.query('[data-strategies] > header h3')?.textContent).toContain('第三方策略实例');
    expect(shell.query('[data-strategy-list]')?.getAttribute('aria-label')).toBe('第三方策略实例');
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
    expect(page.text()).toContain('"X-Strategy-Session-Id": "sample-01"');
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

it('generates safe connection examples for the chosen transport and follows only the declared instance', async () => {
  const base = sessionView();
  const view = { ...base, accounts: base.accounts.slice(0, 1), strategies: [] };
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const page = mount(<StrategyView view={view} />);
  const click = (selector: string) => flush(() => (page.query(selector) as HTMLButtonElement).click());
  const code = () => page.query('[data-guide-source] code')?.textContent;
  const type = async (index: number, value: string) => {
    const input = page.queryAll('[data-strategy-guide] input')[index]!;
    await flush(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  try {
    await click('[data-strategies] > header button');
    const query = () => JSON.parse(page.query('[data-strategy-guide] details pre code')!.textContent!);
    expect(query()).toEqual({ executorSessionId: 'es_1', accountId: 'a1', kind: 'instruments' });
    const instrument = { venue: 'binance', market: 'linear-usdt', ticker: 'BTC/USDT:USDT' };
    page.rerender(<StrategyView view={{ ...view, accounts: [{ ...view.accounts[0]!, instruments: [instrument] }] }} />);
    expect(query()).toEqual({ executorSessionId: 'es_1', accountId: 'a1', kind: 'bars', instrument, timeframe: '15m', limit: 100 });
    await type(0, 'http://example.org');
    expect(code()).toBeUndefined();
    await type(0, 'https://example.org?key=never-include');
    expect(page.text()).not.toContain('never-include');
    expect(code()).toBeUndefined();
    await type(0, 'https://example.org:8443');
    await type(1, 'my-strategy');
    await type(2, 'invalid id');
    expect(code()).toBeUndefined();
    await type(2, 'worker-42');
    await type(3, "version'");
    expect(code()).toBeUndefined();
    await type(3, 'v3');
    expect(code()).toContain('HTTPSConnection("example.org:8443"');
    expect(code()).toContain('"X-Strategy-Session-Id": "worker-42"');
    expect(code()).toContain('/es_1?detail=full');
    expect(code()).toContain('/es_1/report');
    await click('[data-guide-options] button:nth-child(2)');
    expect(code()).toContain('wss://example.org:8443/dsh-invest/mux');
    expect(code()).toContain('"protocol": 2');
    expect(code()).toContain('"strategyId": "my-strategy"');
    expect(code()).toContain('"version": "v3"');
    await click('[data-guide-options] button:nth-child(3)');
    expect(code()).toContain("DSH_STRATEGY_SESSION_ID = 'worker-42'");
    expect(code()).toContain("DSH_INVEST_URL = 'https://example.org:8443'");
    expect(code()).toContain('executor.link');
    expect(code()).toContain('executor.read_snapshot');
    expect(code()).toContain('executor.report');
    expect(code()).not.toContain('executor.submit');
    await click('[data-guide-source] button');
    expect(writeText).toHaveBeenCalledWith(code());
    const strategy = { ...first, strategySessionId: 'worker-42', strategyId: 'my-strategy', version: 'v3' };
    const report = { strategySessionId: 'worker-42', kind: 'status' as const, summary: 'Verified', seq: 3, receivedAt: 1234 };
    page.rerender(<StrategyView view={{ ...view, strategies: [strategy],
      strategyReports: [{ ...report, strategySessionId: 'other', summary: 'Not ours' }, report] }} />);
    expect(page.query('[data-guide-check]')?.textContent).toContain('Verified');
    expect(page.query('[data-guide-check]')?.textContent).not.toContain('Not ours');
    await type(3, 'v4');
    expect(code()).toBeUndefined();
    expect(page.query('[data-guide-check]')).toBeNull();
  } finally { page.unmount(); vi.unstubAllGlobals(); }
});

it('warns on live sessions and suppresses samples after the session stops', async () => {
  const base = sessionView();
  const view = { ...base, accounts: [{ ...base.accounts[0]!, mode: 'live' as const }] };
  const page = mount(<StrategyView view={view} />);
  try {
    await flush(() => (page.query('[data-strategies] > header button') as HTMLButtonElement).click());
    expect(page.query('[data-strategy-guide] [role="alert"]')).toBeTruthy();
    expect(page.text()).toContain('"expectedMode": "live"');
    page.rerender(<StrategyView view={{ ...view, status: 'stopped' }} />);
    expect(page.query('[data-guide-source]')).toBeNull();
  } finally { page.unmount(); }
});

it('shows a new API key once and confirms removal by key ID without copying the secret to the list', async () => {
  const base = sessionView();
  const view = { ...base, accounts: base.accounts.slice(0, 1) };
  const issued = { name: 'Worker', keyId: 'key-one', createdAt: 1234, suffix: 'abcd', apiKey: 'test-secret-abcd' };
  const apiKeys = {
    listApiKeys: vi.fn(async () => []),
    createApiKey: vi.fn(async () => issued),
    deleteApiKey: vi.fn(async () => true),
  };
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const page = mount(<StrategyView view={view} apiKeys={apiKeys} />);
  const click = (selector: string) => flush(() => (page.query(selector) as HTMLButtonElement).click());
  try {
    await click('[data-manage-keys]');
    expect(apiKeys.listApiKeys).toHaveBeenCalledWith(view.executorSessionId);
    await flush(() => {
      const input = page.query('[data-strategy-keys] input')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Worker');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click('[data-strategy-keys] button[type="submit"]');
    expect(apiKeys.createApiKey).toHaveBeenCalledWith(view.executorSessionId, 'Worker');
    expect(page.query('[data-key-secret] code')?.textContent).toBe(issued.apiKey);
    expect(page.query('[data-key-row]')?.textContent).not.toContain(issued.apiKey);
    await click('[data-key-secret] button');
    expect(writeText).toHaveBeenCalledWith(issued.apiKey);
    await click('[data-key-secret] button:last-child');
    expect(page.text()).not.toContain(issued.apiKey);
    await click('[data-key-delete]');
    expect(apiKeys.deleteApiKey).not.toHaveBeenCalled();
    await click('[data-key-delete]');
    expect(apiKeys.deleteApiKey).toHaveBeenCalledWith(view.executorSessionId, 'key-one');
    expect(page.query('[data-key-row]')).toBeNull();
  } finally { page.unmount(); vi.unstubAllGlobals(); }
});

it.each(['zh', 'en'] as const)('copies one complete key management prompt for the current session in %s', async locale => {
  const base = sessionView();
  const view = { ...base, accounts: base.accounts.slice(0, 1), executorSessionId: 'es_paper_prompt' };
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const page = mount(<StrategyView t={translatorFor(locale)} view={view} />);
  try {
    await flush(() => (page.query('[data-strategies] > header button') as HTMLButtonElement).click());
    await flush(() => (page.query('[data-strategy-guide] summary') as HTMLElement).click());
    expect(page.queryAll('[data-key-prompt]')).toHaveLength(1);
    expect(page.queryAll('[data-key-prompt] button')).toHaveLength(1);
    const prompt = page.query('[data-key-prompt] p')!.textContent!;
    expect(prompt).toContain('invest_action');
    expect(prompt).toContain(view.executorSessionId);
    for (const operation of ['list', 'create', 'delete']) {
      expect(prompt).toContain('executor.api_key.' + operation);
    }
    expect(prompt).toContain('apiKeyId');
    expect(prompt).toContain('apiKey');
    await flush(() => (page.query('[data-key-prompt] button') as HTMLButtonElement).click());
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(prompt);
  } finally { page.unmount(); vi.unstubAllGlobals(); }
});
