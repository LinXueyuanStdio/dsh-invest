import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { evaluate } from '../e2e/policy.mjs';
import Reporter from '../../e2e/reporters/summary-reporter.ts';

const windows = 'install/platform/02-windows-paths.win.spec.ts';
const platformReason = '只在 Windows 上验证盘符路径';
const live = 'packages/market/12-live-supply.spec.ts';
const liveReason = '需要 DSH_E2E_MARKET_LIVE=1';

function skipped(file, skipReason) {
  return { file, title: '场景', titlePath: [], outcome: 'skipped', skipReason, attempts: 1, errors: [] };
}

function report(...tests) {
  return { status: 'passed', errors: [], tests, counts: {
    total: tests.length, passed: 0, restricted: 0, failed: 0, skipped: tests.length, flaky: 0,
  } };
}

test('豁免同时限定文件、原因、当前平台与可选配置，必需凭据或上游错误不得豁免', () => {
  const cloud = { E2E_PLATFORM: 'linux' };
  const examples = report(skipped(windows, platformReason), skipped(live, liveReason),
    skipped('integrations/dsh-invest-provider-massive/data/23-massive.spec.ts', '需要 MASSIVE_API_KEY'));
  assert.deepEqual(evaluate(examples, cloud).issues, []);
  assert.equal(evaluate(examples, {
    E2E_PLATFORM: 'windows', DSH_E2E_MARKET_LIVE: '1', MASSIVE_API_KEY: 'configured',
  }).unexpected, 3);
  const blocked = evaluate(report(skipped('other.spec.ts', liveReason), skipped(live, ''),
    skipped(live, '公开服务不可达 spotData HTTP 451'), skipped(live, '需要 FMP_API_KEY'),
    skipped(live, '本轮订阅 rate-limited，可重试，HTTP 429'), skipped(live, '需要 DSH_E2E_SCRIPTED_MODEL=1')), cloud);
  assert.equal(blocked.unexpected, 6);
  assert.deepEqual(blocked.skipped.map(row => row.category),
    ['未列入白名单', '未说明', '上游异常', '缺少必需凭据', '上游异常', '未列入白名单']);
  const rss = skipped('packages/home/16-news-live.spec.ts', '需要访问两家公开 RSS');
  assert.equal(evaluate(report(rss), {}).unexpected, 0);
  assert.equal(evaluate(report(rss), { DSH_E2E_REAL_DETAIL: '1' }).unexpected, 1);
  assert.equal(evaluate(report({ ...rss, file: 'packages/home/16-news.spec.ts' }), {}).unexpected, 1);
  const ths = skipped('packages/home/10-scene-second-sources.spec.ts', '同花顺官方涨停池需要 API Key');
  assert.equal(evaluate(report(ths, { ...ths, title: '第二源 ← ths:api-limit-up' }), cloud).unexpected, 1);
});

test('残缺报告、空套件和运行异常不能通过', () => {
  const good = report(skipped(live, liveReason));
  assert.equal(evaluate(report({ ...good.tests[0], attempts: 0 }), {}).unexpected, 1);
  for (const invalid of [undefined, {}, report(), { ...good, tests: [null] }, { ...good, counts: {} },
    { ...good, status: 'interrupted' }, { ...good, errors: ['boot'] }]) {
    assert.ok(evaluate(invalid, {}).issues.length);
  }
});

