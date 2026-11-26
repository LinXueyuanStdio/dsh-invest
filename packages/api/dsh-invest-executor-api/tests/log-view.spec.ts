import { describe, expect, it } from 'vitest';
import {
  parseExecutorSessionHeaderLog,
  type ComposedAccountLog,
  type ExecutorSessionHeaderLog,
} from 'dsh-invest-executor-session-format';
import type { ExecutorSessionSnapshotLog } from 'dsh-invest-executor-session-projection';
import {
  createExecutorSessionViewFromLog,
  headerV1FromLog,
  projectedSessionFromLog,
} from '../src/log-view.ts';
import { listing } from './fixtures.ts';

const accounts: readonly ComposedAccountLog[] = [
  {
    executorId: 'paper:binance:usdm', pluginId: 'binance', kind: 'perp', mode: 'paper',
    venue: 'binance', accountId: 'a-perp', accountRef: 'vault:binance-paper', instruments: ['BTCUSDT'],
  },
  {
    executorId: 'live:longbridge:stock', pluginId: 'longbridge', kind: 'hk', mode: 'live',
    venue: 'longbridge', accountId: 'a-hk', accountRef: 'vault:lb-hk', instruments: ['0700.HK'],
  },
];

function header(overrides: Partial<ExecutorSessionHeaderLog> = {}): ExecutorSessionHeaderLog {
  // 走格式层 parser，保证 fixture 是宿主真的会写出来的那份 header。
  return parseExecutorSessionHeaderLog({
    v: 2, kind: 'header', sessionId: 'es_1', seq: 0, createdAt: 1, by: 'human',
    timezone: 'Asia/Shanghai', restore: 'auto', agents: [], accounts, policies: {}, generation: 1,
    ...overrides,
  });
}

const empty: ExecutorSessionSnapshotLog = {
  asOfSeq: 0, state: 'created', agents: [], subscriptions: [], approvals: [],
  reconcile: [], orders: {}, fills: {}, injects: [],
};

function snapshot(overrides: Partial<ExecutorSessionSnapshotLog> = {}): ExecutorSessionSnapshotLog {
  return { ...empty, ...overrides };
}

describe('headerV1FromLog', () => {
  it('carries identity, createdAt and every account into compose.executors', () => {
    const mapped = headerV1FromLog(header());
    expect(mapped).toMatchObject({
      type: 'executor-session',
      version: 1,
      executorSessionId: 'es_1',
      createdAt: 1,
      origin: 'human',
      risk: { mode: 'full-access', limits: {} },
    });
    expect(mapped.compose.executors).toEqual([
      { executorId: 'paper:binance:usdm', pluginId: 'binance', kind: 'perp', mode: 'paper', accountId: 'a-perp', venue: 'binance', accountRef: 'vault:binance-paper' },
      { executorId: 'live:longbridge:stock', pluginId: 'longbridge', kind: 'hk', mode: 'live', accountId: 'a-hk', venue: 'longbridge', accountRef: 'vault:lb-hk' },
    ]);
  });

  it('defaults a missing scheduler policy to the 5 minute cadence', () => {
    expect(headerV1FromLog(header()).clock.schedule).toEqual({ kind: 'every', everyMs: 300_000 });
  });

  it('reads schedule and risk mode from the policies', () => {
    const mapped = headerV1FromLog(header({
      policies: {
        scheduler: { version: 1, value: { kind: 'every', everyMs: 60_000 } },
        risk: { version: 1, value: { mode: 'human-approval' } },
      },
    }));
    expect(mapped.clock.schedule).toEqual({ kind: 'every', everyMs: 60_000 });
    expect(mapped.risk.mode).toBe('human-approval');
  });

  it('fills a cron policy timezone from the header, and degrades unrepresentable kinds to the default', () => {
    const cron = headerV1FromLog(header({
      policies: { scheduler: { version: 1, value: { kind: 'cron', expression: '30 9 * * 1-5' } } },
    }));
    expect(cron.clock.schedule).toEqual({ kind: 'cron', expression: '30 9 * * 1-5', timeZone: 'Asia/Shanghai' });

    // daily/weekly 是 v2 独有的日历式调度，v1 ClockSchedule 表达不了：读侧降级而不是抛。
    const calendar = headerV1FromLog(header({
      policies: {
        scheduler: { version: 1, value: { kind: 'daily', time: '09:30' } },
        risk: { version: 1, value: {} },
      },
    }));
    expect(calendar.clock.schedule).toEqual({ kind: 'every', everyMs: 300_000 });
    expect(calendar.risk.mode).toBe('full-access');
  });
});

