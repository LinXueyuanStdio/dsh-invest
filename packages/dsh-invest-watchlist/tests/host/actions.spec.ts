/**
 * 宿主动作:分页、作用域、写操作、失败分档与形状再证。
 *
 * 动作不是工具:失败**抛**带码的错误(代理翻成失败码),而「文件说了不」是
 * 业务拒绝(返回值)。两条路分开钉,免得以后又把 invalid 塞进抛错里。
 */

import { describe, expect, it, vi } from 'vitest';
import type { InvestAction } from 'dsh-invest';
import {
  LIST_LIMIT_DEFAULT,
  LIST_LIMIT_MAX,
  actionRegistryOf,
  createWatchlistActions,
  registerWatchlistActions,
  scopeOfContext,
  watchlistServiceOf,
} from '../../src/host/actions.ts';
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

/** 找动作。 */
function actionOf(actions: InvestAction[], name: string): InvestAction {
  const action = actions.find((one) => one.name === name);
  if (action === undefined) throw new Error(`missing action ${name}`);
  return action;
}

describe('作用域', () => {
  it('绝对 cwd → 工作区;缺失/相对 → 全局', () => {
    expect(scopeOfContext({ cwd: '/tmp/w' })).toEqual({ kind: 'workspace', workspace: '/tmp/w' });
    expect(scopeOfContext({ cwd: 'C:\\w' })).toEqual({ kind: 'workspace', workspace: 'C:\\w' });
    expect(scopeOfContext({ cwd: 'relative' })).toEqual({ kind: 'global' });
    expect(scopeOfContext(undefined)).toEqual({ kind: 'global' });
  });
});

describe('watchlist.list', () => {
  it('默认 100 条 + total;10,000 条不整份返回', async () => {
    const { service } = fakeService(documentOf(10_000));
    const action = actionOf(createWatchlistActions(service), 'watchlist.list');
    const page = await action.run({}, undefined) as {
      total: number; items: unknown[]; revision: number; groups: unknown[];
    };
    expect(page.total).toBe(10_000);
    expect(page.items).toHaveLength(LIST_LIMIT_DEFAULT);
    expect(page.revision).toBe(3);
    expect(page.groups).toHaveLength(1);
  });

  it('limit 上限 500;offset 生效;labels 带上', async () => {
    const { service } = fakeService(documentOf(1000));
    const action = actionOf(createWatchlistActions(service), 'watchlist.list');
    const page = await action.run({ limit: 9999, offset: 10 }) as {
      items: Array<{ id: string; label?: unknown }>; limit: number; offset: number;
    };
    expect(page.limit).toBe(LIST_LIMIT_MAX);
    expect(page.offset).toBe(10);
    expect(page.items[0]?.id).toBe('i-10');
  });

  it('条目带出 provider/market:模型能看见这条记录从哪个源、哪个市场来', async () => {
    const document: WatchlistDocument = {
      ...documentOf(1),
      items: [{
        id: 'i-btc',
        instrumentId: 'binance:linear-usdt:BTCUSDT' as never,
        provider: 'binance',
        market: 'linear-usdt',
        groupId: 'g',
        order: 0,
        addedAt: 1,
      }],
    };
    const { service } = fakeService(document);
    const action = actionOf(createWatchlistActions(service), 'watchlist.list');
    const page = await action.run({}) as { items: Array<Record<string, unknown>> };
    expect(page.items[0]).toMatchObject({ provider: 'binance', market: 'linear-usdt' });
  });

  it('参数不合法抛 bad-args;读取失败是业务拒绝', async () => {
    const { service } = fakeService();
    const action = actionOf(createWatchlistActions(service), 'watchlist.list');
    await expect(action.run({ limit: -1 })).rejects.toMatchObject({ code: 'bad-args' });
    await expect(action.run({ offset: 1.5 })).rejects.toMatchObject({ code: 'bad-args' });
    (service.get as unknown as { mockResolvedValue: (value: unknown) => void }).mockResolvedValue({
      ok: false, code: 'invalid', message: '坏了', retryable: true,
    });
    await expect(action.run({})).resolves.toMatchObject({ ok: false, code: 'invalid', message: '坏了' });
  });
});

