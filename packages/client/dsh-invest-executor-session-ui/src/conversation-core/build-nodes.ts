/** Merge one activity window into stable conversation nodes. */
import type { ExecutorChatNode, ExecutorNodeBuildInput, ExecutorProjectionInput } from './types.ts';
import { identityOf, tickSeqByAnchor } from './node-key.ts';

/**
 * Group events by semantic identity. The first event fixes `anchorSeq`; later
 * lifecycle events extend `lastSeq` and keep source order.
 */
export function buildExecutorNodes(input: ExecutorNodeBuildInput): readonly ExecutorChatNode[] {
  const tickMap = tickSeqByAnchor(input.turns);
  const boundaryTicks = new Set(tickMap.keys());
  const byKey = new Map<string, ExecutorChatNode>();
  let inheritedTurn: number | undefined;
  for (const event of input.activity) {
    const data = event.data !== null && typeof event.data === 'object' && !Array.isArray(event.data)
      ? event.data as Record<string, unknown>
      : {};
    if (typeof data['turn'] === 'number' && Number.isSafeInteger(data['turn'])) inheritedTurn = data['turn'];
    const identity = identityOf(event, tickMap, inheritedTurn, boundaryTicks);
    const previous = byKey.get(identity.key);
    if (previous === undefined) {
      byKey.set(identity.key, {
        key: identity.key,
        kind: identity.kind,
        source: 'activity',
        anchorSeq: event.seq,
        lastSeq: event.seq,
        time: event.time,
        events: [event],
        ...(identity.turn === undefined ? {} : { turn: identity.turn }),
        ...(identity.step === undefined ? {} : { step: identity.step }),
      });
      continue;
    }
    byKey.set(identity.key, {
      ...previous,
      lastSeq: Math.max(previous.lastSeq, event.seq),
      time: Math.min(previous.time, event.time),
      events: [...previous.events, event],
    });
  }
  return [...byKey.values()].sort((left, right) => left.anchorSeq - right.anchorSeq || left.key.localeCompare(right.key));
}


/** Build projection-only Nodes that do not have a durable activity event. */
export function buildProjectionNodes(input: ExecutorProjectionInput): readonly ExecutorChatNode[] {
  const nodes: ExecutorChatNode[] = [{
    key: `session:${input.executorSessionId}`,
    kind: 'system',
    source: 'projection',
    anchorSeq: 0,
    lastSeq: 0,
    time: 0,
    events: [],
    projection: { kind: 'session', executorSessionId: input.executorSessionId, status: input.status, clock: input.clock },
  }];
  const riskSeq = new Map<string, number>();
  for (const event of input.activity) {
    if (event.type !== 'risk/assess') continue;
    const data = event.data !== null && typeof event.data === 'object' && !Array.isArray(event.data)
      ? event.data as Record<string, unknown>
      : {};
    if (typeof data['actionId'] === 'string') riskSeq.set(data['actionId'], event.seq);
  }
  for (const approval of input.approvals) {
    nodes.push({
      key: `approval:${approval.actionId}`,
      kind: 'approval',
      source: 'projection',
      anchorSeq: riskSeq.get(approval.actionId) ?? 0,
      lastSeq: riskSeq.get(approval.actionId) ?? 0,
      time: 0,
      events: [],
      projection: { kind: 'approval', approval },
    });
  }
  for (const account of input.accounts) {
    nodes.push({
      key: `account:${account.executorId}:${account.accountId}`,
      kind: 'account',
      source: 'projection',
      anchorSeq: 0,
      lastSeq: 0,
      time: 0,
      events: [],
      projection: { kind: 'account', account },
    });
  }
  return nodes;
}
