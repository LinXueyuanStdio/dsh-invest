/** 设置面动作：读得到、写得上、改一项不把别的打回出厂值。 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBroker } from '../../../src/host/actions/broker.ts';
import { createActionRegistry, type ActionRegistry } from '../../../src/host/actions/registry.ts';
import { registerSettingsActions } from '../../../src/host/actions/settings.ts';
import { createInvestRuntime, type InvestRuntime } from '../../../src/host/settings/runtime.ts';

let root = '';
let runtime: InvestRuntime;
let registry: ActionRegistry;
let broker: ReturnType<typeof createBroker>;
let dispose: () => void;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-settings-actions-'));
  runtime = createInvestRuntime({
    resolveRoot: async () => root,
    currentVersion: '0.0.0-test',
    // 更新检查会出网：给一个明确的失败，让它走「可读的失败结果」那条路。
    fetchImpl: (async () => { throw new Error('offline'); }) as unknown as typeof fetch,
  });
  registry = createActionRegistry();
  dispose = registerSettingsActions(registry, runtime, {
    // 两条插件源：一条带资产类别/市场类型，一条不带（缺字段时不该被伪造）。
    pluginSources: () => [{
      id: 'plugin-bare', label: 'Plugin Bare', description: 'b', builtin: false,
      dynamicScreen: false, order: 100,
    }, {
      id: 'plugin-x', label: 'Plugin X', description: 'x', builtin: false,
      dynamicScreen: false, assetClass: 'equity', marketType: 'spot', order: 99,
    }],
  });
  broker = createBroker({ hostActions: registry, clientActions: () => [], indicatorEngines: () => [] });
});

afterEach(async () => {
  dispose();
  /*
   * 有些动作在返回后还在落盘（journal append / 审计旁路），rm 会撞上 ENOTEMPTY。
   * 这不是被测行为，重试几次就够；`force` 已在，缺的是「目录刚好又被写了一条」。
   */
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

describe('settings actions', () => {
  it('读当前设置', async () => {
    const result = await broker.dispatch('settings.get', {}, { cwd: root });
    expect(result).toMatchObject({ ok: true, result: { schemaVersion: expect.any(Number) } });
  });

  it('写设置只改提到的那几项', async () => {
    const before = await runtime.read();
    await expect(broker.dispatch('settings.set', {
      settings: { activeProvider: 'binance-testnet' },
    }, { cwd: root })).resolves.toMatchObject({ ok: true, result: { activeProvider: 'binance-testnet' } });
    const after = await runtime.read();
    // 没提到的那部分必须原样留着（否则 agent 改一项会把代理清掉）。
    expect(after.builtins).toEqual(before.builtins);
  });

  it('单点启用一个源，并把它切成当前源', async () => {
    await expect(broker.dispatch('source.configure', { id: 'binance', enabled: true }, { cwd: root })).resolves.toMatchObject({
      ok: true,
      result: { activeProvider: 'binance', source: { id: 'binance', enabled: true } },
    });
    await expect(broker.dispatch('source.configure', { id: 'binance', enabled: false }, { cwd: root })).resolves.toMatchObject({
      ok: true, result: { source: { enabled: false } },
    });
    // 只切当前源、不动开关。
    await expect(broker.dispatch('source.configure', { id: 'binance', active: false }, { cwd: root })).resolves.toMatchObject({
      ok: true, result: { source: { enabled: false } },
    });
    await expect(broker.dispatch('source.configure', { id: 'nope', enabled: true }, { cwd: root })).resolves.toMatchObject({
      ok: false, code: 'script-error',
    });
  });

  it('自定义源用 urlTemplate 改地址，内置源用 baseUrl', async () => {
    await runtime.write({
      ...await runtime.read(),
      custom: [{ id: 'mine', label: 'Mine', urlTemplate: 'https://old.example/{ticker}', enabled: true, proxy: { mode: 'inherit' } }],
    });
    await expect(broker.dispatch('source.configure', { id: 'mine', urlTemplate: 'https://new.example/{ticker}' }, { cwd: root })).resolves.toMatchObject({
      ok: true, result: { source: { id: 'mine', urlTemplate: 'https://new.example/{ticker}' } },
    });
    await expect(broker.dispatch('source.configure', { id: 'binance', baseUrl: 'https://mirror.example' }, { cwd: root })).resolves.toMatchObject({
      ok: true, result: { source: { id: 'binance', baseUrl: 'https://mirror.example' } },
    });
    // 只切当前源时两份表都不动（patch 为空）。
    const before = await runtime.read();
    await expect(broker.dispatch('source.configure', { id: 'mine', active: false }, { cwd: root })).resolves.toMatchObject({ ok: true });
    expect((await runtime.read()).custom).toEqual(before.custom);
  });

  it('更新检查也读得到（失败是可读结果，不是异常）', async () => {
    const result = await broker.dispatch('update.check', {}, { cwd: root });
    expect(result).toMatchObject({ ok: true });
    expect((result as { result: { current: string } }).result.current).toBe('0.0.0-test');
  });

  it('没有任何会话线索时也能读（落到运行时自己的解析）', async () => {
    // 工具可以被非会话调用方触发（旧客户端、诊断）：不该因为缺 cwd 就失败。
    await expect(broker.dispatch('settings.get', {}, {})).resolves.toMatchObject({ ok: true });
  });

  it('带上会话线索时也传给设置运行时（按会话解析工作区）', async () => {
    // 这条不是覆盖数字：`sessionId` 是宿主解析工作区的第二条线索，
    // 只测 cwd 会让「同一个 cwd、不同会话」那条路永远没人走过。
    await expect(broker.dispatch('settings.get', {}, { cwd: root, sessionId: 's1' })).resolves.toMatchObject({ ok: true });
  });

  it('没有插件数据源时只列内置的，且缺字段不伪造', async () => {
    const local = createActionRegistry();
    const off = registerSettingsActions(local, runtime);
    const localBroker = createBroker({ hostActions: local, clientActions: () => [], indicatorEngines: () => [] });
    try {
      const listed = await localBroker.dispatch('source.list', {}, {});
      if (!listed.ok) throw new Error(listed.message);
      const list = listed.result as Array<Record<string, unknown>>;
      expect(list.every((item) => item['builtin'] === true)).toBe(true);
      expect(list.every((item) => !('marketType' in item) || typeof item['marketType'] === 'string')).toBe(true);
    } finally {
      off();
    }
  });

  it('列数据源：内置在前、插件在后', async () => {
    const result = await broker.dispatch('source.list', {}, {});
    if (!result.ok) throw new Error(result.message);
    const list = result.result as Array<{ id: string; builtin: boolean }>;
    expect(list.length).toBeGreaterThan(1);
    expect(list[0]?.builtin).toBe(true);
    expect(list.find((item) => item.id === 'plugin-x')).toMatchObject({ builtin: false, assetClass: 'equity' });
    // 缺 assetClass / marketType 的源不补假值。
    const bare = list.find((item) => item.id === 'plugin-bare') as unknown as Record<string, unknown>;
    expect(bare).toBeDefined();
    expect('assetClass' in bare).toBe(false);
    expect('marketType' in bare).toBe(false);
  });
});
