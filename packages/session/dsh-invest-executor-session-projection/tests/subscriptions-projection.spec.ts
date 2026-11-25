import { expect, test } from 'vitest';
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import * as projection from '../src/index.ts';
import { projectExecutorSession } from '../src/snapshot.ts';

const T = (seq: number): number => 1_700_000_000_000 + seq;

const ev = (seq: number, type: ExecutorEvent['type'], data: unknown): ExecutorEvent => ({ seq, time: T(seq), type, data });

const KEY = { venue: 'binance', family: 'spot', symbol: 'BTCUSDT', timeframe: '1m' } as const;

function call(seq: number, actionId: string, name: string, agentSessionId: string, args: unknown): ExecutorEvent {
  return ev(seq, 'action/call', {
    actionId,
    name,
    actor: 'agent',
    admission: 'next-step',
    target: { kind: 'compose' },
    agentSessionId,
    args,
  });
}

const subscribe = (seq: number, actionId: string, agentSessionId: string, kind: string = 'bars', key: unknown = KEY): ExecutorEvent =>
  call(seq, actionId, 'subscribe', agentSessionId, { kind, key });

const unsubscribe = (seq: number, actionId: string, agentSessionId: string, subscriptionId: string): ExecutorEvent =>
  call(seq, actionId, 'unsubscribe', agentSessionId, { subscriptionId });

const accepted = (seq: number, actionId: string, subscriptionId: string): ExecutorEvent =>
  ev(seq, 'action/result', { actionId, status: 'accepted', data: { subscriptionId } });

test('opens a subscription when the accepted result lands', () => {
  const snapshot = projectExecutorSession([subscribe(1, 'a1', 'agent-1'), accepted(2, 'a1', 'sub_1')]);
  expect(snapshot.subscriptions).toEqual([
    { subscriptionId: 'sub_1', agentSessionId: 'agent-1', kind: 'bars', key: KEY, openedAt: T(2) },
  ]);
});

test('keeps the call pending until an accepted result arrives', () => {
  expect(projectExecutorSession([subscribe(1, 'a1', 'agent-1')]).subscriptions).toEqual([]);
  expect(projectExecutorSession([
    subscribe(1, 'a1', 'agent-1'),
    ev(2, 'action/result', { actionId: 'a1', status: 'rejected', data: { code: 'bad-args' } }),
  ]).subscriptions).toEqual([]);
});

test('closes on the unsubscribe intent, not on its result', () => {
  const opened = [subscribe(1, 'a1', 'agent-1'), accepted(2, 'a1', 'sub_1')];
  const closed = projectExecutorSession([...opened, unsubscribe(3, 'u1', 'agent-1', 'sub_1')]);
  expect(closed.subscriptions[0]).toEqual({
    subscriptionId: 'sub_1', agentSessionId: 'agent-1', kind: 'bars', key: KEY, openedAt: T(2), closedAt: T(3),
  });
  const rejected = projectExecutorSession([
    ...opened,
    unsubscribe(3, 'u1', 'agent-1', 'sub_1'),
    ev(4, 'action/result', { actionId: 'u1', status: 'rejected', data: { code: 'unknown-subscription' } }),
  ]);
  expect(rejected.subscriptions[0]?.closedAt).toBe(T(3));
});

test('keeps the first close and ignores an unknown id', () => {
  const events = [
    subscribe(1, 'a1', 'agent-1'),
    accepted(2, 'a1', 'sub_1'),
    unsubscribe(3, 'u1', 'agent-1', 'sub_1'),
    unsubscribe(4, 'u2', 'agent-1', 'sub_1'),
    unsubscribe(5, 'u3', 'agent-1', 'sub_404'),
  ];
  const snapshot = projectExecutorSession(events);
  expect(snapshot.subscriptions).toHaveLength(1);
  expect(snapshot.subscriptions[0]?.closedAt).toBe(T(3));
});

