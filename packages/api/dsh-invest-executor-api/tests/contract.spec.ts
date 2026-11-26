import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as api from '../src/index.ts';
import { createExecutorSessionView } from '../src/view.ts';
import { header, listing, projected } from './fixtures.ts';

const src = join(import.meta.dirname, '..', 'src');

async function sources(): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(src, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.ts')) out.push(join(src, entry.name));
  }
  return out;
}

describe('executor api boundary', () => {
  it('exposes exactly the snapshot wire keys and no event/log field', () => {
    const view = createExecutorSessionView({
      executorSessionId: header.executorSessionId, header, title: 't', status: 'running',
      asOfSeq: 3, actions: [listing()], snapshot: projected, now: 0,
    });
    expect(Object.keys(view).sort()).toEqual([
      'accounts', 'actions', 'activity', 'approvals', 'asOfSeq', 'clock',
      'executorSessionId', 'executors', 'fills', 'history',
      'inbox', 'link', 'orders', 'portfolio', 'positions', 'reconcile',
      'status', 'title', 'turns',
    ]);
    const wire = JSON.stringify(view);
    expect(wire).not.toContain('"ignorable"');
    expect(wire).toContain('"activity"');
    expect(wire).not.toContain('"expression"');
    expect(wire).not.toContain('"rrule"');
    expect((view as unknown as Record<string, unknown>)['events']).toBeUndefined();
    expect((view as unknown as Record<string, unknown>)['log']).toBeUndefined();
  });

  it('serializes without functions, Map, Set, or undefined holes', () => {
    const view = createExecutorSessionView({
      executorSessionId: header.executorSessionId, header, title: 't', status: 'running',
      asOfSeq: 3, actions: [listing()], snapshot: projected, now: 0,
    });
    expect(JSON.parse(JSON.stringify(view))).toEqual(view);
  });

  it('never imports node builtins or the core plugin', async () => {
    for (const file of await sources()) {
      const text = await readFile(file, 'utf8');
      expect(text, file).not.toMatch(/from 'node:/);
      expect(text, file).not.toMatch(/from 'dsh-invest'/);
      expect(text, file).not.toMatch(/from 'react/);
    }
  });

  it('exports the documented public names', () => {
    expect(Object.keys(api).sort()).toEqual([
      'EXECUTOR_SESSION_ROUTES', 'ExecutorApiError', 'HISTORY_MAX_EVENTS',
      'HISTORY_MIN_EVENTS', 'HISTORY_MIN_TURNS', 'PATCH_SECTIONS',
      'createExecutorSessionApi', 'createExecutorSessionApiLog', 'createExecutorSessionRoutes',
      'createExecutorSessionView', 'createExecutorSessionViewFromLog', 'decimalString', 'foldStatus', 'foldTitle',
      'headerV1FromLog', 'pendingInboxOf', 'projectedSessionFromLog', 'readList',
      'registerExecutorSessionRoutes', 'selectHistoryPage',
      'toProjectedSession', 'toSseFrames',
    ].sort());
  });
});

it('keeps activity to a display whitelist rather than raw event args', async () => {
  const { createExecutorSessionApi } = await import('../src/api.ts');
  const { bridgeOf, event, header, recordOf, sourceWith } = await import('./fixtures.ts');
  const api = createExecutorSessionApi({
    bridge: bridgeOf([]),
    sessions: sourceWith(recordOf([
      event(1, 'action/call', {
        actionId: 'a1', name: 'order.place', actor: 'human', admission: 'next-step',
        target: { kind: 'executor', executorId: header.compose.executors[0]!.executorId, accountId: header.compose.executors[0]!.accountId },
        args: { apiSecret: 'do-not-leak', nested: { token: 'x' }, qty: 1, instrument: 'BTCUSDT' },
      }),
    ])),
    now: () => 0,
  });
  const wire = JSON.stringify(await api.snapshot(header.executorSessionId));
  expect(wire).not.toContain('do-not-leak');
  expect(wire).not.toContain('apiSecret');
  expect(wire).not.toContain('"nested"');
});
