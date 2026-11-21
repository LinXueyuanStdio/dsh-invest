import { expect, it } from 'vitest';
import { createExecutorSessionApi } from '../src/api.ts';
import { bridgeOf, event, header } from './fixtures.ts';

it('keeps following the log after the initial replay', async () => {
  const events = [event(1, 'session/created', { status: 'created' })];
  const source = {
    async get(id: string) {
      if (id !== header.executorSessionId) return undefined;
      return {
        id,
        header,
        events: async function* ({ fromSeq = 1 }: { fromSeq?: number } = {}) {
          for (const entry of events) if (entry.seq >= fromSeq) yield entry;
        },
      };
    },
  };
  const api = createExecutorSessionApi({
    bridge: bridgeOf([]),
    sessions: source as never,
    now: () => 0,
    live: true,
    pollMs: 1,
  });
  const iterator = api.eventStream(header.executorSessionId, 2)[Symbol.asyncIterator]();
  await new Promise((resolve) => setTimeout(resolve, 10));
  events.push(event(2, 'title/title', { text: '实时标题', source: 'auto' }));
  const frame = await iterator.next();
  expect(frame.value).toMatchObject({ seq: 2, type: 'view/replace' });
  if (frame.value?.type === 'view/replace') expect(frame.value.view.title).toBe('实时标题');
  await iterator.return?.();
});
