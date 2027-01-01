/**
 * 动作目录宿主模块：wire 类型、参数键、outcome、工具注册包装、痕迹环与 catalog source。
 *
 * 钉的是**读侧与写入侧**：无 session 时不能借用别的页面、业务拒绝不能画成成功、
 * 痕迹只留参数键名与提交的动作名。
 * @module tests/host/actions/catalog
 */

import { describe, expect, test } from 'vitest';
import { createActionRegistry } from '../../../src/shared/actions/registry.ts';
import { registerExecutorBridgeActions } from '../../../src/host/trading/executor-actions.ts';
import {
  ACTION_ARG_KEY_LIMIT,
  actionDetailOf,
  argKeysOf,
  createActionCatalogSource,
  traceOutcomeOf,
  withActionTrace,
  type ActionTrace,
} from '../../../src/host/actions/catalog.ts';
import type { ActionManifest } from '../../../src/host/actions/broker.ts';
import type { InvestAction, InvestActionInfo } from '../../../src/shared/actions.ts';
import type { InvestActionToolDefinition, ToolsLike } from '../../../src/host/actions/tool.ts';

function hostAction(name: string): InvestAction {
  return {
    name, side: 'host', title: name, idempotency: 'pure',
    args: { type: 'object', required: ['q'], properties: { q: { type: 'string' } } },
    examples: [{ q: 'test' }],
    run: async () => ({}),
  };
}

function manifestOf(actions: ActionManifest['actions']): ActionManifest {
  return { actions, client: { connected: true, paths: ['chart'], path: 'chart', sessionId: 's1' }, scriptEngines: [] };
}


