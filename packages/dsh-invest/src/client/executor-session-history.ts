/**
 * Page-level window over the executor session's activity log.
 *
 * The log is authoritative on the host; this store only owns what the page
 * has loaded. It survives ChatView unmounts, keeps one prepared older page,
 * and merges live tail windows without dropping already-loaded older events.
 */
import type {
  ActivityEventView, ExecutorHistoryPage, ExecutorHistoryRequest, ExecutorSessionView,
} from 'dsh-invest-executor-api';

export type ExecutorHistoryStatus = 'idle' | 'loading' | 'pendingConsumption' | 'error';

export interface ExecutorHistorySnapshot {
  readonly activity: readonly ActivityEventView[];
  readonly firstSeq: number;
  readonly hasMore: boolean;
  readonly totalEvents: number;
  readonly loadedEvents: number;
  readonly status: ExecutorHistoryStatus;
  readonly error?: string;
}

export interface ExecutorHistoryStore {
  snapshot(): ExecutorHistorySnapshot;
  subscribe(listener: () => void): () => void;
  resetFromView(view: ExecutorSessionView): void;
  mergeView(view: Pick<ExecutorSessionView, 'activity' | 'history' | 'asOfSeq'>): void;
  loadOlder(options?: { deferConsumption?: boolean }): Promise<void>;
  consumeOlder(): boolean;
  retry(): Promise<void>;
}

export interface ExecutorHistoryStoreOptions {
  readonly fetchPage: (request: ExecutorHistoryRequest) => Promise<ExecutorHistoryPage>;
  readonly initial: Omit<ExecutorHistorySnapshot, 'status' | 'error'>;
}

const DEFAULT_WINDOW = { firstSeq: 0, hasMore: false, totalEvents: 0, loadedEvents: 0 } as const;

function mergeActivity(left: readonly ActivityEventView[], right: readonly ActivityEventView[]): ActivityEventView[] {
  const bySeq = new Map<number, ActivityEventView>();
  for (const event of [...left, ...right]) bySeq.set(event.seq, event);
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq);
}

function windowOf(view: Pick<ExecutorSessionView, 'activity' | 'history'>): Omit<ExecutorHistorySnapshot, 'status' | 'error'> {
  const history = view.history ?? DEFAULT_WINDOW;
  const activity = view.activity;
  return {
    activity,
    firstSeq: history.firstSeq || activity[0]?.seq || 0,
    hasMore: history.hasMore || (history.firstSeq || activity[0]?.seq || 0) > 1,
    totalEvents: Math.max(history.totalEvents, activity.at(-1)?.seq ?? 0),
    loadedEvents: activity.length,
  };
}

/**
 * Create one session's history store.
 * @param options - page fetcher and the first snapshot.
 * @returns a subscribable store; mutations never run after reset/generation changes.
 */
export function createExecutorHistoryStore(options: ExecutorHistoryStoreOptions): ExecutorHistoryStore {
  let current: ExecutorHistorySnapshot = { ...options.initial, status: 'idle' };
  let pending: ExecutorHistoryPage | undefined;
  let generation = 0;
  const listeners = new Set<() => void>();

  const notify = (): void => {
    for (const listener of [...listeners]) listener();
  };
  const publish = (next: ExecutorHistorySnapshot): void => {
    current = next;
    notify();
  };
  const fail = (error: unknown): void => {
    const message = error instanceof Error ? error.message : String(error);
    publish({ ...current, status: 'error', error: message });
  };
  const load = async (deferConsumption: boolean): Promise<void> => {
    if (current.status === 'loading' || current.status === 'pendingConsumption' || current.status === 'error' || !current.hasMore) return;
    const requestGeneration = generation;
    publish({ ...current, status: 'loading', error: undefined });
    try {
      const page = await options.fetchPage({
        beforeSeq: current.firstSeq,
        throughSeq: Math.max(0, current.firstSeq - 1),
        minEvents: 50,
        minTurns: 2,
        maxEvents: 500,
      });
      if (requestGeneration !== generation) return;
      const first = page.activity[0]?.seq;
      const tail = page.activity.at(-1)?.seq;
      if (first === undefined || first >= current.firstSeq || tail !== current.firstSeq - 1) {
        fail(new Error('history page is discontinuous'));
        return;
      }
      pending = page;
      publish({ ...current, status: 'pendingConsumption', error: undefined });
      if (!deferConsumption) consume();
    } catch (error) {
      if (requestGeneration === generation) fail(error);
    }
  };
  const consume = (): boolean => {
    if (current.status !== 'pendingConsumption' || pending === undefined) return false;
    const older = pending.activity.filter((event) => event.seq < current.firstSeq);
    if (older.length === 0) {
      pending = undefined;
      fail(new Error('history page made no progress'));
      return false;
    }
    const activity = [...older, ...current.activity];
    const firstSeq = activity[0]?.seq ?? current.firstSeq;
    const next: ExecutorHistorySnapshot = {
      ...current,
      activity,
      firstSeq,
      hasMore: pending.hasMore,
      totalEvents: Math.max(current.totalEvents, pending.totalEvents, activity.at(-1)?.seq ?? 0),
      loadedEvents: activity.length,
      status: 'idle',
      error: undefined,
    };
    pending = undefined;
    publish(next);
    return true;
  };

  return {
    snapshot: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    resetFromView(view) {
      generation += 1;
      pending = undefined;
      current = { ...windowOf(view), status: 'idle' };
      notify();
    },
    mergeView(view) {
      const currentLast = current.activity.at(-1)?.seq ?? 0;
      const incomingFirst = view.activity[0]?.seq ?? 0;
      // A reconnect may open a tail page that skips events we never loaded.
      // Rebuild the window from that contiguous tail rather than hiding the hole.
      if (current.activity.length > 0 && incomingFirst > currentLast + 1) {
        current = { ...windowOf(view), status: 'idle' };
        pending = undefined;
        notify();
        return;
      }
      const activity = mergeActivity(current.activity, view.activity);
      const firstSeq = current.firstSeq > 0
        ? Math.min(current.firstSeq, view.history?.firstSeq ?? current.firstSeq)
        : (view.history?.firstSeq ?? activity[0]?.seq ?? 0);
      const totalEvents = Math.max(current.totalEvents, view.history?.totalEvents ?? 0, activity.at(-1)?.seq ?? 0);
      publish({
        ...current,
        activity,
        firstSeq,
        hasMore: current.hasMore || view.history?.hasMore === true || firstSeq > 1,
        totalEvents,
        loadedEvents: activity.length,
      });
    },
    loadOlder: (options = {}) => load(options.deferConsumption === true),
    consumeOlder: consume,
    async retry() {
      if (current.status !== 'error') return;
      pending = undefined;
      publish({ ...current, status: 'idle', error: undefined });
      await load(false);
    },
  };
}
