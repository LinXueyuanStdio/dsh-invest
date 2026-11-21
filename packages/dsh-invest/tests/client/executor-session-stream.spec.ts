import { expect, it, vi } from 'vitest';
import type { ExecutorSessionView } from 'dsh-invest-executor-api';
import { subscribeExecutorSessionView } from '../../src/client/executor-session-api.ts';

const VIEW = { executorSessionId: 'es_1', asOfSeq: 5, title: '旧标题' } as unknown as ExecutorSessionView;

function streamResponse(frames: readonly string[]): Response {
  const encoder = new TextEncoder();
  return new Response(new ReadableStream({
    start(controller) {
      for (const frame of frames) controller.enqueue(encoder.encode(`data: ${frame}\n\n`));
      controller.close();
    },
  }), { status: 200 });
}

it('reads replace and patch frames and reports a closed stream', async () => {
  const fetchMock = vi.fn(async () => streamResponse([
    JSON.stringify({ seq: 5, type: 'view/replace', view: VIEW }),
    JSON.stringify({ seq: 6, type: 'view/patch', patch: { title: '新标题', asOfSeq: 6 } }),
  ]));
  vi.stubGlobal('fetch', fetchMock);
  const seen: Array<{ kind: string; value: unknown }> = [];
  const errors: string[] = [];
  const stop = subscribeExecutorSessionView('es_1', 6, {
    onView: (view) => { seen.push({ kind: 'view', value: view.title }); },
    onPatch: (patch) => { seen.push({ kind: 'patch', value: patch.title }); },
    onError: (error) => { errors.push(error.message); },
  });
  for (let index = 0; index < 10 && errors.length === 0; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  expect(fetchMock).toHaveBeenCalledWith('/dsh-invest/executor-sessions/es_1/stream?fromSeq=6', expect.anything());
  expect(seen).toEqual([{ kind: 'view', value: '旧标题' }, { kind: 'patch', value: '新标题' }]);
  expect(errors).toEqual(['executor-session-stream-closed']);
  stop();
  vi.unstubAllGlobals();
});
