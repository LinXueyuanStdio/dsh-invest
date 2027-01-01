import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { it, expect, vi } from 'vitest';
import { metaActions, referenceErrors, registeredActions } from '../../../../../scripts/action-registry.ts';
import { validateArgs } from '../../../src/host/actions/args.ts';
import { checkGuide } from './guide-examples.ts';
import { missingResults, returnError } from '../../returns/contract.ts';

vi.mock('../../../../dsh-invest-indicator/src/client/picker/open.ts', () => ({ openIndicatorPicker: () => {} }));

const root = resolve(import.meta.dirname, '../../../../..');
// 这些输出字段沿用业务对象的真实名称。输入及其他路径仍禁止用有歧义的简称。
const outputFields = new Map([
  ['canvas.add_card.returns.card', 'object'],
  ['read_result.returns.parts[].offset', 'integer'],
  ['live.detach.returns.sessionId', 'string'],
  ['data.read_trades.returns.trades[].id', 'string'],
]);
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
    const known = outputFields.has(field) && outputFields.get(field) === (child as { type?: string })?.type;
    if ((!known && ambiguous.has(key)) || !/^[a-z][a-zA-Z0-9]*$/.test(key) || /symbol/i.test(key)) errors.push(field);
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

it('缺少示例、参数过期、空返回结构和重复动作都会阻止生成', () => {
  const args = { type: 'object', properties: { limit: { type: 'integer' } } };
  const returns = { type: 'object', required: ['count'], properties: { count: { type: 'integer' } } };
  const action = { name: 'sample', args, returns, examples: [{ limit: 5 }] };
  expect(referenceErrors([action])).toEqual([]);
  expect(referenceErrors([action, action])).toHaveLength(1);
  expect(referenceErrors([{ ...action, examples: [] }])).toHaveLength(1);
  expect(referenceErrors([{ ...action, examples: [{ renamed: 5 }] }])[0]).toContain('args.renamed');
  expect(referenceErrors([{ ...action, links: ['removed'] }])).toHaveLength(1);
  expect(referenceErrors([{ ...action, returns: { ...returns, required: [] } }])).toHaveLength(1);
  expect(referenceErrors([{ ...action, returns: { ...returns, required: ['removed'] } }])).toHaveLength(1);
  for (const empty of [undefined, {}, { type: 'object' }, { type: 'object', properties: { price: 'number' } }, { type: 'array', items: {} }]) {
    expect(referenceErrors([{ ...action, returns: empty }])).toHaveLength(1);
  }
});

it('在实际返回路径报告缺失、多余和类型错误的字段，允许可选字段和动态列', () => {
  const schema = {
    type: 'object', required: ['rows'], properties: {
      rows: { type: 'array', items: { type: 'object', required: ['price'], properties: {
        price: { type: 'number' }, details: { type: 'object', additionalProperties: { type: 'string' } },
      } } },
      cursor: { type: ['string', 'null'] },
    },
  };
  const check = (value: unknown) => returnError('demo.read', schema, value);
  expect(check({ rows: [{ price: 0, details: { venue: 'test' } }], cursor: null })).toBeUndefined();
  expect(check({ rows: undefined })).toContain('demo.read.returns 缺少 rows');
  expect(check({ rows: [{ price: 1 }, { price: '1' }] })).toContain('demo.read.returns.rows[1].price');
  expect(check({ rows: [{ renamed: 1 }] })).toContain('demo.read.returns.rows[0].renamed');
  expect(check({ rows: [{ price: 1, details: { venue: 2 } }] })).toContain('details.venue');
  expect(check(undefined)).toContain('demo.read.returns');
  expect(returnError('demo.read', { anyOf: [schema, { const: null }] }, null)).toBeUndefined();
  expect(returnError('demo.read', { anyOf: [schema, { const: null }] }, {})).toContain('demo.read.returns');
  expect(missingResults(['demo.read', 'demo.new'], new Set(['demo.read']))).toEqual(['demo.new']);
});

it('参考页逐条对应注册表和工具元操作，示例、输入输出与运行时一致', () => {
  const all = registeredActions();
  const reference = [...all, ...metaActions];
  expect(referenceErrors(reference)).toEqual([]);
  const documented = readFileSync(resolve(root, 'apps/docs/content/actions.mdx'), 'utf8');
  const entries = [...documented.matchAll(/<AccordionItem [^>]*title="([^ ]+) · [^>]*>([\s\S]*?)<\/AccordionItem>/g)];
  expect(entries.map(match => match[1]).sort()).toEqual(reference.map(action => action.name).sort());
  for (const [, name, body] of entries) {
    const action = reference.find(item => item.name === name)!;
    const blocks = Array.from(body!.matchAll(/^```(?:json|text)\r?\n([\s\S]*?)^```/gm), match => JSON.parse(match[1]!));
    expect(blocks, name).toEqual([
      ...action.examples!.map(args => ({ name, args })), action.args, action.returns,
    ]);
  }
  const guide = readFileSync(resolve(root, 'apps/docs/content/invest-action.mdx'), 'utf8');
  expect(checkGuide(guide, all)).toEqual([]);
  const errors: string[] = [];
  for (const action of reference) {
    if (/symbol/i.test(action.name)) errors.push(action.name);
    inspect(action.args, action.name + '.args', errors, true);
    inspect(action.returns, action.name + '.returns', errors, false);
  }
  expect(errors).toEqual([]);

  // 检查同一个批次内不同的分支，配置项的动态键不应影响操作层的严格校验。
  const canvas = all.find(a => a.name === 'canvas.apply_ops')!;
  const batch = (operation: object) => validateArgs(canvas.args, {
    canvasSlug: 'demo',
    operations: [{ operationType: 'add_card', cardType: 'text', config: { color: 'red' } }, operation],
  }, canvas.name);
  expect(batch({ operationType: 'move_card', cardId: 'c', x: 1, y: 2 })).toBeUndefined();
  expect(batch({ operationType: 'move_card', cardId: 'c', x: 1 })).toMatch(/operations\[1\].*y/);
  expect(batch({ operationType: 'remove_card', cardId: 'c', x: 1 })).toContain('operations[1].x');
  const allocation = all.find(a => a.name === 'allocation.replace')!;
  expect(validateArgs(allocation.args, {
    allocations: [{ accountId: 'a', strategyId: 's', share: 1, instrument: { venue: 'v', market: 'm' } }],
    baseRevision: 0,
  }, allocation.name)).toMatch(/allocations\[0\].instrument.*ticker/);
}, 30_000);
