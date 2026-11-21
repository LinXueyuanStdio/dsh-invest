import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import type { ReconcileDiff, ReconcileState } from './types.ts';
import { ProjectionError, foldEvents, type Projection } from './projection.ts';

function record(value: unknown, detail: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new ProjectionError('unknown', detail);
  return value as Record<string, unknown>;
}

function text(value: unknown, detail: string): string {
  if (typeof value !== 'string' || value === '') throw new ProjectionError('unknown', detail);
  return value;
}

function diffOf(value: unknown): ReconcileDiff[] {
  return Array.isArray(value) ? value as ReconcileDiff[] : [];
}

function apply(state: readonly ReconcileState[], event: ExecutorEvent): readonly ReconcileState[] {
  if (event.type === 'reconcile/started' || event.type === 'reconcile/drift' || event.type === 'reconcile/failed') {
    const data = record(event.data, 'reconcile data must be an object');
    const executorId = text(data['executorId'], 'reconcile needs executorId');
    const accountId = text(data['accountId'], 'reconcile needs accountId');
    const instrument = typeof data['instrument'] === 'string' ? data['instrument'] : undefined;
    const key = `${executorId}|${accountId}|${instrument ?? '*'}|${String(event.seq)}`;
    const status = event.type === 'reconcile/started' ? 'started' : event.type === 'reconcile/drift' ? 'drift' : 'failed';
    return [...state, {
      key, status, executorId, accountId,
      ...(instrument === undefined ? {} : { instrument }),
      diff: diffOf(data['diff']),
      ...(typeof data['source'] === 'string' ? { source: data['source'] } : {}),
      ...(typeof data['severity'] === 'string' ? { severity: data['severity'] } : {}),
      ...(typeof data['requiresAgent'] === 'boolean' ? { requiresAgent: data['requiresAgent'] } : {}),
      asOfSeq: event.seq,
    }];
  }

  if (event.type === 'reconcile/finished') {
    const data = record(event.data, 'reconcile/finished data must be an object');
    const sourceSeq = data['sourceSeq'];
    /*
     * 收尾信号:把本次 started 打开的那一行关掉。找不到对应行（日志被裁剪、
     * 或旧版本没写 started）时什么都不补 —— 对账状态是派生值,不是事实源。
     */
    return state.map((row) => row.asOfSeq === sourceSeq && row.status === 'started'
      ? { ...row, status: 'finished', diff: [], asOfSeq: event.seq }
      : row);
  }

  if (event.type === 'reconcile/assigned') {
    const data = record(event.data, 'reconcile/assigned data must be an object');
    const taskId = text(data['taskId'], 'reconcile/assigned needs taskId');
    const sourceSeq = data['sourceSeq'];
    return state.map((row) => row.asOfSeq === sourceSeq ? { ...row, status: 'assigned', taskId, asOfSeq: event.seq } : row);
  }

  if (event.type === 'reconcile/resolved') {
    const data = record(event.data, 'reconcile/resolved data must be an object');
    const taskId = text(data['taskId'], 'reconcile/resolved needs taskId');
    const resolvedBy = text(data['resolvedBy'], 'reconcile/resolved needs resolvedBy');
    const incoming = diffOf(data['diff']);
    return state.map((row) => row.taskId === taskId ? {
      ...row, status: 'resolved', resolvedBy, asOfSeq: event.seq,
      diff: incoming.length === 0 ? row.diff : incoming,
    } : row);
  }

  return state;
}

export const reconcileProjection: Projection<readonly ReconcileState[]> = {
  initialState: () => [],
  apply,
};

export function projectReconcile(events: readonly ExecutorEvent[]): readonly ReconcileState[] {
  return foldEvents(reconcileProjection, events);
}
