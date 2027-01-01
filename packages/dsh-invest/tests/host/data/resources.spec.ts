import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { z } from 'zod';
import { createBroker } from '../../../src/host/actions/broker.ts';
import { createActionRegistry } from '../../../src/host/actions/registry.ts';
import { registerResourceActions, searchResources } from '../../../src/host/data/resources.ts';
import { createDetailDatasets } from '../../../src/host/detail/datasets.ts';
import { createDatasetReader } from '../../../src/host/invest/datasets/read.ts';
import { createInvestRuntime } from '../../../src/host/invest/runtime.ts';
import { createSceneRuntime } from '../../../src/host/invest/scenes/runtime.ts';
import { createSceneStatsStore } from '../../../src/host/invest/scenes/stats.ts';
import type { ActionRunContext } from '../../../src/shared/actions.ts';
import type { DatasetReadContext } from '../../../src/shared/invest/dataset.ts';
import { SESSION_LIST_DATASET_ID } from '../../../src/shared/invest/session.ts';

const datasetId = 'sample:rates';
const sceneId = 'market:rates';
const title = { zh: '利率', en: 'Rates' };
const rows = [{ market: 'A', rate: 1 }, { market: 'B', rate: 0 }];

function fixture() {
  const registry = createActionRegistry();
  const runtime = createInvestRuntime();
  const stats = createSceneStatsStore({ file: ':memory:' });
  let now = 12;
  const reader = createDatasetReader({
    now: () => now,
    port: { fetchJson: async () => { throw new Error('unexpected fetch'); } },
  });
  const scenes = createSceneRuntime({
    registry: runtime.sceneRegistry(), stats, reader, providerOf: id => runtime.datasetOf(id),
    pinnedOf: workspace => workspace === '/a' ? datasetId : undefined,
  });
  const deps = { runtime, reader, scenes };
  const dispose = registerResourceActions(registry, deps);
  onTestFinished(() => { dispose(); reader.dispose(); stats.dispose(); runtime.dispose(); });
  const read = vi.fn(async (ctx: DatasetReadContext): Promise<unknown> => ({ rows, area: ctx.params.area }));
  const remove = runtime.provideDataset({
    id: datasetId, title, read,
    params: { area: { type: 'string' } },
    versions: { 1: {
      schema: z.object({ rows: z.array(z.object({ market: z.string(), rate: z.number() })) }),
      columns: [{ key: 'rate', label: title, type: 'number', unit: '%' }],
    } },
  });
  runtime.provideScene({ id: sceneId, title, version: 3, validate: data => Array.isArray(data) || '数组' });
  runtime.provideSceneBinding({
    scene: sceneId, sceneVersion: 3, source: datasetId,
    supports: ({ params }) => (params as { area?: string }).area !== 'unknown',
    adapt: data => (data as { rows: unknown }).rows,
  });
  const run = (name: string, args: unknown, ctx?: ActionRunContext) =>
    registry.get('data.' + name)!.run(args, ctx);
  return { registry, deps, run, dispose, read, remove, advance: () => { now += 6000; } };
}

