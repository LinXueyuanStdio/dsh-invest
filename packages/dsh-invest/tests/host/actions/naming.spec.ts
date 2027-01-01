import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { it, expect, vi } from 'vitest';
import { apply } from '../../../src/index.ts';
import type { InvestAction } from '../../../src/shared/actions.ts';
import { createActionRegistry } from '../../../src/shared/actions/registry.ts';
import { META_ACTION_ARGS } from '../../../src/host/actions/tool.ts';
import { validateArgs } from '../../../src/host/actions/args.ts';
import { checkGuide } from './guide-examples.ts';

vi.mock('../../../../dsh-invest-indicator/src/client/picker/open.ts', () => ({ openIndicatorPicker: () => {} }));

// 收集工厂注册的真实契约。插件只构建动作，不运行其业务依赖。
const factories = [
  ['packages/dsh-invest/src/client/detail-chart-actions.ts', 'registerDetailChartActions', 'register'],
  ['packages/dsh-invest/src/client/instrument/actions.ts', 'registerInstrumentDetailActions', 'register'],
  ['packages/dsh-invest/src/client/chart/actions.ts', 'registerChartActions', 'chart'],
  ['packages/dsh-invest-ai/src/host/actions.ts', 'createAiActions', 'array'],
  ['packages/dsh-invest-indicator/src/host/actions.ts', 'registerIndicatorActions', 'register'],
  ['packages/dsh-invest-home/src/host/actions.ts', 'registerHomeCardActions', 'register'],
  ['packages/dsh-invest-canvas/src/host/actions.ts', 'registerCanvasActions', 'register'],
  ['packages/dsh-invest-schedule/src/host/actions.ts', 'registerScheduleActions', 'register'],
  ['packages/dsh-invest-schedule/src/host/price-alert-actions.ts', 'registerPriceAlertActions', 'register'],
  ['packages/dsh-invest-watchlist/src/host/actions.ts', 'registerWatchlistActions', 'register'],
  ['packages/dsh-invest-watchlist/src/host/dynamic-actions.ts', 'registerDynamicActions', 'register'],
  ['packages/dsh-invest-watchlist/src/host/ai/actions.ts', 'registerAiActions', 'register'],
  ['apps/dsh-invest-app-world/src/host/actions.ts', 'registerWorldActions', 'register'],
  ['integrations/dsh-invest-provider-eastmoney/src/host/actions.ts', 'researchPdfAction', 'one'],
  ['integrations/dsh-invest-provider-finnhub/src/host/actions.ts', 'finnhubDownloadAction', 'one'],
  ['packages/dsh-invest-indicator/src/client/actions.ts', 'indicatorChartActions', 'array'],
  ['apps/dsh-invest-app-industry-chain/src/index.ts', 'focusAction', 'one'],
] as const;

const root = resolve(import.meta.dirname, '../../../../..');
const ambiguous = new Set([
  'id', 'ids', 'refs', 'q', 'search', 'offset', 'nextOffset', 'chart', 'canvas', 'card', 'edge',
  'study', 'run', 'tfs', 'dir', 'ops', 'w', 'h', 'z', 'keyId', 'sessionId', 'plot', 'chain', 'node', 'tab', 'template',
]);

function inspect(schema: unknown, path: string, errors: string[], input: boolean, nested = false) {
  if (!schema || typeof schema !== 'object') return;
  const shape = schema as Record<string, unknown>;
  const fields = (shape.properties ?? {}) as Record<string, unknown>;
  const types = Array.isArray(shape.type) ? shape.type : [shape.type];
  if (input && nested && types.includes('object') && !shape.properties && !shape.additionalProperties && !shape.oneOf && !shape.anyOf) {
    errors.push(path + ' 缺少子字段定义');
  }
  if (input && shape.additionalProperties === true && !shape.description) {
    errors.push(path + ' 动态字段应说明取值依据');
  }
  if (input && types.includes('array') && !shape.items) errors.push(path + ' 缺少 items');
  if (shape.properties && Array.isArray(shape.required)) {
    for (const key of shape.required) if (!Object.hasOwn(fields, key)) errors.push(path + ' 未声明 ' + key);
  }
  for (const [key, child] of Object.entries(fields)) {
    const field = path + '.' + key;
    if (ambiguous.has(key) || !/^[a-z][a-zA-Z0-9]*$/.test(key) || /symbol/i.test(key)) errors.push(field);
    inspect(child, field, errors, input, true);
  }
  inspect(shape.items, path + '[]', errors, input, true);
  inspect(shape.additionalProperties, path + '.*', errors, input, true);
  for (const kind of ['anyOf', 'oneOf', 'allOf']) {
    const options = shape[kind];
    if (Array.isArray(options)) for (const option of options) inspect(option, path, errors, input, true);
  }
}

