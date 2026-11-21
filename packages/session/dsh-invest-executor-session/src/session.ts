import {
  assertEventSequence,
  parseExecutorSessionHeader,
  type ExecutorEvent,
  type ExecutorSessionHeader,
} from 'dsh-invest-executor-session-format';
import {
  PersistenceError,
  type ExecutorSessionPersistence,
  type ExecutorSessionWriter,
} from 'dsh-invest-executor-session-persistence';
import { SessionLifecycleError } from './errors.ts';

export interface ExecutorSessionHandle {
  readonly id: string;
  readonly header: ExecutorSessionHeader;
  readonly lastSeq: number;
  readonly state: string;
  append(events: readonly ExecutorEvent[]): Promise<void>;
  flush(): Promise<void>;
  close(): Promise<void>;
  events(options?: { fromSeq?: number }): AsyncIterable<ExecutorEvent>;
}

interface HandleState {
  readonly writer: ExecutorSessionWriter;
  readonly persistence: ExecutorSessionPersistence;
  lastSeq: number;
  state: string;
  closed: boolean;
}

function sequence(events: readonly ExecutorEvent[], lastSeq: number): void {
  if (events.length === 0) return;
  const first = events[0]!.seq;
  if (first !== lastSeq + 1) {
    throw new SessionLifecycleError('sequence', `expected seq ${String(lastSeq + 1)}, got ${String(first)}`);
  }
  for (let index = 1; index < events.length; index += 1) {
    const previous = events[index - 1]!;
    const current = events[index]!;
    if (current.seq !== previous.seq + 1) {
      throw new SessionLifecycleError('sequence', `expected seq ${String(previous.seq + 1)}, got ${String(current.seq)}`);
    }
  }
}

function makeHandle(state: HandleState): ExecutorSessionHandle {
  return {
    id: state.writer.executorSessionId,
    header: state.writer.header,
    get lastSeq() { return state.lastSeq; },
    get state() { return state.state; },
    async append(events) {
      if (state.closed) throw new SessionLifecycleError('closed', state.writer.executorSessionId);
      sequence(events, state.lastSeq);
      try {
        await state.writer.append(events);
      } catch (error) {
        if (error instanceof PersistenceError && error.code === 'closed') {
          throw new SessionLifecycleError('closed', state.writer.executorSessionId, { cause: error });
        }
        throw error;
      }
      const last = events.at(-1);
      if (last !== undefined) state.lastSeq = last.seq;
    },
    async flush() {
      if (state.closed) throw new SessionLifecycleError('closed', state.writer.executorSessionId);
      await state.writer.flush();
    },
    async close() {
      if (state.closed) return;
      state.closed = true;
      await state.writer.close();
    },
    async *events(options = {}) {
      const fromSeq = options.fromSeq ?? 1;
      const all = await state.persistence.read(state.writer.executorSessionId);
      for (const event of all) {
        if (event.seq >= fromSeq) yield structuredClone(event);
      }
    },
  };
}

/** 创建并返回一个已绑定 writer 的 session handle。 */
export async function createExecutorSession(options: {
  header: ExecutorSessionHeader;
  persistence: ExecutorSessionPersistence;
}): Promise<ExecutorSessionHandle> {
  let header: ExecutorSessionHeader;
  try {
    header = parseExecutorSessionHeader(options.header);
  } catch (error) {
    throw new SessionLifecycleError('invalid-header', error instanceof Error ? error.message : String(error), { cause: error });
  }
  const writer = await options.persistence.create(header);
  return makeHandle({ writer, persistence: options.persistence, lastSeq: 0, state: 'created', closed: false });
}

/** 重新打开一个持久 session，并从日志恢复 lastSeq。 */
export async function openExecutorSession(options: {
  executorSessionId: string;
  persistence: ExecutorSessionPersistence;
}): Promise<ExecutorSessionHandle> {
  const writer = await options.persistence.open(options.executorSessionId);
  try {
    const header = parseExecutorSessionHeader(writer.header);
    const events = await options.persistence.read(options.executorSessionId);
    assertEventSequence(events);
    return makeHandle({
      writer: { ...writer, header },
      persistence: options.persistence,
      lastSeq: events.at(-1)?.seq ?? 0,
      state: 'created',
      closed: false,
    });
  } catch (error) {
    await writer.close().catch(() => undefined);
    if (error instanceof Error && 'code' in error && (error as { code?: unknown }).code === 'sequence') {
      throw new SessionLifecycleError('sequence', error.message, { cause: error });
    }
    throw new SessionLifecycleError('invalid-header', error instanceof Error ? error.message : String(error), { cause: error });
  }
}