describe('projectedSessionFromLog', () => {
  it('keeps asOfSeq and maps orders and fills into the wire strings', () => {
    const projected = projectedSessionFromLog(snapshot({
      asOfSeq: 9,
      orders: {
        c1: {
          clientOrderId: 'c1', status: 'ack', asOfSeq: 4,
          executorId: 'paper:binance:usdm', accountId: 'a-perp', mode: 'paper',
          orderId: 'v-1', qty: 0.05, price: 68_420, instrument: 'BTCUSDT', side: 'buy',
          orderType: 'limit', reduceOnly: true, leverage: 2, filledQty: 0.02, source: 'session',
        },
        // 缺 mode/executorId 的行（事件只带了一部分字段）按 v1 的 paper 兜底，qty/price 缺省为空串。
        c2: { clientOrderId: 'c2', status: 'intent', asOfSeq: 5 },
      },
      fills: {
        f1: {
          fillId: 'f1', orderId: 'c1', qty: 0.02, price: 68_400, fee: 0.1,
          source: 'session', executorId: 'paper:binance:usdm', accountId: 'a-perp',
          mode: 'paper', asOfSeq: 6,
        },
      },
    }));

    expect(projected.asOfSeq).toBe(9);
    expect(projected.orders).toEqual([
      {
        clientOrderId: 'c1', executorId: 'paper:binance:usdm', accountId: 'a-perp', mode: 'paper',
        status: 'ack', qty: '0.05', price: '68420', filledQty: '0.02', venueOrderId: 'v-1',
        instrument: 'BTCUSDT', side: 'buy', orderType: 'limit', reduceOnly: true, leverage: 2,
        source: 'session',
      },
      {
        clientOrderId: 'c2', executorId: '', accountId: '', mode: 'paper',
        status: 'intent', qty: '', price: '',
      },
    ]);
    expect(projected.fills).toEqual([{
      fillId: 'f1', orderId: 'c1', executorId: 'paper:binance:usdm', accountId: 'a-perp',
      mode: 'paper', qty: '0.02', price: '68400', fee: '0.1', source: 'session', seq: 6,
    }]);
  });

  it('maps approvals, preserving pending/decided/withdrawn as v1 outcomes', () => {
    const projected = projectedSessionFromLog(snapshot({
      approvals: [
        { approvalId: 'ap1', actionId: 'act-1', policyId: 'human-approval', dueAt: 1_300, status: 'pending', requestedAt: 1, asOfSeq: 2 },
        { approvalId: 'ap2', actionId: 'act-2', policyId: 'human-approval', dueAt: 900, status: 'approved', outcome: 'approved', by: 'human', requestedAt: 1, closedAt: 3, asOfSeq: 3 },
        { approvalId: 'ap3', actionId: 'act-3', policyId: 'auto', dueAt: 800, status: 'rejected', outcome: 'rejected', by: 'policy', reason: 'limits', requestedAt: 1, closedAt: 4, asOfSeq: 4 },
        { approvalId: 'ap4', actionId: 'act-4', policyId: 'auto', dueAt: 700, status: 'withdrawn', by: 'agent-closed', requestedAt: 1, closedAt: 5, asOfSeq: 5 },
      ],
    }));

    expect(projected.approvals).toEqual([
      { actionId: 'act-1', target: { kind: 'compose' }, deadline: 1_300, policy: 'human-approval' },
      { actionId: 'act-2', target: { kind: 'compose' }, deadline: 900, policy: 'human-approval', outcome: 'approved', decidedBy: 'human', decisionSource: 'human' },
      { actionId: 'act-3', target: { kind: 'compose' }, deadline: 800, policy: 'auto', reason: 'limits', outcome: 'rejected', decidedBy: 'policy', decisionSource: 'policy' },
      { actionId: 'act-4', target: { kind: 'compose' }, deadline: 700, policy: 'auto', outcome: 'rejected', decidedBy: 'agent-closed', decisionSource: 'withdrawn' },
    ]);
  });

  it('maps a reconcile drift row into one diff entry and keeps opaque values as text', () => {
    const projected = projectedSessionFromLog(snapshot({
      reconcile: [
        { driftId: 'd1', status: 'drift', decision: 'escalate', policyId: 'halt', field: 'positions', local: { qty: 1 }, venue: 'FLAT', severity: 'high', asOfSeq: 7 },
        { driftId: 'd2', status: 'resolved', decision: 'adopt', policyId: 'adopt', resolvedBy: 'loop', asOfSeq: 8 },
      ],
    }));

    expect(projected.reconcile).toEqual([
      {
        status: 'drift', executorId: '', accountId: '',
        diff: [{ field: 'positions', local: '{"qty":1}', external: 'FLAT' }],
        seq: 7,
      },
      // 没有字段/本地值/交易所值的行不出空 diff。
      { status: 'resolved', executorId: '', accountId: '', diff: [], resolvedBy: 'loop', seq: 8 },
    ]);
  });

  it('never turns subscriptions, the book or the agents list into v1 inbox/account/position rows', () => {
    const projected = projectedSessionFromLog(snapshot({
      asOfSeq: 12,
      agents: ['agent-1', 'agent-2'],
      subscriptions: [{
        actionId: 'act-sub', agentSessionId: 'agent-1', kind: 'fills', key: {},
        status: 'open', requestedAt: 1, openedAt: 2, asOfSeq: 2,
      }],
      book: {
        executorId: 'paper:binance:usdm', accountId: 'a-perp', source: 'venue',
        positions: [{ instrument: 'BTCUSDT', qty: 1 }], balances: [{ currency: 'USDT', free: 1 }], asOfSeq: 11,
      },
    }));

    expect(projected.inbox).toEqual([]);
    expect(projected.accounts).toEqual([]);
    expect(projected.positions).toEqual([]);
    expect(projected.portfolio).toBeUndefined();
    expect(projected.clock).toBeUndefined();
    // v1 只画一条 link：取第一个打开的 agent。
    expect(projected.link).toEqual({ status: 'linked', sessionId: 'agent-1' });
  });

  it('reports an empty snapshot without inventing a link or a clock', () => {
    expect(projectedSessionFromLog(empty)).toEqual({
      asOfSeq: 0,
      link: { status: 'none' },
      clock: undefined,
      inbox: [],
      orders: [],
      fills: [],
      positions: [],
      accounts: [],
      approvals: [],
      reconcile: [],
      portfolio: undefined,
    });
  });
});

