/**
 * dsh-invest 双入口构建。
 *
 *   1) lib/index.js  —— host 半,ESM,node20,注册 /dsh-invest/* 路由;
 *   2) lib/client.js —— 浏览器半,CJS,包在 window.__ModuleLoader__.load 工厂里,
 *      react 与 @deepseek-ai/* 不打包,由宿主 loader 的 require 解析。
 *
 * Desktop 校验 ModuleLoader id === package.json name,故 banner 用包名。
 *
 * 构建前跑四条静态自检 —— 它们拦下的都是「esbuild 会通过、运行时才炸/静默破相」的错误:
 *   1) CSS 模板里有游离反引号 → 模板提前结束,esbuild 把 CSS 当 TS 解析并报出误导性的语法错;
 *   2) 重复选择器 → 后写的静默覆盖前者;
 *   3) 用了宿主**不存在**的主题令牌 → var() 求值失败,整条声明被丢掉(界面悄悄退化);
 *   4) TSX 里 className 用了但样式表里没有的类名 → 「结构在、样式缺」,或类名拼错。
 */
import { build } from 'esbuild';
import { mkdir, readFile, readdir, rm, stat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

/**
 * 构建时间戳:写进 host 注册日志与客户端控制台。
 *
 * 加它的直接原因:host 半不参与热重载 —— 刷新页面只换前端,于是「界面是新的、
 * host 是旧的」极难发现。把时间戳打进两边,一眼就能对照。
 */
const BUILD_STAMP = new Date().toISOString().replace('T', ' ').slice(0, 19);
const define = { __BUILD_STAMP__: JSON.stringify(BUILD_STAMP) };

/** browser 半必须保持 external 的模块:由宿主 loader 的 require 解析。 */
const CLIENT_EXTERNAL = ['react', 'react-dom', 'react-dom/*', 'react/jsx-runtime', '@deepseek-ai/*'];

/** 浏览器半的 banner/footer:把产物包成宿主 __ModuleLoader__ 认的 CJS factory。 */
const banner = [
  `window.__ModuleLoader__.load({ id: ${JSON.stringify(pkg.name)}, factory: (require) => {`,
  'var module = { exports: {} };',
  'var exports = module.exports;',
].join('\n');
const footer = '\nreturn module.exports;\n}});';

/** DSH 安装根(主题令牌的真源);可用 DSH_APP_ROOT 覆盖。 */
const DSH_APP_ROOT = process.env.DSH_APP_ROOT
  ?? '/Applications/DSH Desktop.app/Contents/Resources/app';

/**
 * 取出 CSS 模板字面量的内容(起始标记为 const CSS = 加一个反引号)。
 *
 * 刻意用 indexOf 而不是正则:正则字面量里放反引号会让这一行本身变成语法错。
 * @param source - 源文件内容。
 * @returns 模板体,或 null(文件里没有这个模板)。
 */
function cssTemplateBody(source) {
  const tick = String.fromCharCode(96);
  const startMark = `const CSS = ${tick}`;
  const start = source.indexOf(startMark);
  if (start === -1) return null;
  const end = source.lastIndexOf(`${tick};`);
  if (end <= start) return null;
  return source.slice(start + startMark.length, end);
}

/**
 * 递归列出目录里的 .ts/.tsx。
 * @param dir - 目录。
 * @returns 文件路径数组(相对仓库根)。
 */
async function listSources(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) out.push(...(await listSources(path)));
    else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) out.push(path);
  }
  return out;
}

/** CSS 模板里不能有游离反引号(注释里也不行)。 */
async function checkCssTemplate(file) {
  const body = cssTemplateBody(await readFile(file, 'utf8'));
  if (body === null) return;
  const stray = (body.match(new RegExp(String.fromCharCode(96), 'g')) ?? []).length;
  if (stray > 0) {
    console.warn(`dsh-invest: ${file} 的 CSS 模板里有 ${stray} 个游离反引号。`);
    console.warn('  模板会提前结束,esbuild 会把 CSS 当 TS 解析并报出误导性的语法错。');
    process.exitCode = 1;
  }
}

