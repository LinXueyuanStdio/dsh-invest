import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { globSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';

// 新插件若独立注册动作，却没把工厂接入离线注册表，不能让整组动作悄悄缺席。
function checkRegistrationSources(repo, inputs) {
  const bundled = new Set(Object.keys(inputs).map(file => resolve(repo, file)));
  const packages = new Set([...bundled].map(file => file.split(sep + 'src' + sep)[0]));
  const missing = [];
  for (const file of globSync('{apps,packages,integrations}/*/src/**/*.{ts,tsx}', { cwd: repo })) {
    const path = join(repo, file);
    if (bundled.has(path)) continue;
    const source = readFileSync(path, 'utf8');
    const usesRegistry = /['"]investActions['"]|\.agentAction\s*\(/u.test(source);
    const declaresActions = /\bidempotency\s*:\s*['"](?:pure|mutable)['"]\s*[,}]/u.test(source) && /\bside\s*:\s*['"](?:host|client)['"]/u.test(source);
    if (declaresActions || (usesRegistry && !packages.has(path.split(sep + 'src' + sep)[0]))) missing.push(file);
  }
  if (missing.length) throw Error('请将动作工厂接入 scripts/action-registry.ts：' + missing.join(', '));
}

// 直接加载 TS 注册入口，避免依赖工作区上一次构建的产物。页面只注册，不渲染。
export async function collectActions() {
  const root = resolve(import.meta.dirname, '..');
  const repo = resolve(root, '../..');
  // 提交钩子的临时目录通过 junction 复用依赖。内部包仍须使用暂存的源码。
  const alias = { 'dsh-invest/identity': join(root, 'src/identity.ts') };
  for (const file of globSync('packages/*/*/package.json', { cwd: repo })) {
    const path = join(repo, file);
    const pkg = JSON.parse(readFileSync(path, 'utf8'));
    if (!pkg.private) continue;
    for (const [key, target] of Object.entries(pkg.exports ?? {})) {
      if (target.import?.startsWith('./src/')) alias[pkg.name + key.slice(1)] = join(dirname(path), target.import);
    }
  }
  const output = await build({
    stdin: {
      contents: `import { registeredActions, metaActions, referenceErrors } from './scripts/action-registry.ts';
        const actions = [...metaActions, ...registeredActions()];
        const errors = referenceErrors(actions);
        if (errors.length) throw Error(errors.join('\\n'));
        process.stdout.write(JSON.stringify(actions));`,
      resolveDir: root,
    },
    absWorkingDir: repo, write: false, metafile: true, platform: 'node', format: 'esm', bundle: true,
    banner: { js: "import {createRequire} from 'node:module'; const require = createRequire(import.meta.url);" },
    alias,
    plugins: [{
      name: 'offline-indicator-picker',
      setup(builder) {
        builder.onResolve({ filter: /picker\/open\.ts$/ }, () => ({ path: 'picker', namespace: 'offline' }));
        builder.onLoad({ filter: /.*/, namespace: 'offline' }, () => ({
          contents: 'export function openIndicatorPicker() { throw Error("unexpected UI call"); }',
        }));
      },
    }],
  });
  checkRegistrationSources(repo, output.metafile.inputs);
  const home = mkdtempSync(join(tmpdir(), 'invest-docs-'));
  try {
    return JSON.parse(execFileSync(process.execPath, ['--input-type=module'], {
      cwd: root, input: output.outputFiles[0].contents, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, DSH_HOME: home, VITEST: 'true' },
    }));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}
