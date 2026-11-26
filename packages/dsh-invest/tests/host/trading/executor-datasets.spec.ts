import { describe, expect, test, vi } from 'vitest';
import { createExecutorDatasets } from '../../../src/host/trading/executor-datasets.ts';
import {
  SESSION_JOURNAL_DATASET_ID,
  SESSION_VIEW_DATASET_ID,
} from '../../../src/shared/invest/session.ts';
import type { DatasetReadContext } from '../../../src/shared/invest/dataset.ts';
import type { ExecutorSessionApi } from 'dsh-invest-executor-api';

function context(params: Record<string, unknown>, workspace?: string): DatasetReadContext {
  return {
    params,
    port: { fetchJson: vi.fn() } as unknown as DatasetReadContext['port'],
    signal: new AbortController().signal,
    ...(workspace === undefined ? {} : { workspace }),
  };
}

function api(patch: Partial<ExecutorSessionApi> = {}): ExecutorSessionApi {
  return {
    snapshot: vi.fn(async () => ({ executorSessionId: 'es1' })),
    eventStream: vi.fn(async function* () { yield { seq: 1, type: 'view/replace' }; }),
    journal: vi.fn(async function* () { yield { seq: 1, type: 'event' }; }),
    ...patch,
  } as unknown as ExecutorSessionApi;
}

describe('executor datasets', () => {
  test('注册 session-view/journal，两者都是 journal delivery', () => {
    const datasets = createExecutorDatasets({ sessionsFor: async () => api() });
    expect(datasets.map((one) => one.id)).toEqual([SESSION_VIEW_DATASET_ID, SESSION_JOURNAL_DATASET_ID]);
    expect(datasets.map((one) => one.delivery)).toEqual(['journal', 'journal']);
  });

  test('session-view 的 read 调 snapshot；journal 不支持一元读', async () => {
    const session = api();
    const [view, journal] = createExecutorDatasets({ sessionsFor: async () => session });
    const snapshot = await view!.read(context({ sessionId: 'es1' }, '/ws'));
    expect(session.snapshot).toHaveBeenCalledWith('es1');
    expect(snapshot).toMatchObject({ executorSessionId: 'es1' });
    await expect(journal!.read(context({ sessionId: 'es1' }, '/ws')))
      .rejects.toMatchObject({ code: 'not-implemented' });
  });

  test('sessionId / workspace 缺失在订阅入口就被拒', () => {
    const datasets = createExecutorDatasets({ sessionsFor: async () => api() });
    const view = datasets[0]!;
    expect(() => view.subscribe!(context({}, '/ws') as never, () => {}))
      .toThrow('sessionId');
    expect(() => view.subscribe!(context({ sessionId: 'es1' }) as never, () => {}))
      .toThrow('workspace');
  });
});
