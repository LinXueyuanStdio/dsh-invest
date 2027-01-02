/** 本地按 CI 清单串行运行。每套独立宿主，失败后继续，增量写出本次报告。 */
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { finished } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { run } from './dsh-process.mjs';
import { loadLocalEnv } from './local-env.mjs';
import { collect, saveReport } from './local-report.mjs';
import { missingOf, selectSuites, suiteIdOf, validateSuites } from './suites.mjs';
import { redactToken } from './redact.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
process.chdir(root);
const { values } = parseArgs({ options: {
  list: { type: 'boolean' }, 'no-build': { type: 'boolean' }, suites: { type: 'string' },
} });
const specFiles = validateSuites();
const suites = selectSuites(values.suites);
const env = { ...process.env, E2E_PLATFORM: { win32: 'windows', darwin: 'macos' }[process.platform] ?? process.platform };
// 只用副本检查前提。每个子进程自行选择是否读取 .env。
await loadLocalEnv(root, env);
const rows = suites.map(suite => ({
  id: suiteIdOf(suite.path), cache: suite.cache, missing: missingOf(suite, env),
  files: specFiles.filter(file => file.startsWith(suite.path + '/')), status: 'pending',
}));
// 保持交易所连接故事在最后。
rows.sort((a, b) => Number(a.id.endsWith('-ccxt')) - Number(b.id.endsWith('-ccxt')));
console.log(`[e2e-all] ${rows.length} 套件，${rows.flatMap(row => row.files).length} 文件，缺前提 ${rows.filter(row => row.missing.length).length} 套件`);
if (values.list) {
  for (const row of rows) console.log(row.id, row.files.length, row.cache, row.missing.join(', '));
  process.exit(0);
}
for (const key of ['PATH', 'PROJECTS', 'GREP', 'MARKET_LIVE', 'MARKET_OFFLINE', 'INSTALL']) {
  const value = process.env['DSH_E2E_' + key];
  if (value && !(key.startsWith('MARKET_') && value === '0')) {
    throw new Error(`请清除 DSH_E2E_${key}，批跑用 --suites 选择，专项用 e2e:run`);
  }
}
if (!values['no-build'] && rows.some(row => !row.missing.length)) {
  run('pnpm', ['run', 'build:all']);
}
const base = join(root, 'artifacts', 'e2e');
await mkdir(base, { recursive: true });
const dest = await mkdtemp(join(base, 'full-local-' + new Date().toISOString().replace(/[:.]/g, '-') + '-'));
console.log('[e2e-all]', join(dest, 'index.html'));
const startedAt = new Date().toISOString();
let report = await saveReport(dest, rows, startedAt);
for (const row of rows) {
  console.log(`\n[e2e-all] ${row.id}`);
  if (row.missing.length) {
    row.status = 'omitted';
    row.issues = ['缺少前提 ' + row.missing.join(', ')];
  } else {
    const suite = suites.find(item => suiteIdOf(item.path) === row.id);
    const dir = join(dest, row.id);
    await mkdir(dir);
    row.status = 'running';
    await saveReport(dest, rows, startedAt);
    const exit = await runSuite(dir, suite);
    Object.assign(row, await collect(dir, row.files, exit, env));
  }
  if (row.issues.length) console.error(row.id, row.issues.join('、'));
  report = await saveReport(dest, rows, startedAt);
}
console.table(report.counts);
console.log(`[e2e-all] ${report.status} · ${join(dest, 'index.html')}`);
if (report.status !== 'completed') process.exitCode = 1;

async function runSuite(dir, suite) {
  const log = createWriteStream(join(dir, 'run.log'));
  const child = spawn(process.execPath, ['scripts/e2e/run.mjs'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env, DSH_E2E_SCRIPTED_MODEL: '', ...suite.env,
      DSH_E2E_PATH: suite.path, DSH_E2E_REPORT_DIR: dir, PLAYWRIGHT_HTML_OUTPUT_DIR: join(dir, 'html'),
    },
  });
  for (const input of [child.stdout, child.stderr]) {
    createInterface({ input }).on('line', line => {
      const safe = redactToken(line);
      log.write(safe + '\n');
      console.log(safe);
    });
  }
  child.on('error', error => log.write(redactToken(error.message) + '\n'));
  const exit = await new Promise(resolve => child.on('close', (code, signal) => resolve(code ?? signal ?? 1)));
  log.end();
  await finished(log);
  return exit;
}
