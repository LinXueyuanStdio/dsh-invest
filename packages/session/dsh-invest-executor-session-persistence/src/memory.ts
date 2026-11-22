import type { ExecutorEvent, ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import {
  PersistenceError,
  type ExecutorSessionPersistence,
  type ExecutorSessionSummary,
  type ExecutorSessionWriter,
} from './contract.ts';

interface StoredSession {
  header: ExecutorSessionHeader;
  events: ExecutorEvent[];
  writerOpen: boolean;
}

/** 纯内存 backend；用于契约测试与无 I/O 的宿主。 */
export function createMemoryExecutorSessionPersistence(): ExecutorSessionPersistence {
  const sessions = new Map<string, StoredSession>();

  function get(id: string): StoredSession {
    const stored = sessions.get(id);
    if (stored === undefined) throw new PersistenceError('not-found', id);
    return stored;
  }

  function makeWriter(id: string, stored: StoredSession): ExecutorSessionWriter {
    let closed = false;
    return {
      executorSessionId: id,
      header: stored.header,
      async append(events) {
        if (closed) throw new PersistenceError('closed', id);
        if (events.length === 0) return;
        const last = stored.events.at(-1)?.seq ?? 0;
        for (let index = 0; index < events.length; index += 1) {
          const event = events[index];
          if (event === undefined) throw new PersistenceError('duplicate', `missing event at ${String(index)}`);
          if (event.seq !== last + index + 1) {
            throw new PersistenceError('duplicate', `expected seq ${String(last + index + 1)} at index ${String(index)}`);
          }
        }
        for (const event of events) stored.events.push(structuredClone(event));
      },
      async flush() {
        if (closed) throw new PersistenceError('closed', id);
      },
      async close() {
        if (closed) return;
        closed = true;
        stored.writerOpen = false;
      },
    };
  }

  return {
    async create(header) {
      if (sessions.has(header.executorSessionId)) {
        throw new PersistenceError('duplicate', header.executorSessionId);
      }
      const stored: StoredSession = {
        header: structuredClone(header),
        events: [],
        writerOpen: true,
      };
      sessions.set(header.executorSessionId, stored);
      return makeWriter(header.executorSessionId, stored);
    },
    async open(id) {
      const stored = get(id);
      if (stored.writerOpen) throw new PersistenceError('duplicate', id);
      stored.writerOpen = true;
      return makeWriter(id, stored);
    },
    async list() {
      return [...sessions.entries()]
        .map(([executorSessionId, stored]): ExecutorSessionSummary => ({
          executorSessionId,
          createdAt: stored.header.createdAt,
          lastSeq: stored.events.at(-1)?.seq ?? 0,
        }))
        .sort((left, right) => left.createdAt - right.createdAt || left.executorSessionId.localeCompare(right.executorSessionId));
    },
    async read(id) {
      return structuredClone(get(id).events);
    },
    async readHeader(id) {
      return structuredClone(get(id).header);
    },
  };
}
