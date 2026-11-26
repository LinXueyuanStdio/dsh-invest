import type { ExecutorSessionView } from 'dsh-invest-executor-api';
import { expect, it } from 'vitest';
import { ChatView, buildChatRows } from '../src/ChatView.tsx';
import { mount, sessionView } from './helpers.ts';

function viewWith(event: { seq: number; time: number; type: string; data: unknown }): ExecutorSessionView {
  return { ...sessionView(), approvals: [], activity: [event] };
}

it('keeps the event type and payload on the row', () => {
  const rows = buildChatRows(viewWith({ seq: 1, time: 1, type: 'weird/thing', data: { a: 1 } }));
  expect(rows[0]!.unknown).toEqual({ type: 'weird/thing', payload: { a: 1 } });
});

it('shows the payload in a details block', () => {
  const chat = mount(<ChatView view={viewWith({ seq: 1, time: 1, type: 'weird/thing', data: { a: 1 } })} mode="detailed" onMode={() => {}} />);
  const details = chat.query('[data-chat-unknown-payload]');
  expect(details).not.toBeNull();
  expect(details!.querySelector('summary')!.textContent).toContain('weird/thing');
  expect(details!.querySelector('pre')!.textContent).toContain('"a": 1');
  chat.unmount();
});

it('truncates an oversized payload and reports the total length', () => {
  const big = 'x'.repeat(3_000);
  const chat = mount(<ChatView view={viewWith({ seq: 1, time: 1, type: 'weird/big', data: big })} mode="detailed" onMode={() => {}} />);
  const pre = chat.query('[data-chat-unknown-payload] pre')!;
  expect(pre.textContent!.length).toBeLessThanOrEqual(2_000);
  expect(chat.text()).toContain('已截断，共');
  chat.unmount();
});

it('does not mark a known event as unknown', () => {
  const rows = buildChatRows(viewWith({ seq: 1, time: 1, type: 'scheduler/tick', data: { evaluated: 1 } }));
  expect(rows[0]!.unknown).toBeUndefined();
});
