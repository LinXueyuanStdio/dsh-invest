/** 跨插件检查模态入口。普通菜单、浮动面板与页面栈允许独立呈现。 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import { expect, test } from 'vitest';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const bypass = /["']aria-modal["']\s*:\s*(?:true|["']true["'])|(?:createElement|jsx[s]?)\)?\(\s*["']dialog["']|\.showModal\(|\bwindow\.(?:alert|confirm|prompt)\(|@luxalgo\/vela-ui\/dialog/;

test('浏览器半统一通过宿主 Modal 打开模态框', () => {
  const violations: string[] = [];
  for (const group of ['packages', 'packages/client', 'integrations', 'apps']) {
    const parent = join(root, group);
    for (const name of readdirSync(parent)) {
      const dir = join(parent, name, group === 'packages/client' ? 'src' : 'src/client');
      if (!existsSync(dir)) continue;
      for (const path of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
        if (!/\.tsx?$/.test(path)) continue;
        const file = join(dir, path);
        const source = readFileSync(file, 'utf8');
        if (!/aria-modal|<dialog\b|["']dialog["']|showModal|window\.(?:alert|confirm|prompt)|vela-ui\/dialog/.test(source)) continue;
        const { code } = transformSync(source, { loader: path.endsWith('tsx') ? 'tsx' : 'ts' });
        if (bypass.test(code)) violations.push(relative(root, file));
      }
    }
  }
  expect(violations).toEqual([]);
});
