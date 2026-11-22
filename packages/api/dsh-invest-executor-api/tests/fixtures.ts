import type { ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import type { ActionListingWithCapabilities, ProjectedSession } from '../src/view.ts';

export const header: ExecutorSessionHeader = {
  type: 'executor-session', version: 1, executorSessionId: 'es_1', createdAt: 1, origin: 'agent',
  clock: { schedule: { kind: 'every', everyMs: 60_000 } },
  compose: {
    executors: [
      { executorId: 'paper:binance:usdm', pluginId: 'binance', kind: 'perp', mode: 'paper', accountId: 'a-perp', venue: 'binance', accountRef: 'vault:binance-paper' },
      { executorId: 'live:longbridge:stock', pluginId: 'longbridge', kind: 'hk', mode: 'live', accountId: 'a-hk', venue: 'longbridge', accountRef: 'vault:lb-hk' },
    ],
  },
  risk: { mode: 'human-approval', limits: { maxNotional: 30000 } },
};

export function listing(overrides: Partial<ActionListingWithCapabilities> = {}): ActionListingWithCapabilities {
  return {
    actionId: 'act-order-perp', name: 'order.place', owner: 'executor',
    inputSchema: { type: 'object' }, riskClass: 'write',
    target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a-perp' },
    executorId: 'paper:binance:usdm', accountId: 'a-perp',
    ...overrides,
  };
}

export const projected: ProjectedSession = {
  asOfSeq: 3,
  inbox: [
    { actionId: 'act-1', name: 'order.place', actor: 'human', admission: 'next-step', target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a-perp' }, status: 'settled', result: 'accepted', time: 2 },
    { actionId: 'act-2', name: 'order.place', actor: 'agent', admission: 'next-step', target: { kind: 'executor', executorId: 'live:longbridge:stock', accountId: 'a-hk' }, status: 'pending', time: 3 },
  ],
  orders: [
    { clientOrderId: 'c1', executorId: 'paper:binance:usdm', accountId: 'a-perp', mode: 'paper', status: 'ack', qty: '0.05', price: '68420', instrument: 'BTCUSDT', time: 2 },
    { clientOrderId: 'c2', executorId: 'live:longbridge:stock', accountId: 'a-hk', mode: 'live', status: 'partial', qty: '100', price: '380.20', instrument: '0700.HK', time: 3 },
    { clientOrderId: 'c3', executorId: 'live:longbridge:stock', accountId: 'a-hk', mode: 'live', status: 'filled', qty: '100', price: '380.20', instrument: '0700.HK', time: 3 },
  ],
  fills: [
    { fillId: 'f1', orderId: 'c3', executorId: 'live:longbridge:stock', accountId: 'a-hk', mode: 'live', qty: '100', price: '380.20', fee: '5', source: 'session', time: 3 },
  ],
  positions: [
    { executorId: 'live:longbridge:stock', accountId: 'a-hk', instrument: '0700.HK', mode: 'live', qty: '100', avg: '380.20', mark: '381', unrealizedPnl: '80', notional: '38100' },
  ],
  accounts: [
    { executorId: 'paper:binance:usdm', accountId: 'a-perp', mode: 'paper', equity: '10842.20', currency: 'USDT' },
    { executorId: 'live:longbridge:stock', accountId: 'a-hk', mode: 'live', equity: '42500', currency: 'HKD' },
  ],
  approvals: [
    { actionId: 'act-2', target: { kind: 'executor', executorId: 'live:longbridge:stock', accountId: 'a-hk' }, order: 'BUY 100 0700.HK · limit 380.20', notional: 'HK$38,020', reason: '超过本会话单笔上限 HK$30,000', deadline: 1_300, policy: 'human-approval', orderView: { clientOrderId: 'act-2', executorId: 'live:longbridge:stock', accountId: 'a-hk', mode: 'live', status: 'intent', qty: '100', price: '380.20', instrument: '0700.HK', side: 'buy', orderType: 'limit' } },
    { actionId: 'act-1', target: { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a-perp' }, order: 'BUY 0.05 BTCUSDT', notional: '3,421', reason: '手动补仓', deadline: 500, policy: 'human-approval', outcome: 'approved', decidedBy: 'human', decisionSource: 'human' },
  ],
  reconcile: [],
  portfolio: { equity: '233292', unrealizedPnl: '104.56', exposure: '3421' },
  clock: {
    status: 'running', scheduleKind: 'every', nextAt: 60_000,
    lastTickAt: 59_000, lastCause: 'bar', coalescedCount: 1, barCount: 2,
  },
};

import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import type { BridgeResult, ExecutorBridge } from 'dsh-invest-executor-bridge';
import type { ActionCall, ActionListing } from 'dsh-invest-executor';
import type { ExecutorSessionRecord, ExecutorSessionSource } from '../src/source.ts';

export function event(seq: number, type: string, data: unknown): ExecutorEvent {
  return { seq, time: seq, type: type as ExecutorEvent['type'], data };
}

export function recordOf(events: readonly ExecutorEvent[]): ExecutorSessionRecord {
  return {
    id: header.executorSessionId,
    header,
    events(options) {
      const fromSeq = options?.fromSeq ?? 1;
      return (async function* replay() {
        for (const item of events) if (item.seq >= fromSeq) yield item;
      })();
    },
  };
}

export function sourceWith(record: ExecutorSessionRecord): ExecutorSessionSource {
  return { get: async (id) => (id === record.id ? record : undefined) };
}

export function bridgeOf(
  actions: readonly ActionListing[],
  result?: BridgeResult,
): ExecutorBridge & { submits: ActionCall[] } {
  const submits: ActionCall[] = [];
  return {
    submits,
    listActions: () => actions,
    inbox: () => [],
    submit: async (call: ActionCall): Promise<BridgeResult> => {
      submits.push(call);
      return result ?? { ok: true, actionId: call.actionId, status: 'queued' };
    },
  };
}
