/**
 * 把 `cases.ts` 的每个状态渲染成静态 HTML，供 `chat-states.spec.ts` 逐页截图。
 * 与 scripts/e2e/chat-case-fixtures.mjs 同一做法：esbuild 打包真实的 ChatView。
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..', '..', '..');
const outDir = join(root, 'artifacts', 'e2e', 'executor-session-ui', 'html');
const entry = join(root, '.tmp', 'executor-session-ui-entry.ts');
const bundle = join(root, '.tmp', 'executor-session-ui-renderer.cjs');
const esbuild = createRequire(join(root, 'packages', 'dsh-invest', 'package.json'))('esbuild');
// esbuild 按入口文件的目录解析 import，绝对路径在 Windows 上会带上盘符。
const casesImport = relative(join(root, '.tmp'), join(here, 'cases.ts')).split('\\').join('/');

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
mkdirSync(join(root, '.tmp'), { recursive: true });
writeFileSync(entry, `
import { writeFileSync } from 'node:fs';
import { UI_CASES, renderCaseDocument } from ${JSON.stringify(casesImport.startsWith('.') ? casesImport : `./${casesImport}`)};
const out = process.env.UI_CASES_OUT;
for (const testCase of UI_CASES) writeFileSync(out + '/' + testCase.id + '.html', renderCaseDocument(testCase));
writeFileSync(out + '/manifest.json', JSON.stringify(UI_CASES.map(({ id, label, group, mode, expectKind, expectText, expectNotText, expectCount }) => ({ id, label, group, mode: mode ?? 'balanced', expectKind: expectKind ?? null, expectText, expectNotText: expectNotText ?? [], expectCount: expectCount ?? null }))));
`);

esbuild.buildSync({
  entryPoints: [entry],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  // `@deepseek-ai/dsh-client-ui-primitives` 的 lib 引用了 KaTeX 样式与字体；
  // 静态图册没有 Vite 管这些资源，字体内联进产物，页面才能离线打开。
  loader: { '.ts': 'ts', '.tsx': 'tsx', '.woff': 'dataurl', '.woff2': 'dataurl', '.ttf': 'dataurl' },
  outfile: bundle,
});
execFileSync(process.execPath, [bundle], { cwd: root, env: { ...process.env, UI_CASES_OUT: outDir }, stdio: 'pipe' });
console.log(outDir);