/** 同一份样式表里出现重复的顶层选择器 → 报警(后写的静默覆盖前者)。 */
async function checkDuplicateSelectors(file) {
  const body = cssTemplateBody(await readFile(file, 'utf8'));
  if (body === null) return;
  const seen = new Map();
  for (const line of body.split('\n')) {
    // 只统计顶层选择器(行首无缩进);@media/容器查询里的缩进覆盖不算
    if (/^\s/.test(line) || line.trim() === '' || line.trim().startsWith('/*')) continue;
    if (!line.includes('{') || line.includes('dup-ok')) continue;
    for (const one of line.slice(0, line.indexOf('{')).split(',')) {
      const key = one.trim();
      if (key === '' || key.startsWith('@')) continue;
      seen.set(key, (seen.get(key) ?? 0) + 1);
    }
  }
  const dups = [...seen.entries()].filter(([, n]) => n > 1);
  if (dups.length > 0) {
    console.warn('dsh-invest: 样式表里有重复选择器(后写的静默覆盖前者):');
    for (const [key, n] of dups) console.warn(`  ${key} × ${n}`);
    console.warn('  确认有意覆盖就在该行尾加 dup-ok 注释。');
    process.exitCode = 1;
  }
}

/**
 * 检查 TSX 里用到的每个**大写开头**的 JSX 标签,都能在本文件定义或导入。
 *
 * 加它的原因:esbuild **不做类型检查**,未定义的组件标识符会一路进产物,
 * 直到运行时才炸成 "X is not defined"。
 */
async function checkJsxIdentifiers() {
  const missing = [];
  for (const file of await listSources('src/client')) {
    if (!file.endsWith('.tsx') && !file.endsWith('.ts')) continue;
    const raw = await readFile(file, 'utf8');
    // 先剥注释:注释里写 <Foo> 只是说明文字,不是 JSX
    const text = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    // 只取**真正的 JSX 标签**:`<` 前面紧跟标识符字符的是泛型,不是 JSX
    const used = new Set(
      [...text.matchAll(/(^|[^A-Za-z0-9_$>])<([A-Z][A-Za-z0-9]*)/gm)].map((m) => m[2]),
    );
    if (used.size === 0) continue;
    const defined = new Set([
      ...[...text.matchAll(/(?:function|const|let|class)\s+([A-Z][A-Za-z0-9]*)/g)].map((m) => m[1]),
      ...[...text.matchAll(/import\s+([A-Z][A-Za-z0-9]*)\s*(?:,|from)/g)].map((m) => m[1]),
      ...[...text.matchAll(/import\s*\{([^}]*)\}/g)].flatMap((m) =>
        m[1].split(',').map((one) => one.trim().split(/\s+as\s+/).pop().trim()).filter(Boolean)),
    ]);
    for (const builtin of ['Fragment', 'React']) defined.add(builtin);
    for (const tag of used) if (!defined.has(tag)) missing.push(`${file}: <${tag}>`);
  }
  if (missing.length > 0) {
    console.warn('dsh-invest: 这些 JSX 标签既没在本文件定义也没导入(运行时才会炸):');
    for (const one of missing) console.warn(`  ${one}`);
    process.exitCode = 1;
  }
}

/**
 * 检查样式表里引用的每个主题令牌都是宿主**声明**过的。
 *
 * 判据必须是「声明」(`--name:`)而不是「提及」(任意出现)—— 宿主自己也在一处注释里
 * 提到过一个不存在错名;按「提及」判定会把错名收进白名单,闸门因此变成橡皮图章。
 *
 * 扫描面刻意收窄到两个真源(实测与全树扫描同为 120 个令牌,而耗时 0.05s vs 12s):
 * 主题包 `dsh-client-ui-theme` 与 native-ui 的 CSS 资产。
 */
