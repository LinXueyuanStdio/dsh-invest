import { expect, it } from 'vitest';
import { pruneDeadLinks } from '../../../src/host/trading/executor-link-view.ts';

const linked = (sessionIds: readonly string[]) => ({
  status: 'linked' as const,
  sessionId: sessionIds[0],
  sessionIds,
});

it('keeps the link untouched while every session is alive', () => {
  expect(pruneDeadLinks(linked(['agent-1', 'agent-2']), () => true)).toBeUndefined();
});

it('drops only the dead sessions and points the primary at a live one', () => {
  expect(pruneDeadLinks(linked(['agent-1', 'agent-2']), (id) => id === 'agent-2')).toEqual({
    status: 'linked', sessionId: 'agent-2', sessionIds: ['agent-2'],
  });
});

it('says broken when none of the linked sessions is alive', () => {
  expect(pruneDeadLinks(linked(['agent-1', 'agent-2']), () => false)).toEqual({
    status: 'broken', sessionId: 'agent-1',
  });
});

it('falls back to the single sessionId for older views and leaves unlinked/broken alone', () => {
  expect(pruneDeadLinks({ status: 'linked', sessionId: 'agent-1' }, () => false)).toEqual({
    status: 'broken', sessionId: 'agent-1',
  });
  expect(pruneDeadLinks({ status: 'none' }, () => false)).toBeUndefined();
  expect(pruneDeadLinks({ status: 'broken', sessionId: 'agent-1' }, () => true)).toBeUndefined();
});
