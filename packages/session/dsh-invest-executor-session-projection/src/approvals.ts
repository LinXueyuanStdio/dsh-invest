import type { ActionTarget, ExecutorEvent } from 'dsh-invest-executor-session-format';
import type { ApprovalState } from './types.ts';
import { ProjectionError, foldEvents, type Projection } from './projection.ts';

interface ApprovalProjectionState {
  readonly approvals: readonly ApprovalState[];
  readonly calls: Readonly<Record<string, { target: ActionTarget; name: string; actor: ApprovalState['actor']; admission: ApprovalState['admission'] }>>;
}

function record(value: unknown, detail: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new ProjectionError('unknown', detail);
  return value as Record<string, unknown>;
}

function apply(state: ApprovalProjectionState, event: ExecutorEvent): ApprovalProjectionState {
  if (event.type === 'action/call') {
    const data = record(event.data, 'action/call data must be an object');
    const actionId = data['actionId'];
    const name = data['name'];
    const actor = data['actor'];
    const admission = data['admission'];
    const target = data['target'];
    if (typeof actionId !== 'string' || typeof name !== 'string' || typeof actor !== 'string'
      || typeof admission !== 'string' || target === null || typeof target !== 'object') return state;
    const t = target as Record<string, unknown>;
    const parsed: ActionTarget = t['kind'] === 'compose'
      ? { kind: 'compose' }
      : t['kind'] === 'executor' && typeof t['executorId'] === 'string' && typeof t['accountId'] === 'string'
        ? { kind: 'executor', executorId: t['executorId'], accountId: t['accountId'] }
        : { kind: 'compose' };
    return {
      ...state,
      calls: { ...state.calls, [actionId]: { target: parsed, name, actor: actor as ApprovalState['actor'], admission: admission as ApprovalState['admission'] } },
    };
  }

  if (event.type === 'risk/assess') {
    const data = record(event.data, 'risk/assess data must be an object');
    if (data['verdict'] !== 'ask') return state;
    const actionId = data['actionId'];
    if (typeof actionId !== 'string') throw new ProjectionError('unknown', 'risk/assess needs actionId');
    const policy = typeof data['policy'] === 'string' ? data['policy'] : 'human-approval';
    const deadline = typeof data['deadline'] === 'number' && Number.isFinite(data['deadline']) ? data['deadline'] : 0;
    const existing = state.approvals.find((item) => item.actionId === actionId);
    if (existing !== undefined) {
      if (existing.status === 'decided') return state;
      return { ...state, approvals: state.approvals.map((item) => item.actionId === actionId ? { ...item, policy, deadline } : item) };
    }
    const call = state.calls[actionId];
    if (call === undefined) return state;
    return {
      ...state,
      approvals: [...state.approvals, {
        actionId, target: call.target, name: call.name, actor: call.actor, admission: call.admission,
        policy, deadline, status: 'pending', seq: event.seq,
      }],
    };
  }

  if (event.type === 'action/result') {
    const data = record(event.data, 'action/result data must be an object');
    const actionId = data['actionId'];
    if (typeof actionId !== 'string') return state;
    if (data['approval'] === undefined) return state;
    const approval = record(data['approval'], 'approval must be an object');
    const outcome = approval['outcome'];
    if (outcome !== 'approved' && outcome !== 'rejected' && outcome !== 'timeout') {
      throw new ProjectionError('unknown', 'approval.outcome is invalid');
    }
    const source = approval['decisionSource'];
    const decisionSource = source === 'agent' || source === 'timeout' || source === 'policy' ? source : 'human';
    return {
      ...state,
      approvals: state.approvals.map((item) => {
        if (item.actionId !== actionId || item.status === 'decided') return item;
        return {
          ...item,
          status: 'decided',
          outcome,
          decisionSource,
          ...(typeof approval['decidedBy'] === 'string' ? { decidedBy: approval['decidedBy'] } : {}),
          ...(typeof approval['decidedAt'] === 'number' ? { decidedAt: approval['decidedAt'] } : {}),
        };
      }),
    };
  }
  return state;
}

const approvalProjectionImpl: Projection<ApprovalProjectionState> = {
  initialState: () => ({ approvals: [], calls: {} }),
  apply,
};

export const approvalProjection: Projection<readonly ApprovalState[]> = {
  initialState: () => [],
  apply(state, event) {
    const next = apply({ approvals: state, calls: {} }, event);
    return next.approvals;
  },
};

export function projectApprovals(events: readonly ExecutorEvent[]): readonly ApprovalState[] {
  return foldEvents(approvalProjectionImpl, events).approvals;
}