async function checkThemeTokens() {
  const NAMESPACE_RE = '--dsw-(alias|specific|focus-ring)-[a-z0-9-]+';
  const targets = [
    `${DSH_APP_ROOT}/lib/native-ui/assets`,
    `${DSH_APP_ROOT}/node_modules/@deepseek-ai/dsh-client-ui-theme`,
  ];
  let tokenSet = new Set();
  try {
    for (const target of targets) {
      if (!(await stat(target)).isDirectory()) continue;
      const out = execFileSync('grep', ['-rhoE', '--', `${NAMESPACE_RE}[[:space:]]*:`, target], {
        encoding: 'utf8', maxBuffer: 32 << 20,
      });
      for (const line of out.split('\n')) {
        const hit = line.match(new RegExp(NAMESPACE_RE));
        if (hit !== null) tokenSet.add(hit[0]);
      }
    }
  } catch {
    console.log('dsh-invest: 读不到 DSH 安装,跳过主题令牌检查(DSH_APP_ROOT 可覆盖路径)。');
    return;
  }
  if (tokenSet.size === 0) {
    console.warn('dsh-invest: 主题令牌集为空 —— 判据不可信,跳过检查(路径或命名空间写法要重核)。');
    process.exitCode = 1;
    return;
  }
  // 判据夹具:证明「声明」判据真的抓到了宿主令牌,而且不是空的橡皮图章。
  const problems = [];
  if (!tokenSet.has('--dsw-alias-brand-primary')) {
    problems.push('正向夹具失败:--dsw-alias-brand-primary 不在令牌集里(grep 写错或宿主改名,两种情况都要人工核)。');
  }
  if (!tokenSet.has('--dsw-specific-sidebar-nav-item-active')) {
    problems.push('正向夹具失败(命名空间):--dsw-specific-sidebar-nav-item-active 不在集合里。');
  }
  if (problems.length > 0) {
    console.warn('dsh-invest: checkThemeTokens 的判据夹具失败(闸门本身不可信):');
    for (const one of problems) console.warn(`  ${one}`);
    process.exitCode = 1;
    return;
  }
  // 只扫我们自己的源码:宿主令牌的引用点全在 src/client 与 src/shared。
  const bad = [];
  for (const file of [...await listSources('src/client'), ...await listSources('src/shared')]) {
    const raw = await readFile(file, 'utf8');
    // 剥注释:注释里提到某个令牌名只是说明文字,不算使用
    const text = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const token of text.match(/--dsw-(?:alias|specific|focus-ring)-[a-z0-9-]+/g) ?? []) {
      if (!tokenSet.has(token)) bad.push(`${file}: ${token}`);
    }
  }
  if (bad.length > 0) {
    console.warn('dsh-invest: 用了宿主**不存在**的主题令牌(var() 会求值失败,整条声明被丢掉):');
    for (const one of [...new Set(bad)]) console.warn(`  ${one}`);
    process.exitCode = 1;
  } else {
    console.log(`dsh-invest: 主题令牌检查通过(宿主声明 ${tokenSet.size} 个)。`);
  }
}

/**
 * 检查 TSX 里 className 用到的类名,在样式表里都能找到规则。
 *
 * 拦的是「结构在、样式缺」:类名拼错时界面不会报错,只是那一块没有样式。
 * @param css - 样式表原文。
 */
async function checkClassCoverage(css) {
  const used = new Map();
  for (const file of await listSources('src/client')) {
    if (!file.endsWith('.tsx')) continue;
    const text = await readFile(file, 'utf8');
    for (const m of text.matchAll(/className="([^"]*)"/g)) {
      for (const token of m[1].split(/\s+/)) {
        if (!token.startsWith('dsh-invest-')) continue;
        used.set(token, file);
      }
    }
  }
  const missing = [...used.entries()]
    .filter(([token]) => !css.includes(`.${token}`))
    .map(([token, file]) => `${file}: .${token}`);
  if (missing.length > 0) {
    console.warn('dsh-invest: 这些类名在 TSX 里用了、样式表里没有规则(界面会缺样式):');
    for (const one of missing) console.warn(`  ${one}`);
    process.exitCode = 1;
  } else {
    console.log(`dsh-invest: 类名覆盖检查通过(${used.size} 个类名都有规则)。`);
  }
}

// ---------- 预构建自检 ----------

const stylesSource = await readFile('src/client/styles.ts', 'utf8');
const cssBody = cssTemplateBody(stylesSource);
if (cssBody === null || cssBody.trim() === '') {
  console.warn('dsh-invest: 读不出 src/client/styles.ts 里的 CSS 模板 —— 样式检查无法执行。');
  console.warn('  模板的起始标记必须是 const CSS = 加一个反引号。');
  process.exitCode = 1;
} else {
  await checkCssTemplate('src/client/styles.ts');
  await checkDuplicateSelectors('src/client/styles.ts');
  await checkClassCoverage(cssBody);
}
await checkJsxIdentifiers();
await checkThemeTokens();

