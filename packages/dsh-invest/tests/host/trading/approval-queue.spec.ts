import { describe, expect, it } from 'vitest';
import { createApprovalQueue } from '../../../src/host/trading/approval-queue.ts';

describe('approval queue', () => {
  it('uses defaults when no options are given', () => {
    const queue = createApprovalQueue();
    expect(queue.open({ runId: 'r', summary: 'x' }).status).toBe('pending');
  });

  it('opens, lists, decides and consumes', () => {
    const queue = createApprovalQueue({ now: () => 1000 });
    const entry = queue.open({ runId: 'r1', summary: 'buy 1 BTC' });
    expect(queue.list()).toHaveLength(1);
    expect(queue.decide(entry.id, 'allowed-once')).toMatchObject({ status: 'approved' });
    expect(queue.decide(entry.id, 'rejected')).toBeUndefined();
    expect(queue.consume(entry.id)).toMatchObject({ status: 'approved' });
    expect(queue.consume(entry.id)).toBeUndefined();
  });

  it('rejects, expires and caps the queue', () => {
    let at = 1000;
    const queue = createApprovalQueue({ now: () => at, ttlMs: 10, limit: 1 });
    const entry = queue.open({ runId: 'r1', summary: 'x' });
    expect(queue.decide(entry.id, 'rejected')).toMatchObject({ status: 'rejected' });
    const second = queue.open({ runId: 'r1', summary: 'y' });
    expect(queue.consume(second.id)).toMatchObject({ status: 'pending' });
    expect(() => queue.open({ runId: 'r1', summary: 'z' })).toThrow('queue-full');
    at = 2000;
    expect(queue.list()).toEqual([]);
    expect(queue.consume(second.id)).toBeUndefined();
    expect(queue.decide('missing', 'allowed-once')).toBeUndefined();
  });

  it('emits audit events and survives an audit failure', () => {
    const events: string[] = [];
    const queue = createApprovalQueue({ now: () => 1, onEvent: (event) => { events.push(event.type); } });
    const entry = queue.open({ runId: 'r', summary: 'x' });
    queue.decide(entry.id, 'rejected');
    expect(events).toEqual(['approval.opened', 'approval.decided']);
    const broken = createApprovalQueue({ now: () => 1, onEvent: () => { throw new Error('audit'); } });
    expect(broken.open({ runId: 'r', summary: 'y' }).status).toBe('pending');
  });

  it('snapshots and restores live entries only', () => {
    let at = 1000;
    const queue = createApprovalQueue({ now: () => at, ttlMs: 100 });
    const entry = queue.open({ runId: 'r', summary: 'x' });
    const snapshot = queue.snapshot();
    const restored = createApprovalQueue({ now: () => at, ttlMs: 100 });
    restored.restore(snapshot);
    expect(restored.list()).toHaveLength(1);
    restored.restore(snapshot);
    expect(restored.list()).toHaveLength(1);
    expect(restored.consume(entry.id)?.status).toBe('pending');
    at = 2000;
    restored.restore(snapshot);
    expect(restored.list()).toEqual([]);
  });

  it('truncates the summary', () => {
    const queue = createApprovalQueue({ now: () => 1 });
    expect(queue.open({ runId: 'r', summary: 'x'.repeat(1000) }).summary).toHaveLength(500);
  });
});
