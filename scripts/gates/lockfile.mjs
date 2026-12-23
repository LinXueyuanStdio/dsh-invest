#!/usr/bin/env node
/**
 * 锁文件门禁：`package.json` / `pnpm-workspace.yaml` 改了，`pnpm-lock.yaml` 要跟上。
 *
 * 与 CI 的 `pnpm install --frozen-lockfile` 同一条判据，但不碰 node_modules。
 * 先离线跑（快）；离线拿不到 registry 元数据时再联网跑一次。
 *
 * 用法：`pnpm run check:lockfile`。`.githooks/pre-commit` 在清单或锁文件被暂存时调用它。
 */
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pnpmCommand } from '../release/process.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const COMMON = ['install', '--lockfile-only', '--frozen-lockfile', '--ignore-scripts'];
const ENV = { ...process.env, CI: 'true', NO_UPDATE_NOTIFIER: '1' };

function run(extra) {
  const [command, ...prefix] = pnpmCommand();
  return spawnSync(command, [...prefix, ...COMMON, ...extra], { cwd: ROOT, env: ENV, stdio: 'inherit' });
}

if (run(['--offline']).status === 0) {
  console.log('pnpm-lock.yaml 与清单一致。');
  process.exit(0);
}

console.log('离线检查没能完成，联网再试一次…');
if (run([]).status === 0) {
  console.log('pnpm-lock.yaml 与清单一致。');
  process.exit(0);
}

console.error('pnpm-lock.yaml 与 package.json / pnpm-workspace.yaml 不一致。');
console.error('运行 `pnpm install`，把更新后的 pnpm-lock.yaml 一起提交。');
process.exit(1);
