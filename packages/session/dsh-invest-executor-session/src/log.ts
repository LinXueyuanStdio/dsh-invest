import {
  assertExecutorLogEvent,
  parseExecutorSessionHeaderLog,
  type ExecutorEventLog,
  type ExecutorSessionHeaderLog,
} from 'dsh-invest-executor-session-format';
import {
  PersistenceError,
  type ExecutorSessionPersistenceLog,
  type ExecutorSessionWriterLog,
} from 'dsh-invest-executor-session-persistence';
import { SessionLifecycleError } from './errors.ts';
import { advanceExecutorSessionStateLog, type ExecutorSessionStateLog } from './state-log.ts';

export interface ExecutorSessionHandleLog {
  readonly id: string;
  readonly header: ExecutorSessionHeaderLog;
  readonly lastSeq: number;
  readonly state: ExecutorSessionStateLog;
  append(events: readonly ExecutorEventLog[]): Promise<void>;
  flush(): Promise<void>;
  close(): Promise<void>;
  events(options?: { fromSeq?: number }): AsyncIterable<ExecutorEventLog>;
}

interface HandleStateLog {
  readonly writer: ExecutorSessionWriterLog;
  readonly persistence: ExecutorSessionPersistenceLog;
  lastSeq: number;
  state: ExecutorSessionStateLog;
  closed: boolean;
}

function sequence(events: readonly ExecutorEventLog[], lastSeq: number): void {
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

/** 读回来的日志必须从 1 起严格 +1，否则 lastSeq 与日志已经分叉。 */
function readSequence(events: readonly ExecutorEventLog[]): void {
  for (let index = 0; index < events.length; index += 1) {
    const expected = index + 1;
    const actual = events[index]!.seq;
    if (actual !== expected) {
      throw new SessionLifecycleError('sequence', `expected seq ${String(expected)}, got ${String(actual)}`);
    }
  }
}

function isPlain(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function foreign(id: string): SessionLifecycleError {
  return new SessionLifecycleError('foreign-target', id);
}

/** 目标校验在信封之后：guard 已保证 target 形状，这里只判归属。 */
function validateTargets(header: ExecutorSessionHeaderLog, event: ExecutorEventLog): void {
  if (!isPlain(event.data)) return;
  const data = event.data;
  const target = data['target'];
  if (isPlain(target) && target['kind'] === 'executor') {
    const executorId = target['executorId'];
    const accountId = target['accountId'];
    if (typeof executorId !== 'string' || typeof accountId !== 'string') {
      throw new SessionLifecycleError(
        'invalid-target',
        `seq ${String(event.seq)} executor target needs executorId and accountId`,
      );
    }
    const matched = header.accounts.some((entry) =>
      entry.executorId === executorId && entry.accountId === accountId);
    if (!matched) throw foreign(`${executorId}/${accountId}`);
  }
  if (typeof data['executorId'] === 'string') {
    const entry = header.accounts.find((candidate) => candidate.executorId === data['executorId']);
    if (entry === undefined) throw foreign(data['executorId']);
    if (typeof data['accountId'] === 'string' && entry.accountId !== data['accountId']) {
      throw foreign(`${data['executorId']}/${data['accountId']}`);
    }
  } else if (typeof data['accountId'] === 'string') {
    const matches = header.accounts.filter((candidate) => candidate.accountId === data['accountId']);
    if (matches.length !== 1) throw foreign(data['accountId']);
  }
}

function makeHandle(state: HandleStateLog): ExecutorSessionHandleLog {
  let queue: Promise<void> = Promise.resolve();
  let closing: Promise<void> | undefined;
  return {
    id: state.writer.sessionId,
    header: state.writer.header,
    get lastSeq() { return state.lastSeq; },
    get state() { return state.state; },
    async append(events) {
      if (state.closed) throw new SessionLifecycleError('closed', state.writer.sessionId);
      if (events.length === 0) return;
      const run = async (): Promise<void> => {
        if (state.closed) throw new SessionLifecycleError('closed', state.writer.sessionId);
        sequence(events, state.lastSeq);
        // 信封/payload 失败原样冒泡（SessionFormatError）；本包只把目标、状态与持久化错误翻成生命周期错误。
        for (const event of events) assertExecutorLogEvent(event);
        for (const event of events) validateTargets(state.writer.header, event);
        const nextState = advanceExecutorSessionStateLog(state.state, events);
        try {
          await state.writer.append(events);
        } catch (error) {
          if (error instanceof PersistenceError && error.code === 'duplicate') {
            throw new SessionLifecycleError('sequence', error.message, { cause: error });
          }
          if (error instanceof PersistenceError && error.code === 'closed') {
            throw new SessionLifecycleError('closed', state.writer.sessionId, { cause: error });
          }
          throw error;
        }
        const last = events.at(-1);
        if (last !== undefined) state.lastSeq = last.seq;
        state.state = nextState;
      };
      const next = queue.then(run, run);
      queue = next.then(() => undefined, () => undefined);
      return next;
    },
    async flush() {
      if (state.closed) throw new SessionLifecycleError('closed', state.writer.sessionId);
      await state.writer.flush();
    },
    async close() {
      if (closing !== undefined) return closing;
      state.closed = true;
      closing = state.writer.close();
      await closing;
    },
    async *events(options = {}) {
      const fromSeq = options.fromSeq ?? 0;
      const all = await state.persistence.read(state.writer.sessionId);
      for (const event of all) {
        if (event.seq >= fromSeq) yield structuredClone(event);
      }
    },
  };
}

/** 创建并返回一个已绑定 writer 的 v2 session handle。 */
export async function createExecutorSessionLog(options: {
  header: ExecutorSessionHeaderLog;
  persistence: ExecutorSessionPersistenceLog;
}): Promise<ExecutorSessionHandleLog> {
  let header: ExecutorSessionHeaderLog;
  try {
    header = parseExecutorSessionHeaderLog(options.header);
  } catch (error) {
    throw new SessionLifecycleError('invalid-header', error instanceof Error ? error.message : String(error), { cause: error });
  }
  const writer = await options.persistence.create(header);
  return makeHandle({ writer, persistence: options.persistence, lastSeq: 0, state: 'created', closed: false });
}

/** 重新打开一个 v2 session，并从日志恢复状态与 lastSeq。 */
export async function openExecutorSessionLog(options: {
  sessionId: string;
  persistence: ExecutorSessionPersistenceLog;
}): Promise<ExecutorSessionHandleLog> {
  const writer = await options.persistence.open(options.sessionId);
  try {
    const header = parseExecutorSessionHeaderLog(writer.header);
    const events = await options.persistence.read(options.sessionId);
    readSequence(events);
    return makeHandle({
      writer: { ...writer, header },
      persistence: options.persistence,
      lastSeq: events.at(-1)?.seq ?? 0,
      state: advanceExecutorSessionStateLog('created', events),
      closed: false,
    });
  } catch (error) {
    await writer.close().catch(() => undefined);
    if (error instanceof SessionLifecycleError) throw error;
    throw new SessionLifecycleError('invalid-header', error instanceof Error ? error.message : String(error), { cause: error });
  }
}
