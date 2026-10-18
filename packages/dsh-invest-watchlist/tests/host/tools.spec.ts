/**
 * agent tools:分页、作用域、写操作与形状再证。
 */

import { describe, expect, it, vi } from 'vitest';
import {
  LIST_LIMIT_DEFAULT,
  LIST_LIMIT_MAX,
  createWatchlistTools,
  instrumentIdsOf,
  registerWatchlistTools,
  scopeOfContext,
  toolsServiceOf,
  watchlistServiceOf,
  type ToolResult,
  type WatchlistToolDefinition,
} from '../../src/host/tools.ts';
import type { WatchlistDocument, WatchlistHostService } from 'dsh-invest/client/service';

/** 一份文档。 */
function documentOf(items = 0, revision = 3): WatchlistDocument {
  return {
    schemaVersion: 2,
    revision,
    createdAt: 1,
    updatedAt: 1,
    groups: [{ id: 'g', name: '自选', parentId: null, order: 0 }],
    items: Array.from({ length: items }, (_, index) => ({
      id: `i-${index}`,
      instrumentId: `cn:${index}` as never,
      groupId: 'g',
      order: index,
      addedAt: 1,
    })),
    labels: { 'cn:0': { code: '0', name: '零', updatedAt: 1 } },
  };
}

/** 一个假服务。 */
function fakeService(document = documentOf(2)) {
  const commits: Array<{ ops: unknown[]; baseRevision: number }> = [];
  const service = {
    features: [],
    get: vi.fn(async () => ({ ok: true, document, source: 'file' })),
    replace: vi.fn(),
    add: vi.fn(),
    remove: vi.fn(),
    removeInstrument: vi.fn(),
    move: vi.fn(),
    commit: vi.fn(async (_scope, ops, baseRevision) => {
      commits.push({ ops: ops as unknown[], baseRevision });
      return { ok: true, document: { ...document, revision: baseRevision + 1 } };
    }),
    subscribe: vi.fn(),
    registerQuoteSource: vi.fn(),
    getQuotes: vi.fn(),
  } as unknown as WatchlistHostService;
  return { service, commits };
}

/** 找工具。 */
function toolOf(tools: WatchlistToolDefinition[], name: string): WatchlistToolDefinition {
  const tool = tools.find((one) => one.name === name);
  if (tool === undefined) throw new Error(`missing tool ${name}`);
  return tool;
}

describe('作用域', () => {
  it('绝对 cwd → 工作区;缺失/相对 → 全局', () => {
    expect(scopeOfContext({ agent: { session: { header: { cwd: '/tmp/w' } } } }))
      .toEqual({ kind: 'workspace', workspace: '/tmp/w' });
    expect(scopeOfContext({ agent: { session: { header: { cwd: 'C:\\w' } } } }))
      .toEqual({ kind: 'workspace', workspace: 'C:\\w' });
    expect(scopeOfContext({ agent: { session: { header: { cwd: 'relative' } } } })).toEqual({ kind: 'global' });
    expect(scopeOfContext(undefined)).toEqual({ kind: 'global' });
  });
});

describe('watchlist_list', () => {
  it('默认 100 条 + total;10,000 条不整份返回', async () => {
    const { service } = fakeService(documentOf(10_000));
    const tool = toolOf(createWatchlistTools(service), 'watchlist_list');
    const result = await tool.execute({}, undefined) as Extract<ToolResult, { ok: true }>;
    expect(result.ok).toBe(true);
    const page = result.result as { total: number; items: unknown[]; revision: number; groups: unknown[] };
    expect(page.total).toBe(10_000);
    expect(page.items).toHaveLength(LIST_LIMIT_DEFAULT);
    expect(page.revision).toBe(3);
    expect(page.groups).toHaveLength(1);
  });

  it('limit 上限 500;offset 生效;labels 带上', async () => {
    const { service } = fakeService(documentOf(1000));
    const tool = toolOf(createWatchlistTools(service), 'watchlist_list');
    const result = await tool.execute({ limit: 9999, offset: 10 }) as Extract<ToolResult, { ok: true }>;
    const page = result.result as { items: Array<{ id: string; label?: unknown }>; limit: number; offset: number };
    expect(page.limit).toBe(LIST_LIMIT_MAX);
    expect(page.offset).toBe(10);
    expect(page.items[0]?.id).toBe('i-10');
  });

  it('参数不合法 / 读取失败', async () => {
    const { service } = fakeService();
    const tool = toolOf(createWatchlistTools(service), 'watchlist_list');
    expect(await tool.execute({ limit: -1 })).toMatchObject({ ok: false, code: 'bad-args' });
    expect(await tool.execute({ offset: 1.5 })).toMatchObject({ ok: false, code: 'bad-args' });
    (service.get as unknown as { mockResolvedValue: (value: unknown) => void }).mockResolvedValue({
      ok: false, code: 'invalid', message: '坏了', retryable: true,
    });
    expect(await tool.execute({})).toMatchObject({ ok: false, code: 'invalid', retryable: true });
  });
});