test('ignores a duplicate subscription id and a duplicate result', () => {
  const duplicated = projectExecutorSession([
    subscribe(1, 'a1', 'agent-1'),
    accepted(2, 'a1', 'sub_1'),
    subscribe(3, 'a2', 'agent-2', 'quotes', { ids: ['BTCUSDT'] }),
    accepted(4, 'a2', 'sub_1'),
  ]);
  expect(duplicated.subscriptions).toHaveLength(1);
  expect(duplicated.subscriptions[0]).toMatchObject({ agentSessionId: 'agent-1', kind: 'bars', openedAt: T(2) });

  const repeated = projectExecutorSession([subscribe(1, 'a1', 'agent-1'), accepted(2, 'a1', 'sub_1'), accepted(3, 'a1', 'sub_1')]);
  expect(repeated.subscriptions).toHaveLength(1);
  expect(repeated.subscriptions[0]?.openedAt).toBe(T(2));
});

test('an unsubscribe from another agent session does not close the owner', () => {
  const snapshot = projectExecutorSession([
    subscribe(1, 'a1', 'agent-1'),
    accepted(2, 'a1', 'sub_1'),
    unsubscribe(3, 'u1', 'agent-2', 'sub_1'),
    unsubscribe(4, 'u2', 'agent-1', 'sub_1'),
  ]);
  expect(snapshot.subscriptions[0]?.closedAt).toBe(T(4));
});

test('drops a pending subscribe when its agent session unlinks', () => {
  const snapshot = projectExecutorSession([
    subscribe(1, 'a1', 'agent-1'),
    ev(2, 'link/unlinked', { sessionId: 'agent-1', reason: 'user' }),
    accepted(3, 'a1', 'sub_1'),
  ]);
  expect(snapshot.subscriptions).toEqual([]);
});

test('keeps the pending subscribes of other agent sessions on unlink', () => {
  const snapshot = projectExecutorSession([
    subscribe(1, 'a1', 'agent-1'),
    subscribe(2, 'a2', 'agent-2'),
    ev(3, 'link/unlinked', { sessionId: 'agent-1', reason: 'user' }),
    accepted(4, 'a1', 'sub_1'),
    accepted(5, 'a2', 'sub_2'),
  ]);
  expect(snapshot.subscriptions).toEqual([
    { subscriptionId: 'sub_2', agentSessionId: 'agent-2', kind: 'bars', key: KEY, openedAt: T(5) },
  ]);
});

test('drops every pending subscribe when link/unlinked carries no sessionId', () => {
  const snapshot = projectExecutorSession([
    subscribe(1, 'a1', 'agent-1'),
    subscribe(2, 'a2', 'agent-2'),
    ev(3, 'link/unlinked', { reason: 'user' }),
    accepted(4, 'a1', 'sub_1'),
    accepted(5, 'a2', 'sub_2'),
  ]);
  expect(snapshot.subscriptions).toEqual([]);
});

test('link/unlinked closes only the named agent session', () => {
  const snapshot = projectExecutorSession([
    subscribe(1, 'a1', 'agent-1'),
    accepted(2, 'a1', 'sub_1'),
    subscribe(3, 'a2', 'agent-2'),
    accepted(4, 'a2', 'sub_2'),
    ev(5, 'link/unlinked', { sessionId: 'agent-1', reason: 'user' }),
  ]);
  expect(snapshot.subscriptions[0]).toMatchObject({ subscriptionId: 'sub_1', closedAt: T(5) });
  expect(snapshot.subscriptions[1]).not.toHaveProperty('closedAt');
});

test('link/unlinked without a sessionId closes every open subscription', () => {
  const snapshot = projectExecutorSession([
    subscribe(1, 'a1', 'agent-1'),
    accepted(2, 'a1', 'sub_1'),
    subscribe(3, 'a2', 'agent-2'),
    accepted(4, 'a2', 'sub_2'),
    ev(5, 'link/unlinked', { reason: 'user' }),
  ]);
  expect(snapshot.subscriptions.map((subscription) => subscription.closedAt)).toEqual([T(5), T(5)]);
});