describe('写动作', () => {
  it('add:校验 baseRevision/items,提交 add 操作', async () => {
    const { service, commits } = fakeService();
    const action = actionOf(createWatchlistActions(service), 'watchlist.add');
    await expect(action.run({ items: [], baseRevision: 0 })).rejects.toMatchObject({ code: 'bad-args' });
    await expect(action.run({ items: [{ instrumentId: 'cn:1', groupId: 'g' }] })).rejects.toMatchObject({ code: 'bad-args' });
    await expect(action.run({ items: [{ instrumentId: '', groupId: 'g' }], baseRevision: 0 }))
      .rejects.toMatchObject({ code: 'bad-args' });
    await expect(action.run({ items: 'x', baseRevision: 0 })).rejects.toMatchObject({ code: 'bad-args' });
    const result = await action.run({
      baseRevision: 3,
      items: [{
        instrumentId: 'binance:linear-usdt:BTCUSDT',
        provider: 'binance',
        market: 'linear-usdt',
        name: '比特币',
        groupId: 'g',
        note: 'n',
        tags: ['a'],
      }],
    });
    expect(result).toEqual({ revision: 4 });
    expect(commits[0]?.baseRevision).toBe(3);
    expect(commits[0]?.ops[0]).toMatchObject({
      kind: 'add',
      items: [{
        instrumentId: 'binance:linear-usdt:BTCUSDT',
        provider: 'binance',
        market: 'linear-usdt',
        name: '比特币',
        groupId: 'g',
      }],
    });
  });

  it('add:stale-revision 抛错并带上当前 revision', async () => {
    const { service } = fakeService();
    (service.commit as unknown as { mockResolvedValue: (value: unknown) => void }).mockResolvedValue({
      ok: false, code: 'stale-revision', message: '冲突', revision: 9,
    });
    const action = actionOf(createWatchlistActions(service), 'watchlist.add');
    await expect(action.run({ baseRevision: 0, items: [{ instrumentId: 'cn:1', groupId: 'g' }] }))
      .rejects.toMatchObject({ code: 'stale-revision', revision: 9 });
    await expect(action.run({ baseRevision: 0, items: [{ instrumentId: 'cn:1', groupId: 'g' }] }))
      .rejects.toThrow(/revision 9/);
  });

  it('add:文档拒绝(重复/非法)是业务拒绝,不是抛错', async () => {
    const { service } = fakeService();
    (service.commit as unknown as { mockResolvedValue: (value: unknown) => void }).mockResolvedValue({
      ok: false, code: 'invalid', message: '同一分组里已有这只标的',
    });
    const action = actionOf(createWatchlistActions(service), 'watchlist.add');
    await expect(action.run({ baseRevision: 0, items: [{ instrumentId: 'cn:1', groupId: 'g' }] }))
      .resolves.toEqual({ ok: false, code: 'invalid', message: '同一分组里已有这只标的' });
  });

  it('remove:itemIds 优先;只有 instrumentId 时删全部;都没有则 bad-args', async () => {
    const { service, commits } = fakeService();
    const action = actionOf(createWatchlistActions(service), 'watchlist.remove');
    await expect(action.run({ baseRevision: 0 })).rejects.toMatchObject({ code: 'bad-args' });
    await action.run({ baseRevision: 0, itemIds: ['i-0'] });
    await action.run({ baseRevision: 1, instrumentId: 'cn:1' });
    expect((commits[0]?.ops[0] as { kind: string }).kind).toBe('remove');
    expect((commits[1]?.ops[0] as { kind: string }).kind).toBe('remove-instrument');
    await expect(action.run({ baseRevision: 0, itemIds: [], instrumentId: '' }))
      .rejects.toMatchObject({ code: 'bad-args' });
  });

  it('move:校验参数并提交 move', async () => {
    const { service, commits } = fakeService();
    const action = actionOf(createWatchlistActions(service), 'watchlist.move');
    await expect(action.run({ baseRevision: 0, itemIds: [], groupId: 'g' })).rejects.toMatchObject({ code: 'bad-args' });
    await expect(action.run({ baseRevision: 0, itemIds: ['i'], groupId: '' })).rejects.toMatchObject({ code: 'bad-args' });
    await action.run({ baseRevision: 2, itemIds: ['i-0'], groupId: 'g' });
    expect(commits[0]?.ops[0]).toMatchObject({ kind: 'move', itemIds: ['i-0'], groupId: 'g' });
  });
});

