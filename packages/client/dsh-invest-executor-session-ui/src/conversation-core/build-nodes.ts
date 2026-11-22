/** Merge one activity window into stable conversation nodes. */
import type { ExecutorChatNode, ExecutorNodeBuildInput } from './types.ts';
import { identityOf, tickSeqByAnchor } from './node-key.ts';

/**
 * Group events by semantic identity. The first event fixes `anchorSeq`; later
 * lifecycle events extend `lastSeq` and keep source order.
 */
export function buildExecutorNodes(input: ExecutorNodeBuildInput): readonly ExecutorChatNode[] {
  const tickMap = tickSeqByAnchor(input.turns);
  const byKey = new Map<string, ExecutorChatNode>();
  let inheritedTurn: number | undefined;
  for (const event of input.activity) {
    const data = event.data !== null && typeof event.data === 'object' && !Array.isArray(event.data)
      ? event.data as Record<string, unknown>
      : {};
    if (typeof data['turn'] === 'number' && Number.isSafeInteger(data['turn'])) inheritedTurn = data['turn'];
    const identity = identityOf(event, tickMap, inheritedTurn);
    const previous = byKey.get(identity.key);
    if (previous === undefined) {
      byKey.set(identity.key, {
        key: identity.key,
        kind: identity.kind,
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
