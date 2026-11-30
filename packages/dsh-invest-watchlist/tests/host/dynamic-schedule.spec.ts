import { describe, expect, it, vi } from 'vitest';
import type { InvestScheduleService } from 'dsh-invest';
import type { WatchlistDocument, WatchlistHostService, WatchlistScope } from 'dsh-invest/client/service';
import { declareDynamicGroups } from '../../src/host/dynamic-schedule.ts';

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
    notify(scope: WatchlistScope) {
      const key = scope.kind === 'global' ? 'global' : `workspace:${scope.workspace}`;
      for (const listener of listeners.get(key) ?? []) listener();
    },
  };
  return { service: service as unknown as Pick<WatchlistHostService, 'get' | 'subscribe'>, listeners, notify: service.notify };
}

function fakeScheduler() {
  let declaration: unknown;
  const dispose = vi.fn();
  const touch = vi.fn();
  return {
    scheduler: {
      declare(spec: unknown) { declaration = spec; return dispose; },
      touch,
    } as unknown as Pick<InvestScheduleService, 'declare' | 'touch'>,
    get declaration() { return declaration; },
    dispose,
    touch,
  };
}

const flush = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

describe('动态分组投影', () => {
  it('按作用域聚合 children，状态/下次/上次来自分组', async () => {
    const documents = new Map<string, WatchlistDocument>([
      ['global', documentOf({ groups: [] })],
      ['workspace:/tmp/ws', documentOf()],
    ]);
    const { service } = fakeService(documents);
    const scheduler = fakeScheduler();
    const dispose = declareDynamicGroups({
      service,
      scheduler: scheduler.scheduler,
      workspaces: { list: () => [{ path: '/tmp/ws' }] },
    });
    await flush();
    const spec = scheduler.declaration as {
      id: string;
      status(): string;
      nextAt(): string | undefined;
      lastRun(): { ok: boolean } | undefined;
      children(): readonly { id: string; title: { zh: string }; status: string; detail?: { zh: string } }[];
    };
    expect(spec.id).toBe('watchlist:dynamic-groups');
    expect(spec.status()).toBe('active');
    expect(spec.nextAt()).toBeDefined();
    expect(spec.lastRun()?.ok).toBe(true);
    expect(spec.children()).toHaveLength(1);
    expect(spec.children()[0]).toMatchObject({
      id: 'workspace:/tmp/ws:g-ai',
      title: { zh: 'AI 选股' },
      status: 'active',
      detail: { zh: 'ws' },
    });
    dispose();
    expect(scheduler.dispose).toHaveBeenCalledTimes(1);
  });

  it('分组变化后 children 跟着变；没有动态分组时撤销投影', async () => {
    const documents = new Map<string, WatchlistDocument>([['workspace:/tmp/ws', documentOf()]]);
    const { service, notify } = fakeService(documents);
    const scheduler = fakeScheduler();
    declareDynamicGroups({
      service,
      scheduler: scheduler.scheduler,
      workspaces: { list: () => [{ path: '/tmp/ws' }] },
    });
    await flush();
    documents.set('workspace:/tmp/ws', documentOf({
      groups: [{
        id: 'g-ai', name: 'AI 选股', parentId: null, order: 0,
        dynamic: {
          prompt: 'x', provider: 'p', model: 'm',
          autoRefresh: false, intervalSec: 600, lastRunAt: NOW, lastStatus: 'error', lastError: 'LLM 超时',
        },
      }],
    }));
    notify({ kind: 'workspace', workspace: '/tmp/ws' });
    await flush();
    const spec = scheduler.declaration as { status(): string; children(): readonly { status: string; lastRun?: { error?: string } }[] };
    expect(spec.status()).toBe('error');
    expect(spec.children()[0]?.status).toBe('error');
    expect(spec.children()[0]?.lastRun?.error).toBe('LLM 超时');

    documents.set('workspace:/tmp/ws', documentOf({ groups: [] }));
    notify({ kind: 'workspace', workspace: '/tmp/ws' });
    await flush();
    expect(scheduler.dispose).toHaveBeenCalledTimes(1);
  });
});
