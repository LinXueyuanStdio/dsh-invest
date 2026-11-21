import { expect, test } from 'vitest';
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import { projectLink } from '../src/link.ts';

const ev = (seq: number, type: ExecutorEvent['type'], data: unknown): ExecutorEvent => ({ seq, time: seq, type, data });

test('folds link/agent, unlinked, and repaired into one state', () => {
  expect(projectLink([])).toEqual({ status: 'none', asOfSeq: 0 });
  expect(projectLink([
    ev(1, 'link/agent', { sessionId: 'agent-1', linkId: 'l1' }),
  ])).toEqual({ status: 'linked', sessionId: 'agent-1', linkId: 'l1', asOfSeq: 1 });
  expect(projectLink([
    ev(1, 'link/agent', { sessionId: 'agent-1', linkId: 'l1' }),
    ev(2, 'link/unlinked', {}),
  ])).toEqual({ status: 'unlinked', sessionId: 'agent-1', linkId: 'l1', asOfSeq: 2 });
  expect(projectLink([
    ev(1, 'link/agent', { sessionId: 'agent-1', linkId: 'l1' }),
    ev(2, 'link/unlinked', {}),
    ev(3, 'link/repaired', { sessionId: 'agent-2' }),
  ])).toEqual({ status: 'repaired', sessionId: 'agent-2', linkId: 'l1', asOfSeq: 3 });
});
