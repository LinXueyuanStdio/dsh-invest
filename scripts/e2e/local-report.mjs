import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { historyRows } from './history.mjs';
import { emptyCounts, evaluate } from './policy.mjs';
import { redactToken } from './redact.mjs';

export async function collect(dir, files, exit, env) {
  const issues = exit === 0 ? [] : ['运行器退出 ' + exit];
  let summary;
  try {
    summary = JSON.parse(await readFile(join(dir, 'summary.json'), 'utf8'));
  } catch {
    // 宿主启动失败也要进入总表。
  }
  const gate = evaluate(summary, env);
  issues.push(...gate.issues);
  const row = { exit, issues, status: 'failed', counts: emptyCounts() };
  if (gate.invalid) return row;
  const actual = new Set(summary.tests.map(test => 'e2e/' + test.file));
  for (const file of files) if (!actual.has(file)) issues.push('漏跑 ' + file);
  for (const file of actual) if (!files.includes(file)) issues.push('意外文件 ' + file);
  const details = summary.tests.filter(test => test.outcome !== 'passed').map(test => ({
    file: test.file, line: test.line, title: test.title, outcome: test.outcome, attempts: test.attempts,
    firstFailure: test.firstFailure, attemptDetails: test.attemptDetails,
    reason: [test.skipReason, ...(test.restrictions ?? []), test.errors[0]?.slice(0, 500)].filter(Boolean).join(' · '),
  }));
  return { ...row, status: issues.length ? 'failed' : 'completed', counts: gate.counts,
    cacheMode: summary.cacheMode, durationMs: summary.durationMs, details, history: historyRows(summary.tests) };
}

const escape = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const columns = Object.keys(emptyCounts());
const cells = counts => columns.map(key => `<td>${counts?.[key] ?? '—'}</td>`).join('');

export async function saveReport(dir, suites, startedAt) {
  const counts = emptyCounts();
  for (const suite of suites) {
    for (const key of columns) counts[key] += suite.counts?.[key] ?? 0;
  }
  const status = suites.some(s => ['running', 'pending'].includes(s.status)) ? 'running'
    : suites.some(s => s.status === 'failed') ? 'failed'
      : suites.some(s => s.status === 'omitted') ? 'incomplete' : 'completed';
  const report = { startedAt, status, counts, suites };
  const rows = suites.map(s => {
    const links = ['html/index.html', 'summary.json', 'run.log'].filter(file => existsSync(join(dir, s.id, file)))
      .map(file => `<a href="${encodeURIComponent(s.id)}/${file}">${file === 'html/index.html' ? 'Playwright' : file}</a>`);
    const details = (s.details ?? []).map(test => `<li>${escape(test.outcome)} · ${escape(test.file)}:${escape(test.line)} · ${escape(test.title)} · ${escape(test.reason)}</li>`);
    const timings = (s.history ?? []).map(row => `<li>${escape(row.title)} · ${row.lastMs}ms · 此前中位 ${row.previousMedianMs ?? '—'}ms · 近 ${row.runs} 次首轮失败 ${row.firstFailures} 次，重试通过 ${row.flaky} 次</li>`);
    return `<tr><td>${escape(s.id)}<br>${links.join(' · ')}</td><td>${s.status}</td><td>${escape(s.cacheMode ?? s.cache)}</td>${cells(s.counts)}</tr>
      ${s.issues?.length ? `<tr><td colspan="9" class="error">${escape(s.issues.join('、'))}</td></tr>` : ''}
      ${timings.length ? `<tr><td colspan="9"><details><summary>耗时与历史 · ${s.history.filter(row => row.flaky).length} 条曾重试通过</summary><ol>${timings.join('')}</ol></details></td></tr>` : ''}
      ${details.length ? `<tr><td colspan="9"><details><summary>查看 ${details.length} 条非首次通过记录</summary><ul>${details.join('')}</ul></details></td></tr>` : ''}`;
  });
  const html = `<!doctype html><html lang="zh"><meta charset="utf-8"><title>E2E · ${status}</title>
    <style>body{font:15px/1.6 system-ui;margin:3% auto;width:94%;color:#162736}table{border-collapse:collapse;width:100%}
    td,th{padding:7px;text-align:left;border-bottom:1px solid #d9e1e7}thead{position:sticky;top:0;background:#edf5fc}
    a,summary{color:#07669a;cursor:pointer}.error{color:#b43116}li{overflow-wrap:anywhere}</style>
    <h1>E2E · ${status}</h1><p>${startedAt} · ${suites.length} 套件 · 缺前提 ${suites.filter(s => s.status === 'omitted').length} 套件
    · <a href="summary.json">汇总 JSON</a></p><table><thead><tr><th>套件</th><th>运行状态</th><th>缓存</th>
    <th>总计</th><th>首次通过</th><th>受限</th><th>失败</th><th>跳过</th><th>重试通过</th></tr>
    <tr><th colspan="3">合计</th>${cells(counts)}</tr></thead><tbody>${rows.join('')}</tbody></table></html>`;
  await writeFile(join(dir, 'summary.json'), redactToken(JSON.stringify(report, null, 2)) + '\n');
  await writeFile(join(dir, 'index.html'), redactToken(html));
  return report;
}