describe('action catalog module', () => {
  test('argKeysOf keeps sorted action-arg keys only', () => {
    expect(argKeysOf({ b: 'secret', a: 1 })).toEqual(['a', 'b']);
    expect(argKeysOf(undefined)).toEqual([]);
    expect(argKeysOf('x')).toEqual([]);
    expect(JSON.stringify(argKeysOf({ apiKey: 'sk-live' }))).not.toContain('sk-live');
    const many = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`k${String(i).padStart(2, '0')}`, i]));
    expect(argKeysOf(many)).toHaveLength(ACTION_ARG_KEY_LIMIT);
    expect(argKeysOf({ ['x'.repeat(80)]: 1 })[0]).toHaveLength(40);
  });

  test('executor bridge actions are in the host catalog', () => {
    const registry = createActionRegistry();
    registerExecutorBridgeActions(registry, async () => ({}) as never);
    const names = createActionCatalogSource({ hostActions: registry }).catalog().actions.map((action) => action.name);
    expect(names).toEqual(expect.arrayContaining([
      'executor.list_sessions',
      'executor.read_snapshot',
      'executor.list_actions',
      'executor.submit',
    ]));
  });

  test('only schema-valid explicit examples are offered as calls', () => {
    const fixture: InvestActionInfo = {
      name: 'data.read_quotes', side: 'host', title: 'quote', idempotency: 'pure',
      args: {
        type: 'object', required: ['symbols'],
        properties: { symbols: { type: 'array', minItems: 1 } },
      },
    };
    const args = { symbols: [{ venue: 'demo', ticker: 'A' }] };
    expect(actionDetailOf(fixture)).toEqual(fixture);
    expect(actionDetailOf({ ...fixture, examples: [{ symbols: [] }, { ...args, extra: 1 }, args] }))
      .toMatchObject({ examples: [args], example: { name: fixture.name, args } });
  });

  test('outcome reflects the business result, not just the tool result', () => {
    expect(traceOutcomeOf({ ok: true, result: { done: true } })).toEqual({ outcome: 'ok' });
    expect(traceOutcomeOf({ ok: true, result: { ok: false, code: 'bad-args', message: 'no' } }))
      .toEqual({ outcome: 'rejected', code: 'bad-args' });
    expect(traceOutcomeOf({ ok: false, code: 'timeout', message: 'slow', retryable: false }))
      .toEqual({ outcome: 'failed', code: 'timeout' });
  });

  test('withActionTrace wraps execute, records meta and missing names', async () => {
    const traces: ActionTrace[] = [];
    const registered: InvestActionToolDefinition[] = [];
    const inner: ToolsLike = { register(tool) { registered.push(tool); return () => undefined; } };
    const tools = withActionTrace(inner, async () => entry => traces.push(entry));
    const definition: InvestActionToolDefinition = {
      name: 'invest_action', description: '', parameters: {}, output: { schema: {}, render: () => [] },
      execute: async (args) => {
        const name = typeof args === 'object' && args !== null ? (args as { name?: unknown }).name : undefined;
        return name === ''
          ? { ok: false, code: 'bad-args', message: '缺少动作名 name', retryable: false }
          : { ok: true, result: { done: true } };
      },
    };
    tools.register(definition);
    await registered[0]!.execute({ name: 'host.echo', args: { b: 2, a: 1 } }, { agent: { session: { id: 's1' } } });
    await registered[0]!.execute({ name: 'list_actions', args: { query: 'chart' } });
    await registered[0]!.execute({ name: '' });
    expect(traces[0]).toMatchObject({ action: 'host.echo', meta: false, outcome: 'ok', sessionId: 's1', argKeys: ['a', 'b'] });
    expect(traces[1]).toMatchObject({ action: 'list_actions', meta: true, argKeys: ['query'] });
    expect(traces[2]).toMatchObject({ action: '(no name)', outcome: 'failed', code: 'bad-args' });
    expect(traces[0]?.payload).toBeUndefined();
    await registered[0]!.execute({
      name: 'executor.submit', args: { actionName: 'order.place', executorSessionId: 'es', actionArgs: { text: 'private' } },
    }, { agent: { session: { id: 's1' } } });
    expect(traces[3]).toMatchObject({ sessionId: 's1', executorSessionId: 'es', operation: 'order.place' });
    await registered[0]!.execute({ name: 'read_result', args: { resultId: 'private', page: 2 } });
    expect(traces[4]).toMatchObject({ meta: true, argKeys: ['page', 'resultId'] });
    expect(JSON.stringify(traces)).not.toContain('private');
  });

  test('no session id is host-only even after binding a manifest', () => {
    const registry = createActionRegistry();
    registry.register(hostAction('host.echo'));
    const source = createActionCatalogSource({ hostActions: registry });
    source.bindClientManifest(() => manifestOf([
      { name: 'host.echo', side: 'host', title: 'echo', args: {}, idempotency: 'pure' },
      { name: 'chart.get_state', side: 'client', title: 'state', args: {}, idempotency: 'pure' },
    ]));
    const payload = source.catalog();
    expect(payload.client.connected).toBe(false);
    expect(payload.actions.map((action) => action.name)).toEqual(['host.echo']);
    expect(payload.actions[0]?.example).toEqual({ name: 'host.echo', args: { q: 'test' } });
  });

  test('a session uses the bound manifest; a throw falls back host-only', () => {
    const registry = createActionRegistry();
    registry.register(hostAction('host.echo'));
    const source = createActionCatalogSource({ hostActions: registry });
    source.bindClientManifest(() => manifestOf([
      { name: 'host.echo', side: 'host', title: 'echo', args: {}, idempotency: 'pure' },
      { name: 'chart.get_state', side: 'client', title: 'state', args: {}, idempotency: 'pure' },
    ]));
    expect(source.catalog('s1').actions.map((action) => action.name)).toEqual(['host.echo', 'chart.get_state']);
    expect(source.catalog('s1').client).toMatchObject({ connected: true, path: 'chart' });
    source.bindClientManifest(() => { throw new Error('no'); });
    expect(source.catalog('s1').client.connected).toBe(false);
    expect(source.catalog('s1').actions.map((action) => action.name)).toEqual(['host.echo']);
  });
});
