import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { ExecutorAccount, ExecutorLog } from 'dsh-invest-executor';
import type { ClockTimers } from 'dsh-invest-executor-clock';
import type { InboundBar } from 'dsh-invest-executor-loop';
import {
  parseExecutorSessionHeader,
  type ClockSchedule,
  type ExecutorEventLog,
  type ExecutorSessionHeader,
} from 'dsh-invest-executor-session-format';
import type { ExecutorSessionPersistenceLog } from 'dsh-invest-executor-session-persistence';
import { createJsonlExecutorSessionPersistenceLog } from 'dsh-invest-executor-session-persistence-jsonl';
import {
  createExecutorSessionHostLog,
  type ExecutorSessionHostLog,
} from '../../../src/host/trading/executor-session-host-log.ts';
import { scheduleOfHeaderLog } from '../../../src/host/trading/executor-session-header-log.ts';

const NOW = 1762596181000;
const SESSION = 'exs_adapter';
const EXEC = 'paper:binance:spot';
const EVERY_MINUTE: ClockSchedule = { kind: 'every', everyMs: 60_000 };
const CREATED_AT = 1762596180000;

const ACCOUNT: ExecutorAccount = {
  accountId: 'paper-acc-1',
  mode: 'paper',
  venue: 'binance',
  accountRef: 'vault:binance-paper-01',
  currency: 'USDT',
};

const BAR: InboundBar = {
  venue: 'binance',
  instrument: 'BTC/USDT',
  timeframe: '1m',
  time: 1762596180000,
  open: 100,
  high: 101,
  low: 99,
  close: 100.5,
  volume: 1,
};

/** v1 出生事实：v1 的 clock 是 header 的一部分，v2 才把它挪进 policies。 */
function v1Header(options: {
  readonly sessionId?: string;
  readonly createdAt?: number;
  readonly schedule?: ClockSchedule;
  readonly riskMode?: string;
  readonly birthFacts?: boolean;
} = {}): ExecutorSessionHeader {
  return parseExecutorSessionHeader({
    type: 'executor-session',
    version: 1,
    executorSessionId: options.sessionId ?? SESSION,
    createdAt: options.createdAt ?? CREATED_AT,
    origin: 'agent',
    clock: { schedule: options.schedule ?? EVERY_MINUTE },
    compose: {
      executors: [{
        executorId: EXEC,
        pluginId: 'binance',
        kind: 'spot',
        mode: 'paper',
        accountId: ACCOUNT.accountId,
        venue: ACCOUNT.venue,
        accountRef: ACCOUNT.accountRef,
        ...(options.birthFacts === false ? {} : { initialCash: 10_000, leverage: 2 }),
      }],
    },
    risk: { mode: options.riskMode ?? 'human-approval', limits: { maxDailyOrders: 5 } },
  });
}

/** 执行器替身：适配层只关心它被建了几次、关没关，不关心它怎么下单。 */
function fakeExecutor(): ExecutorLog {
  return {
    executorId: EXEC,
    pluginId: 'binance',
    kind: 'spot',
    account: ACCOUNT,
    actions: () => [],
    inbox: () => [],
    claim: () => [],
    async submit() {
      throw new Error('fake executor does not execute actions');
    },
    async pumpOne() {
      return undefined;
    },
    async close() {
      return undefined;
    },
  };
}

function fakeTimers(): ClockTimers {
  let next = 0;
  return {
    setTimer: (_run, _delay) => {
      next += 1;
      return next;
    },
    clearTimer: () => undefined,
  };
}

const roots: string[] = [];
const hosts: ExecutorSessionHostLog[] = [];
afterEach(async () => {
  await Promise.all(hosts.splice(0).map((host) => host.dispose().catch(() => undefined)));
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

interface Rig {
  readonly persistence: ExecutorSessionPersistenceLog;
  readonly host: ExecutorSessionHostLog;
}

/**
 * 真的 JSONL v2 persistence + 真 service/compose/runtime；`scheduleOf` 用 3g 的
 * `scheduleOfHeaderLog`，这样 createFromV1 必须真的把 v1 的 clock 搬进 scheduler policy
 * 才 attach 得上 —— 少搬一个字段这条 rig 会直接失败。
 */
async function rig(): Promise<Rig> {
  const root = await mkdtemp(join(tmpdir(), 'executor-session-host-v2-adapter-'));
  roots.push(root);
  const persistence = createJsonlExecutorSessionPersistenceLog({ root, project: null });
  const host = createExecutorSessionHostLog({
    persistence,
    buildExecutors: () => [fakeExecutor()],
    scheduleOf: (header) => scheduleOfHeaderLog(header),
    now: () => NOW,
    timers: fakeTimers(),
  });
  hosts.push(host);
  return { persistence, host };
}

/** scheduler/armed 是 start 之后异步落盘的；等日志长到预期条数再断言，不靠 sleep 猜。 */
async function logOf(
  persistence: ExecutorSessionPersistenceLog,
  sessionId: string,
  atLeast: number,
): Promise<readonly ExecutorEventLog[]> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const events = await persistence.read(sessionId);
    if (events.length >= atLeast) return events;
    await new Promise<void>((resolve) => setTimeout(resolve, 1));
  }
  throw new Error(`timed out waiting for ${String(atLeast)} events in ${sessionId}`);
}

