import { useState } from 'react';
import { expect, it } from 'vitest';
import type { ExecutorSessionView } from 'dsh-invest-executor-api';
import { SessionShell } from '../src/SessionShell.tsx';
import { createSessionUiState, reduceSessionUi, type SessionUiState } from '../src/state.ts';
import { flush, HM, mount, sessionView } from './helpers.ts';

function Shell({ view }: { readonly view: ExecutorSessionView }) {
  const [ui, setUi] = useState<SessionUiState>(() => createSessionUiState({
    executorIds: [HM],
    accountIds: view.accounts.map((account) => account.accountId),
  }));
  return (
    <SessionShell
      view={view}
      ui={ui}
      onUi={(action) => setUi((current) => reduceSessionUi(current, action))}
      onSubmitTicket={() => {}}
    />
  );
}

function viewWithPosition(): ExecutorSessionView {
  const base = sessionView();
  return {
    ...base,
    approvals: [],
    positions: [{
      executorId: HM, accountId: 'a1', instrument: 'BTCUSDT', mode: 'paper',
      qty: '0.05', avg: '68418', mark: '68420.5', unrealizedPnl: '0.13', notional: '3421.03',
    }],
  };
}

it('opens a reduce-only market ticket from 平仓 and a TP/SL ticket from 保护单', async () => {
  const view = viewWithPosition();
  const shell = mount(<Shell view={view} />);

  await flush(() => { (shell.query('[data-dock-tab="positions"]') as HTMLButtonElement).click(); });
  await flush(() => { (shell.query('[data-pos-action="close"]') as HTMLButtonElement).click(); });

  const ticket = shell.query('[data-ticket]') as HTMLElement;
  expect(ticket.getAttribute('data-side')).toBe('sell');
  expect((shell.query('[data-ticket-qty]') as HTMLInputElement).value).toBe('0.05');
  expect(shell.query('[data-ticket-price]')).toBeNull();
  expect(shell.query('[data-ticket-reduce-only]')?.getAttribute('aria-checked')).toBe('true');
  expect(shell.query('[data-ticket-position]')?.textContent).toBe('0.05 · 多头');
  expect(shell.query('[data-ticket-submit]')?.textContent).toBe('卖出 / 做空 BTCUSDT');

  await flush(() => { (shell.query('[data-dock-tab="positions"]') as HTMLButtonElement).click(); });
  await flush(() => { (shell.query('[data-pos-action="protect"]') as HTMLButtonElement).click(); });

  expect((shell.query('[data-ticket-price]') as HTMLInputElement).value).toBe('68420.5');
  expect(shell.query('[data-ticket-tp]')).not.toBeNull();
  expect(shell.query('[data-ticket-sl]')).not.toBeNull();
});
