/** Client-side Turn outline from a contiguous activity window plus a seed outline. */
import type { ActivityEventView, ExecutorTurnStatus, ExecutorTurnView } from 'dsh-invest-executor-api';

function objectOf(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Merge live turn boundaries into the seed outline without losing older turns. */
export function deriveTurns(
  entries: readonly ActivityEventView[],
  seed: readonly ExecutorTurnView[] = [],
): readonly ExecutorTurnView[] {
  const turns = new Map(seed.map((turn) => [turn.turn, turn]));
  let lastTick: { seq: number; time: number } | undefined;
  for (const entry of entries) {
    const data = objectOf(entry.data) ?? {};
    if (entry.type === 'clock/tick') {
      lastTick = { seq: entry.seq, time: entry.time };
      continue;
    }
    const rawTurn = data['turn'];
    const turn = typeof rawTurn === 'number' && Number.isSafeInteger(rawTurn) && rawTurn > 0
      ? rawTurn : undefined;
    if (turn === undefined) continue;
    if (entry.type === 'turn/start') {
      const trigger = objectOf(data['trigger']);
      const tickSeq = typeof trigger?.['tickSeq'] === 'number' ? trigger['tickSeq'] as number : null;
      const previous = turns.get(turn);
      turns.set(turn, {
        turn,
        anchorSeq: lastTick?.seq ?? entry.seq,
        turnSeq: entry.seq,
        tickSeq,
        startSeq: entry.seq,
        time: lastTick?.time ?? entry.time,
        status: 'open',
        ...(previous?.endSeq === undefined ? {} : { endSeq: previous.endSeq }),
      });
    } else if (entry.type === 'turn/end') {
      const previous = turns.get(turn);
      const reason = text(data['reason']);
      const status: ExecutorTurnStatus = reason === 'error' ? 'error'
        : reason === 'aborted' ? 'aborted'
          : reason === 'interrupted' ? 'interrupted' : 'closed';
      turns.set(turn, {
        turn,
        anchorSeq: previous?.anchorSeq ?? lastTick?.seq ?? entry.seq,
        turnSeq: previous?.turnSeq ?? entry.seq,
        tickSeq: previous?.tickSeq ?? null,
        startSeq: previous?.startSeq ?? entry.seq,
        endSeq: entry.seq,
        time: previous?.time ?? entry.time,
        status,
        ...(reason === '' ? {} : { reason }),
      });
    }
  }
  return [...turns.values()].sort((left, right) => left.anchorSeq - right.anchorSeq);
}
