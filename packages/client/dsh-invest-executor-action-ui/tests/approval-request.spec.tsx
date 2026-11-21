import { expect, it, vi } from 'vitest';
import { ApprovalRequest } from '../src/ApprovalRequest.tsx';
import { approval, mount } from './helpers.ts';

it('decides through one disabled-while-busy pair of buttons', () => {
  const onDecide = vi.fn();
  const view = mount(<ApprovalRequest view={approval()} onDecide={onDecide} />);
  const allow = view.query('[data-approval-action="allow"]') as HTMLButtonElement;
  const reject = view.query('[data-approval-action="reject"]') as HTMLButtonElement;
  expect(view.text()).toContain('剩余 05:00');
  expect(view.text()).toContain('自动拒绝');
  allow.click(); reject.click();
  expect(onDecide.mock.calls).toEqual([['approved'], ['rejected']]);

  view.rerender(<ApprovalRequest view={approval()} onDecide={onDecide} busy />);
  expect((view.query('[data-approval-action="allow"]') as HTMLButtonElement).disabled).toBe(true);
  expect((view.query('[data-approval-action="reject"]') as HTMLButtonElement).disabled).toBe(true);
});

it('removes the buttons once a decision exists and keeps the result visible', () => {
  const html = mount(<ApprovalRequest view={approval({ outcome: 'rejected', decidedBy: 'u-1', decisionSource: 'timeout' })} onDecide={() => {}} />);
  expect(html.query('[data-approval-action]')).toBeNull();
  expect(html.text()).toContain('已拒绝');
  expect(html.text()).toContain('timeout');
});

it('switches the timeout policy and simulates a timeout only before a decision', () => {
  const onPolicyChange = vi.fn();
  const onSimulateTimeout = vi.fn();
  const view = mount(<ApprovalRequest view={approval()} onDecide={() => {}} onPolicyChange={onPolicyChange} onSimulateTimeout={onSimulateTimeout} />);
  (view.query('[data-approval-policy="accept"]') as HTMLButtonElement).click();
  expect(onPolicyChange).toHaveBeenCalledWith('auto-accept');
  expect((view.query('[data-approval-policy="reject"]') as HTMLElement).getAttribute('aria-pressed')).toBe('true');
  (view.query('[data-approval-timeout-now]') as HTMLButtonElement).click();
  expect(onSimulateTimeout).toHaveBeenCalledOnce();

  view.rerender(<ApprovalRequest view={approval({ outcome: 'timeout' })} onDecide={() => {}} onPolicyChange={onPolicyChange} onSimulateTimeout={onSimulateTimeout} />);
  expect(view.query('[data-approval-timeout-now]')).toBeNull();
});

it('answers with Enter/Escape without touching the controls', () => {
  const enter = vi.fn();
  const first = mount(<ApprovalRequest view={approval()} onDecide={enter} />);
  const panel = first.query('[data-approval-panel]') as HTMLElement;
  panel.focus();
  panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  expect(enter).toHaveBeenLastCalledWith('approved');
  first.unmount();

  const escape = vi.fn();
  const second = mount(<ApprovalRequest view={approval()} onDecide={escape} />);
  const next = second.query('[data-approval-panel]') as HTMLElement;
  next.focus();
  next.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  expect(escape).toHaveBeenLastCalledWith('rejected');
  second.unmount();
});
