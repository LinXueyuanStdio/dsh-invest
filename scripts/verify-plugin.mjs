/**
 * 包可用性验证(发布前必跑,与 `scripts/verify.mjs` 分工不同)。
 *
 * `verify.mjs` 回答「代码接对了没有」(行为);本脚本回答
 * **「用户 `npm i` 之后装得上、加载得起来吗」**(包装)。两者都要过才能发布:
 * 行为全对但 `files` 漏了入口,用户装到的是一个加载不了的包。
 *
 * 四组判据:
 *  1. **清单自洽** —— `main` / `exports` / `dsh.bundle.patch` 指向的文件真的存在;
 *  2. **宿主契约** —— `lib/client.js` 的 ModuleLoader id == 包名(Desktop 就是这么校验的),
 *     且 `cordis.patch.yml` 指向本包;
 *  3. **运行时依赖已声明** —— 两个产物里的**外部** import/require 都在
 *     dependencies/peerDependencies 里。这条抓的正是「本地 node_modules 齐全、
 *     用户机器上却加载失败」;
 *  4. **打包内容** —— `npm pack` 的清单完整(两个入口 + patch + 图标 + 文档),
 *     且**不含** sourcemap 与源码(map 内嵌全部源码,只该留在本机)。
 * @module dsh-invest/scripts/verify-plugin
 */

