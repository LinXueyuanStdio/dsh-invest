/**
 * 把一个 e2e 套件的运行结果写进 GitHub Actions job summary。
 *
 * 数据来自 `e2e/reporters/summary-reporter.ts` 生成的紧凑 JSON；报告和截图仍由
 * artifact 里的 HTML 报告提供。summary 缺失时回退到运行日志，保证红灯也有说明。
 */
import { appendFile, readFile } from 'node:fs/promises';
import { historyRows } from './history.mjs';
import { evaluate } from './policy.mjs';
import { redactToken } from './redact.mjs';

const summaryPath = process.env.E2E_SUMMARY_PATH ?? 'artifacts/e2e/summary.json';
const logPath = process.env.E2E_LOG ?? 'artifacts/e2e/e2e.log';
const suite = process.env.E2E_SUITE ?? '(unknown)';
const platform = process.env.E2E_PLATFORM ?? '(unknown)';
const suitePath = process.env.E2E_PATH ?? '';
const dshVersion = process.env.E2E_DSH_VERSION ?? '';
const artifactUrl = process.env.E2E_ARTIFACT_URL ?? '';
const staticBase = (process.env.E2E_STATIC_BASE_URL ?? '').replace(/\/+$/u, '');
const repo = process.env.GITHUB_REPOSITORY ?? '';
const server = process.env.GITHUB_SERVER_URL ?? 'https://github.com';
const runId = process.env.GITHUB_RUN_ID ?? '';
const sha = process.env.GITHUB_SHA ?? '';
const ref = process.env.GITHUB_REF_NAME ?? '';

const textOf = (error) => (error === undefined ? '' : String(error));

const inline = (text) => textOf(text).replace(/\|/gu, '\\|').replace(/\r?\n/gu, ' ');
const code = (text) => `\`${String(text).replace(/`/gu, '\\`')}\``;
const link = (label, url) => `[${label}](${url})`;

