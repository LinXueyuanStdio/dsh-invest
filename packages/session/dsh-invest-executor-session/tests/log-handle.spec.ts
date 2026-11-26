import { expect, test } from 'vitest';
import {
  parseExecutorSessionHeaderLog,
  type ExecutorEventLog,
  type ExecutorSessionHeaderLog,
} from 'dsh-invest-executor-session-format';
import {
  PersistenceError,
  type ExecutorSessionPersistenceLog,
  type ExecutorSessionSummaryLog,
  type ExecutorSessionWriterLog,
} from 'dsh-invest-executor-session-persistence';
import { sampleHeader } from 'dsh-invest-executor-session-persistence/testing';
import { createExecutorSessionLog, openExecutorSessionLog } from '../src/log.ts';

const ev = (seq: number, type: ExecutorEventLog['type'], data: unknown = {}): ExecutorEventLog => ({
  v: 2,
  seq,
  at: 1762596180000 + seq,
  type,
  data,
});

const call = (seq: number, target: unknown): ExecutorEventLog => ev(seq, 'action/call', {
  actionId: `a${seq}`, name: 'order.place', actor: 'human', args: {}, target,
});

const order = (seq: number, executorId: string, accountId: string): ExecutorEventLog => ev(seq, 'order/ack', {
  clientOrderId: `c${seq}`, status: 'ack', executorId, accountId,
});

function header(sessionId = 's_1'): ExecutorSessionHeaderLog {
  return parseExecutorSessionHeaderLog({
    v: 2,
    kind: 'header',
    sessionId,
    seq: 0,
    createdAt: 1762596180000,
    by: 'human:lxy',
    timezone: 'Asia/Shanghai',
    restore: 'auto',
    agents: ['a1'],
    accounts: [{
      executorId: 'paper:binance:spot',
      pluginId: 'binance',
      kind: 'spot',
      mode: 'paper',
      venue: 'binance',
      accountId: 'acc-1',
      accountRef: 'vault:binance-paper-01',
      instruments: ['BTC/USDT'],
    }],
    policies: {},
    generation: 1,
  });
}

interface StoredLog {
  header: ExecutorSessionHeaderLog;
  events: ExecutorEventLog[];
  writerOpen: boolean;
}

/** 只实现本包用到的 seam；落盘语义与 v1 内存后端同构。 */
function memoryPersistenceLog(): ExecutorSessionPersistenceLog {
  const sessions = new Map<string, StoredLog>();

  const get = (sessionId: string): StoredLog => {
    const stored = sessions.get(sessionId);
    if (stored === undefined) throw new PersistenceError('not-found', sessionId);
    return stored;
  };

  const writerFor = (sessionId: string, stored: StoredLog): ExecutorSessionWriterLog => {
    let closed = false;
    return {
      sessionId,
      header: stored.header,
      async append(events) {
        if (closed) throw new PersistenceError('closed', sessionId);
        if (events.length === 0) return;
        const last = stored.events.at(-1)?.seq ?? 0;
        for (let index = 0; index < events.length; index += 1) {
          const expected = last + index + 1;
          if (events[index]!.seq !== expected) {
            throw new PersistenceError('duplicate', `expected seq ${String(expected)} at index ${String(index)}`);
          }
        }
        for (const event of events) stored.events.push(structuredClone(event));
      },
      async flush() {
        if (closed) throw new PersistenceError('closed', sessionId);
      },
      async close() {
        if (closed) return;
        closed = true;
        stored.writerOpen = false;
      },
    };
  };

  return {
    async create(value) {
      if (sessions.has(value.sessionId)) throw new PersistenceError('duplicate', value.sessionId);
      const stored: StoredLog = { header: structuredClone(value), events: [], writerOpen: true };
      sessions.set(value.sessionId, stored);
      return writerFor(value.sessionId, stored);
    },
    async open(sessionId) {
      const stored = get(sessionId);
      if (stored.writerOpen) throw new PersistenceError('duplicate', sessionId);
      stored.writerOpen = true;
      return writerFor(sessionId, stored);
    },
    async list() {
      return [...sessions.entries()]
        .map(([sessionId, stored]): ExecutorSessionSummaryLog => ({
          sessionId,
          createdAt: stored.header.createdAt,
          lastSeq: stored.events.at(-1)?.seq ?? 0,
        }))
        .sort((left, right) => left.createdAt - right.createdAt || left.sessionId.localeCompare(right.sessionId));
    },
    async read(sessionId) {
      return structuredClone(get(sessionId).events);
    },
    async readHeader(sessionId) {
      return structuredClone(get(sessionId).header);
    },
  };
}

