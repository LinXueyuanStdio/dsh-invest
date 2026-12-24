/** 把当前源码打成下一补丁版本的工作台与核心包，供 Windows 安装验证使用。 */
import { execFileSync } from 'node:child_process';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';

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
function rewriteWorkspaceSpecs(manifest, versions) {
  for (const section of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
    const deps = manifest[section];
    if (deps === undefined) continue;
    for (const [name, spec] of Object.entries(deps)) {
      if (typeof spec !== 'string' || !spec.startsWith('workspace:')) continue;
      const version = versions.get(name);
      if (version === undefined) throw new Error(`没有 workspace 包版本：${name}`);
      if (spec === 'workspace:*') deps[name] = version;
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
  rewriteWorkspaceSpecs(manifest, versions);
  await writeFile(join(temp, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  execFileSync(npm, ['pack', '--pack-destination', destination], {
    cwd: temp,
    stdio: 'ignore',
    shell: process.platform === 'win32',
  });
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
  const coreManifest = JSON.parse(await readFile(join(root, 'packages', 'dsh-invest', 'package.json'), 'utf8'));
  const workbenchManifest = JSON.parse(await readFile(join(root, 'apps', 'dsh-invest-workbench', 'package.json'), 'utf8'));
  coreManifest.version = nextPatch(coreManifest.version);
  workbenchManifest.version = nextPatch(workbenchManifest.version);
  versions.set('dsh-invest', coreManifest.version);
  versions.set('dsh-invest-workbench', workbenchManifest.version);

  await mkdir(out, { recursive: true });
  const coreTarball = await packOne(join(root, 'packages', 'dsh-invest'), out, coreManifest, versions);
  const appWorldDir = join(root, 'apps', 'dsh-invest-app-world');
  if (workbenchManifest.dependencies['dsh-invest-app-world'] !== undefined) {
    const appWorldManifest = JSON.parse(await readFile(join(appWorldDir, 'package.json'), 'utf8'));
    const appWorldTarball = await packOne(appWorldDir, out, appWorldManifest, versions);
    workbenchManifest.dependencies['dsh-invest-app-world'] = `file:${appWorldTarball.split(sep).join('/')}`;
  }
  // 工作台 tarball 依赖同批打出的核心 tarball；Registry 上还没有这个补丁版本。
  workbenchManifest.dependencies['dsh-invest'] = `file:${coreTarball.split(sep).join('/')}`;
  const workbenchTarball = await packOne(join(root, 'apps', 'dsh-invest-workbench'), out, workbenchManifest, versions);
  return { coreTarball, workbenchTarball, coreVersion: coreManifest.version, workbenchVersion: workbenchManifest.version };
}
