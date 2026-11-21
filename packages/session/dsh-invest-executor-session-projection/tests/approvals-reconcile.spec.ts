import { expect, it } from 'vitest';
import { projectApprovals } from '../src/approvals.ts';
import { projectReconcile } from '../src/reconcile.ts';
import { actionCall, ev } from './helpers/events.ts';

const E1 = { kind: 'executor', executorId: 'paper:binance:usdm', accountId: 'a1' } as const;
const ASK = { actionId: 'a', verdict: 'ask', policy: 'human-approval', deadline: 1000 } as const;

it('leaves a pending approval alone when a result has no approval field', () => {
  const approvals = projectApprovals([actionCall(1, 'a', E1), ev(2, 'risk/assess', ASK), ev(3, 'action/result', { actionId: 'a', status: 'accepted' })]);
  expect(approvals).toHaveLength(1);
  expect(approvals[0]).toMatchObject({ actionId: 'a', status: 'pending', policy: 'human-approval' });
});

it('decides the approval from action/result.approval, never from an approval event', () => {
  const approval = { outcome: 'rejected', decidedBy: 'u1', decidedAt: 900, decisionSource: 'human', policy: 'human-approval', deadline: 1000 } as const;
  const events = [actionCall(1, 'a', E1), ev(2, 'risk/assess', ASK), ev(3, 'action/result', { actionId: 'a', status: 'rejected', approval })];
  expect(projectApprovals(events)[0]).toMatchObject({ actionId: 'a', status: 'decided', outcome: 'rejected', decidedBy: 'u1' });
  const later = projectApprovals([...events, ev(4, 'action/result', { actionId: 'a', status: 'accepted', approval: { ...approval, outcome: 'approved' } })]);
  expect(later[0]).toMatchObject({ outcome: 'rejected' });
});

it('records timeout as a decision source with outcome timeout', () => {
  const approvals = projectApprovals([actionCall(1, 'a', E1), ev(2, 'risk/assess', ASK), ev(3, 'action/result', { actionId: 'a', status: 'rejected', approval: { outcome: 'timeout', decidedBy: 'policy', decidedAt: 1000, decisionSource: 'timeout', policy: 'human-approval', deadline: 1000 } })]);
  expect(approvals[0]).toMatchObject({ outcome: 'timeout', decisionSource: 'timeout' });
});

it('never invents an approval from a bare result', () => {
  expect(projectApprovals([actionCall(1, 'a', E1), ev(2, 'action/result', { actionId: 'a', status: 'accepted' })])).toEqual([]);
});

it('keeps the original reconcile diff through assigned and resolved', () => {
  const drift = ev(1, 'reconcile/drift', {
    executorId: 'paper:binance:usdm', accountId: 'a1', instrument: 'BTCUSDT', trigger: 'periodic', source: 'external', severity: 'high', requiresAgent: true,
    diff: [{ field: 'qty', local: '1', external: '2' }],
  });
  const assigned = ev(2, 'reconcile/assigned', { taskId: 't1', sessionId: 's1', sourceSeq: 1, slaMs: 2000 });
  const resolved = ev(3, 'reconcile/resolved', { taskId: 't1', resolvedBy: 'agent', diff: [], repair: {} });
  const threads = projectReconcile([drift, assigned, resolved]);
  expect(threads).toHaveLength(1);
  expect(threads[0]).toMatchObject({
    status: 'resolved', taskId: 't1', resolvedBy: 'agent',
    diff: [{ field: 'qty', local: '1', external: '2' }],
  });
});

it('closes the started row with finished so a clean pass does not stay open', () => {
  const started = ev(1, 'reconcile/started', { executorId: 'paper:binance:usdm', accountId: 'a1', trigger: 'manual' });
  const finished = ev(2, 'reconcile/finished', { executorId: 'paper:binance:usdm', accountId: 'a1', sourceSeq: 1, count: 0 });
  const threads = projectReconcile([started, finished]);
  expect(threads).toHaveLength(1);
  expect(threads[0]).toMatchObject({ status: 'finished', asOfSeq: 2, diff: [] });
});

it('ignores finished without a matching started row instead of inventing one', () => {
  const finished = ev(1, 'reconcile/finished', { executorId: 'paper:binance:usdm', accountId: 'a1', sourceSeq: 9, count: 0 });
  expect(projectReconcile([finished])).toEqual([]);
});
