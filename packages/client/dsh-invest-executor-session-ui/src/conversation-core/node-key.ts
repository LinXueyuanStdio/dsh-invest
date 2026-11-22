/** Stable identity policy for executor conversation nodes. */
import type { ActivityEventView, ExecutorTurnView } from 'dsh-invest-executor-api';

function objectOf(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function number(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : undefined;
}

/** Map a clock tick seq to the tickSeq carried by the following turn/start. */
export function tickSeqByAnchor(turns: readonly ExecutorTurnView[]): ReadonlyMap<number, number> {
  const result = new Map<number, number>();
  for (const turn of turns) {
    // A Turn anchor is the boundary tick even when the event lacks trigger.tickSeq.
    result.set(turn.anchorSeq, turn.tickSeq ?? turn.anchorSeq);
  }
  return result;
}

/** @returns the stable key and semantic coordinates for one activity event. */
export function identityOf(
  event: ActivityEventView,
  tickSeqByAnchorSeq: ReadonlyMap<number, number>,
  inheritedTurn?: number,
  boundaryTicks: ReadonlySet<number> = new Set(tickSeqByAnchorSeq.keys()),
): { readonly key: string; readonly kind: import('./types.ts').ExecutorChatNodeKind; readonly turn?: number; readonly step?: number } {
  const data = objectOf(event.data) ?? {};
  const turn = number(data['turn']) ?? inheritedTurn;
  const step = number(data['step']);
  switch (event.type) {
    case 'clock/tick': {
      if (boundaryTicks.has(event.seq)) {
        const tickSeq = tickSeqByAnchorSeq.get(event.seq);
        return { key: tickSeq === undefined ? `tick:seq:${event.seq}` : `tick:${tickSeq}`, kind: 'clock-tick', ...(turn === undefined ? {} : { turn }) };
      }
      // Only the tick immediately before turn/start is the Turn boundary; ticks
      // inside an open Turn are process rows and belong to its group.
      return { key: `clock:${event.seq}`, kind: 'system', ...(turn === undefined ? {} : { turn }) };
    }
    case 'turn/start':
    case 'turn/end':
      return { key: `turn-process:${turn ?? event.seq}`, kind: 'turn-process', ...(turn === undefined ? {} : { turn }) };
    case 'step/start':
    case 'step/end': {
      const key = turn === undefined || step === undefined ? `step:seq:${event.seq}` : `step:${turn}:${step}`;
      return { key, kind: 'step', ...(turn === undefined ? {} : { turn }), ...(step === undefined ? {} : { step }) };
    }
    case 'action/call':
    case 'action/result':
    case 'action/rejected': {
      const actionId = text(data['actionId']);
      return { key: actionId === '' ? `action:seq:${event.seq}` : `action:${actionId}`, kind: 'action', ...(turn === undefined ? {} : { turn }), ...(step === undefined ? {} : { step }) };
    }
    case 'order/intent':
    case 'order/submitted':
    case 'order/ack':
    case 'order/partial':
    case 'order/filled':
    case 'order/canceled':
    case 'order/rejected':
    case 'order/expired':
    case 'order/unknown':
    case 'order/reconciled': {
      const clientOrderId = text(data['clientOrderId']) || text(data['orderId']);
      return { key: clientOrderId === '' ? `order:seq:${event.seq}` : `order:${clientOrderId}`, kind: 'order', ...(turn === undefined ? {} : { turn }), ...(step === undefined ? {} : { step }) };
    }
    case 'fill/fill': {
      const fillId = text(data['fillId']);
      return { key: fillId === '' ? `fill:seq:${event.seq}` : `fill:${fillId}`, kind: 'fill', ...(turn === undefined ? {} : { turn }), ...(step === undefined ? {} : { step }) };
    }
    case 'risk/assess': {
      const actionId = text(data['actionId']);
      return { key: actionId === '' ? `approval:seq:${event.seq}` : `approval:${actionId}`, kind: 'approval', ...(turn === undefined ? {} : { turn }), ...(step === undefined ? {} : { step }) };
    }
    case 'account/snapshot': {
      const executorId = text(data['executorId']);
      const accountId = text(data['accountId']);
      return { key: `account:${executorId}:${accountId}`, kind: 'account' };
    }
    case 'reconcile/started':
    case 'reconcile/drift':
    case 'reconcile/assigned':
    case 'reconcile/resolved':
    case 'reconcile/finished':
    case 'reconcile/failed': {
      const executorId = text(data['executorId']);
      const accountId = text(data['accountId']);
      return { key: `reconcile:${executorId}:${accountId}`, kind: 'reconcile', ...(turn === undefined ? {} : { turn }) };
    }
    case 'error/error':
      return { key: `error:${event.seq}`, kind: 'error', ...(turn === undefined ? {} : { turn }) };
    default:
      return { key: `event:${event.seq}`, kind: 'system', ...(turn === undefined ? {} : { turn }), ...(step === undefined ? {} : { step }) };
  }
}