function recording(persistence: ExecutorSessionPersistenceLog): {
  calls: string[];
  persistence: ExecutorSessionPersistenceLog;
} {
  const calls: string[] = [];
  const wrap = (writer: ExecutorSessionWriterLog): ExecutorSessionWriterLog => ({
    sessionId: writer.sessionId,
    header: writer.header,
    append: (events) => writer.append(events),
    flush: async () => {
      calls.push('flush');
      await writer.flush();
    },
    close: async () => {
      calls.push('close');
      await writer.close();
    },
  });
  return {
    calls,
    persistence: {
      create: async (value) => wrap(await persistence.create(value)),
      open: async (sessionId) => wrap(await persistence.open(sessionId)),
      list: () => persistence.list(),
      read: (sessionId) => persistence.read(sessionId),
      readHeader: (sessionId) => persistence.readHeader!(sessionId),
    },
  };
}

test('creates at created/0 and advances through started then stopped', async () => {
  const persistence = memoryPersistenceLog();
  const handle = await createExecutorSessionLog({ header: header('s_1'), persistence });
  expect(handle.id).toBe('s_1');
  expect(handle.lastSeq).toBe(0);
  expect(handle.state).toBe('created');
  await handle.append([ev(1, 'session/created', { by: 'human:lxy' })]);
  expect(handle.state).toBe('created');
  await handle.append([ev(2, 'session/started', { by: 'human:lxy' })]);
  expect(handle.state).toBe('running');
  await handle.append([ev(3, 'session/stopped', { reason: 'operator' })]);
  expect(handle.state).toBe('stopped');
  expect(handle.lastSeq).toBe(3);
  expect((await persistence.read('s_1')).map((event) => event.seq)).toEqual([1, 2, 3]);
  await handle.close();
});

test('session/recovered is persisted but does not move the state', async () => {
  const persistence = memoryPersistenceLog();
  const handle = await createExecutorSessionLog({ header: header('s_1'), persistence });
  await handle.append([ev(1, 'session/created', { by: 'human:lxy' })]);
  await handle.append([ev(2, 'session/started', { by: 'human:lxy' })]);
  await handle.append([ev(3, 'session/recovered', { previousOwner: 'host:old', gapMs: 5000 })]);
  expect(handle.state).toBe('running');
  expect(handle.lastSeq).toBe(3);
  await handle.close();
});

test('rejects a non-contiguous batch before persistence and keeps lastSeq', async () => {
  const persistence = memoryPersistenceLog();
  const handle = await createExecutorSessionLog({ header: header('s_1'), persistence });
  await handle.append([ev(1, 'session/created', { by: 'human:lxy' }), ev(2, 'session/started', { by: 'human:lxy' })]);
  await expect(handle.append([ev(4, 'log/repaired', { truncatedToSeq: 2 })])).rejects.toMatchObject({
    code: 'sequence',
  });
  expect(handle.lastSeq).toBe(2);
  expect(handle.state).toBe('running');
  expect(await persistence.read('s_1')).toHaveLength(2);
  await handle.close();
});

test('rejects a v1 envelope before persistence', async () => {
  const persistence = memoryPersistenceLog();
  const handle = await createExecutorSessionLog({ header: header('s_1'), persistence });
  const v1 = { seq: 1, time: 1762596180001, type: 'session/created', data: { by: 'human:lxy' } };
  await expect(handle.append([v1 as unknown as ExecutorEventLog])).rejects.toMatchObject({
    code: 'invalid-envelope',
  });
  expect(handle.lastSeq).toBe(0);
  expect(await persistence.read('s_1')).toEqual([]);
  await handle.close();
});

