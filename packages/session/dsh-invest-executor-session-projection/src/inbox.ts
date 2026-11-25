import type { ActionTarget, ExecutorEvent } from 'dsh-invest-executor-session-format';
import type { InboxItem, InboxProjectionState } from './types.ts';
import { ProjectionError, foldEvents, type Projection } from './projection.ts';

function record(value: unknown, detail: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new ProjectionError('unknown', detail);
  return value as Record<string, unknown>;
}

function agentSessionIdOf(data: Record<string, unknown>): string | undefined {
  const value = data['agentSessionId'];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function targetOf(value: unknown): ActionTarget {
  const data = record(value, 'action target must be a plain object');
  if (data['kind'] === 'compose') return { kind: 'compose' };
  if (data['kind'] === 'executor') {
    const executorId = data['executorId'];
    const accountId = data['accountId'];
    if (typeof executorId !== 'string' || executorId === '' || typeof accountId !== 'string' || accountId === '') {
      throw new ProjectionError('unknown', 'executor target needs executorId and accountId');
    }
    return { kind: 'executor', executorId, accountId };
  }
  throw new ProjectionError('unknown', 'action target must be compose or executor');
}

function rebuild(items: readonly InboxItem[]): InboxProjectionState {
  const sorted = [...items].sort((left, right) => left.seq - right.seq);
  const compose: InboxItem[] = [];
  const byExecutor: Record<string, InboxItem[]> = {};
  for (const item of sorted) {
    if (item.target.kind === 'compose') compose.push(item);
    else (byExecutor[item.target.executorId] ??= []).push(item);
  }
  return { items: sorted, compose, byExecutor };
}

function apply(state: InboxProjectionState, event: ExecutorEvent): InboxProjectionState {
  const items = new Map<string, InboxItem>(state.items.map((item): [string, InboxItem] => [item.actionId, item]));
  if (event.type === 'action/call') {
    const data = record(event.data, 'action/call data must be an object');
    const actionId = data['actionId'];
    if (typeof actionId !== 'string' || actionId === '') throw new ProjectionError('unknown', 'action/call needs actionId');
    if (items.has(actionId)) return state;
    const name = data['name'];
    const actor = data['actor'];
    const admission = data['admission'];
    if (typeof name !== 'string' || typeof actor !== 'string' || typeof admission !== 'string') {
      throw new ProjectionError('unknown', 'action/call needs name, actor, admission');
    }
    const agentSessionId = agentSessionIdOf(data);
    items.set(actionId, {
      actionId,
      name,
      target: targetOf(data['target']),
      actor: actor as InboxItem['actor'],
      admission: admission as InboxItem['admission'],
      args: data['args'] ?? {},
      ...(typeof data['rationale'] === 'string' ? { rationale: data['rationale'] } : {}),
      ...(agentSessionId === undefined ? {} : { agentSessionId }),
      status: 'pending',
      seq: event.seq,
      time: event.time,
    });
    return rebuild([...items.values()]);
  }

  if (event.type === 'action/result') {
    const data = record(event.data, 'action/result data must be an object');
    const actionId = data['actionId'];
    if (typeof actionId !== 'string') return state;
    const item = items.get(actionId);
    if (item === undefined) return state;
    const status = data['status'];
    const result = status === 'accepted' || status === 'filled'
      ? 'accepted'
      : status === 'rejected'
        ? 'rejected'
        : status === 'unknown'
          ? 'unknown'
          : undefined;
    if (result === undefined) throw new ProjectionError('unknown', `action/result status ${String(status)} is invalid`);
    items.set(actionId, { ...item, status: 'settled', result });
    return rebuild([...items.values()]);
  }

  if (event.type === 'action/rejected') {
    const data = record(event.data, 'action/rejected data must be an object');
    const actionId = data['actionId'];
    if (typeof actionId !== 'string' || actionId === '') throw new ProjectionError('unknown', 'action/rejected needs actionId');
    const existing = items.get(actionId);
    const agentSessionId = agentSessionIdOf(data);
    if (existing !== undefined) {
      items.set(actionId, {
        ...existing,
        ...(agentSessionId === undefined ? {} : { agentSessionId }),
        status: 'settled',
        result: 'rejected',
      });
    } else {
      const name = data['name'];
      const actor = data['actor'];
      const admission = data['admission'];
      if (typeof name !== 'string' || typeof actor !== 'string' || typeof admission !== 'string') {
        throw new ProjectionError('unknown', 'action/rejected needs name, actor, admission');
      }
      items.set(actionId, {
        actionId,
        name,
        target: targetOf(data['target']),
        actor: actor as InboxItem['actor'],
        admission: admission as InboxItem['admission'],
        args: data['args'] ?? {},
        ...(agentSessionId === undefined ? {} : { agentSessionId }),
        status: 'settled',
        result: 'rejected',
        seq: event.seq,
        time: event.time,
      });
    }
    return rebuild([...items.values()]);
  }
  return state;
}

export const inboxProjection: Projection<InboxProjectionState> = {
  initialState: () => ({ items: [], compose: [], byExecutor: {} }),
  apply,
};

export function projectInbox(events: readonly ExecutorEvent[]): InboxProjectionState {
  return foldEvents(inboxProjection, events);
}
