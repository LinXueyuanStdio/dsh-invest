import { expect, it, vi } from 'vitest';
import { SessionApprovalComposer, mostUrgentApproval } from '../src/SessionApprovalComposer.tsx';
import { flush, mount, sessionView } from './helpers.ts';

function approval(id: string, remainingMs: number) {
  const base = sessionView().approvals[0]!;
  return { ...base, actionId: id, remainingMs };
}

it('keeps the first of equal urgency and selects a zero-remaining approval', () => {
  expect(mostUrgentApproval([approval('a', 5_000), approval('b', 5_000)])?.actionId).toBe('a');
  expect(mostUrgentApproval([approval('a', 0), approval('b', 5_000)])?.actionId).toBe('a');
});

it('starts with the most urgent approval and does not preempt it', async () => {
  const onDecide = vi.fn();
  const a = approval('a', 60_000);
  const b = approval('b', 5_000);
  const view = mount(<SessionApprovalComposer approvals={[a]} onDecide={onDecide} />);
  await flush(() => {});
  view.rerender(<SessionApprovalComposer approvals={[a, b]} onDecide={onDecide} />);
  await flush(() => {});
  expect(view.text()).toContain('2 / 2');
  await flush(() => { (view.query('[data-approval-action="allow"]') as HTMLButtonElement).click(); });
  expect(onDecide).toHaveBeenLastCalledWith('a', 'approved');
  view.unmount();
});

it('advances to the next most urgent after the active disappears', async () => {
  const onDecide = vi.fn();
  const a = approval('a', 60_000);
  const b = approval('b', 5_000);
  const view = mount(<SessionApprovalComposer approvals={[a, b]} onDecide={onDecide} />);
  await flush(() => {});
  await flush(() => { (view.query('[data-approval-action="allow"]') as HTMLButtonElement).click(); });
  expect(onDecide).toHaveBeenLastCalledWith('b', 'approved');
  view.rerender(<SessionApprovalComposer approvals={[a]} onDecide={onDecide} />);
  await flush(() => {});
  await flush(() => { (view.query('[data-approval-action="allow"]') as HTMLButtonElement).click(); });
  expect(onDecide).toHaveBeenLastCalledWith('a', 'approved');
  view.unmount();
});

it('shows the error only on the matching active approval and focuses the card', async () => {
  const a = approval('a', 60_000);
  const b = approval('b', 5_000);
  const view = mount(
    <SessionApprovalComposer approvals={[a, b]} error={{ actionId: 'a', message: 'server down' }} onDecide={() => {}} />,
  );
  await flush(() => {});
  expect(view.query('[data-approval-error]')).toBeNull();
  expect(document.activeElement).toBe(view.query('[data-approval-panel]'));
  view.rerender(<SessionApprovalComposer approvals={[a, b]} error={{ actionId: 'b', message: 'server down' }} onDecide={() => {}} />);
  await flush(() => {});
  expect(view.query('[data-approval-error]')?.textContent).toContain('server down');
  view.unmount();
});
