/** Full-log Turn outline, including clock-tick anchors and trigger ids. */
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import type { ExecutorTurnStatus, ExecutorTurnView } from './view.ts';

/**
 * Build the complete Turn outline. A clock/tick immediately before turn/start
 * is the Turn header anchor; tickSeq is read from turn/start.trigger.
 */
export function turnsOf(events: readonly ExecutorEvent[]): ExecutorTurnView[] {
  const turns = new Map<number, ExecutorTurnView>();
  let fallback = 0;
  let lastTick: { seq: number; time: number } | undefined;
  for (const event of events) {
    const data = event.data !== null && typeof event.data === 'object' && !Array.isArray(event.data)
      ? event.data as Record<string, unknown>
      : {};
    if (event.type === 'clock/tick') {
      lastTick = { seq: event.seq, time: event.time };
      continue;
    }
    const rawTurn = data['turn'];
    const turn = typeof rawTurn === 'number' && Number.isSafeInteger(rawTurn) && rawTurn > 0 ? rawTurn : fallback + 1;
    if (event.type === 'turn/start') {
      fallback = Math.max(fallback, turn);
      const trigger = data['trigger'];
      const tickSeq = trigger !== null && typeof trigger === 'object' && !Array.isArray(trigger)
        && typeof (trigger as Record<string, unknown>)['tickSeq'] === 'number'
        ? (trigger as Record<string, unknown>)['tickSeq'] as number
        : null;
      const previous = turns.get(turn);
      turns.set(turn, {
        turn,
        anchorSeq: lastTick?.seq ?? event.seq,
        turnSeq: event.seq,
        tickSeq,
        startSeq: event.seq,
        time: lastTick?.time ?? event.time,
        status: 'open',
      });
    } else if (event.type === 'turn/end') {
      fallback = Math.max(fallback, turn);
      const reason = typeof data['reason'] === 'string' ? data['reason'] : undefined;
      const status: ExecutorTurnStatus = reason === 'error' ? 'error'
        : reason === 'aborted' ? 'aborted'
          : reason === 'interrupted' ? 'interrupted' : 'closed';
      const previous = turns.get(turn);
      turns.set(turn, {
        turn,
        anchorSeq: previous?.anchorSeq ?? lastTick?.seq ?? event.seq,
        turnSeq: previous?.turnSeq ?? event.seq,
        tickSeq: previous?.tickSeq ?? null,
        startSeq: previous?.startSeq ?? event.seq,
        endSeq: event.seq,
        time: previous?.time ?? lastTick?.time ?? event.time,
        status,
        ...(reason === undefined ? {} : { reason }),
      });
    }
  }
  return [...turns.values()].sort((left, right) => left.anchorSeq - right.anchorSeq);
}
