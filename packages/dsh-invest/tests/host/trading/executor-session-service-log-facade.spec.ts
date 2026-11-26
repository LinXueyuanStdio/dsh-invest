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
import { createExecutorSessionHostLog, type ExecutorSessionHostLog } from '../../../src/host/trading/executor-session-host-log.ts';
import { scheduleOfHeaderLog } from '../../../src/host/trading/executor-session-header-log.ts';
import {
  createExecutorSessionServiceLogFacade,
  type ExecutorSessionServiceLogFacadeOptions,
} from '../../../src/host/trading/executor-session-service-log-facade.ts';
import type { ExecutorSessionService } from '../../../src/host/trading/executor-session-contract.ts';

const NOW = 1762596181000;
const SESSION = 'exs_facade';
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
        initialCash: 10_000,
        leverage: 2,
      }],
    },
    risk: { mode: 'human-approval', limits: { maxDailyOrders: 5 } },
  });
}

/** 执行器替身：这一层只关心宿主有没有真的建/关它，不关心它怎么下单。 */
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
  readonly service: ExecutorSessionService;
}

/**
 * 真的 JSONL v2 persistence + 真 host/service/runtime；facade 只是被验证的那一层，
 * 它下面没有任何替身，所以 `list/inspect/open` 走的是真正的 v2 日志折叠。
 */