describe('金融数据集与场景', () => {
  it('通过实时注册表查双语目录，查询和查看定义均不触发取数', async () => {
    const { deps, run, read, dispose, registry, remove } = fixture();
    expect(searchResources(deps, 'RATES')).toMatchObject([
      { kind: 'dataset', datasetId }, { kind: 'scene', sceneId, candidates: [datasetId] },
    ]);
    expect(searchResources(deps, 'area')).toHaveLength(2);
    expect(searchResources(deps, '', undefined, true)[1]?.keywords).toContain('area');
    expect(searchResources(deps, '')[0]).not.toHaveProperty('keywords');
    deps.runtime.provideDataset({ id: 'sample:other', title, read });
    expect(await run('search_dataset', { query: '利率', limit: 1 })).toMatchObject({
      items: [{ datasetId }], total: 2, nextCursor: '1',
    });
    expect(await run('search_dataset', { cursor: '1' })).toMatchObject({ items: [{ datasetId: 'sample:other' }] });
    expect(await run('search_scene', { query: datasetId })).toMatchObject({ items: [{ sceneId }] });
    expect(await run('view_dataset', { datasetId })).toMatchObject({
      datasetId, params: { area: { type: 'string' } }, schema: { type: 'object' }, fields: [{ key: 'rate', unit: '%' }],
    });
    expect(await run('view_scene', { sceneId, params: { area: 'CN' } }, { cwd: '/a' })).toMatchObject({
      sceneId, version: 3, pinned: datasetId, configured: true,
      candidates: [{ source: datasetId, params: { area: { type: 'string' } }, adapted: true }],
    });
    expect(read).not.toHaveBeenCalled();
    remove();
    await expect(run('view_dataset', { datasetId })).rejects.toMatchObject({ code: 'data-unavailable' });
    dispose();
    expect(registry.list()).toEqual([]);
  });

  it('真实 broker 校验参数并执行详情样例，数据源收到调用方的工作区', async () => {
    const { registry, deps } = fixture();
    const broker = createBroker({ hostActions: registry, clientActions: () => [] });
    const read = vi.fn(async () => ({
      ok: true as const, section: 'news' as const, source: { id: 'sample', label: title }, asOf: 1, fetchedAt: 2,
      data: { items: [{ title: 'news', extra: 'hidden' }, { title: 'second' }] },
    }));
    deps.runtime.provideDatasets(createDetailDatasets({ service: { read } }));
    const args = registry.get('data.read_dataset')!.examples![0] as { datasetId: string };
    expect(await broker.dispatch('data.read_dataset', { ...args, params: {} })).toMatchObject({
      ok: false, code: 'bad-args',
    });
    expect(read).not.toHaveBeenCalled();
    const result = await broker.dispatch('data.read_dataset', { ...args, fields: ['title'], limit: 1 }, { cwd: '/a' });
    expect(result).toMatchObject({
      ok: true, result: { source: args.datasetId, nextCursor: '1', data: { data: { items: [{ title: 'news' }] } } },
    });
    expect(JSON.stringify(result)).not.toContain('hidden');
    expect(read).toHaveBeenCalledWith('news', expect.objectContaining({ ticker: '600519' }), { workspace: '/a' });
  });

  it('行投影和分页保留元数据，命中相同工作区缓存，不改变后续场景读取', async () => {
    const { run, read } = fixture();
    const params = { area: 'CN' };
    const args = { datasetId, params, fields: ['rate'], limit: 1 };
    const ctx = { cwd: '/a', sessionId: 'caller' };
    expect(await run('read_dataset', args, ctx)).toMatchObject({
      data: { area: 'CN', rows: [{ rate: 1 }] }, source: datasetId, total: 2, asOf: 12, nextCursor: '1',
    });
    expect(await run('read_dataset', { ...args, cursor: '1' }, ctx)).toMatchObject({
      data: { rows: [{ rate: 0 }] }, cached: true,
    });
    expect(await run('read_scene', { sceneId, params }, ctx)).toMatchObject({
      data: rows, source: datasetId, version: 3, asOf: 12, cached: true,
    });
    expect(read).toHaveBeenCalledTimes(1);
    expect(read.mock.calls[0]?.[0]).toMatchObject({ params, workspace: '/a' });
    await run('read_scene', { sceneId, params }, { cwd: '/b' });
    expect(read.mock.calls[1]?.[0].workspace).toBe('/b');
  });

  it('保留过期时间和脱敏后的真实失败原因，未覆盖不能当成成功空表', async () => {
    const { run, read, advance } = fixture();
    await run('read_dataset', { datasetId });
    advance();
    read.mockRejectedValueOnce(Object.assign(new Error('https://example.org/?token=SECRET'), { code: 'rate-limited' }));
    const stale = await run('read_dataset', { datasetId });
    expect(stale).toMatchObject({ asOf: 12, stale: true, error: { code: 'rate-limited', retryable: true } });
    expect(JSON.stringify(stale)).not.toContain('SECRET');
    await expect(run('read_scene', { sceneId, params: { area: 'unknown' } })).rejects
      .toMatchObject({ code: 'data-unavailable', message: expect.stringContaining('not-covered') });
  });

  it('仅在全部候选均明确拒绝时拦截场景参数，选源后标明真正的数据集', async () => {
    const { deps, read, run } = fixture();
    const params = { area: 'unknown', mode: 'all' };
    await expect(run('read_scene', { sceneId, params })).rejects.toMatchObject({ code: 'bad-args' });
    const source = 'sample:regional';
    deps.runtime.provideDataset({
      id: source, title, read: async () => rows, params: { area: { type: 'string' }, mode: { type: 'string' } },
    });
    deps.runtime.provideSceneBinding({ scene: sceneId, source, sceneVersion: 3 });
    expect(await run('read_scene', { sceneId, params })).toMatchObject({ source, data: rows });
    expect(read).not.toHaveBeenCalled();
  });

  it('拒绝未知参数、工作区覆盖和执行会话旁路，包括间接绑定的场景', async () => {
    const { deps, run, read } = fixture();
    for (const args of [
      { id: datasetId }, { datasetId, extra: true }, { datasetId, cursor: '-1' }, { datasetId, limit: 0 },
      { datasetId, params: { workspace: '/b' } }, { datasetId, params: { sessionId: 'other' } },
      { datasetId, params: { area: 1 } }, { datasetId, params: { unexpected: true } },
      { datasetId, params: { area: 'x'.repeat(2049) } },
    ]) await expect(run('read_dataset', args, { cwd: '/a' })).rejects.toMatchObject({ code: 'bad-args' });
    deps.runtime.provideDataset({ id: SESSION_LIST_DATASET_ID, title, read });
    deps.runtime.provideDataset({ id: 'page:layout', title, read, control: true });
    deps.runtime.provideSceneBinding({ scene: sceneId, sceneVersion: 3, source: SESSION_LIST_DATASET_ID });
    expect(searchResources(deps, '')).toMatchObject([{ datasetId }]);
    await expect(run('read_dataset', { datasetId: 'page:layout' })).rejects.toMatchObject({ code: 'blocked-session' });
    await expect(run('read_dataset', { datasetId: SESSION_LIST_DATASET_ID })).rejects.toMatchObject({ code: 'blocked-session' });
    await expect(run('read_scene', { sceneId })).rejects.toMatchObject({ code: 'blocked-session' });
    expect(read).not.toHaveBeenCalled();
  });

  it('同一次上游请求有两个调用方，后一个可以独立停止等待', async () => {
    const { run, read } = fixture();
    const cancel = new AbortController();
    let done!: (data: unknown) => void;
    read.mockImplementationOnce(() => new Promise(resolve => { done = resolve; }));
    const first = run('read_dataset', { datasetId });
    const second = run('read_dataset', { datasetId }, { signal: cancel.signal });
    cancel.abort();
    await expect(second).rejects.toMatchObject({ code: 'superseded' });
    expect(read.mock.calls[0]?.[0].signal.aborted).toBe(false);
    done({ rows });
    expect(await first).toMatchObject({ data: { rows } });
  });

  it('取消传递到 provider，已经取消的请求不会再取数', async () => {
    const { run, read } = fixture();
    const cancel = new AbortController();
    read.mockImplementationOnce(() => new Promise(() => {}));
    const pending = run('read_dataset', { datasetId }, { signal: cancel.signal });
    cancel.abort();
    await expect(pending).rejects.toMatchObject({ code: 'superseded' });
    expect(read.mock.calls[0]?.[0].signal.aborted).toBe(true);
    await expect(run('read_scene', { sceneId }, { signal: cancel.signal })).rejects.toMatchObject({ code: 'superseded' });
    expect(read).toHaveBeenCalledTimes(1);
  });
});