it('在原文行号报告行内和多行调用中的过期名称、错误参数及无效 JSON', () => {
  const guide = [
    '示例 `{"name":"view_action","args":{"actionName":"demo.removed"}}`',
    '```json',
    '{"name":"demo.read","args":{"rows":[{"extra":1}]}}',
    '```',
    '`{"name":"demo.removed"}` 和 `{"name":}`',
    '`{"name":"list_actions","args":{"query":"^missing"}}`',
  ].join('\r\n');
  const errors = checkGuide(guide, [{
    name: 'demo.read', title: '示例', side: 'host', idempotency: 'pure',
    args: { type: 'object', properties: { rows: { type: 'array', items: { type: 'object', properties: {} } } } },
  }]);
  expect(errors).toEqual([
    expect.stringContaining('mdx:1 view_action 找不到 demo.removed'),
    expect.stringContaining('mdx:2 demo.read args.rows[0].extra'),
    expect.stringContaining('mdx:5 未注册的动作 demo.removed'),
    expect.stringContaining('mdx:5 SyntaxError'),
    expect.stringContaining('mdx:6 list_actions'),
  ]);
});

it('核心、客户端、应用及 provider 的动作使用一致的字段名、完整嵌套参数和可调用示例', async () => {
  const noop = () => {};
  const services = new Map<string, unknown>([
    ['webServer', { register: () => noop }], ['tools', { register: () => noop }],
  ]);
  const cleanups: Array<() => void> = [];
  const ctx = {
    get: (name: string) => services.get(name),
    provide: (name: string, service: unknown) => services.set(name, service),
    on: () => noop,
    effect(fn: () => void | (() => void)) {
      const off = fn();
      if (off) cleanups.push(off);
    },
    inject(deps: string[], fn: (context: unknown) => void) {
      if (deps.every(key => services.has(key))) fn(ctx);
      return { dispose: noop };
    },
  };
  try {
    apply(ctx as never);
    const actions = createActionRegistry();
    for (const [file, method, kind] of factories) {
      const factory = (await import(resolve(root, file)))[method];
      if (kind === 'chart') factory({ actions });
      else if (kind === 'one') actions.register(factory(noop));
      else if (kind === 'array') factory({}).forEach((entry: InvestAction) => actions.register({ ...entry, side: entry.side ?? 'client' }));
      else factory(actions, {});
    }
    const host = services.get('investActions') as typeof actions;
    const all = [...host.list(), ...actions.list()];
    expect(new Set(all.map(item => item.name)).size).toBe(all.length);
    const documented = readFileSync(resolve(root, 'apps/docs/content/actions.mdx'), 'utf8');
    const names = Array.from(documented.matchAll(/^\| `([^`]+)` \| (?:host|client) \|/gm), match => match[1]);
    expect(names.length).toBeGreaterThan(0);
    expect(all.map(item => item.name)).toEqual(expect.arrayContaining(names));
    const guide = readFileSync(resolve(root, 'apps/docs/content/invest-action.mdx'), 'utf8');
    expect(checkGuide(guide, all)).toEqual([]);
    const errors: string[] = [];
    for (const [name, schema] of Object.entries(META_ACTION_ARGS)) {
      inspect(schema, name + '.args', errors, true);
    }
    for (const action of all) {
      if (/symbol/i.test(action.name)) errors.push(action.name);
      inspect(action.args, action.name + '.args', errors, true);
      inspect(action.returns, action.name + '.returns', errors, false);
      for (const example of action.examples ?? []) {
        const error = validateArgs(action.args, example, action.name);
        if (error) errors.push(action.name + ' ' + error);
      }
    }
    expect(errors).toEqual([]);

    // 检查同一个批次内不同的分支，配置项的动态键不应影响操作层的严格校验。
    const canvas = actions.get('canvas.apply_ops')!;
    const batch = (operation: object) => validateArgs(canvas.args, {
      canvasSlug: 'demo',
      operations: [{ operationType: 'add_card', cardType: 'text', config: { color: 'red' } }, operation],
    }, canvas.name);
    expect(batch({ operationType: 'move_card', cardId: 'c', x: 1, y: 2 })).toBeUndefined();
    expect(batch({ operationType: 'move_card', cardId: 'c', x: 1 })).toMatch(/operations\[1\].*y/);
    expect(batch({ operationType: 'remove_card', cardId: 'c', x: 1 })).toContain('operations[1].x');
    const allocation = host.get('allocation.replace')!;
    expect(validateArgs(allocation.args, {
      allocations: [{ accountId: 'a', strategyId: 's', share: 1, instrument: { venue: 'v', market: 'm' } }],
      baseRevision: 0,
    }, allocation.name)).toMatch(/allocations\[0\].instrument.*ticker/);
  } finally {
    for (const cleanup of cleanups.reverse()) cleanup();
  }
}, 30_000);