import { readFile, readdir, stat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { builtinModules } from 'node:module';

const failures = [];

/**
 * 记录一条断言结果。
 * @param ok - 是否通过。
 * @param label - 断言的可读描述。
 * @param detail - 失败时的现场。
 */
function check(ok, label, detail = '') {
  if (ok) {
    console.log(`  ✓ ${label}`);
    return;
  }
  console.error(`  ✗ ${label}${detail === '' ? '' : ` —— ${detail}`}`);
  failures.push(label);
}

/** 文件存在且是普通文件。 */
async function exists(path) {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

const pkg = JSON.parse(await readFile('package.json', 'utf8'));

// ---------- 1) 清单自洽 ----------

console.log('清单自洽:');
check(await exists(pkg.main), `main 指向的文件存在(${pkg.main})`);
for (const [key, target] of Object.entries(pkg.exports ?? {})) {
  if (typeof target !== 'string') continue;
  // 通配导出(`./locale/*.json`)没有可 stat 的字面量目标,改由下面的 locale 检查覆盖。
  if (key.includes('*') || target.includes('*')) continue;
  check(await exists(target), `exports["${key}"] 指向的文件存在(${target})`);
}
const patchPath = pkg.dsh?.bundle?.patch;
check(typeof patchPath === 'string', '声明了 dsh.bundle.patch', String(patchPath));
if (typeof patchPath === 'string') {
  check(await exists(patchPath), `bundle patch 文件存在(${patchPath})`);
}
check(pkg.dsh?.client?.platform === 'web', '声明了 dsh.client.platform = web', String(pkg.dsh?.client?.platform));
check(
  pkg.exports?.['./client'] !== undefined,
  '声明了 exports["./client"] —— 缺了它 client-modules 会拒绝这份 dsh.client 声明',
);

/*
 * 插件展示元数据。
 *
 * `icon` 必须是真文件:插件管理页读的是 manifest 的 `icon` 字段(而不是「包根有个
 * icon.svg」这个巧合),所以文件在、字段没写,界面上就是没有图标。
 * 256 KiB 上限来自 harness 的 manifest 契约(`DshPackageManifest.icon`)。
 */
const iconPath = pkg.icon;
check(typeof iconPath === 'string' && iconPath !== '', '声明了 icon 字段(插件管理页据此显示图标)', String(iconPath));
if (typeof iconPath === 'string' && iconPath !== '') {
  check(await exists(iconPath), `icon 指向的文件存在(${iconPath})`);
  try {
    const size = (await stat(iconPath)).size;
    check(size > 0 && size <= 256 * 1024, 'icon 非空且不超过 256 KiB', `${size} bytes`);
  } catch {
    check(false, 'icon 体积可读', iconPath);
  }
}

/*
 * locale 字典。
 *
 * harness 的 `dictionariesOf` 会 `readdirSync(locale/)`,然后**逐个走 exports map**
 * 解析每个 `.json`。于是两种失败都会当场炸掉元数据读取:文件在但没导出;或
 * 导出了但文件名不是语言 id。英文是锚点,缺了整块元数据都不读。
 */
console.log('locale 字典:');
let localeFiles = [];
try {
  localeFiles = (await readdir('locale')).filter((one) => one.endsWith('.json')).sort();
} catch {
  check(false, 'locale/ 目录存在', 'locale/');
}
check(localeFiles.includes('en.json'), 'locale/en.json 存在(harness 的元数据锚点)', localeFiles.join(', '));
for (const file of localeFiles) {
  const exported = pkg.exports?.['./locale/*.json'] !== undefined;
  check(exported, `locale/${file} 通过 exports["./locale/*.json"] 可解析(否则元数据读取会抛错)`);
  const language = file.slice(0, -5);
  check(/^[A-Za-z][A-Za-z0-9-]*$/.test(language), `locale/${file} 的文件名是语言 id`, language);
  try {
    const parsed = JSON.parse(await readFile(`locale/${file}`, 'utf8'));
    const meta = parsed?.meta ?? {};
    const blank = ['title', 'description'].filter((key) => key in meta
      && (typeof meta[key] !== 'string' || meta[key].trim() === ''));
    check(blank.length === 0, `locale/${file} 的 meta 字段非空(harness 对空串直接抛错)`, blank.join(', '));
  } catch (error) {
    check(false, `locale/${file} 是合法 JSON`, String(error).slice(0, 200));
  }
}


// ---------- 2) 宿主契约 ----------

console.log('宿主契约:');
const clientJs = await readFile('lib/client.js', 'utf8');
const expectedId = `window.__ModuleLoader__.load({ id: ${JSON.stringify(pkg.name)},`;
check(clientJs.startsWith(expectedId), `lib/client.js 的 ModuleLoader id 等于包名(${pkg.name})`);

const patch = await readFile(patchPath, 'utf8');
check(patch.includes(pkg.name), `cordis.patch.yml 里出现包名(${pkg.name})`);
// insert 行的 name 必须是完整包名(未加 scope 时就是包名本身)。
check(
  new RegExp(`name:\\s*['"]?${pkg.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]?\\s*$`, 'm').test(patch),
  'cordis.patch.yml 的 insert 行 name 是完整包名',
);

// ---------- 3) 运行时依赖已声明 ----------

console.log('运行时依赖:');
const hostJs = await readFile(pkg.main, 'utf8');
/** 从产物里抽出外部模块请求(相对路径与 node 内置不算)。 */
function externalsOf(source) {
  const out = new Set();
  for (const m of source.matchAll(/(?:require\(|from\s+)["']([^"']+)["']/g)) {
    const spec = m[1];
    if (spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('node:')) continue;
    if (builtinModules.includes(spec)) continue;
    out.add(spec);
  }
  return [...out];
}
const declared = new Set([
  ...Object.keys(pkg.dependencies ?? {}),
  ...Object.keys(pkg.peerDependencies ?? {}),
]);
/** 判据要认子路径:`react/jsx-runtime` 由 `react` 这条声明覆盖。 */
function isDeclared(spec) {
  if (declared.has(spec)) return true;
  const parts = spec.split('/');
  const root = spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
  return declared.has(root);
}
for (const [file, source] of [[pkg.main, hostJs], ['lib/client.js', clientJs]]) {
  const externals = externalsOf(source);
  const undeclared = externals.filter((one) => !isDeclared(one));
  check(
    undeclared.length === 0,
    `${file} 的外部依赖都在 dependencies/peerDependencies 里` +
      (externals.length === 0 ? '(产物零外部依赖)' : `(${externals.join(', ')})`),
    undeclared.join(', '),
  );
}
// react 必须是 external:打进产物会让浏览器里出现第二个 React 实例,hooks 直接抛错。
check(
  clientJs.includes('require("react")'),
  'lib/client.js 里 react 保持为外部 require(没有被打进产物)',
);

// ---------- 4) 打包内容 ----------

console.log('打包内容:');
let pack = null;
try {
  // 必须显式走公开源:本机 npm 配置可能是镜像,而 `npm pack` 在镜像上会做多余的
  // 注册表探测(慢且可能在离线时失败)。pack 本身不需要网络,但 --registry 让它确定。
  const raw = execFileSync('npm', ['pack', '--dry-run', '--json', '--registry=https://registry.npmjs.org/'], {
    encoding: 'utf8', maxBuffer: 16 << 20,
  });
  pack = JSON.parse(raw)[0];
} catch (error) {
  check(false, 'npm pack --dry-run --json 能跑通', String(error).slice(0, 300));
}
if (pack !== null && pack !== undefined) {
  /*
   * 路径要**归一化**再比:`npm pack` 的清单里没有 `./` 前缀,而 package.json 的
   * `main` / `exports` / `dsh.bundle.patch` 常常写成 `./x`。不归一化就会报出
   * 「包里缺 ./cordis.patch.yml」这种**假缺陷** —— 本脚本第一版就踩了这个,
   * 而假缺陷比没有检查更糟:它会教人忽略这条闸门。
   */
  const norm = (one) => one.replace(/^\.\//, '');
  const files = (pack.files ?? []).map((one) => norm(one.path));
  const required = [
    norm(pkg.main),
    'lib/client.js',
    norm(patchPath),
    'package.json',
    'README.md',
    'LICENSE',
    'CHANGELOG.md',
    'THIRD-PARTY-NOTICES.md',
    norm(iconPath),
    ...localeFiles.map((one) => `locale/${one}`),
  ];
  for (const one of required) {
    check(files.includes(one), `包里含 ${one}`);
  }
  /*
   * sourcemap 与源码**不进包**是刻意的:
   *  · map 里内嵌全部源码(`sourcesContent`),发出去等于把源码又发了一份;
   *  · `src/**` 不是运行所需的,`files` 白名单必须挡住它。
   * 这两条都是「多发了什么」,不是「少发了什么」——一样是缺陷(体积与源码泄漏)。
   */
  const leaked = files.filter((one) => one.endsWith('.map') || one.startsWith('src/') || one.startsWith('scripts/'));
  check(leaked.length === 0, '包里不含 sourcemap 与源码', leaked.join(', '));
  check(typeof pack.size === 'number' && pack.size > 0, '包体积可读', String(pack.size));
  check(
    typeof pack.entryCount === 'number' && pack.entryCount === files.length,
    'entryCount 与文件清单一致',
    `${pack.entryCount} vs ${files.length}`,
  );
  console.log(`  · 包内容 ${files.length} 个文件,${Math.round((pack.size ?? 0) / 1024)}KB`);
}

// ---------- 5) 仓库级文档在场 ----------
// 这些不进包(除 README/LICENSE),但它们是这个仓库对外的承诺,缺了要显式报出来。

console.log('文档:');
for (const doc of [
  'README.md',
  'README.en.md',
  'CONTRIBUTING.md',
  'CHANGELOG.md',
  'LICENSE',
  'THIRD-PARTY-NOTICES.md',
  'AGENTS.md',
  'COMPATIBILITY.md',
]) {
  check(await exists(doc), `${doc} 存在`);
}

// ---------- 结论 ----------

if (failures.length > 0) {
  console.error(`\ndsh-invest: 包可用性验证失败 ${failures.length} 项。`);
  process.exit(1);
}
console.log('\ndsh-invest: 包可用性验证通过(清单 / 宿主契约 / 依赖声明 / 打包内容 / 文档)。');
