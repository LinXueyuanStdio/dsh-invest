import { expect, it, vi } from 'vitest';
import { SessionShell } from '../src/SessionShell.tsx';
import { createSessionUiState } from '../src/state.ts';
import { flush, mount, sessionView, withPendingApproval } from './helpers.ts';

it('takes over the composer, hides the dock and keeps top tabs usable', async () => {
  const view = withPendingApproval(sessionView());
  const ui = createSessionUiState({ executorIds: view.executors.map((entry) => entry.executorId), accountIds: view.accounts.map((entry) => entry.accountId) });
  const onUi = vi.fn();
  const shell = mount(<SessionShell view={view} ui={ui} onUi={onUi} />);
  expect(shell.query('[data-approval-composer]')).not.toBeNull();
  expect(shell.query('[data-session-foot]')).not.toBeNull();
  expect(shell.query('[data-composer-dock]')?.hasAttribute('hidden')).toBe(true);
  await flush(() => { (shell.query('[data-view-tab="trade"]') as HTMLButtonElement).click(); });
  expect(onUi).toHaveBeenCalledWith({ type: 'select-view', view: 'trade' });
  expect(shell.query('[data-approval-composer]')).not.toBeNull();
  shell.unmount();
});

it('keeps the dock collapsed state when the pending approval clears', async () => {
  const view = withPendingApproval(sessionView());
  const ui = createSessionUiState({ executorIds: view.executors.map((entry) => entry.executorId), accountIds: view.accounts.map((entry) => entry.accountId) });
  const collapsed = { ...ui, collapsed: true };
  const shell = mount(<SessionShell view={view} ui={collapsed} onUi={() => {}} />);
  expect(shell.query('[data-approval-composer]')).not.toBeNull();
  shell.rerender(<SessionShell view={{ ...view, approvals: [] }} ui={collapsed} onUi={() => {}} />);
  await flush(() => {});
  expect(shell.query('[data-composer-dock]')?.hasAttribute('hidden')).toBe(false);
  expect(shell.query('[data-dock]')?.getAttribute('data-collapsed')).toBe('true');
  shell.unmount();
});
