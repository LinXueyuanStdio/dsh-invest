import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readWorkspace } from '../release/workspace.mjs';

const here = fileURLToPath(import.meta.url);
const root = resolve(dirname(here), '../..');
const templates = join(root, 'templates');
const json = (value) => JSON.stringify(value, null, 2) + '\n';

const titles = {
  app: ['市场情绪', 'Market sentiment'],
  provider: ['离线示例行情', 'Offline sample quotes'],
  dataset: ['离线月度数据集', 'Offline monthly dataset'],
};

// 复用核心已有的工具版本，生成的包自行声明和安装依赖。
function manifest(core, kind, name, description) {
  const client = kind === 'app';
  const ui = '@deepseek-ai/dsh-client-ui-primitives';
  const tools = ['@types/node', 'esbuild', 'typescript', 'vitest'];
  const peers = { 'dsh-invest': 'workspace:^' + core.version };
  if (client) {
    tools.push('@types/react', '@types/react-dom', 'jsdom', 'react', 'react-dom', ui);
    Object.assign(peers, { react: '^19', 'react-dom': '^19', [ui]: '>=0.2.2-rc.1' });
  }
  const devDependencies = { 'dsh-invest': 'workspace:*' };
  for (const key of tools) {
    if (!core.devDependencies[key]) throw new Error('核心缺少依赖版本 ' + key);
    devDependencies[key] = core.devDependencies[key];
  }
  return {
    name, private: true, version: '0.1.0', description, license: 'MIT', type: 'module',
    icon: 'icon.svg', main: './lib/index.js',
    exports: {
      '.': './lib/index.js', ...(client && { './client': './lib/client.js' }),
      './locale/*.json': './locale/*.json', './package.json': './package.json',
    },
    dsh: {
      bundle: { patch: './cordis.patch.yml' },
      ...(client && { client: { platform: 'web', inject: ['dsh-invest'] } }),
    },
    files: ['lib/index.js', ...(client ? ['lib/client.js'] : []), 'locale/*.json',
      'cordis.patch.yml', 'icon.svg', 'LICENSE', 'THIRD-PARTY-NOTICES.md', 'README.md', 'CHANGELOG.md'],
    scripts: {
      build: 'node scripts/build.mjs',
      typecheck: 'tsc --noEmit -p tsconfig.json',
      test: 'vitest run',
      'verify:pack': 'node scripts/verify-pack.mjs',
      'check:all': 'pnpm run build && pnpm run typecheck && pnpm run test && pnpm run verify:pack',
    },
    peerDependencies: peers,
    devDependencies,
  };
}

async function sources(dir, files, prefix = '') {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    const key = join(prefix, entry.name);
    if (entry.isDirectory()) {
      if (!['lib', 'node_modules', 'coverage'].includes(entry.name)) await sources(path, files, key);
    } else if (entry.isFile()) {
      files.set(key, await readFile(path, 'utf8'));
    }
  }
}

export async function createPlugin(workspace, kind, slug) {
  if (!Object.hasOwn(titles, kind) || !slug || slug.length > 32 || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new Error('用法 pnpm create:<app|provider|dataset> <slug>。名称为 1–32 个小写字母、数字或单连字符，以字母开头，不能以连字符结尾。');
  }
  const app = kind === 'app';
  const name = 'dsh-invest-' + (app ? 'app-' : 'provider-') + slug;
  const parent = app ? 'apps' : 'integrations';
  const directory = parent + '/' + name;
  const members = await readWorkspace(workspace);
  if (members.some(m => m.name === name || (app && m.name === 'dsh-invest-' + slug))
      || (app && ['chart', 'trading', 'chain'].includes(slug))) {
    throw new Error('包名或导航标识已占用，请换一个名称：' + slug);
  }

  const core = members.find(m => m.name === 'dsh-invest');
  if (!core) throw new Error('找不到工作区核心包 dsh-invest');
  const [zh, en] = titles[kind];
  const files = new Map();
  await sources(join(templates, 'common'), files);
  await sources(join(templates, kind), files);
  files.set('package.json', json(manifest(core.manifest, kind, name, zh + ' · ' + en)));
  files.set('LICENSE', await readFile(join(workspace, 'LICENSE'), 'utf8'));
  for (const [lang, title] of Object.entries({ zh, en })) {
    files.set('locale/' + lang + '.json', json({ meta: { title, description: title + ' · ' + name } }));
  }

  // 先收集完整模板，再用独占 mkdir 占用目标。已有目录即使为空也不写入。
  const dest = join(workspace, directory);
  try {
    await mkdir(dest);
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error(directory + ' 已存在，未覆盖。');
    throw error;
  }
  for (const [path, text] of files) {
    const target = join(dest, path);
    await mkdir(dirname(target), { recursive: true });
    const content = text.replaceAll('__package__', name).replaceAll('__slug__', slug)
      .replaceAll('__venue__', slug.replaceAll('-', '_'));
    await writeFile(target, content, { flag: 'wx' });
  }
  return { directory, name };
}

if (resolve(process.argv[1]) === here) {
  try {
    const [, , kind, slug, ...extra] = process.argv;
    if (extra.length) throw new Error('只需指定一个插件名称。');
    const { name, directory } = await createPlugin(root, kind, slug);
    console.log([
      '已创建私有插件 ' + directory, '',
      'pnpm install',
      'pnpm --filter ' + name + ' run check:all',
      'dsh plugin --profile web add ./' + directory, '',
      '在已启用工作台的同一 profile 中加载插件。重启 DSH 并刷新页面，详见 ' + directory + '/README.md。',
    ].join('\n'));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
