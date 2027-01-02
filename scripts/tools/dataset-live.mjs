/**
 * 显式指定匿名 provider 或 dataset，输出 JSONL。使用临时工作区，绝不装入真实凭据。
 * node --experimental-transform-types scripts/tools/dataset-live.mjs chinamoney:shibor
 * 私人 RSS 需要显式 --private-rss。
 * 可选 --params=本地文件，格式为 { "dataset:id": { ...公开业务参数 } }。不回显自定义参数。
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { splitCsvLine } from '../../packages/dsh-invest/src/host/lake/csv.ts';
import { createProbeTransport } from './dataset-live-transport.mjs';
import { classify, loadCore, loadProvider, readAudit } from './dataset-credentials.mjs';

const args = process.argv.slice(2);
const file = args.find(arg => arg.startsWith('--params='))?.slice(9);
const paramsById = file ? JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) : {};
const rss = args.includes('--private-rss');
const names = args.filter(arg => !arg.startsWith('--params=') && arg !== '--private-rss');
assert.ok(names.length, '请指定一个或多个公开接口或 provider');
const [headers, ...lines] = readFileSync(new URL('../../integrations/dataset-live.csv', import.meta.url),
  'utf8').trim().split(/\r?\n/).map(splitCsvLine);
const samples = new Map(lines.map(r => [r[headers.indexOf('dataset')], JSON.parse(r[headers.indexOf('实测参数')])]));
const candidates = readAudit().filter(r => samples.has(r.dataset) && classify(r)[0] !== '必需'
  && (rss || r.dataset !== 'yahoo:finance-news'));
const rows = new Set();
for (const name of names) {
  const selected = candidates.filter(r => r.provider === name || r.dataset === name);
  assert.ok(selected.length, '未知、未启用或非匿名数据集 ' + name);
  for (const item of selected) rows.add(item);
}

const { createDatasetReader } = await loadCore('host/invest/datasets/read');
const { createDatasetPort } = await loadCore('host/invest/datasets/port');
const { createHostGate } = await loadCore('host/feed/host-gate');
const { createFetchJson, FeedError } = await loadCore('host/feed/index');
const { createTcpOpener } = await loadCore('host/feed/tcp');
const { createSemaphore, createOutboundGuard } = await loadCore('host/feed/guard');
const hostGate = createHostGate();
const guard = createOutboundGuard();
const semaphore = createSemaphore(6);
const transport = createProbeTransport({
  network: globalThis.fetch, hostGate,
  reject: reason => new FeedError('rate-limited', reason),
});
const tcp = createTcpOpener(undefined, { hostGate });
let tcpStopped = false;
let lastTcp = 0;
function openTcp(evidence) {
  return async (host, port) => {
    assert.ok(evidence.dataset.startsWith('baostock:') && host === 'public-api.baostock.com' && port === 10030);
    await sleep(Math.max(0, lastTcp + 1300 - Date.now()));
    if (tcpStopped) throw new Error('本次匿名 TCP 验收已暂停');
    lastTcp = Date.now();
    evidence.hosts.add(host);
    evidence.sessions++;
    return tcp(host, port);
  };
}

function describe(value, path = '', depth = 0) {
  if (Array.isArray(value)) return [[path || 'rows', value.length]];
  if (value === null || typeof value !== 'object' || depth > 2) return [];
  return Object.entries(value).slice(0, 30).flatMap(([key, item]) =>
    describe(item, path ? path + '.' + key : key, depth + 1));
}

const homeDir = mkdtempSync(join(tmpdir(), 'invest-anonymous-'));
process.env = { DSH_HOME: homeDir, ...(rss ? { DSH_INVEST_YAHOO_PRIVATE_RSS: '1' } : {}) };
globalThis.fetch = async () => { throw new Error('必须走受控端口'); };
async function check({ provider, dataset }, app) {
  const params = paramsById[dataset] ?? samples.get(dataset);
  const source = app.datasets.find(p => p.id === dataset);
  assert.ok(source, dataset);
  const evidence = { dataset, hosts: new Set(), http: [], sessions: 0 };
  const http = createFetchJson(transport(evidence), undefined, { hostGate, guard, semaphore });
  if (provider === 'baostock') http.openTcp = openTcp(evidence);
  const reader = createDatasetReader({ port: {}, portFor: (_, signal) => createDatasetPort(async () => http, signal) });
  const start = Date.now();
  try {
    const result = await reader.read(source, params, { workspace: homeDir, force: true });
    const data = result.ok ? result.data : undefined;
    const sizes = describe(data);
    const fields = Object.keys(data ?? {}).slice(0, 12);
    const summary = sizes.length ? sizes.slice(0, 12).map(([k, n]) => k + '=' + n).join(' ') : fields.join(',');
    const status = evidence.blocked === 'response-too-large' ? 'error'
      : !result.ok ? (!evidence.http.length && !evidence.sessions && (evidence.blocked || result.error.code === 'rate-limited') ? 'blocked' : 'error')
      : provider === 'natural-earth' ? 'local'
      : !fields.length || (sizes.length && sizes.every(([, n]) => !n)) ? 'empty'
      : evidence.blocked || data.partial || data.unavailable?.length ? 'partial' : 'ok';
    console.log(JSON.stringify({
      dataset, provider, params: Object.hasOwn(paramsById, dataset) ? undefined : params,
      at: new Date(start).toISOString(), status, code: result.error?.code ?? '',
      summary, calls: evidence.http.length + evidence.sessions, ms: Date.now() - start, hosts: [...evidence.hosts],
      http: evidence.http, blocked: evidence.blocked, bytes: result.ok ? Buffer.byteLength(JSON.stringify(data)) : 0,
    }));
    if (!result.ok) console.error(dataset, result.error.code, evidence.blocked ?? evidence.http.join(','));
    if (provider === 'baostock' && result.error?.code === 'rate-limited') tcpStopped = true;
  } finally {
    reader.dispose();
  }
}

try {
  for (const [provider, group] of Map.groupBy(rows, row => row.provider)) {
    const app = await loadProvider(provider, { homeDir });
    try {
      for (const row of group) {
        if (provider === 'baostock' && tcpStopped) break;
        await check(row, app);
        await sleep(provider === 'eastmoney' ? 1800 : ['binance', 'coingecko'].includes(provider) ? 3000 : 1200);
      }
    } finally {
      app.dispose();
    }
  }
} finally {
  rmSync(homeDir, { recursive: true, force: true });
}
