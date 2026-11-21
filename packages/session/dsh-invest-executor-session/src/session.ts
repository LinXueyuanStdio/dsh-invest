import {
  assertActionCall,
  assertEventSequence,
  parseExecutorSessionHeader,
  SessionFormatError,
  type ExecutorEvent,
  type ExecutorSessionHeader,
} from 'dsh-invest-executor-session-format';
import {
  PersistenceError,
  type ExecutorSessionPersistence,
  type ExecutorSessionWriter,
} from 'dsh-invest-executor-session-persistence';
import { SessionLifecycleError } from './errors.ts';
import {
  isSessionStateEvent,
  reduceExecutorSessionState,
  stateAfter,
  type ExecutorSessionState,
} from './state.ts';

export interface ExecutorSessionHandle {
  readonly id: string;
  readonly header: ExecutorSessionHeader;
  readonly lastSeq: number;
  readonly state: ExecutorSessionState;
  append(events: readonly ExecutorEvent[]): Promise<void>;
  flush(): Promise<void>;
  close(): Promise<void>;
  events(options?: { fromSeq?: number }): AsyncIterable<ExecutorEvent>;
}

interface HandleState {
  readonly writer: ExecutorSessionWriter;
  readonly persistence: ExecutorSessionPersistence;
  lastSeq: number;
  state: ExecutorSessionState;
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


function foreign(id: string): SessionLifecycleError {
  return new SessionLifecycleError('foreign-target', id);
}

function isPlain(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function validateTargets(header: ExecutorSessionHeader, event: ExecutorEvent): void {
  if (event.type === 'action/call') {
    let call;
    try {
      assertActionCall(event.data);
      call = event.data;
    } catch (error) {
      if (error instanceof SessionFormatError) throw new SessionLifecycleError('invalid-target', error.message, { cause: error });
      throw error;
    }
    const target = call.target;
    if (target.kind === 'executor') {
      const entry = header.compose.executors.find((candidate) =>
        candidate.executorId === target.executorId && candidate.accountId === target.accountId);
      if (entry === undefined) throw foreign(`${target.executorId}/${target.accountId}`);
    }
  }

  if (event.type === 'action/rejected' && isPlain(event.data) && 'target' in event.data) {
    // action/rejected 的载荷是 { actionId, target, reason }，不是 ActionCall；
    // 只校验 target 的归属，不能套 assertActionCall（它要求 name/actor/args）。
    const target = event.data['target'];
    if (target !== null && typeof target === 'object' && !Array.isArray(target)) {
      const candidate = target as { kind?: unknown; executorId?: unknown; accountId?: unknown };
      if (candidate.kind === 'executor' && typeof candidate.executorId === 'string') {
        const entry = header.compose.executors.find((item) =>
          item.executorId === candidate.executorId && item.accountId === candidate.accountId);
        if (entry === undefined) throw foreign(`${candidate.executorId}/${String(candidate.accountId)}`);
      }
    }
  }
  if (!isPlain(event.data)) return;
  const data = event.data;
  if (typeof data['executorId'] === 'string') {
    const entry = header.compose.executors.find((candidate) => candidate.executorId === data['executorId']);
    if (entry === undefined) throw foreign(data['executorId']);
    if (typeof data['accountId'] === 'string' && entry.accountId !== data['accountId']) {
      throw foreign(`${data['executorId']}/${data['accountId']}`);
    }
  } else if (typeof data['accountId'] === 'string') {
    const matches = header.compose.executors.filter((candidate) => candidate.accountId === data['accountId']);
    if (matches.length !== 1) throw foreign(data['accountId']);
  }
}

function makeHandle(state: HandleState): ExecutorSessionHandle {
  let queue: Promise<void> = Promise.resolve();
  let closing: Promise<void> | undefined;
  return {
    id: state.writer.executorSessionId,
    header: state.writer.header,
    get lastSeq() { return state.lastSeq; },
    get state() { return state.state; },
    async append(events) {
      if (state.closed) throw new SessionLifecycleError('closed', state.writer.executorSessionId);
      if (events.length === 0) return;
      const run = async (): Promise<void> => {
        if (state.closed) throw new SessionLifecycleError('closed', state.writer.executorSessionId);
        sequence(events, state.lastSeq);
        for (const event of events) validateTargets(state.writer.header, event);
        let nextState = state.state;
        for (const event of events) {
          if (!isSessionStateEvent(event.type)) continue;
          const target = stateAfter(nextState, event.type);
          if (target === undefined) {
            throw new SessionLifecycleError(
              'invalid-transition',
              `seq ${String(event.seq)} cannot move ${nextState} -> ${event.type}`,
            );
          }
          nextState = target;
        }
        try {
          await state.writer.append(events);
        } catch (error) {
          if (error instanceof PersistenceError && error.code === 'duplicate') {
            throw new SessionLifecycleError('sequence', error.message, { cause: error });
          }
          if (error instanceof PersistenceError && error.code === 'closed') {
            throw new SessionLifecycleError('closed', state.writer.executorSessionId, { cause: error });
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
      if (state.closed) throw new SessionLifecycleError('closed', state.writer.executorSessionId);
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

/**
 * 未闭合 turn/step 的合成 closer。
 *
 * 崩溃可能停在 `turn/start` / `step/start` 之后；reader 不截断历史，但下一次打开
 * 必须让投影看到一个闭合的 turn，否则 UI 的「当前 turn」会永远停在运行中。
 * @param events - 已持久化的全部事件。
 * @returns 需要追加的 closer；已闭合时为空。
 */
export function syntheticClosers(events: readonly ExecutorEvent[]): { type: string; data: unknown }[] {
  let turn: number | undefined;
  let step: number | undefined;
  for (const event of events) {
    if (event.type === 'turn/start') {
      const value = (event.data as { turn?: unknown } | null)?.turn;
      turn = typeof value === 'number' && Number.isSafeInteger(value) ? value : undefined;
      step = undefined;
    } else if (event.type === 'turn/end') {
      turn = undefined;
      step = undefined;
    } else if (event.type === 'step/start') {
      const value = (event.data as { step?: unknown } | null)?.step;
      step = typeof value === 'number' && Number.isSafeInteger(value) ? value : undefined;
    } else if (event.type === 'step/end') {
      step = undefined;
    }
  }
  if (turn === undefined) return [];
  return [
    ...(step === undefined ? [] : [{ type: 'step/end', data: { turn, step, status: 'error' } }]),
    { type: 'turn/end', data: { turn, reason: 'interrupted' } },
  ];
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
    const handle = makeHandle({
      writer: { ...writer, header },
      persistence: options.persistence,
      lastSeq: events.at(-1)?.seq ?? 0,
      state: reduceExecutorSessionState(events),
      closed: false,
    });
    // 崩溃停在 turn/step 中间时补合成 closer；不截断历史，也不假装没发生。
    const closers = syntheticClosers(events);
    if (closers.length > 0) {
      let seq = handle.lastSeq;
      await handle.append(closers.map((entry) => ({
        ...entry,
        seq: ++seq,
        time: Date.now(),
      })) as unknown as ExecutorEvent[]);
    }
    return handle;
  } catch (error) {
    await writer.close().catch(() => undefined);
    if (error instanceof SessionLifecycleError) throw error;
    if (error instanceof Error && 'code' in error && (error as { code?: unknown }).code === 'sequence') {
      throw new SessionLifecycleError('sequence', error.message, { cause: error });
    }
    throw new SessionLifecycleError('invalid-header', error instanceof Error ? error.message : String(error), { cause: error });
  }
}