describe('写工具', () => {
  it('add:校验 baseRevision/items,提交 add 操作', async () => {
    const { service, commits } = fakeService();
    const tool = toolOf(createWatchlistTools(service), 'watchlist_add');
    expect(await tool.execute({ items: [], baseRevision: 0 })).toMatchObject({ ok: false, code: 'bad-args' });
    expect(await tool.execute({ items: [{ instrumentId: 'cn:1', groupId: 'g' }] })).toMatchObject({ ok: false, code: 'bad-args' });
    expect(await tool.execute({ items: [{ instrumentId: '', groupId: 'g' }], baseRevision: 0 })).toMatchObject({ ok: false, code: 'bad-args' });
    expect(await tool.execute({ items: 'x', baseRevision: 0 })).toMatchObject({ ok: false, code: 'bad-args' });
    const result = await tool.execute({
      baseRevision: 3,
      items: [{ instrumentId: 'cn:1', groupId: 'g', note: 'n', tags: ['a'] }],
    });
    expect(result).toMatchObject({ ok: true, revision: 4 });
    expect(commits[0]?.baseRevision).toBe(3);
    expect(commits[0]?.ops[0]).toMatchObject({ kind: 'add', items: [{ instrumentId: 'cn:1', groupId: 'g' }] });
  });

  it('add:stale-revision 映射并可重试', async () => {
    const { service } = fakeService();
    (service.commit as unknown as { mockResolvedValue: (value: unknown) => void }).mockResolvedValue({
      ok: false, code: 'stale-revision', message: '冲突', revision: 9,
    });
    const tool = toolOf(createWatchlistTools(service), 'watchlist_add');
    expect(await tool.execute({ baseRevision: 0, items: [{ instrumentId: 'cn:1', groupId: 'g' }] }))
      .toMatchObject({ ok: false, code: 'stale-revision', retryable: true });
    const message = (await tool.execute({ baseRevision: 0, items: [{ instrumentId: 'cn:1', groupId: 'g' }] }) as { message: string }).message;
    expect(message).toContain('revision 9');
  });

  it('remove:itemIds 优先;只有 instrumentId 时删全部;都没有则 bad-args', async () => {
    const { service, commits } = fakeService();
    const tool = toolOf(createWatchlistTools(service), 'watchlist_remove');
    expect(await tool.execute({ baseRevision: 0 })).toMatchObject({ ok: false, code: 'bad-args' });
    await tool.execute({ baseRevision: 0, itemIds: ['i-0'] });
    await tool.execute({ baseRevision: 1, instrumentId: 'cn:1' });
    expect((commits[0]?.ops[0] as { kind: string }).kind).toBe('remove');
    expect((commits[1]?.ops[0] as { kind: string }).kind).toBe('remove-instrument');
    expect(await tool.execute({ baseRevision: 0, itemIds: [], instrumentId: '' })).toMatchObject({ ok: false });
  });

  it('move:校验参数并提交 move', async () => {
    const { service, commits } = fakeService();
    const tool = toolOf(createWatchlistTools(service), 'watchlist_move');
    expect(await tool.execute({ baseRevision: 0, itemIds: [], groupId: 'g' })).toMatchObject({ ok: false });
    expect(await tool.execute({ baseRevision: 0, itemIds: ['i'], groupId: '' })).toMatchObject({ ok: false });
    await tool.execute({ baseRevision: 2, itemIds: ['i-0'], groupId: 'g' });
    expect(commits[0]?.ops[0]).toMatchObject({ kind: 'move', itemIds: ['i-0'], groupId: 'g' });
  });
});

describe('注册与渲染', () => {
  it('注册四个工具;render 输出 JSON;disposer 幂等', () => {
    const { service } = fakeService();
    const registered: WatchlistToolDefinition[] = [];
    const disposes: Array<() => void> = [];
    const dispose = registerWatchlistTools({
      register(tool) {
        registered.push(tool);
        const off = vi.fn();
        disposes.push(off);
        return off;
      },
    }, service);
    expect(registered.map((tool) => tool.name)).toEqual([
      'watchlist_list', 'watchlist_add', 'watchlist_remove', 'watchlist_move',
    ]);
    expect(registered[0]?.output.render({}, { a: 1 })[0]).toEqual({ type: 'text', text: '{\n  "a": 1\n}' });
    dispose();
    dispose();
    for (const off of disposes) expect(off).toHaveBeenCalled();
  });

  it('形状再证:缺方法的服务/tools 不认', () => {
    expect(watchlistServiceOf({ get() { return undefined; }, commit() { return undefined; } })).toBeDefined();
    expect(watchlistServiceOf({ get() { return undefined; } })).toBeUndefined();
    expect(watchlistServiceOf(null)).toBeUndefined();
    expect(toolsServiceOf({ register() { return () => undefined; } })).toBeDefined();
    expect(toolsServiceOf({})).toBeUndefined();
    expect(toolsServiceOf(1)).toBeUndefined();
  });

  it('instrumentIdsOf', () => {
    expect(instrumentIdsOf(documentOf(2))).toEqual(['cn:0', 'cn:1']);
  });
});