test('createFromV1 converts the header and creates a running v2 session', async () => {
  const { host } = await rig();
  const header = v1Header();

  const handle = await host.createFromV1(header, {
    agentSessionId: 'agent-1',
    strategyId: 'st_btc',
  });

  expect(handle.id).toBe(SESSION);
  expect(handle.state).toBe('running');
  expect(handle.header).toMatchObject({
    v: 2,
    kind: 'header',
    sessionId: SESSION,
    seq: 0,
    createdAt: CREATED_AT,
    by: 'human',
    timezone: 'UTC',
    restore: 'auto',
    agents: ['agent-1'],
    generation: 1,
    strategy: { strategyId: 'st_btc', revision: 1, digest: 'legacy' },
  });
  // initialCash/leverage 从 v1 executor 搬到 v2 account（paper 的出生事实）；instruments 出生为空。
  expect(handle.header.accounts).toEqual([{
    executorId: EXEC,
    pluginId: 'binance',
    kind: 'spot',
    mode: 'paper',
    venue: 'binance',
    accountId: ACCOUNT.accountId,
    accountRef: ACCOUNT.accountRef,
    instruments: [],
    initialCash: 10_000,
    leverage: 2,
  }]);
  expect(handle.header.policies['risk']).toEqual({
    version: 1,
    value: { mode: 'human-approval' },
  });
  // v1 的 clock.schedule 是出生事实，必须落进 policy：attach 读不到周期会硬拒绝。
  expect(handle.header.policies['scheduler']).toEqual({ version: 1, value: EVERY_MINUTE });
  // 两条生命周期事件记的是入口身份，不是 v1 的 origin。
  const events = await host.read(SESSION);
  expect(events.slice(0, 2).map((event) => [event.type, event.data])).toEqual([
    ['session/created', { by: 'human' }],
    ['session/started', { by: 'human' }],
  ]);
  expect(host.activeIds()).toEqual([SESSION]);
});

test('omits birth facts the v1 header never had', async () => {
  const { host } = await rig();
  await host.createFromV1(v1Header({ birthFacts: false }));

  const account = (await host.inspect(SESSION))?.header.accounts[0];
  expect(account).toBeDefined();
  // 缺省是「没有这个键」而不是 undefined：v2 的键集合严格，读侧也按存在性判断。
  expect('initialCash' in (account ?? {})).toBe(false);
  expect('leverage' in (account ?? {})).toBe(false);
});

test('createFromV1 keeps the cron timezone and treats empty options as absent', async () => {
  const { host } = await rig();
  const header = v1Header({
    schedule: { kind: 'cron', expression: '30 9 * * 1-5', timeZone: 'Asia/Shanghai' },
    riskMode: 'full-access',
  });

  await host.createFromV1(header, { agentSessionId: '', strategyId: '' });

  const inspected = await host.inspect(SESSION);
  expect(inspected?.header.timezone).toBe('Asia/Shanghai');
  expect(inspected?.header.agents).toEqual([]);
  expect(inspected?.header.strategy).toBeUndefined();
  expect(inspected?.header.policies['risk']).toEqual({
    version: 1,
    value: { mode: 'full-access' },
  });
  expect(inspected?.header.policies['scheduler']).toEqual({
    version: 1,
    value: { kind: 'cron', expression: '30 9 * * 1-5', timeZone: 'Asia/Shanghai' },
  });
});