describe('createExecutorSessionViewFromLog', () => {
  it('maps the v2 lifecycle state onto the v1 status and the snapshot title', () => {
    const view = createExecutorSessionViewFromLog({
      executorSessionId: 'es_1',
      header: header(),
      snapshot: snapshot({ asOfSeq: 4, state: 'stopped', title: '多市场组合' }),
      now: 1_000,
    });
    expect(view.executorSessionId).toBe('es_1');
    expect(view.status).toBe('stopped');
    expect(view.title).toBe('多市场组合');
    expect(view.asOfSeq).toBe(4);
    expect(view.activity).toEqual([]);
    expect(view.turns).toEqual([]);
    // header 映射的结果就是 view 的执行器/账户目录。
    expect(view.executors.map((entry) => entry.executorId)).toEqual(['paper:binance:usdm', 'live:longbridge:stock']);
    expect(view.accounts.map((entry) => entry.accountId)).toEqual(['a-perp', 'a-hk']);
  });

  it('lets an explicit title win and keeps failed as failed', () => {
    const view = createExecutorSessionViewFromLog({
      executorSessionId: 'es_1',
      header: header(),
      snapshot: snapshot({ state: 'failed', title: 'from log' }),
      title: 'from caller',
      now: 0,
    });
    expect(view.status).toBe('failed');
    expect(view.title).toBe('from caller');

    const untitled = createExecutorSessionViewFromLog({
      executorSessionId: 'es_1', header: header(), snapshot: empty, now: 0,
    });
    expect(untitled.status).toBe('created');
    expect(untitled.title).toBe('');
    expect(untitled.link).toEqual({ status: 'none' });
  });

  it('defaults the clock to idle and the portfolio to empty strings', () => {
    const view = createExecutorSessionViewFromLog({
      executorSessionId: 'es_1', header: header(), snapshot: empty, now: 0,
    });
    expect(view.clock).toEqual({
      status: 'idle', scheduleKind: null, nextAt: null,
      lastTickAt: null, lastCause: null, coalescedCount: 0, barCount: 0,
    });
    expect(view.portfolio).toMatchObject({
      currency: '', equity: '', unrealizedPnl: '', exposure: '',
      openOrders: 0, pendingApprovals: 0,
    });
  });

  it('counts open orders and pending approvals and applies the countdown from now', () => {
    const view = createExecutorSessionViewFromLog({
      executorSessionId: 'es_1',
      header: header(),
      snapshot: snapshot({
        asOfSeq: 6,
        state: 'running',
        agents: ['agent-1'],
        orders: {
          c1: { clientOrderId: 'c1', status: 'ack', asOfSeq: 1, executorId: 'paper:binance:usdm', accountId: 'a-perp', mode: 'paper', qty: 1, price: 2 },
          c2: { clientOrderId: 'c2', status: 'filled', asOfSeq: 2, executorId: 'paper:binance:usdm', accountId: 'a-perp', mode: 'paper', qty: 1, price: 2 },
        },
        approvals: [
          { approvalId: 'ap1', actionId: 'act-1', policyId: 'human-approval', dueAt: 1_300, status: 'pending', requestedAt: 1, asOfSeq: 3 },
        ],
      }),
      now: 1_000,
    });
    expect(view.link).toEqual({ status: 'linked', sessionId: 'agent-1' });
    expect(view.portfolio.openOrders).toBe(1);
    expect(view.portfolio.pendingApprovals).toBe(1);
    expect(view.approvals).toEqual([{
      actionId: 'act-1', target: { kind: 'compose' }, remainingMs: 300,
      policy: 'human-approval', deadline: 1_300,
    }]);
  });

  it('keeps the caller action catalog and accepts an omitted one', () => {
    const withActions = createExecutorSessionViewFromLog({
      executorSessionId: 'es_1',
      header: header(),
      snapshot: snapshot(),
      actions: [listing()],
      now: 0,
    });
    expect(withActions.actions.map((entry) => [entry.actionId, entry.mode, entry.kind])).toEqual([
      ['act-order-perp', 'paper', 'perp'],
    ]);

    const withoutActions = createExecutorSessionViewFromLog({
      executorSessionId: 'es_1', header: header(), snapshot: snapshot(), now: 0,
    });
    expect(withoutActions.actions).toEqual([]);
  });
});
