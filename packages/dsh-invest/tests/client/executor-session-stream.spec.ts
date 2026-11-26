import { expect, it, vi } from 'vitest';
import { subscribeExecutorSessionView } from '../../src/client/executor-session-api.ts';

it('reports down instead of falling back to HTTP SSE when no mux port is installed', () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  let downs = 0;
  const stop = subscribeExecutorSessionView('es_1', 6, {
    onView: () => { /* 没有端口就不会有帧 */ },
    onDown: () => { downs += 1; },
  });
  expect(downs).toBe(1);
  expect(fetchMock).not.toHaveBeenCalled();
  stop();
  vi.unstubAllGlobals();
});