test('报告区分重试通过与重试跳过，正式门禁写完摘要后退出失败，手动诊断保留结果', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-gate-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const outputFile = join(dir, 'summary.json');
  const reporter = new Reporter({ outputFile, historyDirectory: join(dir, "history") });
  const skip = { type: 'skip', description: liveReason };
  const failed = { status: 'failed', duration: 1, errors: [{ message: '首次错误 ?token=private' }], annotations: [] };
  const pass = { status: 'passed', duration: 1, errors: [], annotations: [] };
  const omit = { ...pass, status: 'skipped' };
  const base = { title: '场景', titlePath: () => [], parent: { project: () => undefined },
    location: { file: join(dir, live), line: 1 }, outcome: () => 'flaky', annotations: [] };
  const tests = [
    { ...base, outcome: () => 'skipped', annotations: [skip], results: [omit] },
    { ...base, results: [failed, { ...omit, annotations: [skip] }] },
    { ...base, results: [failed, pass] },
  ];
  reporter.onBegin({ rootDir: dir }, { allTests: () => tests });
  await reporter.onEnd({ status: 'passed', startTime: new Date(), duration: 12 });
  const summary = JSON.parse(await readFile(outputFile, 'utf8'));
  assert.deepEqual(summary.counts, { total: 3, passed: 0, restricted: 0, failed: 0, skipped: 2, flaky: 1 });
  assert.equal(evaluate(summary, {}).unexpected, 1);
  const retried = summary.tests[2];
  assert.equal(retried.firstFailure.status, 'failed');
  assert.equal(retried.firstFailure.error, '首次错误 ?token=***');
  assert.deepEqual(retried.attemptDetails.map(a => a.status), ['failed', 'passed']);
  assert.equal(retried.history.flaky, 1);
  assert.equal(summary.tests[1].history.flaky, 0);
  assert.equal(summary.tests[0].history, undefined);
  const run = strict => spawnSync(process.execPath, ['scripts/e2e/summary.mjs'], {
    encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '', E2E_LOG: join(dir, 'absent.log'),
      E2E_SUMMARY_PATH: outputFile, E2E_REQUIRE_FULL: String(strict), DSH_E2E_MARKET_LIVE: '' },
  });
  const result = run(true);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stdout, /非预期跳过 1、重试后通过 1/);
  assert.match(result.stdout, /执行异常后跳过/);
  assert.match(result.stdout, /首次错误/);
  assert.match(result.stdout, /首轮失败 \/ 执行/);
  assert.doesNotMatch(result.stdout, /private/);
  assert.equal(run(false).status, 0);
  const flakyOnly = { ...summary, tests: [summary.tests[2]], counts: { ...summary.counts, total: 1, skipped: 0 } };
  await writeFile(outputFile, JSON.stringify(flakyOnly));
  assert.equal(run(true).status, 1);
  await writeFile(outputFile, JSON.stringify(report(skipped(live, liveReason))));
  assert.equal(run(true).status, 0);
  await writeFile(outputFile, '{');
  assert.equal(run(true).status, 1);
});

test('受限与首次通过互斥，标记不能覆盖失败或重试，缺证据时门禁阻断', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-restricted-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const outputFile = join(dir, 'summary.json');
  const reporter = new Reporter({ outputFile, historyDirectory: join(dir, "history") });
  const base = { title: '报价', titlePath: () => [], parent: { project: () => undefined },
    location: { file: join(dir, live), line: 1 }, outcome: () => 'expected', annotations: [] };
  const pass = { status: 'passed', errors: [], duration: 1, annotations: [] };
  const reason = { type: 'upstream-restriction', description: '端点未授权 403' };
  const limited = { ...pass, annotations: [reason, reason] };
  const failed = { ...limited, status: 'failed', errors: [{ message: '产品断言失败' }] };
  const tests = [[pass], [limited], [failed, limited], [failed],
    [{ ...pass, annotations: [{ type: 'upstream', description: '旧标记' }] }]]
    .map(results => ({ ...base, results }));
  reporter.onBegin({ rootDir: dir }, { allTests: () => tests });
  await reporter.onEnd({ status: 'failed', startTime: new Date(), duration: 10 });
  const summary = JSON.parse(await readFile(outputFile, 'utf8'));
  assert.deepEqual(summary.counts, { total: 5, passed: 1, restricted: 2, failed: 1, skipped: 0, flaky: 1 });
  const item = summary.tests[1];
  assert.deepEqual(item.restrictions, [reason.description]);
  const one = { ...report(item), counts: { ...report().counts, total: 1, restricted: 1 } };
  assert.deepEqual(evaluate(one).issues, []);
  for (const patch of [{ restrictions: [] }, { restrictions: [' '] }, { attempts: 2 }, { errors: ['fail'] }]) {
    assert.ok(evaluate({ ...one, tests: [{ ...item, ...patch }] }).issues.length);
  }
  await writeFile(outputFile, JSON.stringify(one));
  const result = spawnSync(process.execPath, ['scripts/e2e/summary.mjs'], {
    encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '', E2E_SUMMARY_PATH: outputFile, E2E_REQUIRE_FULL: 'true' },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /上游受限 \| 1/);
  assert.match(result.stdout, /端点未授权 403/);
});