async function rig(options: Omit<ExecutorSessionServiceLogFacadeOptions, 'host'> = {}): Promise<Rig> {
  const root = await mkdtemp(join(tmpdir(), 'executor-session-service-v2-facade-'));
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
  return { persistence, host, service: createExecutorSessionServiceLogFacade({ host, ...options }) };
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

test('create delegates to the v2 host and list/inspect read the v2 log back as v1 shapes', async () => {
  const { persistence, host, service } = await rig();

  const handle = await service.create(v1Header(), { agentSessionId: 'agent-1', strategyId: 'st_btc' });

  expect(handle.id).toBe(SESSION);
  // v1 句柄的 state 是 v2 四状态之一：create 是新建即运行。
  expect(handle.state).toBe('running');
  await logOf(persistence, SESSION, 3);
  expect(host.activeIds()).toEqual([SESSION]);

  // list 只有 v1 的三个字段；createdAt 取 header（不是落盘时间）。
  expect(await service.list()).toEqual([{ executorSessionId: SESSION, createdAt: CREATED_AT, lastSeq: 3 }]);
  // inspect 是 v1 的形状：title/strategyId/status，没有 v2 的 header/lastSeq。
  expect(await service.inspect(SESSION)).toEqual({ status: 'running', strategyId: 'st_btc' });
  // lastSeq 原样交给 host 的缓存判据；同一个 lastSeq 命中缓存也是同一结果。
  expect(await service.inspect(SESSION, 3)).toEqual({ status: 'running', strategyId: 'st_btc' });
});

test('list orders newest first and inspect surfaces not-found', async () => {
  const { service } = await rig();

  await service.create(v1Header({ sessionId: 'exs_early', createdAt: CREATED_AT }));
  await service.create(v1Header({ sessionId: 'exs_late', createdAt: CREATED_AT + 5_000 }));

  expect((await service.list()).map((entry) => entry.executorSessionId))
    .toEqual(['exs_late', 'exs_early']);
  // 不存在时 v2 的 not-found 原样冒泡，调用方才能区分「没有这条」与「读不出来」。
  await expect(service.inspect('exs_missing')).rejects.toMatchObject({ code: 'not-found' });
});

test('stop ends the loop and the log; a stopped session can only be re-opened read-only', async () => {
  const { persistence, host, service } = await rig();
  await service.create(v1Header());
  await logOf(persistence, SESSION, 3);

  expect(await service.stop(SESSION)).toBe(true);
  expect(host.activeIds()).toEqual([]);
  expect(host.size).toBe(0);
  expect(service.size).toBe(0);
  expect((await service.inspect(SESSION)).status).toBe('stopped');
  // 终态之后 release/stop 都不再由这里产生新事件。
  expect(await service.stop(SESSION)).toBe(false);
  expect(await service.stop('exs_missing')).toBe(false);

  // open 终态会话只读日志，不会再 attach 出循环。
  const reopened = await service.open(SESSION);
  expect(reopened?.state).toBe('stopped');
  expect(host.activeIds()).toEqual([]);
});

test('link/unlink/listAgents delegate to the v2 link events', async () => {
  const { persistence, service } = await rig();
  await service.create(v1Header());
  await logOf(persistence, SESSION, 3);

  expect(await service.listAgents(SESSION)).toEqual([]);
  expect(await service.link(SESSION, 'agent-2')).toBe(true);
  expect(await service.listAgents(SESSION)).toEqual(['agent-2']);
  // 已打开的 agent 不重复写 opened；空 id 直接拒绝。
  expect(await service.link(SESSION, 'agent-2')).toBe(false);
  expect(await service.link(SESSION, '')).toBe(false);
  expect(await service.unlink(SESSION, 'agent-missing')).toBe(false);
  expect(await service.unlink(SESSION)).toBe(true);
  expect(await service.listAgents(SESSION)).toEqual([]);

  // 终态之后 link 不再写入，listAgents 也不再报打开的 agent。
  await service.stop(SESSION);
  expect(await service.link(SESSION, 'agent-3')).toBe(false);
  expect(await service.listAgents(SESSION)).toEqual([]);
});

test('createTerminal writes title and a terminal stop on a real v2 log', async () => {
  const { persistence, host, service } = await rig();

  const handle = await service.createTerminal(v1Header(), {
    title: '主策略 · 回测',
    strategyId: 'st_btc',
  });

  expect(handle.id).toBe(SESSION);
  expect(handle.state).toBe('stopped');
  // 回测会话不能留着 clock+loop（v1 的 createTerminal 压根不 attach）。
  expect(host.activeIds()).toEqual([]);
  expect(host.size).toBe(0);

  const events = await persistence.read(SESSION);
  const types = events.map((event) => event.type);
  // created -> started 是终态的前提；title 必须在 stopped 之前，scheduler/stopped 也排在
  // session/stopped 之前（先停循环、再写会话终态）。这里不钉 armed 的绝对位置：它是异步落盘的。
  expect(types.slice(0, 2)).toEqual(['session/created', 'session/started']);
  expect(types.indexOf('title/title')).toBeGreaterThan(1);
  expect(types.indexOf('scheduler/stopped')).toBeGreaterThan(types.indexOf('title/title'));
  expect(types.at(-1)).toBe('session/stopped');

  expect(events[types.indexOf('title/title')]?.data).toEqual({ title: '主策略 · 回测' });
  expect(await service.inspect(SESSION)).toEqual({
    title: '主策略 · 回测',
    status: 'stopped',
    strategyId: 'st_btc',
  });
  // 之后 open 只读；handle 本身已经关闭，但日志仍可读。
  expect((await service.open(SESSION))?.state).toBe('stopped');
});

test('runtime facade forwards wake/onBar to the attached loop only', async () => {
  const { persistence, service } = await rig();
  await service.create(v1Header());
  await logOf(persistence, SESSION, 3);

  expect(service.runtime.wake(SESSION)).toBe(true);
  expect(service.runtime.onBar(SESSION, BAR)).toBe(true);
  expect(service.runtime.wake('exs_missing')).toBe(false);
  expect(service.runtime.onBar('exs_missing', BAR)).toBe(false);

  await service.stop(SESSION);
  expect(service.runtime.wake(SESSION)).toBe(false);
  expect(service.runtime.onBar(SESSION, BAR)).toBe(false);
});

test('approval callbacks delegate to options; reconcile reports nothing was checked yet', async () => {
  const decisions: string[] = [];
  const policies: string[] = [];
  const { service } = await rig({
    decideApproval: (executorSessionId, actionId, outcome) => {
      decisions.push(`${executorSessionId}/${actionId}/${outcome}`);
      return true;
    },
    setApprovalPolicy: (executorSessionId, actionId, policy) => {
      policies.push(`${executorSessionId}/${actionId}/${policy}`);
      return true;
    },
  });

  expect(await service.decideApproval(SESSION, 'act_1', 'approved')).toBe(true);
  expect(decisions).toEqual([`${SESSION}/act_1/approved`]);
  expect(service.setApprovalPolicy(SESSION, 'act_1', 'auto-reject')).toBe(true);
  expect(policies).toEqual([`${SESSION}/act_1/auto-reject`]);
  // 对账还没迁到 v2：空报告而不是抛错，定时对账不掉进异常路径。
  expect(await service.reconcile(SESSION)).toEqual({ checked: 0, drift: 0, resolved: 0, failed: 0 });
});

test('approval callbacks default to refusing when options omit them', async () => {
  const { service } = await rig();

  expect(await service.decideApproval(SESSION, 'act_1', 'rejected')).toBe(false);
  expect(service.setApprovalPolicy(SESSION, 'act_1', 'agent')).toBe(false);
});

test('composeOf/size follow the host; close releases without writing a terminal', async () => {
  const { host, service } = await rig();
  await service.create(v1Header());

  expect(service.size).toBe(1);
  expect(service.composeOf(SESSION)).toBeDefined();
  await service.close(SESSION);
  expect(service.size).toBe(0);
  expect(service.composeOf(SESSION)).toBeUndefined();
  // close 只分离，不写终态：日志仍是 running，下一次 open 能重新 attach。
  expect((await service.inspect(SESSION)).status).toBe('running');
  expect(host.activeIds()).toEqual([]);
  expect((await service.open(SESSION))?.state).toBe('running');
  expect(host.activeIds()).toEqual([SESSION]);
});

test('dispose drops every attached loop', async () => {
  const { host, service } = await rig();
  await service.create(v1Header({ sessionId: 'exs_a' }));
  await service.create(v1Header({ sessionId: 'exs_b', createdAt: CREATED_AT + 1 }));

  expect(host.activeIds().length).toBe(2);
  await service.dispose();
  expect(host.activeIds()).toEqual([]);
  expect(service.size).toBe(0);
});
