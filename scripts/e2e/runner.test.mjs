import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readHistory, recordHistory } from './history.mjs';
import { collect, saveReport } from './local-report.mjs';
import { attachMarketCache } from './market-cache.mjs';
import { emptyCounts } from './policy.mjs';
import { SUITES, cacheMode, missingOf, selectSuites, suiteIdOf, validateSuites } from './suites.mjs';

async function temp(t) {
  const dir = await mkdtemp(join(tmpdir(), 'invest-e2e-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('本地与 CI 选择同一批套件，每个 spec 唯一归属，严格发布拒绝不完整矩阵', async t => {
  const dir = await temp(t);
  const files = validateSuites();
  assert.ok(files.length >= SUITES.length);
  assert.deepEqual(selectSuites('all,packages'), SUITES);
  assert.throws(() => selectSuites('unknown'));
  const env = { ...process.env, GITHUB_OUTPUT: join(dir, 'out'), GITHUB_STEP_SUMMARY: join(dir, 'md'),
    REQUESTED: 'all', REQUESTED_PLATFORMS: 'all', REQUIRE_FULL: 'true', FILTERED: 'false',
    LONGBRIDGE_ACCESS_TOKEN: 'test' };
  for (const { needs } of SUITES) for (const key of needs ?? []) env[key] = '1';
  const plan = () => spawnSync(process.execPath, ['scripts/e2e/plan.mjs'], { env, encoding: 'utf8' });
  const result = plan();
  assert.equal(result.status, 0, result.stderr);
  const { include } = JSON.parse((await readFile(env.GITHUB_OUTPUT, 'utf8')).split('\n')[0].slice('matrix='.length));
  assert.equal(include.length, SUITES.length * 3);
  assert.deepEqual(include.filter(row => row.platform === 'linux').map(row => row.id), SUITES.map(suite => suiteIdOf(suite.path)));
  assert.equal(include.find(s => s.id === 'install-upgrade').install, 'versioned');
  assert.equal(include.find(s => s.id === 'packages-core-mux').scripted, '1');
  const [bridge] = selectSuites('integrations-dsh-invest-provider-longbridge');
  assert.ok(missingOf(bridge, { LONGBRIDGE_OAUTH_TOKEN: 'only' }).length);
  assert.deepEqual(missingOf(bridge, { LONGBRIDGE_OAUTH_TOKEN: 'x', LONGBRIDGE_CLIENT_ID: 'y' }), []);
  env.TUSHARE_E2E = '0';
  assert.equal(plan().status, 1);
  env.REQUIRE_FULL = 'false';
  env.REQUESTED = 'install,packages-calendar,install-core';
  env.REQUESTED_PLATFORMS = 'windows';
  assert.equal(plan().status, 0);
  const rows = (await readFile(env.GITHUB_OUTPUT, 'utf8')).split('\n').filter(line => line.startsWith('matrix='));
  assert.deepEqual(JSON.parse(rows.at(-1).slice('matrix='.length)).include.map(row => row.path),
    selectSuites(env.REQUESTED).map(s => s.path));
});

test('目录、单文件和行号使用同一策略，混合选择收紧，未知选择冷启动', () => {
  for (const suite of SUITES) assert.equal(cacheMode([suite.path]), suite.cache);
  assert.equal(cacheMode(['e2e/packages/download/05-upstream-budget.spec.ts:32']), 'fresh-lake');
  assert.equal(cacheMode(['e2e/packages/home', 'e2e/packages/executor-session/13-data-ledger.spec.ts']), 'fresh-lake');
  assert.equal(cacheMode(['e2e/packages/home', 'e2e/install']), 'cold');
  assert.equal(cacheMode(['e2e/packages/unknown']), 'cold');
  assert.equal(cacheMode([]), 'cold');
});

test('共享行情排除 Intent、锁和设置，独立湖看不到旧分片，缓存占用或禁用时冷启动', async t => {
  const root = await temp(t);
  const cache = join(root, '.tmp', 'e2e-cache');
  await mkdir(join(cache, 'lake', '_state'), { recursive: true });
  await mkdir(join(cache, 'lake', 'bars'));
  await writeFile(join(cache, 'lake', '.writer.lock'), 'old');
  await writeFile(join(cache, 'settings.json'), '{}');
  const attach = (name, mode, env = {}) => attachMarketCache(join(root, name), { root, mode, env });
  const release = await attach('a', 'shared-data');
  try {
    assert.equal(release.mode, 'shared-data');
    const invest = join(root, 'a', 'invest');
    assert.equal(await realpath(join(invest, 'lake', 'bars')), await realpath(join(cache, 'lake', 'bars')));
    for (const path of ['lake/_state', 'lake/.writer.lock', 'settings.json']) assert.ok(!existsSync(join(invest, path)));
    assert.equal((await attach('b', 'shared-data')).mode, 'cold');
    assert.ok(!existsSync(join(root, 'b', 'invest', 'cache')));
  } finally { await release(); }
  const fresh = await attach('c', 'fresh-lake');
  try {
    assert.equal(fresh.mode, 'fresh-lake');
    assert.ok(existsSync(join(root, 'c', 'invest', 'cache')));
    assert.ok(!existsSync(join(root, 'c', 'invest', 'lake')));
  } finally { await fresh(); }
  assert.equal((await attach('d', 'fresh-lake', { DSH_E2E_NO_CACHE: '1' })).mode, 'cold');
});

test('增量总表保留遗漏和故障，核对文件归属与计数，HTML 转义并隐藏 token', async t => {
  const dir = await temp(t);
  const files = ['e2e/a.spec.ts'];
  assert.equal((await collect(dir, files, 1, {})).status, 'failed');
  const item = { title: '<div>', titlePath: [], file: 'a.spec.ts', line: 2, attempts: 1, errors: [],
    outcome: 'restricted', restrictions: ['HTTP 403 ?token=private'] };
  const summary = { status: 'passed', errors: [], tests: [item], counts: { ...emptyCounts(), total: 1, restricted: 1 } };
  await writeFile(join(dir, 'summary.json'), JSON.stringify(summary));
  const ok = await collect(dir, files, 0, {});
  assert.equal(ok.status, 'completed');
  const crash = await collect(dir, files, 1, {});
  assert.equal(crash.status, 'failed');
  assert.equal((await collect(dir, ['e2e/b.spec.ts'], 0, {})).issues.length, 2);
  const row = { ...ok, id: 'one' };
  const save = (...rows) => saveReport(dir, rows, 'now');
  assert.equal((await save(row, { id: 'two', status: 'pending' })).status, 'running');
  assert.equal((await save(row, { id: 'two', status: 'omitted' })).status, 'incomplete');
  const report = await save(row, { ...crash, id: 'two' });
  assert.equal(report.status, 'failed');
  assert.deepEqual(report.counts, { ...emptyCounts(), total: 2, restricted: 2 });
  assert.doesNotMatch(await readFile(join(dir, 'index.html'), 'utf8'), /<div>|private/);
  assert.doesNotMatch(await readFile(join(dir, 'summary.json'), 'utf8'), /private/);
});

test('耗时历史按文件、项目和完整标题独立，跳过不入样本，失败后跳过保留第一次失败', async t => {
  const dir = await temp(t);
  const run = async (outcome, ms, statuses, cacheMode = 'cold', project = 'main', group = '列表') => {
    const item = { file: 'page.spec.ts', project, title: '翻页', titlePath: ['', project, 'page.spec.ts', group, '翻页'],
      outcome, durationMs: ms, errors: ['secret'], attemptDetails: statuses.map(status => ({ status, durationMs: 1 })) };
    await recordHistory(dir, { tests: [item], startedAt: new Date().toISOString(), cacheMode });
    return item.history;
  };
  assert.equal(await run('skipped', 0, ['skipped']), undefined);
  await run('passed', 100, ['passed']);
  await run('passed', 200, ['passed']);
  await run('restricted', 1, ['passed']);
  await run('passed', 50, ['passed'], 'shared-data');
  await run('skipped', 300, ['timedOut', 'skipped']);
  assert.deepEqual(await run('flaky', 310, ['failed', 'passed']), {
    runs: 6, firstFailures: 2, flaky: 1, previousMedianMs: 150, lastMs: 310,
  });
  assert.equal((await run('failed', 22, ['interrupted'], 'cold', 'other')).runs, 1);
  for (let i = 0; i < 23; i++) await run('passed', i, ['passed'], 'cold', 'main', '详情');
  const rows = await readHistory(dir);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].flaky, 1);
  assert.equal(rows[2].runs, 20);
  assert.equal(rows[2].previousMedianMs, 12);
  assert.doesNotMatch(JSON.stringify(rows), /secret/);
  await saveReport(dir, [{ id: 'ui', status: 'completed', history: rows }], 'now');
  assert.match(await readFile(join(dir, 'index.html'), 'utf8'), /1 条曾重试通过/);
});