describe('watchlist.pin / group.*', () => {
  it('pin:校验参数并提交 pin', async () => {
    const { service, commits } = fakeService();
    const action = actionOf(createWatchlistActions(service), 'watchlist.pin');
    await expect(action.run({ baseRevision: 0, itemIds: [], pinned: true })).rejects.toMatchObject({ code: 'bad-args' });
    await expect(action.run({ baseRevision: 0, itemIds: ['i-0'], pinned: 'yes' })).rejects.toMatchObject({ code: 'bad-args' });
    await action.run({ baseRevision: 2, itemIds: ['i-0'], pinned: true });
    expect(commits[0]?.ops[0]).toMatchObject({ kind: 'pin', itemIds: ['i-0'], pinned: true });
  });

  it('group.add:追加一个顶层分组,返回 id;同名被拒', async () => {
    const { service, commits } = fakeService();
    const action = actionOf(createWatchlistActions(service), 'watchlist.group.add');
    await expect(action.run({ baseRevision: 0, name: '  ' })).rejects.toMatchObject({ code: 'bad-args' });
    await expect(action.run({ baseRevision: 0 })).rejects.toMatchObject({ code: 'bad-args' });
    const result = await action.run({ baseRevision: 3, name: '  存储芯片  ' }) as { revision: number; group: { id: string; name: string } };
    expect(result.revision).toBe(4);
    expect(result.group.name).toBe('存储芯片');
    const patch = commits[0]?.ops[0] as { kind: string; patch: { groups: Array<{ id: string; name: string; parentId: null }> } };
    expect(patch.kind).toBe('patch');
    expect(patch.patch.groups.map((one) => one.name)).toEqual(['自选', '存储芯片']);
    expect(patch.patch.groups[1]).toMatchObject({ id: result.group.id, parentId: null, order: 1 });
    // 同名第二次:业务拒绝,不再提交
    await expect(action.run({ baseRevision: 3, name: '自选' }))
      .resolves.toMatchObject({ ok: false, code: 'duplicate-group' });
    expect(commits).toHaveLength(1);
  });

  it('group.rename:改名;重名/找不到是业务拒绝', async () => {
    const document: WatchlistDocument = {
      ...documentOf(),
      groups: [
        { id: 'g', name: '自选', parentId: null, order: 0 },
        { id: 'g2', name: '旧名', parentId: null, order: 1 },
      ],
    };
    const { service, commits } = fakeService(document);
    const action = actionOf(createWatchlistActions(service), 'watchlist.group.rename');
    await expect(action.run({ baseRevision: 3, groupId: 'g2', name: '自选' }))
      .resolves.toMatchObject({ ok: false, code: 'duplicate-group' });
    await expect(action.run({ baseRevision: 3, groupId: 'nope', name: 'x' }))
      .resolves.toMatchObject({ ok: false, code: 'missing-group' });
    await action.run({ baseRevision: 3, groupId: 'g2', name: '存储芯片' });
    const patch = commits[0]?.ops[0] as { kind: string; patch: { groups: Array<{ id: string; name: string }> } };
    expect(patch.patch.groups.map((one) => one.name)).toEqual(['自选', '存储芯片']);
  });

  it('group.remove:默认分组/子分组/有成员未表态都拒绝', async () => {
    const document: WatchlistDocument = {
      ...documentOf(2),
      groups: [
        { id: 'g-default', name: '自选', parentId: null, order: 0 },
        { id: 'g', name: '存储芯片', parentId: null, order: 1 },
        { id: 'g-child', name: '子组', parentId: 'g', order: 0 },
      ],
    };
    const { service } = fakeService(document);
    const action = actionOf(createWatchlistActions(service), 'watchlist.group.remove');
    await expect(action.run({ baseRevision: 3, groupId: 'g-default' }))
      .resolves.toMatchObject({ ok: false, code: 'default-group' });
    await expect(action.run({ baseRevision: 3, groupId: 'g' }))
      .resolves.toMatchObject({ ok: false, code: 'group-has-children' });
  });

  it('group.remove:有成员时 moveItemsTo 先移再删,deleteItems 才连带删', async () => {
    const document: WatchlistDocument = {
      ...documentOf(2),
      groups: [
        { id: 'g', name: '存储芯片', parentId: null, order: 0 },
        { id: 'g2', name: '芯片', parentId: null, order: 1 },
      ],
    };
    const { service, commits } = fakeService(document);
    const action = actionOf(createWatchlistActions(service), 'watchlist.group.remove');
    await expect(action.run({ baseRevision: 3, groupId: 'g' }))
      .resolves.toMatchObject({ ok: false, code: 'group-not-empty' });
    await expect(action.run({ baseRevision: 3, groupId: 'g', moveItemsTo: 'g', deleteItems: true }))
      .rejects.toMatchObject({ code: 'bad-args' });

    await action.run({ baseRevision: 3, groupId: 'g', moveItemsTo: 'g2' });
    expect(commits[0]?.ops[0]).toMatchObject({ kind: 'move', groupId: 'g2', itemIds: ['i-0', 'i-1'] });
    expect(commits[0]?.ops[1]).toMatchObject({ kind: 'patch' });
    expect((commits[0]?.ops[1] as { patch: { groups: unknown[] } }).patch.groups).toEqual([
      { id: 'g2', name: '芯片', parentId: null, order: 1 },
    ]);

    await action.run({ baseRevision: 4, groupId: 'g', deleteItems: true });
    expect(commits[1]?.ops[0]).toMatchObject({ kind: 'remove', itemIds: ['i-0', 'i-1'] });
  });

  it('add:market 是规范市场键,写入口就拒绝拼错的键', async () => {
    const { service, commits } = fakeService();
    const action = actionOf(
      createWatchlistActions(service, { marketsOf: (venue) => venue === 'tencent' ? ['stock'] : undefined }),
      'watchlist.add',
    );
    await expect(action.run({
      baseRevision: 3,
      items: [{ instrumentId: 'tencent:603986', provider: 'tencent', market: 'TENCENT', groupId: 'g' }],
    })).rejects.toMatchObject({ code: 'bad-args' });
    await expect(action.run({
      baseRevision: 3,
      items: [{ instrumentId: 'tencent:603986', provider: 'tencent', market: 'TENCENT', groupId: 'g' }],
    })).rejects.toThrow(/市场键.*stock/);
    expect(commits).toHaveLength(0);
    // 规范键通过;查不到 venue 的源放行(校验不能变成假失败)。
    await action.run({
      baseRevision: 3,
      items: [
        { instrumentId: 'tencent:603986', provider: 'tencent', market: 'stock', groupId: 'g' },
        { instrumentId: 'unknown:1', provider: 'unknown', market: 'whatever', groupId: 'g' },
      ],
    });
    expect(commits).toHaveLength(1);
  });
});