test('rejects a payload the v2 guard refuses', async () => {
  const persistence = memoryPersistenceLog();
  const handle = await createExecutorSessionLog({ header: header('s_1'), persistence });
  await expect(handle.append([ev(1, 'session/started', {})])).rejects.toMatchObject({ code: 'invalid-event' });
  expect(handle.lastSeq).toBe(0);
  expect(await persistence.read('s_1')).toEqual([]);
  await handle.close();
});

test('session/recovered only appends while running', async () => {
  const persistence = memoryPersistenceLog();
  const handle = await createExecutorSessionLog({ header: header('s_1'), persistence });
  await expect(handle.append([ev(1, 'session/recovered', { previousOwner: 'host:old', gapMs: 0 })])).rejects
    .toMatchObject({ code: 'invalid-transition' });
  await handle.append([ev(1, 'session/created', { by: 'human:lxy' }), ev(2, 'session/started', { by: 'human:lxy' })]);
  await handle.append([ev(3, 'session/recovered', { previousOwner: 'host:old', gapMs: 0 })]);
  expect(handle.state).toBe('running');
  expect(handle.lastSeq).toBe(3);
  await handle.append([ev(4, 'session/stopped', { reason: 'operator' })]);
  await expect(handle.append([ev(5, 'session/recovered', { previousOwner: 'host:old', gapMs: 0 })])).rejects
    .toMatchObject({ code: 'invalid-transition' });
  expect(handle.lastSeq).toBe(4);
  await handle.close();
});

test('rejects foreign executor and account targets before persisting', async () => {
  const persistence = memoryPersistenceLog();
  const handle = await createExecutorSessionLog({ header: header('s_1'), persistence });
  await handle.append([ev(1, 'session/created', { by: 'human:lxy' }), ev(2, 'session/started', { by: 'human:lxy' })]);

  await expect(handle.append([call(3, { kind: 'executor', executorId: 'missing', accountId: 'acc-1' })])).rejects
    .toMatchObject({ code: 'foreign-target' });
  await expect(handle.append([call(3, { kind: 'executor', executorId: 'paper:binance:spot', accountId: 'other' })])).rejects
    .toMatchObject({ code: 'foreign-target' });
  await expect(handle.append([order(3, 'missing', 'acc-1')])).rejects.toMatchObject({ code: 'foreign-target' });
  await expect(handle.append([order(3, 'paper:binance:spot', 'other')])).rejects.toMatchObject({
    code: 'foreign-target',
  });
  await expect(handle.append([ev(3, 'reconcile/finished', { driftCount: 0, unresolvedCount: 0, accountId: 'other' })])).rejects
    .toMatchObject({ code: 'foreign-target' });

  expect(handle.lastSeq).toBe(2);
  expect(await persistence.read('s_1')).toHaveLength(2);
  await handle.close();
});

test('accepts compose targets and targets declared in header.accounts', async () => {
  const persistence = memoryPersistenceLog();
  const handle = await createExecutorSessionLog({ header: header('s_1'), persistence });
  await handle.append([ev(1, 'session/created', { by: 'human:lxy' }), ev(2, 'session/started', { by: 'human:lxy' })]);
  await handle.append([call(3, { kind: 'compose' })]);
  await handle.append([call(4, { kind: 'executor', executorId: 'paper:binance:spot', accountId: 'acc-1' })]);
  await handle.append([order(5, 'paper:binance:spot', 'acc-1')]);
  await handle.append([ev(6, 'reconcile/finished', { driftCount: 0, unresolvedCount: 0, accountId: 'acc-1' })]);
  expect(handle.lastSeq).toBe(6);
  expect(await persistence.read('s_1')).toHaveLength(6);
  await handle.close();
});