test('session/stopped and session/failed close every open subscription', () => {
  for (const type of ['session/stopped', 'session/failed'] as const) {
    const snapshot = projectExecutorSession([
      subscribe(1, 'a1', 'agent-1'),
      accepted(2, 'a1', 'sub_1'),
      subscribe(3, 'a2', 'agent-2'),
      accepted(4, 'a2', 'sub_2'),
      ev(5, type, { reason: 'done' }),
    ]);
    expect(snapshot.subscriptions.map((subscription) => subscription.closedAt)).toEqual([T(5), T(5)]);
  }
});

test('a result landing after the session stopped does not open', () => {
  const snapshot = projectExecutorSession([
    subscribe(1, 'a1', 'agent-1'),
    ev(2, 'session/stopped', {}),
    accepted(3, 'a1', 'sub_1'),
  ]);
  expect(snapshot.subscriptions).toEqual([]);
});

test('ignores malformed events, unknown actions and results without a call', () => {
  const events: readonly ExecutorEvent[] = [
    ev(1, 'action/call', null),
    ev(2, 'action/call', { actionId: 'a2', name: 'subscribe', agentSessionId: 'agent-1' }),
    ev(3, 'action/call', { actionId: 'a3', name: 'subscribe', agentSessionId: 'agent-1', args: null }),
    ev(4, 'action/call', { actionId: 'a4', name: 'subscribe', agentSessionId: 'agent-1', args: { kind: 7, key: 'x' } }),
    ev(5, 'action/call', { actionId: 'a5', name: 'subscribe', agentSessionId: 'agent-1', args: { kind: 'bars' } }),
    ev(6, 'action/call', { name: 'subscribe', agentSessionId: 'agent-1', args: { kind: 'bars', key: 'x' } }),
    ev(7, 'action/call', { actionId: 'a7', name: 'subscribe', args: { kind: 'bars', key: 'x' } }),
    ev(8, 'action/call', { actionId: 'a8', name: 'unsubscribe', agentSessionId: 'agent-1', args: null }),
    ev(9, 'action/call', { actionId: 'a9', name: 'unsubscribe', agentSessionId: 'agent-1', args: { subscriptionId: '' } }),
    ev(10, 'action/result', { actionId: 'a3', status: 'accepted', data: { subscriptionId: 9 } }),
    ev(11, 'action/result', { actionId: 'a3', status: 'accepted', data: null }),
    ev(12, 'action/result', { actionId: 'a3', status: 'accepted' }),
    ev(13, 'action/result', null),
    ev(14, 'action/result', { actionId: 'missing', status: 'accepted', data: { subscriptionId: 'sub_1' } }),
    ev(15, 'link/unlinked', null),
    ev(16, 'session/failed', undefined),
    ev(17, 'action/call', { actionId: 'a17', name: 'order.place', agentSessionId: 'agent-1', args: {} }),
    ev(18, 'action/call', { actionId: 'a18', name: 'subscribe', agentSessionId: 'agent-1', args: { kind: 'bars', key: 'x' } }),
    ev(19, 'action/result', { actionId: 'a18', status: 'rejected', data: { code: 'rejected' } }),
  ];
  // 走投影函数而不是快照：其它 fold 对坏载荷更严（approvals 会抛），订阅这条按契约忽略。
  expect(projection.projectSubscriptions(events)).toEqual([]);
});

test('keeps working with the same deterministic fold on replay', () => {
  const events = [
    subscribe(1, 'a1', 'agent-1'),
    accepted(2, 'a1', 'sub_1'),
    unsubscribe(3, 'u1', 'agent-1', 'sub_1'),
  ];
  expect(projectExecutorSession(events)).toEqual(projectExecutorSession([...events]));
  expect(projection.projectSubscriptions(events)).toEqual(projectExecutorSession(events).subscriptions);
});
