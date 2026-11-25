import { expect, test } from 'vitest';
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import { projectLink } from '../src/link.ts';

const ev = (seq: number, type: ExecutorEvent['type'], data: unknown): ExecutorEvent => ({ seq, time: seq, type, data });

test('folds link/agent, unlinked, and repaired into one state', () => {
  expect(projectLink([])).toEqual({ status: 'none', asOfSeq: 0, links: [] });
  expect(projectLink([
    ev(1, 'link/agent', { sessionId: 'agent-1', linkId: 'l1' }),
  ])).toEqual({
    status: 'linked', sessionId: 'agent-1', linkId: 'l1', asOfSeq: 1,
    links: [{ sessionId: 'agent-1', status: 'linked', linkId: 'l1', asOfSeq: 1 }],
  });
  expect(projectLink([
    ev(1, 'link/agent', { sessionId: 'agent-1', linkId: 'l1' }),
    ev(2, 'link/unlinked', {}),
  ])).toEqual({
    status: 'unlinked', sessionId: 'agent-1', linkId: 'l1', asOfSeq: 2,
    links: [{ sessionId: 'agent-1', status: 'unlinked', linkId: 'l1', asOfSeq: 2 }],
  });
  expect(projectLink([
    ev(1, 'link/agent', { sessionId: 'agent-1', linkId: 'l1' }),
    ev(2, 'link/unlinked', {}),
    ev(3, 'link/repaired', { sessionId: 'agent-2' }),
  ])).toEqual({
    status: 'repaired', sessionId: 'agent-2', linkId: 'l1', asOfSeq: 3,
    links: [
      { sessionId: 'agent-1', status: 'unlinked', linkId: 'l1', asOfSeq: 2 },
      { sessionId: 'agent-2', status: 'repaired', asOfSeq: 3 },
    ],
  });
});

test('keeps N agent sessions and closes one by sessionId', () => {
  const state = projectLink([
    ev(1, 'link/agent', { sessionId: 'agent-1' }),
    ev(2, 'link/agent', { sessionId: 'agent-2' }),
    ev(3, 'link/unlinked', { sessionId: 'agent-1', reason: 'user' }),
  ]);
  expect(state.links).toEqual([
    { sessionId: 'agent-1', status: 'unlinked', asOfSeq: 3 },
    { sessionId: 'agent-2', status: 'linked', asOfSeq: 2 },
  ]);
  // 旧口径仍是「最后一条 link 事件」。
  expect(state).toMatchObject({ status: 'unlinked', sessionId: 'agent-1', asOfSeq: 3 });
});

test('closes every session when link/unlinked carries no sessionId', () => {
  const state = projectLink([
    ev(1, 'link/agent', { sessionId: 'agent-1' }),
    ev(2, 'link/agent', { sessionId: 'agent-2' }),
    ev(3, 'link/unlinked', { reason: 'user' }),
  ]);
  expect(state.links).toEqual([
    { sessionId: 'agent-1', status: 'unlinked', asOfSeq: 3 },
    { sessionId: 'agent-2', status: 'unlinked', asOfSeq: 3 },
  ]);
});

test('a later link/agent for the same session replaces its row instead of duplicating it', () => {
  const state = projectLink([
    ev(1, 'link/agent', { sessionId: 'agent-1' }),
    ev(2, 'link/unlinked', { sessionId: 'agent-1' }),
    ev(3, 'link/repaired', { sessionId: 'agent-1' }),
  ]);
  expect(state.links).toEqual([{ sessionId: 'agent-1', status: 'repaired', asOfSeq: 3 }]);
});
