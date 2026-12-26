/**
 * 发布闸门的覆盖面。
 *
 * `release:pack` 只打现有的 `lib/`,**不构建**;`release:order` 只按清单算顺序。
 * 所以一个包即使进了顺序表、版本也对,只要根 `build:all` 没点到它,CI 打出来的
 * tarball 里就没有 `lib/` —— 而 npm 对 `files` 里不存在的路径不报错,于是发出去的
 * 是一个装得上、但没有宿主入口的包。
 *
 * 这个洞真发生过:`dsh-invest-provider-cninfo` 进了 workspace、进了 workbench 的
 * 行与依赖,却没进根 `build:all` / `check:all`。判据不能靠人眼看清单,只能拿
 * workspace 成员反查根脚本。
 *
 * 用 node 自带的 test runner(零依赖,和发布脚本一样只读文件):
 *   node --test scripts/release/
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { readWorkspace } from './workspace.mjs';

const root = resolve(import.meta.dirname, '..', '..');

// 从实际执行的入口沿 pnpm run 展开子脚本。一次 pnpm 可以用多条 --filter。
function packagesRunning(scripts, entry, task) {
  const packages = new Set();
  const visited = new Set();
  function visit(name) {
    if (visited.has(name)) return;
    visited.add(name);
    for (const command of (scripts[name] ?? '').split('&&')) {
      const args = command.trim().split(/\s+/u);
      if (args[0] !== 'pnpm') continue;
      if (args[1] === 'run') {
        visit(args[2]);
        continue;
      }
      const run = args.indexOf('run');
      if (run < 0 || args[run + 1] !== task) continue;
      for (let i = 1; i < run - 1; i++) {
        if (args[i] === '--filter') packages.add(args[++i]);
      }
    }
  }
  visit(entry);
  return packages;
}

test('覆盖面只统计入口实际调用且任务匹配的单包与批量过滤器', () => {
  const scripts = {
    all: 'pnpm --filter a run build && pnpm run brokers && pnpm --filter b run build:types',
    brokers: 'pnpm --workspace-concurrency=3 --filter c --filter d run build',
    unused: 'pnpm --filter e run build',
  };
  assert.deepEqual([...packagesRunning(scripts, 'all', 'build')], ['a', 'c', 'd']);
});

test('根 build:all / check:all 覆盖每一个可发布的 workspace 成员', async () => {
  const manifest = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
  const members = await readWorkspace(root);
  assert.ok(members.length > 0, 'workspace 里一个成员都没读到');

  const build = packagesRunning(manifest.scripts, 'build:all', 'build');
  const check = packagesRunning(manifest.scripts, 'check:all', 'check:all');
  const missing = [];

  for (const member of members) {
    // private 成员不随发布走(文档站有自己的 Docs workflow);漏掉 check:all 等于
    // 这次发布没跑过它的类型与测试 —— 这条只对会被 pack 的包成立。
    if (member.private) continue;
    if (!check.has(member.name)) {
      missing.push(`${member.name}: check:all`);
    }
    // 只有声明了 build 的成员才该出现在 build:all(组合包没有运行期代码)。
    if (member.manifest.scripts?.build !== undefined
      && !build.has(member.name)) {
      missing.push(`${member.name}: build:all`);
    }
  }

  assert.deepEqual(missing, [], `根脚本漏了这些包:\n  ${missing.join('\n  ')}`);
});