test('rejects an illegal transition without persisting or moving the state', async () => {
  const persistence = memoryPersistenceLog();
  const handle = await createExecutorSessionLog({ header: header('s_1'), persistence });
  await handle.append([ev(1, 'session/created', { by: 'human:lxy' }), ev(2, 'session/started', { by: 'human:lxy' })]);
  await expect(handle.append([ev(3, 'session/started', { by: 'human:lxy' })])).rejects.toMatchObject({
    code: 'invalid-transition',
  });
  expect(handle.state).toBe('running');
  expect(handle.lastSeq).toBe(2);
  expect((await persistence.read('s_1')).map((event) => event.seq)).toEqual([1, 2]);
  await handle.close();
});

test('stopped is terminal except for title/title', async () => {
  const persistence = memoryPersistenceLog();
  const handle = await createExecutorSessionLog({ header: header('s_1'), persistence });
  await handle.append([ev(1, 'session/created', { by: 'human:lxy' }), ev(2, 'session/started', { by: 'human:lxy' })]);
  await handle.append([ev(3, 'session/stopped', { reason: 'operator' })]);
  await expect(handle.append([ev(4, 'log/repaired', { truncatedToSeq: 3 })])).rejects.toMatchObject({
    code: 'invalid-transition',
  });
  expect(handle.lastSeq).toBe(3);
  await handle.append([ev(4, 'title/title', { title: 'BTC paper run' })]);
  expect(handle.state).toBe('stopped');
  expect(handle.lastSeq).toBe(4);
  await handle.close();
});

test('failed is terminal except for title/title', async () => {
  const persistence = memoryPersistenceLog();
  const handle = await createExecutorSessionLog({ header: header('s_1'), persistence });
  await handle.append([
    ev(1, 'session/created', { by: 'human:lxy' }),
    ev(2, 'session/started', { by: 'human:lxy' }),
    ev(3, 'session/failed', { code: 'clock-crash' }),
  ]);
  expect(handle.state).toBe('failed');
  await expect(handle.append([ev(4, 'cycle/start', { cycleId: 'c1', stimulus: {} })])).rejects.toMatchObject({
    code: 'invalid-transition',
  });
  await handle.append([ev(4, 'title/title', { title: 'halted' })]);
  expect(handle.state).toBe('failed');
  expect(await persistence.read('s_1')).toHaveLength(4);
  await handle.close();
});

test('a batch that stops midway rejects a later non-title event as a whole', async () => {
  const persistence = memoryPersistenceLog();
  const handle = await createExecutorSessionLog({ header: header('s_1'), persistence });
  await expect(handle.append([
    ev(1, 'session/created', { by: 'human:lxy' }),
    ev(2, 'session/started', { by: 'human:lxy' }),
    ev(3, 'session/stopped', { reason: 'operator' }),
    ev(4, 'log/repaired', { truncatedToSeq: 1 }),
  ])).rejects.toMatchObject({ code: 'invalid-transition' });
  expect(handle.state).toBe('created');
  expect(handle.lastSeq).toBe(0);
  expect(await persistence.read('s_1')).toEqual([]);
  await handle.close();
});

test('an empty batch is a no-op', async () => {
  const persistence = memoryPersistenceLog();
  const handle = await createExecutorSessionLog({ header: header('s_1'), persistence });
  await handle.append([]);
  expect(handle.lastSeq).toBe(0);
  expect(handle.state).toBe('created');
  await handle.close();
});

test('open restores header, lastSeq and state from the log', async () => {
  const persistence = memoryPersistenceLog();
  const created = await createExecutorSessionLog({ header: header('s_1'), persistence });
  await created.append([ev(1, 'session/created', { by: 'human:lxy' }), ev(2, 'session/started', { by: 'human:lxy' })]);
  await created.close();

  const reopened = await openExecutorSessionLog({ sessionId: 's_1', persistence });
  expect(reopened.id).toBe('s_1');
  expect(reopened.lastSeq).toBe(2);
  expect(reopened.state).toBe('running');
  expect(reopened.header.sessionId).toBe('s_1');
  await expect(reopened.append([ev(4, 'log/repaired', { truncatedToSeq: 2 })])).rejects.toMatchObject({
    code: 'sequence',
  });
  await reopened.close();
});