function duration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${(seconds - minutes * 60).toFixed(0)}s`;
}

function push(errorLines, text, limit = 2000) {
  const clipped = textOf(text).replace(/\u001b\[[0-9;]*m/gu, '').trim();
  if (clipped === '') return;
  const body = clipped.length > limit ? `${clipped.slice(0, limit)}\n…（截断）` : clipped;
  const fence = body.includes('```') ? '~~~~' : '```';
  errorLines.push(`${fence}text`, body, fence);
}

let summary;
try {
  summary = JSON.parse(await readFile(summaryPath, 'utf8'));
} catch {
  summary = undefined;
}
let log = '';
try {
  log = await readFile(logPath, 'utf8');
} catch {
  log = '';
}

const lines = [`## E2E · ${inline(suite)} · ${inline(platform)}`, ''];
lines.push('### 测试环境', '', '| 配置 | 值 |', '|---|---|');
lines.push(`| 套件 | ${code(suite)} |`);
if (suitePath !== '') lines.push(`| 目录 | ${code(suitePath)} |`);
lines.push(`| 平台 | ${inline(platform)} |`);
if (summary?.cacheMode) lines.push(`| 行情缓存 | ${code(summary.cacheMode)} |`);
if (dshVersion !== '') lines.push(`| DSH 版本 | ${code(dshVersion)} |`);
if (runId !== '' && repo !== '') {
  lines.push(`| 运行 | ${link(`#${runId}`, `${server}/${repo}/actions/runs/${runId}`)} |`);
}
if (sha !== '') lines.push(`| 提交 | ${code(sha.slice(0, 12))}${ref === '' ? '' : ` (${inline(ref)})`} |`);
lines.push('');

const strict = process.env.E2E_REQUIRE_FULL === 'true';
const gate = evaluate(summary);
if (gate.issues.length) {
  lines.push(`**发布门禁未通过${strict ? '' : '（仅诊断）'}**　${gate.issues.join('、')}`, '');
  if (strict) process.exitCode = 1;
}
if (gate.invalid) {
  lines.push('### 测试结果', '', '没有读到 Playwright 结果文件，测试可能没有启动。', '');
  if (log !== '') {
    lines.push('<details><summary>运行日志尾部</summary>', '');
    push(lines, log.split(/\r?\n/u).slice(-60).join('\n'));
    lines.push('', '</details>', '');
  }
} else {
  const { tests, errors } = summary;
  const { counts, skipped, unexpected } = gate;
  const restricted = tests.filter(test => test.outcome === 'restricted');
  const failed = tests.filter((test) => test.outcome === 'failed');
  const flaky = tests.filter((test) => test.outcome === 'flaky');
  const statusText = gate.issues.length === 0
    ? (counts.total > 0 && counts.skipped === counts.total ? '全部跳过' : counts.restricted ? '有受限' : '通过')
    : summary.status === 'timedout' ? '超时'
      : summary.status === 'interrupted' ? '中断'
        : !strict && summary.status === 'passed' ? '有异常' : '失败';
  lines.push(`### 测试${statusText}`, '', '| 指标 | 数量 |', '|---|---:|');
  lines.push(`| 用例 | ${counts.total} |`);
  lines.push(`| 首次通过 | ${counts.passed} |`);
  lines.push(`| 上游受限 | ${counts.restricted} |`);
  lines.push(`| 失败 | ${counts.failed} |`);
  lines.push(`| 跳过 | ${counts.skipped} |`);
  lines.push(`| 重试后通过 | ${counts.flaky} |`);
  lines.push(`| 非预期跳过 | ${unexpected} |`);
  for (const category of new Set(skipped.map(row => row.category))) {
    lines.push(`| 跳过 · ${category} | ${skipped.filter(row => row.category === category).length} |`);
  }
  lines.push(`| 耗时 | ${duration(summary.durationMs)} |`);
  lines.push('');

  if (artifactUrl !== '') {
    lines.push(`${link('下载 HTML 报告与截图', artifactUrl)}（含 trace 与失败截图）`, '');
  }
  if (staticBase !== '') {
    const staticUrl = `${staticBase}/${encodeURIComponent(suite)}/${encodeURIComponent(platform)}/`;
    lines.push(`${link('打开静态报告', staticUrl)}（截图已压缩，trace 留在 Actions artifact）`, '');
  }

  const history = historyRows(tests);
  if (history.length) {
    lines.push('### 最近 20 次执行记录（优先展示曾重试通过的用例，最多 10 条）', '',
      '| 用例 | 本轮 | 此前首次通过中位耗时 | 首轮失败 / 执行 | 重试通过 |', '|---|---:|---:|---:|---:|');
    for (const row of history.slice(0, 10)) {
      lines.push(`| ${inline(row.title)} | ${duration(row.lastMs)} | ${duration(row.previousMedianMs)} | ${row.firstFailures} / ${row.runs} | ${row.flaky} |`);
    }
    lines.push('');
  }
  if (restricted.length) {
    lines.push(`### 受限明细（${restricted.length}）`, '');
    for (const test of restricted) {
      lines.push(`- ${inline(test.title)} · ${code(test.file + ':' + test.line)} · ${inline(test.restrictions?.join('、') || '无原因')}`);
    }
    lines.push('');
  }
  if (skipped.length) {
    lines.push(`### 跳过明细（${skipped.length}）`, '');
    for (const { test, category, allowed } of skipped) {
      lines.push(`- ${allowed ? '' : '**阻断** '}${category} · ${inline(test.title)} · ${code(test.file + ':' + test.line)} · ${inline(test.skipReason || '无原因')}`);
      if (test.errors.length) push(lines, test.errors[0], 800);
    }
    lines.push('');
  }
  if (failed.length > 0) {
    lines.push(`### 失败用例（${failed.length}）`, '');
    for (const test of failed) {
      const title = test.titlePath.slice(3).join(' › ') || test.title;
      const where = test.file === '' ? '' : ` · ${code(`${test.file}:${test.line}`)}`;
      lines.push(`- **${inline(title)}**${where} · 尝试 ${test.attempts} 次`);
      if (test.errors.length > 0) {
        lines.push('', '<details><summary>错误</summary>', '');
        for (const error of test.errors.slice(0, 3)) push(lines, error);
        lines.push('', '</details>');
      }
      lines.push('');
    }
    lines.push('');
  }
  if (flaky.length > 0) {
    lines.push(`### 重试后通过（${flaky.length}）`, '');
    for (const test of flaky) {
      const title = test.titlePath.slice(3).join(' › ') || test.title;
      lines.push(`- ${inline(title)} · ${code(test.file + ':' + test.line)} · ${test.attempts} 次尝试`);
      push(lines, test.errors[0] || '未记录首次错误', 800);
    }
    lines.push('');
  }
  if (errors.length > 0) {
    lines.push('### 运行错误', '', '<details><summary>错误</summary>', '');
    for (const error of errors.slice(0, 5)) push(lines, error);
    lines.push('', '</details>', '');
  }
}

const output = redactToken(`${lines.join('\n')}\n`);
if (process.env.GITHUB_STEP_SUMMARY !== undefined && process.env.GITHUB_STEP_SUMMARY !== '') {
  await appendFile(process.env.GITHUB_STEP_SUMMARY, output, 'utf8');
} else {
  process.stdout.write(output);
}
