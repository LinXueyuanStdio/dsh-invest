// 在暂存区的副本上生成参考页，避免把 git add -p 留下的源码写进本次提交。
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const git = (args, options) => execFileSync('git', args, { cwd: root, ...options });
const run = (script, cwd) => execFileSync(process.execPath, [script], { cwd, stdio: 'inherit' });

function stagePages(snapshot) {
  // content 没有从暂存区复制过来，只有本次生成的页面。
  const content = 'apps/docs/content';
  const pages = readdirSync(join(snapshot, content)).map(name => content + '/' + name);
  const tracked = new Set(git(['ls-files', '-z', '--', ...pages]).toString().split('\0'));
  const changed = [];
  for (const file of pages) {
    const generated = readFileSync(join(snapshot, file));
    const staged = tracked.has(file) ? git(['show', ':' + file]) : undefined;
    if (staged?.equals(generated)) continue;

    const target = join(root, file);
    const current = existsSync(target) ? readFileSync(target) : undefined;
    const clean = staged ? current?.equals(staged) : !current;
    if (!clean && !current?.equals(generated)) {
      console.error(file + ' 有未暂存的改动，请先处理后再提交。参考页未更新。');
      process.exitCode = 1;
      return;
    }
    changed.push(file);
  }

  if (!changed.length) return;
  for (const file of changed) copyFileSync(join(snapshot, file), join(root, file));
  git(['add', '--', ...changed]);
  console.log('已同步并暂存参考页', ...changed);
}

mkdirSync(join(root, '.tmp'), { recursive: true });
const snapshot = mkdtempSync(join(root, '.tmp/docs-index-'));
try {
  const input = git(['ls-files', '-z', '--',
    'apps/docs/scripts/gen-reference.mjs',
    'scripts/release/workspace.mjs', 'scripts/action-registry.ts', 'pnpm-workspace.yaml',
    ...['apps', 'packages', 'strategies', 'integrations'].flatMap(dir => [
      ':(glob)' + dir + '/**/package.json', ':(glob)' + dir + '/**/locale/zh.json',
    ]),
    'packages/*/src/*', 'apps/*/src/*', 'packages/dsh-invest/scripts',
    'integrations/*/src/*',
  ]);
  git(['checkout-index', '--prefix=' + snapshot + '/', '-z', '--stdin'], { input });

  // 干净安装后 shared 还没有 lib。核心动作和 provider 的注册函数都要能解析包依赖。
  if (!existsSync(join(root, 'packages/dsh-invest-shared/lib/index.js'))) {
    run('packages/dsh-invest-shared/scripts/build.mjs', root);
  }
  // pnpm 的相对链接指向根 node_modules/.pnpm。暂存副本也要保留这个层级和内部包依赖。
  const directories = ['.', ...input.toString().split('\0')
    .filter(file => file.endsWith('/package.json')).map(file => dirname(file))];
  for (const directory of directories) {
    const modules = join(directory, 'node_modules');
    if (existsSync(join(root, modules))) {
      symlinkSync(join(root, modules), join(snapshot, modules), 'junction');
    }
  }

  run('packages/dsh-invest/scripts/generate-route-index.mjs', snapshot);
  run('apps/docs/scripts/gen-reference.mjs', snapshot);

  stagePages(snapshot);
} finally {
  rmSync(snapshot, { recursive: true, force: true });
}