test('open folds a recovered event without moving the state', async () => {
  const persistence = memoryPersistenceLog();
  const created = await createExecutorSessionLog({ header: header('s_1'), persistence });
  await created.append([
    ev(1, 'session/created', { by: 'human:lxy' }),
    ev(2, 'session/started', { by: 'human:lxy' }),
    ev(3, 'session/recovered', { previousOwner: 'host:old', gapMs: 0 }),
  ]);
  await created.close();

  const reopened = await openExecutorSessionLog({ sessionId: 's_1', persistence });
  expect(reopened.state).toBe('running');
  expect(reopened.lastSeq).toBe(3);
  await reopened.close();
});

test('open rejects a missing session as not-found', async () => {
  const persistence = memoryPersistenceLog();
  await expect(openExecutorSessionLog({ sessionId: 'missing', persistence })).rejects.toMatchObject({
    code: 'not-found',
  });
});

test('create rejects a non-v2 header as invalid-header', async () => {
  const persistence = memoryPersistenceLog();
  const legacy = sampleHeader('s_1') as unknown as ExecutorSessionHeaderLog;
  await expect(createExecutorSessionLog({ header: legacy, persistence })).rejects.toMatchObject({
    code: 'invalid-header',
  });
  expect(await persistence.list()).toEqual([]);
});

test('create propagates a duplicate from persistence', async () => {
  const persistence = memoryPersistenceLog();
  await createExecutorSessionLog({ header: header('s_1'), persistence });
  await expect(createExecutorSessionLog({ header: header('s_1'), persistence })).rejects.toMatchObject({
    code: 'duplicate',
  });
});

test('events replays in order from an inclusive seq', async () => {
  const persistence = memoryPersistenceLog();
  const handle = await createExecutorSessionLog({ header: header('s_1'), persistence });
  await handle.append([
    ev(1, 'session/created', { by: 'human:lxy' }),
    ev(2, 'title/title', { title: 'one' }),
    ev(3, 'title/title', { title: 'two' }),
  ]);

  const fromTwo: number[] = [];
  for await (const event of handle.events({ fromSeq: 2 })) fromTwo.push(event.seq);
  expect(fromTwo).toEqual([2, 3]);

  const all: number[] = [];
  for await (const event of handle.events()) all.push(event.seq);
  expect(all).toEqual([1, 2, 3]);
  await handle.close();
});

test('close is idempotent, does not flush, and closes the writer', async () => {
  const recorder = recording(memoryPersistenceLog());
  const handle = await createExecutorSessionLog({ header: header('s_1'), persistence: recorder.persistence });
  await handle.append([ev(1, 'session/created', { by: 'human:lxy' })]);
  await handle.close();
  await handle.close();
  expect(recorder.calls).toEqual(['close']);
  await expect(handle.append([ev(2, 'title/title', { title: 'late' })])).rejects.toMatchObject({ code: 'closed' });
  await expect(handle.flush()).rejects.toMatchObject({ code: 'closed' });
});

test('flush delegates to the writer even before an append', async () => {
  const recorder = recording(memoryPersistenceLog());
  const handle = await createExecutorSessionLog({ header: header('s_2'), persistence: recorder.persistence });
  await handle.flush();
  expect(recorder.calls).toEqual(['flush']);
  const seqs: number[] = [];
  for await (const event of handle.events()) seqs.push(event.seq);
  expect(seqs).toEqual([]);
  await handle.close();
});

test('serializes concurrent appends instead of double-claiming a seq', async () => {
  const persistence = memoryPersistenceLog();
  const handle = await createExecutorSessionLog({ header: header('s_1'), persistence });
  await Promise.all([
    handle.append([ev(1, 'session/created', { by: 'human:lxy' })]),
    handle.append([ev(2, 'session/started', { by: 'human:lxy' })]),
  ]);
  expect((await persistence.read('s_1')).map((event) => event.seq)).toEqual([1, 2]);
  expect(handle.state).toBe('running');
  await handle.close();
});
