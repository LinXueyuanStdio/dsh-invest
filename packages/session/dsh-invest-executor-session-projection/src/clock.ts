import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import type { ClockProjectionState } from './types.ts';
import { foldEvents, type Projection } from './projection.ts';

function apply(state: ClockProjectionState, event: ExecutorEvent): ClockProjectionState {
  if (state.status === 'stopped') return state;
  if (event.type === 'clock/started') {
    const data = event.data as { schedule: ClockProjectionState['schedule']; nextAt: number };
    return {
      status: 'running',
      schedule: data.schedule,
      nextAt: data.nextAt,
      lastTickAt: null,
      lastCause: null,
      coalescedCount: 0,
      barCount: 0,
      asOfSeq: event.seq,
    };
  }
  if (event.type === 'clock/tick') {
    if (state.status !== 'running') return state;
    const data = event.data as { at: number; cause: ClockProjectionState['lastCause']; coalescedCount: number; barCount: number };
    if (state.lastTickAt !== null && data.at <= state.lastTickAt) return state;
    return {
      ...state,
      /* every 的 nextAt 要和 clock 的 nextAfter(max(at, due)) 一致：at + everyMs。 */
      nextAt: state.schedule?.kind === 'every' ? data.at + state.schedule.everyMs : state.nextAt,
      lastTickAt: data.at,
      lastCause: data.cause,
      coalescedCount: data.coalescedCount,
      barCount: data.barCount,
      asOfSeq: event.seq,
    };
  }
  if (event.type === 'clock/coalesced') {
    if (state.status !== 'running') return state;
    const data = event.data as { pendingCount: number };
    return { ...state, coalescedCount: data.pendingCount, asOfSeq: event.seq };
  }
  if (event.type === 'clock/stopped') {
    return { ...state, status: 'stopped', nextAt: null, asOfSeq: event.seq };
  }
  return state;
}

export const clockProjection: Projection<ClockProjectionState> = {
  initialState: () => ({
    status: 'idle', schedule: null, nextAt: null, lastTickAt: null, lastCause: null,
    coalescedCount: 0, barCount: 0, asOfSeq: 0,
  }),
  apply,
};

export function projectClock(events: readonly ExecutorEvent[]): ClockProjectionState {
  return foldEvents(clockProjection, events);
}
