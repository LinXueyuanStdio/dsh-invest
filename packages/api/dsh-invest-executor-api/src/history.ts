/** Turn-aligned backwards history pages over the session's raw event log. */
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import type { ActivityEventView, ExecutorHistoryWindow } from './view.ts';

/** Minimum events in one ordinary history page. */
export const HISTORY_MIN_EVENTS = 50;
/** Minimum complete turns in one ordinary history page. */
export const HISTORY_MIN_TURNS = 2;
/** Hard event cap even when one turn is longer. */
export const HISTORY_MAX_EVENTS = 500;

export interface ExecutorHistoryRequest {
  /** Exclusive upper seq of the page. */
  readonly beforeSeq: number;
  readonly minEvents?: number;
  readonly minTurns?: number;
  readonly maxEvents?: number;
}

export interface ExecutorHistoryPage extends ExecutorHistoryWindow {
  readonly asOfSeq: number;
  readonly activity: readonly ActivityEventView[];
}

export interface SelectedHistoryPage {
  readonly events: readonly ExecutorEvent[];
  readonly firstSeq: number;
  readonly hasMore: boolean;
  readonly totalEvents: number;
  readonly asOfSeq: number;
}

/**
 * Select the latest page below `beforeSeq`.
 * Starts with `minEvents`, walks back to a turn boundary until `minTurns`
 * complete turns are included, then applies the hard `maxEvents` cap (which
 * may split an oversized turn).
 * @param events - complete, seq-ordered event log.
 * @param request - cursor and page budget.
 * @returns selected events and their window metadata.
 */
export function selectHistoryPage(
  events: readonly ExecutorEvent[],
  request: Partial<ExecutorHistoryRequest> & { beforeSeq: number },
): SelectedHistoryPage {
  const totalEvents = events.at(-1)?.seq ?? 0;
  const asOfSeq = totalEvents;
  const eligible = events.filter((event) => event.seq < request.beforeSeq);
  if (eligible.length === 0) {
    return { events: [], firstSeq: 0, hasMore: false, totalEvents, asOfSeq };
  }
  const minEvents = Math.max(1, request.minEvents ?? HISTORY_MIN_EVENTS);
  const minTurns = Math.max(0, request.minTurns ?? HISTORY_MIN_TURNS);
  const maxEvents = Math.max(1, request.maxEvents ?? HISTORY_MAX_EVENTS);
  const end = eligible.length;
  let start = Math.max(0, end - minEvents);
  const turnStarts: number[] = [];
  for (let index = 0; index < end; index += 1) {
    if (eligible[index]?.type === 'turn/start') turnStarts.push(index);
  }
  const turnsIn = (from: number): number => turnStarts.filter((index) => index >= from).length;
  if (turnStarts.length < minTurns) {
    // A log without enough turn markers cannot satisfy the turn budget; use
    // the hard page cap so paging still makes bounded progress.
    start = Math.max(0, end - maxEvents);
  } else {
    while (turnsIn(start) < minTurns) {
      const previous = [...turnStarts].reverse().find((index) => index < start);
      if (previous === undefined) break;
      start = previous;
    }
  }
  // Finish on a turn boundary whenever the cap allows it.
  const boundary = [...turnStarts].reverse().find((index) => index <= start);
  const boundaryStart = boundary ?? start;
  if (end - boundaryStart <= maxEvents) start = boundaryStart;
  if (end - start > maxEvents) start = end - maxEvents;
  const page = eligible.slice(start);
  return {
    events: page,
    firstSeq: page[0]?.seq ?? 0,
    hasMore: start > 0,
    totalEvents,
    asOfSeq,
  };
}