test('listV1 and inspectV1 expose the v1-shaped read surface', async () => {
  const { host } = await rig();
  await host.createFromV1(v1Header({ sessionId: 'exs_early', createdAt: 1762596180000 }), {
    strategyId: 'st_early',
  });
  await host.createFromV1(v1Header({ sessionId: 'exs_late', createdAt: 1762596185000 }));

  const list = await host.list();
  // 字段名换回 v1，顺序/时间戳与 v2 列表一致（新会话在前）。
  expect(await host.listV1()).toEqual(list.map((entry) => ({
    executorSessionId: entry.sessionId,
    createdAt: entry.createdAt,
    lastSeq: entry.lastSeq,
  })));
  expect((await host.listV1()).map((entry) => entry.executorSessionId))
    .toEqual(['exs_late', 'exs_early']);

  expect(await host.inspectV1('exs_early')).toMatchObject({
    status: 'running',
    strategyId: 'st_early',
  });
  // 还没有 title 事件时 title 缺席，而不是空字符串。
  expect((await host.inspectV1('exs_late')).title).toBeUndefined();
  expect((await host.inspectV1('exs_late')).strategyId).toBeUndefined();
});

test('inspectV1 reads the last title event and caches on lastSeq', async () => {
  const { host } = await rig();
  await host.createFromV1(v1Header());

  const lastSeq = (await host.inspect(SESSION))?.lastSeq;
  expect(lastSeq).toBeDefined();
  const fresh = await host.inspectV1(SESSION, lastSeq);
  expect(fresh).toEqual({ status: 'running' });

  // 标题是 log-only 事件；v2 的载荷是 {title}，与 v1 的 {text,source} 不同。
  await host.composeOf(SESSION)?.append({
    v: 2,
    type: 'title/title',
    data: { title: 'BTC 突破' },
  });
  await host.composeOf(SESSION)?.append({
    v: 2,
    type: 'title/title',
    data: { title: 'BTC 突破做多' },
  });

  // lastSeq 没变 -> 命中缓存，返回旧结果；不带 lastSeq -> 重新折叠。
  expect((await host.inspectV1(SESSION, lastSeq)).title).toBeUndefined();
  expect((await host.inspectV1(SESSION)).title).toBe('BTC 突破做多');
});

test('inspectV1 surfaces not-found and listV1 is empty on a fresh host', async () => {
  const { host } = await rig();

  expect(await host.listV1()).toEqual([]);
  await expect(host.inspectV1('exs_missing')).rejects.toMatchObject({ code: 'not-found' });
});

test('activeIds follows create/open/stop/close of attached loops', async () => {
  const { host, persistence } = await rig();
  expect(host.activeIds()).toEqual([]);

  await host.createFromV1(v1Header({ sessionId: 'exs_a' }));
  await host.createFromV1(v1Header({ sessionId: 'exs_b' }));
  expect([...host.activeIds()].sort()).toEqual(['exs_a', 'exs_b']);

  await logOf(persistence, 'exs_a', 3);
  expect(await host.stop('exs_a')).toBe(true);
  // 终态之后 runtime 里没有 entry，activeIds 不能留着它让对账定时器空转。
  expect(host.activeIds()).toEqual(['exs_b']);

  // close 只分离循环、不写终态：日志仍是 running，重新 open 会再次 attach。
  await logOf(persistence, 'exs_b', 3);
  await host.close('exs_b');
  expect(host.activeIds()).toEqual([]);
  const reopened = await host.open('exs_b');
  expect(reopened?.state).toBe('running');
  expect(host.activeIds()).toEqual(['exs_b']);

  // 终态会话 open 只是读日志，不会再接住循环。
  await host.stop('exs_b');
  expect(host.activeIds()).toEqual([]);
  expect((await host.open('exs_b'))?.state).toBe('stopped');
  expect(host.activeIds()).toEqual([]);
});

test('runtime facade forwards wake/onBar to the attached loop only', async () => {
  const { host, persistence } = await rig();
  await host.createFromV1(v1Header());
  await logOf(persistence, SESSION, 3);

  expect(host.runtime.wake(SESSION)).toBe(true);
  expect(host.runtime.onBar(SESSION, BAR)).toBe(true);
  // 未知会话不能凭空接一根 bar。
  expect(host.runtime.wake('exs_missing')).toBe(false);
  expect(host.runtime.onBar('exs_missing', BAR)).toBe(false);

  await host.stop(SESSION);
  expect(host.runtime.wake(SESSION)).toBe(false);
  expect(host.runtime.onBar(SESSION, BAR)).toBe(false);
});
