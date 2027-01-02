import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { releaseSelection } from '../e2e/reuse.mjs';
import { SUITES, suiteIdOf } from '../e2e/suites.mjs';
import { preflightSteps } from './preflight.mjs';
import { pnpmCommand } from './process.mjs';

test('Windows 下复用 pnpm.cmd 传入的 JS 或独立的 pnpm.exe，含空格路径仍是单个参数', () => {
  const js = String.raw`C:\Program Files\nodejs\node_modules\pnpm\bin\pnpm.cjs`;
  const exe = String.raw`C:\Local Tools\pnpm.exe`;
  assert.deepEqual(pnpmCommand(js), [process.execPath, js]);
  assert.deepEqual(pnpmCommand(exe), [exe]);
});

const matrix = SUITES.flatMap(({ path }) => ['linux', 'macos', 'windows']
  .map(platform => ({ id: suiteIdOf(path), path, platform })));
const env = { GITHUB_REPOSITORY: 'org/repo', GITHUB_REF_NAME: 'v1.0.0', GITHUB_RUN_ID: '10' };
const run = {
  id: 9, event: 'workflow_dispatch', head_repository: { full_name: env.GITHUB_REPOSITORY },
  head_branch: env.GITHUB_REF_NAME, path: '.github/workflows/release.yml', head_sha: 'a'.repeat(40),
  status: 'completed', conclusion: 'failure', created_at: '2026-01-01T00:00:00Z',
};
const now = Date.parse(run.created_at) + 1000;
function job(row, patch) {
  return { name: `e2e / e2e / ${row.id} / ${row.platform}`, run_id: run.id, head_sha: run.head_sha,
    status: 'completed', conclusion: 'success', ...patch };
}
const select = (extra = {}) => releaseSelection(matrix, {
  env, now, recent: async () => [run], jobs: async () => matrix.map(row => job(row)),
  diff: () => [], ...extra,
});

test('只重跑失败的套件和平台，所有矩阵已通过时仍保留完整证据', async () => {
  const green = await select();
  assert.equal(green.reused.size, matrix.length);
  assert.deepEqual(green.include, []);
  const jobs = matrix.map(row => job(row));
  jobs.at(-1).conclusion = 'failure';
  const result = await select({ jobs: async () => jobs });
  assert.deepEqual(result.include, matrix.slice(-1));
  assert.equal(result.reused.size, matrix.length - 1);
});

test('只改独立 spec 会重验所属套件的全部平台，跨套件移动同时影响两边', async () => {
  const diff = () => [matrix[0].path + '/a.spec.ts', matrix[3].path + '/b.spec.ts'];
  assert.deepEqual((await select({ diff })).include, matrix.slice(0, 6));
  for (const file of ['e2e/fixtures/mock.ts', 'e2e/unregistered/x.spec.ts', 'packages/dsh-invest/src/index.ts',
    '.github/workflows/release.yml', 'pnpm-lock.yaml', 'scripts/e2e/policy.mjs', matrix[0].path + '/helper.ts']) {
    assert.equal((await select({ diff: () => [...diff(), file] })).include.length, matrix.length);
  }
});

test('旧记录不能覆盖新失败、取消、跳过、重复任务或错误提交；无记录的格子必须运行', async () => {
  const current = ['failure', 'cancelled', 'skipped'].map((conclusion, i) => job(matrix[i], { conclusion }));
  current.push(job(matrix[3]), job(matrix[3]), job(matrix[4], { head_sha: 'b'.repeat(40) }),
    job(matrix[5], { run_id: 7 }), job(matrix[6], { status: 'queued' }));
  const result = await select({
    recent: async () => [run, { ...run, id: 8 }],
    jobs: async id => id === 9 ? current : matrix.slice(0, -1).map(row => job(row, { run_id: id })),
  });
  assert.deepEqual(result.include, [...matrix.slice(0, 7), matrix.at(-1)]);
  assert.equal(result.reused.get(matrix[7]), 8);
});

test('只信任近期同仓同 ref 的已结束 Release，不接受任意手动 E2E 或本轮任务', async () => {
  for (const patch of [{ id: 10 }, { head_branch: 'main' }, { head_repository: { full_name: 'other/repo' } },
    { event: 'push' }, { status: 'in_progress' }, { path: '.github/workflows/e2e.yml' },
    { conclusion: 'cancelled' }, { created_at: '2025-12-30T23:59:59Z' }, { head_sha: 'HEAD' }]) {
    const result = await select({ recent: async () => [{ ...run, ...patch }], jobs: () => assert.fail('不应读取任务') });
    assert.equal(result.include.length, matrix.length);
  }
});

test('本地预检不上传，单包 latest 也运行完整套件，next 仍执行双源安装检查', () => {
  for (const channel of ['latest', 'next']) {
    const steps = preflightSteps({ channel, only: ['dsh-invest-watchlist'] });
    assert.equal(steps.filter(args => args.includes('check:all')).length, 1);
    assert.equal(steps.filter(args => args.includes('--only')).length, 1);
    assert.ok(steps.find(args => args.includes('pack')).includes('dsh-invest-watchlist'));
    for (const task of ['pack', 'verify-installed', 'verify-mirror']) {
      assert.ok(steps.find(args => args.includes(task)).includes('.tmp/release-preflight/' + channel));
    }
    assert.ok(!steps.flat().some(value => ['publish', 'sync-mirror', 'promote'].includes(value)));
    assert.deepEqual(steps.filter(args => args[1]?.startsWith('e2e:')), channel === 'latest'
      ? [['run', 'e2e:packed-install'], ['run', 'e2e:all', '--no-build']] : []);
  }
  assert.ok(preflightSteps({ channel: 'latest' }).flat().includes('scripts/release/check-app-compat.mjs'));
});

test('分开的构建和检查按原顺序构成根检查入口', () => {
  const { scripts } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url)));
  assert.equal(scripts['check:all'], 'pnpm run check:prepare && pnpm run check:built');
  assert.equal(scripts['check:prepare'], 'pnpm run lint && pnpm run duplication && pnpm run build:all');
  assert.doesNotMatch(scripts['check:built'], /run build:all/u);
  assert.match(scripts['check:built'], /pnpm run release:order && pnpm run release:test$/u);
});
