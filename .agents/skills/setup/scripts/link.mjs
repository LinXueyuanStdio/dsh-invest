/** 只连接已有检出。Windows junction 需要绝对目标，POSIX 软链接优先保留相对路径。 */
import { lstatSync, readdirSync, readFileSync, realpathSync, symlinkSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';

const skills = resolve(import.meta.dirname, '../..');
const root = resolve(skills, '../..');
const groups = {
  '--dsh': [
    'cordis-styling-nitpicking', 'dsh-ci-test-reliability', 'dsh-client-ui-ux',
    'dsh-error-handling', 'dsh-prose-standard', 'dsh-responsive-ui',
  ].map(name => join(root, 'references/deepseek-harness/.agents/skills', name)),
  '--vela': [
    ...[
      'adding-vela-indicators', 'building-vela-charts', 'extending-vela-with-plugins',
      'upgrading-vela', 'using-vela-data-providers', 'using-vela-drawing-tools',
    ].map(name => join(root, 'references/Vela/skills', name)),
    ...['theming-vela-ui', 'using-vela-ui-components', 'writing-vela-ui-components']
      .map(name => join(root, 'references/Vela/packages/vela-ui/skills', name)),
  ],
};

function validate(source) {
  const doc = readFileSync(join(source, 'SKILL.md'), 'utf8');
  const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(doc)?.[1];
  const declared = /^name:[ \t]*['"]?([a-z0-9-]+)['"]?[ \t]*\r?$/m.exec(header ?? '')?.[1];
  if (basename(source) !== declared) throw new Error('目录名与 SKILL.md 的 name 不匹配');
}

function link(source) {
  const dest = join(skills, basename(source));
  // lstat 也能看到悬空链接，不能让新安装覆盖它。
  const entry = lstatSync(dest, { throwIfNoEntry: false });
  if (entry) {
    if (!entry.isSymbolicLink() || relative(realpathSync(dest), realpathSync(source)) !== '') {
      throw new Error('已有同名目录或不同来源的链接，保留原状');
    }
    return '已连接';
  }
  if (process.platform === 'win32') symlinkSync(source, dest, 'junction');
  else symlinkSync(relative(skills, source), dest, 'dir');
  return '已创建';
}

const args = process.argv.slice(2);
const check = args.includes('--check');
const inputs = args.filter(arg => arg !== '--check');
const sources = inputs.flatMap(arg => Object.hasOwn(groups, arg) ? groups[arg] : [resolve(arg)]);
if (check && !sources.length) {
  for (const entry of readdirSync(skills, { withFileTypes: true })) {
    if (entry.isDirectory() || entry.isSymbolicLink()) sources.push(join(skills, entry.name));
  }
}
if (!sources.length) throw new Error('请传入 --check、--dsh、--vela 或含 SKILL.md 的目录');

for (const source of sources) {
  try {
    validate(source);
    const dest = join(skills, basename(source));
    if (check && relative(realpathSync(dest), realpathSync(source)) !== '') {
      throw new Error('项目入口指向不同来源');
    }
    const status = check ? '有效' : link(source);
    console.log(status, basename(source), '→', realpathSync(dest));
  } catch (error) {
    console.error(source, error.message);
    process.exitCode = 1;
  }
}
