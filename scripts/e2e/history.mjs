/** 每条用例只留最近 20 次实跑。缓存中不写错误文本、URL 或附件。 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { redactToken } from './redact.mjs';

const limit = 20;
const statuses = new Set(['failed', 'timedOut', 'interrupted']);
export const historyDir = join('artifacts', 'e2e', 'history', process.platform);

function median(numbers) {
  if (!numbers.length) return undefined;
  numbers.sort((a, b) => a - b);
  const mid = Math.floor(numbers.length / 2);
  return numbers.length % 2 ? numbers[mid] : Math.round((numbers[mid - 1] + numbers[mid]) / 2);
}

function stats(samples) {
  const last = samples.at(-1);
  const prior = samples.slice(0, -1).filter(s => s.outcome === 'passed' && s.cacheMode === last.cacheMode);
  return {
    runs: samples.length,
    firstFailures: samples.filter(s => statuses.has(s.attempts[0].status)).length,
    flaky: samples.filter(s => s.outcome === 'flaky').length,
    previousMedianMs: median(prior.map(s => s.durationMs)),
    lastMs: last.durationMs,
  };
}

async function readRecord(path) {
  try {
    const record = JSON.parse(await readFile(path, 'utf8'));
    if (Array.isArray(record?.samples) && record.samples.length && record.samples.every(s =>
      Number.isFinite(s?.durationMs) && typeof s.attempts?.[0]?.status === 'string')) return record;
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
  }
}

export async function recordHistory(dir, summary) {
  await mkdir(dir, { recursive: true });
  for (const test of summary.tests) {
    const attempts = test.attemptDetails;
    if (!attempts?.length || attempts.every(a => a.status === 'skipped')) continue;
    // 不用行号。不同 project、describe 和文件中的同名用例必须分开。
    const title = test.titlePath.slice(3).join(' › ') || test.title;
    const identity = { project: test.project, file: test.file, title };
    const key = createHash('sha256').update(JSON.stringify(identity)).digest('hex');
    const path = join(dir, key + '.json');
    const previous = await readRecord(path);
    const samples = (previous?.samples ?? []).slice(1 - limit);
    samples.push({
      startedAt: summary.startedAt, cacheMode: summary.cacheMode, outcome: test.outcome,
      durationMs: test.durationMs, attempts: attempts.map(({ status, durationMs }) => ({ status, durationMs })),
    });
    test.history = stats(samples);
    const temp = path + '.' + process.pid + '.tmp';
    await writeFile(temp, redactToken(JSON.stringify({ ...identity, samples })) + '\n');
    await rename(temp, path);
  }
}

export function historyRows(tests) {
  return tests.filter(test => test.history?.runs).map(test => ({
    file: test.file, title: test.titlePath.slice(3).join(' › ') || test.title, project: test.project, ...test.history,
  })).sort((a, b) => b.flaky - a.flaky || b.firstFailures - a.firstFailures || b.lastMs - a.lastMs);
}

export async function readHistory(dir) {
  const tests = [];
  for (const name of await readdir(dir).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  })) {
    if (!name.endsWith('.json')) continue;
    const row = await readRecord(join(dir, name));
    if (row) tests.push({ ...row, titlePath: [], history: stats(row.samples) });
  }
  return historyRows(tests);
}
