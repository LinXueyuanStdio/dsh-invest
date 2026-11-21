import { expect, it, vi } from 'vitest';
import { SessionShell } from '../src/SessionShell.tsx';
import { createSessionUiState } from '../src/state.ts';
import { mount, sessionView } from './helpers.ts';

it('shows the pending approval in the order dock and sends the decision', () => {
  const view = sessionView();
  const ui = createSessionUiState({ executorIds: view.executors.map((entry) => entry.executorId), accountIds: view.accounts.map((entry) => entry.accountId), pendingApprovalIds: ['act-2'] });
  const onDecideApproval = vi.fn();
  const shell = mount(<SessionShell view={view} ui={ui} onUi={() => undefined} onDecideApproval={onDecideApproval} />);
  expect(shell.query('[data-approval-panel]')).not.toBeNull();
  shell.query<HTMLButtonElement>('[data-approval-action="allow"]')?.click();
  expect(onDecideApproval).toHaveBeenCalledWith('act-2', 'approved');
  shell.unmount();
});
