/**
 * 业务订阅在 InvestDataApi 处受类型约束。再查调用表达式，覆盖结构化替身、
 * 常量、动态 id 和下层 mux key。画布的自定义订阅不属于这次迁移。
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tsxLanguage, typescriptLanguage } from '@codemirror/lang-javascript';
import { describe, expect, test } from 'vitest';
import type { ControlDatasetId } from '../../src/client/data-api.ts';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const controls = {
  'dsh-invest-home:layout': ['packages/dsh-invest-home/src/client/discover/use-layout.ts', 'LAYOUT_DATASET_ID'],
  'dsh-invest-home:rankings': ['packages/dsh-invest-home/src/client/rankings/views.ts', 'RANKING_DATASET_ID'],
} satisfies Record<ControlDatasetId, [string, string]>;

function* clients(dir: string): Generator<string> {
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, item.name);
    if (item.isDirectory()) {
      if (!['node_modules', 'lib', 'dist', 'tests', 'scripts', 'dsh-invest-canvas'].includes(item.name)
        && !item.name.startsWith('.')) yield* clients(path);
    } else if (/\/src\/client(?:\/.*)?\.tsx?$/u.test(path) && !path.endsWith('.d.ts')) yield path;
  }
}

function violations(file: string, text: string) {
  const hits: string[] = [];
  if (!/\b(?:subscribeDataset|subscribe|refresh|peek|scene)\b|kind\s*:\s*['"]dataset['"]/u.test(text)) return hits;
  const tree = (file.endsWith('.tsx') ? tsxLanguage : typescriptLanguage).parser.parse(text);
  const code = (n: { from: number; to: number }) => text.slice(n.from, n.to);
  tree.iterate({ enter(ref) {
    if (ref.name === 'BinaryExpression' && /\.scene\s*(?:\?\?|\|\|)/u.test(code(ref))) {
      hits.push('scene fallback ' + code(ref).slice(0, 90));
    }
    if (ref.name === 'ObjectExpression') {
      const fields = ref.node.getChildren('Property').map(code);
      if (fields.some(p => /^kind\s*:\s*['"]dataset['"]/u.test(p))
        && !fields.some(p => /^key\s*:/u.test(p) && /\bscene\s*:\s*true/u.test(p))) {
        hits.push('mux ' + code(ref).slice(0, 90));
      }
    }
    if (ref.name !== 'CallExpression') return;
    const call = ref.node;
    const args = call.getChild('ArgList');
    const fn = call.firstChild;
    if (!args || !fn) return;
    const name = code(fn).replace(/\s|\?/gu, '').replace(/\[['"](\w+)['"]\]/gu, '.$1').replace(/<.*>$/u, '');
    if (name.endsWith('.subscribeDataset') && file !== 'packages/dsh-invest/src/client/index.ts'
      && file !== 'packages/dsh-invest/src/client/dataset-store.ts') hits.push(code(ref).slice(0, 90));
    const method = /\.(subscribe|refresh|peek)$/u.exec(name)?.[1];
    if (!method) return;
    const face = name.slice(0, name.lastIndexOf('.'));
    if (/(^|\.)scene$/u.test(face)) return;
    const first = args.firstChild?.nextSibling;
    if (!first || first.name === 'ObjectExpression') return;
    // 适配器还订阅行情与视图等专用端口，传入结构化 query / ticker / sessionId。
    const count = args.getChildren(',').length + (args.lastChild?.prevSibling?.name === ',' ? 0 : 1);
    if (method === 'subscribe') {
      if (count < 3) return;
      if (file === 'packages/dsh-invest/src/client/detail-stream.ts' && name === 'port.subscribe') return;
      if (file === 'packages/dsh-invest/src/client/chart/contributions/market.ts' && code(first) === 'query.ticker') return;
      if (file === 'packages/dsh-invest/src/client/executor-session-live.ts' && name === 'entry.init.subscribe') return;
    } else if (count > 2 || first.name === ')' || (method === 'refresh' && count === 1
      && (first.name === 'BooleanLiteral' || name === 'ai.refresh'))) return;
    if (Object.values(controls).some(([owner, id]) => file === owner && args.firstChild?.nextSibling
      && code(args.firstChild.nextSibling) === id)) return;
    hits.push(code(ref).slice(0, 90));
  } });
  return hits;
}

describe('业务数据只走场景', () => {
  test('常量、动态参数、可选链和直接组装的 mux 订阅同样受约束', () => {
    expect(violations('example.ts', [
      'props.data?.subscribe(ID, {}, cb);', 'alias.subscribe<T>(sources[i], args, cb);',
      "api['peek'](id, params);", 'data.refresh(id);', "open({ kind: 'dataset', key: { dataset: id } });",
      'alias.peek(id);', 'alias.subscribe(query, params, cb);', 'port.subscribeDataset(id, args, via, cb);',
      'const scene = data.scene ?? data;',
    ].join('\n'))).toHaveLength(9);
  });
  test('前端只从控制面入口直订布局和榜单目录', () => {
    const hits = [];
    for (const dir of ['packages', 'apps', 'integrations']) {
      for (const path of clients(join(root, dir))) {
        const file = relative(root, path).split('\\').join('/');
        // 数据面实现负责向底层 store 分派两种身份。
        if (file === 'packages/dsh-invest/src/client/data-api.ts') continue;
        for (const hit of violations(file, readFileSync(path, 'utf8'))) hits.push(file + ' ' + hit);
      }
    }
    expect(hits).toEqual([]);
  }, 30_000);
});
