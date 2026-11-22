import { describe, expect, it } from 'vitest';
import type { AccountView, ApprovalView, ClockView } from 'dsh-invest-executor-api';
import { buildProjectionNodes } from '../src/conversation-core/build-nodes.ts';
import { buildExecutorGroups } from '../src/conversation-core/group-definition.ts';

const clock: ClockView = { status: 'running', scheduleKind: 'every', nextAt: 1, lastTickAt: 1, lastCause: 'schedule', coalescedCount: 0, barCount: 1 };
const account: AccountView = { accountId: 'a', executorId: 'x', label: 'x', mode: 'paper', venue: 'binance', equity: '1', currency: 'USDT', status: 'assigned', diff: [] } as AccountView;
const approval: ApprovalView = { actionId: 'a1', target: { kind: 'executor', executorId: 'x', accountId: 'a' }, remainingMs: 0, policy: 'human-approval' };

describe('projection-only nodes', () => {
  it('creates stable session/approval/account nodes and keeps them out of groups', () => {
    const nodes = buildProjectionNodes({
      executorSessionId: 'es1', status: 'running', clock, approvals: [approval], accounts: [account],
      activity: [{ seq: 7, time: 7, type: 'risk/assess', data: { actionId: 'a1', verdict: 'ask' } }],
    });
    expect(nodes.map((node) => node.key)).toEqual(['session:es1', 'approval:a1', 'account:x:a']);
    expect(nodes.every((node) => node.source === 'projection')).toBe(true);
    expect(nodes[1]?.anchorSeq).toBe(7);
    const groups = buildExecutorGroups(nodes, [{ turn: 1, anchorSeq: 1, turnSeq: 2, tickSeq: 1, startSeq: 2, time: 1, status: 'closed', endSeq: 3 }]);
    expect(groups.byNode.size).toBe(0);
  });
});
