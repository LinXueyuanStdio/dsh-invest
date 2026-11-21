import type { ActionCall, ActionListing } from 'dsh-invest-executor';
import type { BridgeResult, ExecutorBridge } from 'dsh-invest-executor-bridge';
import { groupOf, type ExecutorEvent, type ExecutorEventType, type ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import { projectExecutorSession } from 'dsh-invest-executor-session-projection';
import { ExecutorApiError, createExecutorSessionView, type ActionListingWithCapabilities, type ExecutorSessionView } from './view.ts';
import { toProjectedSession } from './snapshot-map.ts';
import { foldStatus, foldTitle, type ExecutorSessionSource } from './source.ts';

export type ExecutorViewEvent =
  | { readonly seq: number; readonly type: 'view/replace'; readonly view: ExecutorSessionView }
  | { readonly seq: number; readonly type: 'view/patch'; readonly patch: Partial<ExecutorSessionView> };

export const PATCH_SECTIONS: Readonly<Record<string, readonly (keyof ExecutorSessionView)[]>> = {
  session: ['status'],
  clock: ['clock'],
  title: ['title'],
  action: ['actions', 'inbox', 'approvals'],
  order: ['orders', 'portfolio'],
  fill: ['fills', 'orders', 'positions', 'portfolio'],
  position: ['positions', 'portfolio'],
  account: ['accounts', 'portfolio'],
  reconcile: ['reconcile'],
};

export interface ExecutorSessionApi {
  snapshot(executorSessionId: string): Promise<ExecutorSessionView>;
  submit(executorSessionId: string, call: ActionCall): Promise<BridgeResult>;
  eventStream(executorSessionId: string, fromSeq?: number): AsyncIterable<ExecutorViewEvent>;
}

export interface ExecutorApiOptions {
  readonly bridge: ExecutorBridge;
  readonly sessions: ExecutorSessionSource;
  readonly now?: () => number;
}

function buildSessionView(input: {
  header: ExecutorSessionHeader;
  events: readonly ExecutorEvent[];
  actions: readonly ActionListing[];
  now: number;
}): ExecutorSessionView {
  const snapshot = projectExecutorSession(input.events);
  return createExecutorSessionView({
    executorSessionId: input.header.executorSessionId,
    header: input.header,
    title: foldTitle(input.events),
    status: foldStatus(input.events),
    asOfSeq: snapshot.asOfSeq,
    actions: input.actions as readonly ActionListingWithCapabilities[],
    snapshot: toProjectedSession(snapshot, input.header),
    now: input.now,
    activity: input.events.map((event) => ({ seq: event.seq, time: event.time, type: event.type, data: event.data })),
  });
}

export function createExecutorSessionApi(options: ExecutorApiOptions): ExecutorSessionApi {
  const now = options.now ?? Date.now;
  return {
    async snapshot(executorSessionId) {
      const record = await options.sessions.get(executorSessionId);
      if (record === undefined) throw new ExecutorApiError('not-found', executorSessionId);
      const events: ExecutorEvent[] = [];
      for await (const event of record.events({ fromSeq: 1 })) events.push(event);
      return buildSessionView({
        header: record.header,
        events,
        actions: options.bridge.listActions(),
        now: now(),
      });
    },
    async submit(_executorSessionId, call) {
      return options.bridge.submit(call);
    },
    async *eventStream(executorSessionId, fromSeq = 1) {
      if (!Number.isSafeInteger(fromSeq) || fromSeq < 0) {
        throw new ExecutorApiError('bad-from-seq', String(fromSeq));
      }
      const record = await options.sessions.get(executorSessionId);
      if (record === undefined) throw new ExecutorApiError('not-found', executorSessionId);
      const all: ExecutorEvent[] = [];
      for await (const event of record.events({ fromSeq: 1 })) all.push(event);
      const applied: ExecutorEvent[] = [];
      let lastSeq = fromSeq - 1;
      let first = true;
      for (const event of all) {
        if (event.seq < fromSeq) {
          applied.push(event);
          lastSeq = Math.max(lastSeq, event.seq);
          continue;
        }
        if (event.seq <= lastSeq) continue;
        applied.push(event);
        lastSeq = event.seq;
        const view = buildSessionView({ header: record.header, events: applied, actions: options.bridge.listActions(), now: now() });
        if (first) {
          first = false;
          yield { seq: event.seq, type: 'view/replace', view };
          continue;
        }
        const sections = PATCH_SECTIONS[groupOf(event.type as ExecutorEventType)];
        if (sections === undefined) throw new Error(`no patch sections for ${event.type}`);
        const patch: Partial<ExecutorSessionView> = { asOfSeq: event.seq };
        for (const section of sections) {
          (patch as Record<string, unknown>)[section] = view[section];
        }
        yield { seq: event.seq, type: 'view/patch', patch };
      }
    },
  };
}
