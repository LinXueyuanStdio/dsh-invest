/** Turn-aligned backwards history pages over the session's raw event log. */
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import type { ActivityEventView, ExecutorHistoryWindow } from './view.ts';
import type { ExecutorChatBaseline } from './journal.ts';

/** Minimum events in one ordinary history page. */
export const HISTORY_MIN_EVENTS = 50;
/** Minimum complete turns in one ordinary history page. */
export const HISTORY_MIN_TURNS = 2;
/** Hard event cap even when one turn is longer. */
export const HISTORY_MAX_EVENTS = 500;

export interface ExecutorHistoryRequest {
  /** Exclusive upper seq of the page. */
  readonly beforeSeq: number;
  /** Inclusive log cut; pins a page while the tail is still appending. */
  readonly throughSeq?: number;
  readonly minEvents?: number;
  readonly minTurns?: number;
  readonly maxEvents?: number;
}

export interface ExecutorHistoryPage extends ExecutorHistoryWindow {
  readonly asOfSeq: number;
  readonly activity: readonly ActivityEventView[];
  readonly chatBaseline?: ExecutorChatBaseline;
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
  const through = request.throughSeq ?? totalEvents;
  const asOfSeq = through;
  const eligible = events.filter((event) => event.seq < request.beforeSeq && event.seq <= through);
  if (eligible.length === 0) {
    return { events: [], firstSeq: 0, hasMore: false, totalEvents, asOfSeq };
  }
  const minEvents = Math.max(1, request.minEvents ?? HISTORY_MIN_EVENTS);
  const minTurns = Math.max(1, request.minTurns ?? HISTORY_MIN_TURNS);
  const maxEvents = Math.max(1, request.maxEvents ?? HISTORY_MAX_EVENTS);
  const end = eligible.length;
  // Walk backwards exactly like the Session controller: count every activity
  // event against the budget, stop at a Turn start only once both minima are
  // met, or at the hard cap (which may split an oversized Turn).
  let start = 0;
  let counted = 0;
  let turns = 0;
  for (let index = end - 1; index >= 0; index -= 1) {
    const event = eligible[index]!;
    if (event.type === 'turn/start') {
      turns += 1;
      if (counted >= minEvents && turns >= minTurns) {
        // The clock tick immediately preceding turn/start is the assistant
        // result of the previous Turn and the user message opening this one;
        // include it in the page instead of cutting it into the older page.
        start = index > 0 && eligible[index - 1]?.type === 'clock/tick' ? index - 1 : index;
        break;
      }
    }
    // Executor chat has no user/assistant messages. A clock tick is the
    // assistant result of the current Turn and the user trigger of the next.
    if (event.type !== 'clock/tick') continue;
    counted += 1;
    if (counted >= maxEvents) {
      start = index;
      break;
    }
  }
  const page = eligible.slice(start);
  const firstSeq = page[0]?.seq ?? 0;
  return {
    events: page,
    firstSeq,
    hasMore: start > 0,
    totalEvents,
    asOfSeq,
  };
}