// ---------- 构建 ----------

await rm('lib', { recursive: true, force: true });
await mkdir('lib', { recursive: true });

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'lib/index.js',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  sourcemap: true,
  // 宿主提供的服务类型/工具一律不打包(我们只用它们的类型,产物里没有对应 import)。
  external: ['@deepseek-ai/*'],
  // 默认(ascii)会把每个中文字符转成 \\uXXXX 转义:产物更大、日志里读不出中文,
  // 而且下面的产物自检按字面找阶段名会找不到。UTF-8 是这两半都安全的选择。
  charset: 'utf8',
  define,
});

await build({
  entryPoints: ['src/client/index.ts'],
  outfile: 'lib/client.js',
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: ['es2022'],
  jsx: 'automatic',
  // react / react-dom / react/jsx-runtime 是浏览器半的**平台种子模块**
  // (DSH 自己的客户端产物里就有 require("react-dom")),必须标 external。
  // @deepseek-ai/* 同理:由宿主 loader 的模块表解析。
  external: CLIENT_EXTERNAL,
  // 必须优先 CJS 入口:react 系在浏览器端由宿主以 CJS 形态种子化。
  mainFields: ['browser', 'main'],
  charset: 'utf8',
  define,
  banner: { js: banner },
  footer: { js: footer },
  /*
   * 浏览器半也带 sourcemap,而且它不只是一个本地文件:DSH 的 client-modules
   * 原生支持客户端 sourcemap(它会读 `${clientPath}.map` 并把 sourceMappingURL
   * 追加到产物上;文件不存在时视为可选、不报错)。所以浏览器 devtools 能直接
   * 看到我们的 TS 源码。
   *
   * ⚠️ map 不进 npm 包:package.json 的 files 是显式清单,里面没有 *.map。
   */
  sourcemap: true,
});

// ---------- 产物自检 ----------

const problems = [];
const indexJs = await readFile('lib/index.js', 'utf8');
const clientJs = await readFile('lib/client.js', 'utf8');
if (indexJs.trim() === '') problems.push('lib/index.js 为空');
if (clientJs.trim() === '') problems.push('lib/client.js 为空');

// Desktop 校验 ModuleLoader id === package.json name;写错就等于插件永远不注册。
const expectedBanner = `window.__ModuleLoader__.load({ id: ${JSON.stringify(pkg.name)}, factory: (require) => {`;
if (!clientJs.startsWith(expectedBanner)) {
  problems.push(`lib/client.js 的 banner id 与包名(${pkg.name})不一致 —— Desktop 会拒绝加载。`);
}
if (!clientJs.includes(footer.trim())) {
  problems.push('lib/client.js 缺少收尾的 factory footer。');
}

/*
 * 两半都必须真的带上共享阶段模型:host 少了 ⇒ /dsh-invest/stages 回空;
 * 浏览器半少了 ⇒ 界面渲染成空白。用阶段名做标记(它们只在阶段表里出现)。
 */
for (const [file, text] of [['lib/index.js', indexJs], ['lib/client.js', clientJs]]) {
  for (const marker of ['复盘', '交易']) {
    if (!text.includes(marker)) problems.push(`${file} 里缺少阶段模型标记「${marker}」`);
  }
}

// react 必须是 external(否则整份 react-dom 被打进产物,体积与版本都会失控)。
if (!clientJs.includes('require("react")')) {
  problems.push('lib/client.js 里没有 require("react") —— react 没有被标为 external?');
}

if (problems.length > 0) {
  console.warn('dsh-invest: 产物自检失败:');
  for (const one of problems) console.warn(`  ${one}`);
  process.exitCode = 1;
} else {
  const sizes = (text) => `${Math.round(Buffer.byteLength(text) / 1024)}KB`;
  console.log(
    `dsh-invest: lib/index.js (${sizes(indexJs)}) + lib/client.js (${sizes(clientJs)}) 构建完成`
    + ` (build ${BUILD_STAMP});client build id = ${pkg.name};`
    + ` 客户端 externals = ${CLIENT_EXTERNAL.join(' / ')}`,
  );
}