describe('注册与形状再证', () => {
  it('注册八条动作;disposer 幂等', () => {
    const { service } = fakeService();
    const registered: InvestAction[] = [];
    const disposes: Array<() => void> = [];
    const dispose = registerWatchlistActions({
      register(action: InvestAction) {
        registered.push(action);
        const off = vi.fn();
        disposes.push(off);
        return off;
      },
    } as never, service);
    expect(registered.map((action) => action.name)).toEqual([
      'watchlist.list', 'watchlist.add', 'watchlist.remove', 'watchlist.move',
      'watchlist.pin', 'watchlist.group.add', 'watchlist.group.rename', 'watchlist.group.remove',
    ]);
    expect(registered.every((action) => action.side === 'host')).toBe(true);
    expect(registered[0]?.idempotency).toBe('pure');
    expect(registered.slice(1).every((action) => action.idempotency === 'mutable')).toBe(true);
    dispose();
    dispose();
    for (const off of disposes) expect(off).toHaveBeenCalled();
  });

  it('同名动作已存在时整体回滚,不留半截注册', () => {
    const { service } = fakeService();
    const disposed: string[] = [];
    let calls = 0;
    expect(() => registerWatchlistActions({
      register(action: InvestAction) {
        calls += 1;
        if (calls === 2) throw new Error(`动作 ${action.name} 已经注册过`);
        return () => { disposed.push(action.name); };
      },
    } as never, service)).toThrow(/已经注册过/);
    expect(disposed).toEqual(['watchlist.list']);
  });

  it('形状再证:缺方法的服务/注册表不认', () => {
    expect(watchlistServiceOf({ get() { return undefined; }, commit() { return undefined; } })).toBeDefined();
    expect(watchlistServiceOf({ get() { return undefined; } })).toBeUndefined();
    expect(watchlistServiceOf(null)).toBeUndefined();
    expect(actionRegistryOf({ register() { return () => undefined; } })).toBeDefined();
    expect(actionRegistryOf({})).toBeUndefined();
    expect(actionRegistryOf(1)).toBeUndefined();
  });
});
