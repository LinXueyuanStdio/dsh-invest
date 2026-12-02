import { describe, expect, it, vi } from 'vitest';
import type { DrivenSchedule, InvestScheduleService } from 'dsh-invest';
import type { WatchlistDocument, WatchlistHostService, WatchlistScope } from 'dsh-invest/client/service';
import { driveDynamicGroups } from '../../src/host/dynamic-schedule.ts';

const NOW = Date.parse('2026-11-30T12:00:00Z');

function documentOf(overrides: Partial<WatchlistDocument> = {}): WatchlistDocument {
  return {
    schemaVersion: 2,
    revision: 1,
    createdAt: NOW,
    updatedAt: NOW,
    groups: [{
      id: 'g-ai',
      name: 'AI 选股',
      parentId: null,
      order: 0,
      dynamic: {
        prompt: '成交额前 20',
        provider: 'deepseek-account',
        model: 'deepseek-flash',
        autoRefresh: true,
        intervalSec: 300,
        lastRunAt: NOW - 60_000,
        lastStatus: 'ok',
      },
    }],
    items: [],
    labels: {},
    ...overrides,
  };
}

function fakeService(documents: Map<string, WatchlistDocument>) {
  const listeners = new Map<string, Set<() => void>>();
  const service = {
    async get(scope: WatchlistScope) {
      const key = scope.kind === 'global' ? 'global' : `workspace:${scope.workspace}`;
      return { ok: true as const, document: documents.get(key) ?? documentOf({ groups: [] }), source: 'file' as const };
    },
    subscribe(scope: WatchlistScope, listener: () => void) {
      const key = scope.kind === 'global' ? 'global' : `workspace:${scope.workspace}`;
      const set = listeners.get(key) ?? new Set<() => void>();
      set.add(listener);
      listeners.set(key, set);
      return () => { set.delete(listener); };
    },
  };
  const notify = (scope: WatchlistScope): void => {
    const key = scope.kind === 'global' ? 'global' : `workspace:${scope.workspace}`;
    for (const listener of listeners.get(key) ?? []) listener();
  };
  return { service: service as unknown as Pick<WatchlistHostService, 'get' | 'subscribe'>, notify };
}

function fakeScheduler() {
  const definitions = new Map<string, DrivenSchedule>();
  const touch = vi.fn();
  return {
    definitions,
    touch,
    scheduler: {
      define(spec: DrivenSchedule) {
        definitions.set(spec.id, spec);
        return () => { definitions.delete(spec.id); };
      },
      touch,
    } as unknown as Pick<InvestScheduleService, 'define' | 'touch'>,
  };
}

const flush = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

const WS: WatchlistScope = { kind: 'workspace', workspace: '/tmp/ws' };
const ID = 'watchlist:dynamic:workspace:/tmp/ws:g-ai';

function start(documents: Map<string, WatchlistDocument>) {
  const { service, notify } = fakeService(documents);
  const scheduler = fakeScheduler();
  const runGroup = vi.fn(async () => {});
  const schedules = driveDynamicGroups({
    service,
    scheduler: scheduler.scheduler,
    runGroup,
    workspaces: { list: () => [{ path: '/tmp/ws' }] },
  });
  return { ...scheduler, notify, runGroup, dispose: schedules.dispose, track: schedules.track };
}

describe('动态分组排期', () => {
  it('每个动态分组一条 driven schedule，含标题/周期/下次/上次', async () => {
    const documents = new Map<string, WatchlistDocument>([['workspace:/tmp/ws', documentOf()]]);
    const { definitions, runGroup, dispose } = start(documents);
    await flush();

    const spec = definitions.get(ID);
    expect(spec).toBeDefined();
    expect(spec?.owner).toBe('dsh-invest-watchlist');
    expect(spec?.origin).toBe('plugin');
    expect(spec?.title).toEqual({ zh: 'AI 选股', en: 'AI 选股' });
    expect(spec?.cadence).toEqual({ zh: '每 5 分钟', en: 'Every 5m' });
    expect(spec?.status?.()).toBe('active');
    expect(spec?.lastRun?.()?.ok).toBe(true);
    expect(spec?.dueAt?.(NOW)).toBe(NOW - 60_000 + 300_000);

    const outcome = await spec?.run({
      at: NOW,
      scheduledAt: spec.dueAt(NOW) ?? NOW,
      cause: 'due',
      signal: new AbortController().signal,
    });
    expect(outcome).toEqual({ ok: true });
    expect(runGroup).toHaveBeenCalledWith(WS, 'g-ai');
    // 不依赖文档写回：一次尝试之后 dueAt 必须向前走，不能留在过去空转。
    expect(spec?.dueAt?.(NOW)).toBeGreaterThan(NOW);

    dispose();
    expect(definitions.size).toBe(0);
  });

  it('autoRefresh 关掉时保留条目但显示暂停，也不会到点执行', async () => {
    const documents = new Map<string, WatchlistDocument>([['workspace:/tmp/ws', documentOf({
      groups: [{
        id: 'g-ai', name: 'AI 选股', parentId: null, order: 0,
        dynamic: {
          prompt: 'x', provider: 'p', model: 'm',
          autoRefresh: false, intervalSec: 600, lastRunAt: NOW, lastStatus: 'ok',
        },
      }],
    })]]);
    const { definitions, runGroup, dispose } = start(documents);
    await flush();

    const spec = definitions.get(ID);
    expect(spec?.status?.()).toBe('paused');
    expect(spec?.dueAt?.(NOW)).toBeUndefined();
    const outcome = await spec?.run({
      at: NOW,
      scheduledAt: NOW,
      cause: 'due',
      signal: new AbortController().signal,
    });
    expect(outcome).toEqual({ ok: true });
    expect(runGroup).not.toHaveBeenCalled();
    dispose();
  });

  it('启动后出现的工作区可以补登记', async () => {
    const documents = new Map<string, WatchlistDocument>([['workspace:/tmp/ws', documentOf()]]);
    const { service } = fakeService(documents);
    const scheduler = fakeScheduler();
    const schedules = driveDynamicGroups({
      service,
      scheduler: scheduler.scheduler,
      runGroup: vi.fn(async () => {}),
      workspaces: { list: () => [] },
    });
    await flush();
    expect(scheduler.definitions.size).toBe(0);
    schedules.track(WS);
    await flush();
    expect(scheduler.definitions.has(ID)).toBe(true);
    schedules.dispose();
    expect(scheduler.definitions.size).toBe(0);
  });

  it('名字/周期变化时重定义，分组删掉时撤销', async () => {
    const documents = new Map<string, WatchlistDocument>([['workspace:/tmp/ws', documentOf()]]);
    const { definitions, notify, dispose } = start(documents);
    await flush();
    const before = definitions.get(ID);

    documents.set('workspace:/tmp/ws', documentOf({
      groups: [{
        id: 'g-ai', name: '成交额榜', parentId: null, order: 0,
        dynamic: {
          prompt: 'x', provider: 'p', model: 'm',
          autoRefresh: true, intervalSec: 3_600, lastRunAt: NOW, lastStatus: 'ok',
        },
      }],
    }));
    notify(WS);
    await flush();
    const after = definitions.get(ID);
    expect(after).not.toBe(before);
    expect(after?.title).toEqual({ zh: '成交额榜', en: '成交额榜' });
    expect(after?.cadence).toEqual({ zh: '每 1 小时', en: 'Every 1h' });

    documents.set('workspace:/tmp/ws', documentOf({ groups: [] }));
    notify(WS);
    await flush();
    expect(definitions.size).toBe(0);
    dispose();
  });
});
