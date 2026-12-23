#!/usr/bin/env node
/**
 * 把 `core.hooksPath` 指向 `.githooks`，让仓库的提交钩子生效。
 *
 * `pnpm install` 的 `prepare` 会跑它；也可以直接 `node scripts/install-git-hooks.mjs`。
 */
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

if (spawnSync('git', ['-C', ROOT, 'rev-parse', '--git-dir'], { stdio: 'ignore' }).status !== 0) {
  process.exit(0);
}

const result = spawnSync('git', ['-C', ROOT, 'config', 'core.hooksPath', '.githooks'], { stdio: 'inherit' });
if (result.status === 0) {
  process.exit(0);
}

console.error('设定 core.hooksPath 失败，请手动运行：git config core.hooksPath .githooks');
process.exit(1);
