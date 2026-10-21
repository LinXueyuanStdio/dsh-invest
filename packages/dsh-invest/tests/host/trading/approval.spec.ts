import { describe, expect, it } from 'vitest';
import { createHostApproval } from '../../../src/host/trading/approval.ts';

const request = { kind: 'order' as const, runId: 'r1', instrumentId: 'BTC/USDT', side: 'buy', qty: 1, limitPrice: 2 };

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
    await expect(bridge({ kind: 'order' as const, runId: 'r1', instrumentId: 'BTC/USDT', side: 'buy', qty: 1, type: 'market', referencePrice: 60000 }, { sessionId: 's1' })).resolves.toBe('allowed-once');
    expect(String(calls[0]?.['reason'])).toContain('market ~60000');
  });

  it('describes a live autonomous run start', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const bridge = createHostApproval({ async request(req: Record<string, unknown>) { calls.push(req); return 'allowed-once'; } }, { get: () => ({}) });
    await expect(bridge({ kind: 'run-start', runId: 'run_1', execution: 'live' }, { sessionId: 's1' })).resolves.toBe('allowed-once');
    expect(String(calls[0]?.['reason'])).toContain('full-access live run run_1');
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
  it('asks through userQuestions and maps one selected option', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const questions = {
      async ask(req: Record<string, unknown>) {
        calls.push(req);
        return { answers: [{ id: 'trade-approval', selected: ['批准 (Approve)'] }] };
      },
    };
    const bridge = createHostApproval({ request: async () => 'rejected' }, { get: () => ({}) }, questions);
    await expect(bridge(request, { sessionId: 's1' })).resolves.toBe('allowed-once');
    const question = (calls[0]?.['questions'] as Array<Record<string, unknown>>)[0]!;
    expect(String(question['detail'])).toContain('BTC/USDT');
    expect((question['options'] as Array<{ label: string }>).map((option) => option.label)).toEqual(['批准 (Approve)', '拒绝 (Reject)']);
  });

  it('maps reject and refuses custom or multi-select answers', async () => {
    const bridge = (answer: unknown): ReturnType<typeof createHostApproval> => createHostApproval({}, { get: () => ({}) }, {
      async ask() { return { answers: [answer] }; },
    });
    await expect(bridge({ id: 'trade-approval', selected: ['拒绝 (Reject)'] })(request, { sessionId: 's1' })).resolves.toBe('rejected');
    await expect(bridge({ id: 'trade-approval', selected: ['批准 (Approve)'], custom: 'yes' })(request, { sessionId: 's1' })).resolves.toBe('unavailable');
    await expect(bridge({ id: 'trade-approval', selected: ['批准 (Approve)', '拒绝 (Reject)'] })(request, { sessionId: 's1' })).resolves.toBe('unavailable');
    await expect(bridge({ id: 'trade-approval', selected: ['other'] })(request, { sessionId: 's1' })).resolves.toBe('unavailable');
    await expect(bridge({ id: 'other', selected: ['批准 (Approve)'] })(request, { sessionId: 's1' })).resolves.toBe('unavailable');
  });

  it('falls back to approval when no question answerer is available', async () => {
    let asked = 0;
    const approval = { async request() { asked += 1; return 'allowed-once'; } };
    const questions = { async ask() { throw Object.assign(new Error('no provider'), { code: 'NO_PROVIDER' }); } };
    const bridge = createHostApproval(approval, { get: () => ({}) }, questions);
    await expect(bridge(request, { sessionId: 's1' })).resolves.toBe('allowed-once');
    expect(asked).toBe(1);
  });

  it('does not fall back when the user cancels or the question errors', async () => {
    let asked = 0;
    const approval = { async request() { asked += 1; return 'allowed-once'; } };
    for (const code of ['ASK_CANCELLED', 'ASK_ABORTED', 'DELEGATED_CALLER', 'other']) {
      const questions = { async ask() { throw Object.assign(new Error(code), { code }); } };
      const bridge = createHostApproval(approval, { get: () => ({}) }, questions);
      await expect(bridge(request, { sessionId: 's1' })).resolves.toBe('unavailable');
    }
    expect(asked).toBe(0);
  });

  it('asks a run-start question through userQuestions', async () => {
    let askedQuestion = '';
    const questions = { async ask(req: Record<string, unknown>) {
      const question = (req['questions'] as Array<{ question: string }>)[0]!;
      askedQuestion = question.question;
      return { answers: [{ id: 'trade-approval', selected: ['批准 (Approve)'] }] };
    } };
    const bridge = createHostApproval({}, { get: () => ({}) }, questions);
    await expect(bridge({ kind: 'run-start', runId: 'run_1', execution: 'live' }, { sessionId: 's1' })).resolves.toBe('allowed-once');
    expect(askedQuestion).toContain('启动');
  });

  it('accepts a late-arriving questions getter', async () => {
    let service: unknown;
    const bridge = createHostApproval({}, { get: () => ({}) }, () => service);
    service = { async ask() { return { answers: [{ id: 'trade-approval', selected: ['拒绝 (Reject)'] }] }; } };
    await expect(bridge(request, { sessionId: 's1' })).resolves.toBe('rejected');
  });

  it('honors fallback deny instead of asking approval', async () => {
    let approvalCalls = 0;
    const questions = { async ask() { throw Object.assign(new Error('no provider'), { code: 'NO_PROVIDER' }); } };
    const bridge = createHostApproval({ async request() { approvalCalls += 1; return 'allowed-once'; } }, { get: () => ({}) }, questions);
    await expect(bridge({ ...request, fallback: 'deny' }, { sessionId: 's1' })).resolves.toBe('unavailable');
    expect(approvalCalls).toBe(0);
  });

  it('times out an unanswered question and fails closed', async () => {
    const questions = {
      async ask(req: { signal?: AbortSignal }) {
        return await new Promise((_, reject) => {
          req.signal?.addEventListener('abort', () => reject(Object.assign(new Error('timeout'), { code: 'ASK_ABORTED' })), { once: true });
        });
      },
    };
    const bridge = createHostApproval({}, { get: () => ({}) }, questions);
    await expect(bridge({ ...request, timeoutMs: 1 }, { sessionId: 's1' })).resolves.toBe('unavailable');
  });

  it('passes the action signal to the question', async () => {
    const controller = new AbortController();
    let signal: unknown;
    const questions = { async ask(req: Record<string, unknown>) { signal = req['signal']; return { answers: [{ id: 'trade-approval', selected: ['拒绝 (Reject)'] }] }; } };
    const bridge = createHostApproval({}, { get: () => ({}) }, questions);
    await bridge(request, { sessionId: 's1', signal: controller.signal });
    expect(signal).toBe(controller.signal);
  });
});