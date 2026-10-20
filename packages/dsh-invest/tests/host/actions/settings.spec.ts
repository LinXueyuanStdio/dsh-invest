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
  runtime = createInvestRuntime({ resolveRoot: async () => root, currentVersion: '0.0.0-test' });
  registry = createActionRegistry();
  dispose = registerSettingsActions(registry, runtime, {
    pluginSources: () => [{
      id: 'plugin-x', label: 'Plugin X', description: 'x', builtin: false,
      dynamicScreen: false, assetClass: 'equity', marketType: 'spot', order: 99,
    }],
  });
  broker = createBroker({ hostActions: registry, clientActions: () => [], engines: () => [] });
});

afterEach(async () => {
  dispose();
  await rm(root, { recursive: true, force: true });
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

  it('列数据源：内置在前、插件在后', async () => {
    const result = await broker.dispatch('source.list', {}, {});
    if (!result.ok) throw new Error(result.message);
    const list = result.result as Array<{ id: string; builtin: boolean }>;
    expect(list.length).toBeGreaterThan(1);
    expect(list[0]?.builtin).toBe(true);
    expect(list.at(-1)).toMatchObject({ id: 'plugin-x', builtin: false });
  });
});
