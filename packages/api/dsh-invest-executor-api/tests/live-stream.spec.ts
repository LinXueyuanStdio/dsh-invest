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

it('replays the cached tail baseline on a second connection while lastSeq is unchanged', async () => {
  const log = [
    event(1, 'session/created', { status: 'created' }),
    event(2, 'title/title', { text: '缓存标题', source: 'auto' }),
    event(3, 'session/running', { status: 'running' }),
  ];
  let reads = 0;
  const source = {
    async get(id: string) {
      if (id !== header.executorSessionId) return undefined;
      return {
        id,
        header,
        lastSeq: () => log.at(-1)?.seq ?? 0,
        events: async function* ({ fromSeq = 1 }: { fromSeq?: number } = {}) {
          reads += 1;
          for (const entry of log) if (entry.seq >= fromSeq) yield entry;
        },
      };
    },
  };
  const api = createExecutorSessionApi({ bridge: bridgeOf([]), sessions: source as never, now: () => 0 });
  const collect = async (fromSeq: number) => {
    const frames = [];
    for await (const frame of api.eventStream(header.executorSessionId, fromSeq)) frames.push(frame);
    return frames;
  };

  const first = await collect(1);
  expect(first.map((frame) => frame.seq)).toEqual([3]);
  expect(reads).toBe(1);
  expect(first[0]).toMatchObject({ seq: 3, type: 'view/replace' });
  const firstView = first[0];
  if (firstView?.type === 'view/replace') {
    expect(firstView.view.asOfSeq).toBe(3);
    expect(firstView.view.title).toBe('缓存标题');
    expect(firstView.view.activity.map((entry) => entry.seq)).toEqual([1, 2, 3]);
    expect(firstView.view.history).toEqual({ firstSeq: 1, hasMore: false, totalEvents: 3, loadedEvents: 3 });
  }

  const second = await collect(2);
  // 同 lastSeq 命中缓存：不再读全量。尾页 baseline 与 fromSeq 无关，仍是一帧 seq 3。
  expect(reads).toBe(1);
  expect(second.map((frame) => frame.seq)).toEqual([3]);
  expect(second[0]).toMatchObject({ seq: 3, type: 'view/replace' });
  const replacement = second[0];
  if (replacement?.type === 'view/replace') {
    expect(replacement.view.title).toBe('缓存标题');
    expect(replacement.view.activity.map((entry) => entry.seq)).toEqual([1, 2, 3]);
  }

  // baseline 只在本次连接的窗口里重建，不继承上一次连接的状态。
  const third = await collect(3);
  expect(reads).toBe(1);
  expect(third.map((frame) => frame.seq)).toEqual([3]);
  expect(third[0]).toMatchObject({ seq: 3, type: 'view/replace' });
  const head = third[0];
  if (head?.type === 'view/replace') {
    expect(head.view.asOfSeq).toBe(3);
    expect(head.view.activity).toHaveLength(3);
  }
});
