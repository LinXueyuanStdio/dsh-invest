import type { ExecutorEvent, ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import { latestTitle } from 'dsh-invest-executor-session-title';
import type { ExecutorSessionStatus } from './view.ts';

export interface ExecutorSessionRecord {
  readonly id: string;
  readonly header: ExecutorSessionHeader;
  events(options?: { fromSeq?: number }): AsyncIterable<ExecutorEvent>;
}

export interface ExecutorSessionSource {
  get(executorSessionId: string): Promise<ExecutorSessionRecord | undefined>;
}

const STATE_OF: Readonly<Record<string, ExecutorSessionStatus>> = {
  'session/created': 'created',
  'session/running': 'running',
  'session/paused': 'paused',
  'session/stopped': 'stopped',
  'session/interrupted': 'interrupted',
  'session/failed': 'failed',
};

export function foldStatus(events: readonly ExecutorEvent[]): ExecutorSessionStatus {
  let state: ExecutorSessionStatus = 'created';
  for (const event of events) {
    if (state === 'stopped') break;
    const next = STATE_OF[event.type];
    if (next !== undefined) state = next;
  }
  return state;
}

export function foldTitle(events: readonly ExecutorEvent[]): string {
  return latestTitle(events)?.text ?? '';
}
