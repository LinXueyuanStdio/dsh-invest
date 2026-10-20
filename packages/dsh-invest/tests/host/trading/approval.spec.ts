import { describe, expect, it } from 'vitest';
import { createHostApproval } from '../../../src/host/trading/approval.ts';

const request = { runId: 'r1', instrumentId: 'BTC/USDT', side: 'buy', qty: 1, limitPrice: 2 };

describe('host approval bridge', () => {
  it('maps allowed/rejected/cancelled and sends a bounded reason', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const approval = { async request(req: Record<string, unknown>) { calls.push(req); return calls.length === 1 ? 'allowed-once' : calls.length === 2 ? 'rejected' : 'cancelled'; } };
    const bridge = createHostApproval(approval, { get: (id: string) => (id === 's1' ? { id } : undefined) });
    await expect(bridge(request, { sessionId: 's1' })).resolves.toBe('allowed-once');
    await expect(bridge(request, { sessionId: 's1' })).resolves.toBe('rejected');
    await expect(bridge(request, { sessionId: 's1' })).resolves.toBe('unavailable');
    expect(String(calls[0]?.['reason'])).toContain('BTC/USDT');
    expect(calls[0]?.['toolName']).toBe('invest_action');
  });

  it('describes a market request without a limit price', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const bridge = createHostApproval({ async request(req: Record<string, unknown>) { calls.push(req); return 'allowed-once'; } }, { get: () => ({}) });
    await expect(bridge({ runId: 'r1', instrumentId: 'BTC/USDT', side: 'buy', qty: 1, type: 'market', referencePrice: 60000 }, { sessionId: 's1' })).resolves.toBe('allowed-once');
    expect(String(calls[0]?.['reason'])).toContain('market ~60000');
  });

  it('describes a live autonomous run start', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const bridge = createHostApproval({ async request(req: Record<string, unknown>) { calls.push(req); return 'allowed-once'; } }, { get: () => ({}) });
    await expect(bridge({ kind: 'run-start', runId: 'run_1', execution: 'live' }, { sessionId: 's1' })).resolves.toBe('allowed-once');
    expect(String(calls[0]?.['reason'])).toContain('autonomous live run run_1');
  });

  it('fails closed without session, agent or usable service', async () => {
    const bridge = createHostApproval({ async request() { return 'allowed-once'; } }, { get: () => undefined });
    await expect(bridge(request)).resolves.toBe('unavailable');
    await expect(bridge(request, { sessionId: 's1' })).resolves.toBe('unavailable');
    const broken = createHostApproval({ async request() { throw new Error('x'); } }, { get: () => ({}) });
    await expect(broken(request, { sessionId: 's1' })).resolves.toBe('unavailable');
    const noService = createHostApproval(undefined, undefined);
    await expect(noService(request, { sessionId: 's1' })).resolves.toBe('unavailable');
    const weird = createHostApproval({ async request() { return 'maybe'; } }, { get: () => ({}) });
    await expect(weird(request, { sessionId: 's1' })).resolves.toBe('unavailable');
    const throwingGet = createHostApproval({ async request() { return 'allowed-once'; } }, { get() { throw new Error('x'); } });
    await expect(throwingGet(request, { sessionId: 's1' })).resolves.toBe('unavailable');
    await expect(bridge(request, { sessionId: 's1' })).resolves.toBe('unavailable');
  });
});
