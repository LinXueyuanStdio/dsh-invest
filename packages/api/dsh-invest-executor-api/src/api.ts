import type { ActionCall, ActionListing } from 'dsh-invest-executor';
import type { BridgeResult, ExecutorBridge } from 'dsh-invest-executor-bridge';
import type { ExecutorEvent, ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import { projectExecutorSession } from 'dsh-invest-executor-session-projection';
import { ExecutorApiError, createExecutorSessionView, type ActionListingWithCapabilities, type ExecutorSessionView } from './view.ts';
import { toProjectedSession } from './snapshot-map.ts';
import { foldStatus, foldTitle, type ExecutorSessionSource } from './source.ts';

export interface ExecutorSessionApi {
  snapshot(executorSessionId: string): Promise<ExecutorSessionView>;
  submit(executorSessionId: string, call: ActionCall): Promise<BridgeResult>;
}

export interface ExecutorApiOptions {
  readonly bridge: ExecutorBridge;
  readonly sessions: ExecutorSessionSource;
  readonly now?: () => number;
}

export function buildSessionView(input: {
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
  };
}
