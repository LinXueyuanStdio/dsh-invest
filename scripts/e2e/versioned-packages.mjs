/** 把当前源码打成下一补丁版本的工作台与核心包，供三平台安装验证使用。 */
import { execFileSync } from 'node:child_process';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { corePeerRange } from '../release/core-peer.mjs';

/** @param {string} version */
function nextPatch(version) {
  const parts = version.split('.');
  const patch = Number(parts.at(-1));
  if (!Number.isInteger(patch)) throw new Error(`无法从 ${version} 推下一个版本`);
  return [...parts.slice(0, -1), String(patch + 1)].join('.');
}

/**
 * 把 temp 清单里的 workspace 依赖换成本次版本号。
 * @param {Record<string, any>} manifest
 * @param {ReadonlyMap<string, string>} versions
 */
export function rewriteWorkspaceSpecs(manifest, versions) {
  for (const section of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
    const deps = manifest[section];
    if (deps === undefined) continue;
    for (const [name, spec] of Object.entries(deps)) {
      if (typeof spec !== 'string' || !spec.startsWith('workspace:')) continue;
      const version = versions.get(name);
      if (version === undefined) throw new Error(`没有 workspace 包版本：${name}`);
      if (section === 'peerDependencies' && name === 'dsh-invest') {
        const range = corePeerRange(spec, version);
        if (!range) throw new Error(`核心 peer 未声明兼容版本：${spec}`);
        deps[name] = range;
      } else if (spec === 'workspace:*') deps[name] = version;
      else if (spec === 'workspace:^') deps[name] = `^${version}`;
      else if (spec === 'workspace:~') deps[name] = `~${version}`;
      else throw new Error(`不认识的 workspace 协议：${name} ${spec}`);
    }
  }
}

/**
 * 复制一个 workspace 包、改版本与 workspace 协议，再用 npm pack 产出正式 tarball。
 * @param {string} source
 * @param {string} destination
 * @param {Record<string, any>} manifest
 * @param {ReadonlyMap<string, string>} versions
 */
async function packOne(source, destination, manifest, versions) {
  const temp = join(destination, `source-${manifest.name}`);
  await rm(temp, { recursive: true, force: true });
  await cp(source, temp, {
    recursive: true,
    filter: (path) => !path.split(sep).includes('node_modules'),
  });
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const options = { cwd: temp, stdio: ['ignore', 'ignore', 'pipe'], shell: process.platform === 'win32' };
  // prepack 校验源码清单（例如 telemetry 要求核心 peer 仍用 workspace:）。
  // 与 pnpm pack 一样，先校验，再生成安装用清单，打包时不重复执行。
  if (manifest.scripts?.prepack) execFileSync(npm, ['run', 'prepack'], options);
  rewriteWorkspaceSpecs(manifest, versions);
  await writeFile(join(temp, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  execFileSync(npm, ['pack', '--ignore-scripts', '--pack-destination', destination], options);
  const filename = `${manifest.name.replace(/^@/u, '').replace('/', '-')}-${manifest.version}.tgz`;
  return join(destination, filename);
}

/**
 * @param {string} root - 仓库根目录。
 * @param {string} destination - tarball 输出目录。
 * @returns {Promise<{coreTarball: string, workbenchTarball: string, coreVersion: string, workbenchVersion: string}>}
 */
export async function packVersionedWorkbench(root, destination) {
  const out = resolve(destination);
  const listed = JSON.parse(execFileSync('pnpm', ['-r', 'list', '--depth', '-1', '--json'], {
    cwd: root,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    maxBuffer: 32 * 1024 * 1024,
  }));
  const versions = new Map(listed.filter((item) => item.name !== undefined && item.version !== undefined)
    .map((item) => [item.name, item.version]));
  const sources = new Map(listed.map((item) => [item.name, item.path]));
  const coreVersion = nextPatch(versions.get('dsh-invest'));
  const workbenchVersion = nextPatch(versions.get('dsh-invest-workbench'));
  versions.set('dsh-invest', coreVersion);
  versions.set('dsh-invest-workbench', workbenchVersion);

  await mkdir(out, { recursive: true });
  // 发布前，provider 和它们依赖的共享包也可能尚未上架。只递归打运行期依赖，
  // peer / dev 仍按 workspace 版本写范围，避免把核心的开发依赖装进 profile。
  const tarballs = new Map();
  const packing = new Set();
  async function pack(name) {
    if (tarballs.has(name)) return tarballs.get(name);
    if (packing.has(name)) throw new Error(`工作台运行期依赖成环：${name}`);
    packing.add(name);
    const source = sources.get(name);
    if (!source) throw new Error(`没有 workspace 包：${name}`);
    const manifest = JSON.parse(await readFile(join(source, 'package.json'), 'utf8'));
    manifest.version = versions.get(name);
    for (const deps of [manifest.dependencies, manifest.optionalDependencies]) {
      for (const [dep, spec] of Object.entries(deps ?? {})) {
        if (!spec.startsWith('workspace:')) continue;
        const tarball = await pack(dep);
        deps[dep] = `file:${tarball.split(sep).join('/')}`;
      }
    }
    const tarball = await packOne(source, out, manifest, versions);
    tarballs.set(name, tarball);
    packing.delete(name);
    return tarball;
  }
  const workbenchTarball = await pack('dsh-invest-workbench');
  return { coreTarball: tarballs.get('dsh-invest'), workbenchTarball, coreVersion, workbenchVersion };
}
