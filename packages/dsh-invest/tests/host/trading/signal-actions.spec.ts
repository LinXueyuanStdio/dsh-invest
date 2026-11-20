import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createBroker } from '../../../src/host/actions/broker.ts';
import { createActionRegistry } from '../../../src/host/actions/registry.ts';
import { registerTradingActions } from '../../../src/host/trading/actions.ts';
import { createTradingRuntime, type TradingRuntime } from '../../../src/host/trading/runtime.ts';
import { createTestRuntime } from './test-runtime.ts';
import type { ActionResult } from '../../../src/shared/actions.ts';
import { DEFAULT_RISK_LIMITS } from '../../../src/shared/trading/index.ts';

/** 取出成功结果；失败直接抛，省得每处都写收窄。 */
function resultOf(result: ActionResult): any {
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.result;
}

/** 取出失败结果。 */
function failureOf(result: ActionResult): { code: string; message: string } {
  if (result.ok) throw new Error('expected failure');
  return { code: result.code, message: result.message };
}

let root = '';
let runtime: TradingRuntime;
let broker: ReturnType<typeof createBroker>;
let dispose: () => void;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-signal-actions-'));
  runtime = createTestRuntime({ root, now: () => 1000 });
  const registry = createActionRegistry();
  dispose = registerTradingActions(registry, () => runtime, {});
  broker = createBroker({ hostActions: registry, clientActions: () => [], indicatorEngines: () => [] });
});

afterEach(async () => {
  dispose();
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

/** 建一条策略，返回 id。 */
async function createStrategy(): Promise<string> {
  const created = await broker.dispatch('strategy.create', {
    name: 'BTC 动量',
    riskRuleConfig: { limits: { ...DEFAULT_RISK_LIMITS, symbolAllowlist: ['BTC/USDT'] } },
  }, { sessionId: 's1' });
  if (!created.ok) throw new Error(created.message);
  return (created.result as { value: { id: string } }).value.id;
}

describe('strategy.signal.*', () => {
  it('没有脚本时 get 说 configured:false', async () => {
    const strategyId = await createStrategy();
    expect(resultOf(await broker.dispatch('strategy.signal.get', { strategyId })))
      .toMatchObject({ strategyId, configured: false });
  });

  it('set 写脚本与配置，get 能读回', async () => {
    const strategyId = await createStrategy();
    const set = await broker.dispatch('strategy.signal.set', {
      strategyId,
      script: 'plot(close > open ? 1 : close < open ? -1 : 0, title="signal")',
      timeframe: '5',
      plot: 'signal',
    });
    const written = resultOf(set) as { path: string; config: unknown; chars: number };
    expect(written.config).toEqual({ timeframe: '5', plot: 'signal' });
    expect(written.path).toMatch(/^strategies\/.+\/signal\.pine$/u);
    const got = resultOf(await broker.dispatch('strategy.signal.get', { strategyId })) as { configured: boolean; script: string; config: unknown };
    expect(got.configured).toBe(true);
    expect(got.config).toEqual({ timeframe: '5', plot: 'signal' });
    expect(got.script).toContain('plot(close > open');
  });

  it('strategy.files 列出信号脚本与配置', async () => {
    const strategyId = await createStrategy();
    await broker.dispatch('strategy.signal.set', { strategyId, script: 'plot(close)' });
    const files = resultOf(await broker.dispatch('strategy.files', { strategyId })) as { files: Array<{ name: string }> };
    const names = files.files.map((entry) => entry.name);
    expect(names).toEqual(['sessions/', 'strategy.md', 'signal.pine', 'signal.json']);
  });

  it('remove 删掉脚本；重复删除返回 removed:false', async () => {
    const strategyId = await createStrategy();
    await broker.dispatch('strategy.signal.set', { strategyId, script: 'plot(close)' });
    expect(resultOf(await broker.dispatch('strategy.signal.remove', { strategyId }))).toEqual({ removed: true });
    expect(resultOf(await broker.dispatch('strategy.signal.remove', { strategyId }))).toEqual({ removed: false });
    expect(resultOf(await broker.dispatch('strategy.signal.get', { strategyId }))).toMatchObject({ configured: false });
  });

  it('参数不合法时是不带业务副作用的失败', async () => {
    const strategyId = await createStrategy();
    expect(failureOf(await broker.dispatch('strategy.signal.set', { strategyId, script: '  ' })).message).toContain('empty');
    expect(failureOf(await broker.dispatch('strategy.signal.set', { strategyId, script: 'plot(close)', timeframe: '1m' })).message)
      .toContain('timeframe');
    expect(resultOf(await broker.dispatch('strategy.signal.get', { strategyId }))).toMatchObject({ configured: false });
  });

  it('未知策略是 strategy-not-found，而不是静默成功', async () => {
    expect(failureOf(await broker.dispatch('strategy.signal.get', { strategyId: 'missing' })).message)
      .toContain('strategy-not-found');
  });
});
