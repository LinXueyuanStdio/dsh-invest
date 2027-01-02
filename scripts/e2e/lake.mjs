/**
 * 行情湖的端到端验证（无 Playwright，纯 HTTP）。
 *
 * 回答的是 vitest/verify 回答不了的问题：**真的装进 DSH、真的起 web、真的从
 * /dsh-invest/lake/* 走一遍控制面，磁盘上真的出现行情文件吗？**
 *
 * 与 `e2e.mjs` 同一套隔离：临时 HOME + 临时工作区 + 临时 profile，跑完即删。
 * 公共行情端点可达时验证「回填 → 落盘 → 覆盖」；不可达时把它标成 SKIP，
 * 控制面与文件布局仍然照验。
 *
 * 用法：`node scripts/e2e/lake.mjs`
 *
 * @module scripts/e2e/lake
 */

import { resolveDshBin } from '../../packages/dsh-invest/scripts/dsh-bin.mjs';
import { run, startDsh, stopChild, welcomeNoticePatch, workspacePatch, defaultWorkspace } from './dsh-process.mjs';
import { access, mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unavailable } from '../../e2e/support/availability.ts';
import { attachMarketCache } from './market-cache.mjs';
import { configureE2eProxy } from './system-proxy.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CORE_DIR = join(ROOT, 'packages', 'dsh-invest');
const BINANCE_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-binance');
const CCXT_DIR = join(ROOT, 'integrations', 'dsh-invest-provider-ccxt');

const failures = [];
const skipped = [];
function check(ok, label, detail = '') {
  if (ok) {
    console.log(`  ✓ ${label}`);
    return;
  }
  console.error(`  ✗ ${label}${detail === '' ? '' : ` —— ${detail}`}`);
  failures.push(label);
}

function apiClient(base, token) {
  let cookie = '';
  return {
    async login() {
      const response = await fetch(`${base}/?token=${token}`, { redirect: 'manual' });
      const setCookie = response.headers.getSetCookie?.() ?? [];
      cookie = setCookie.map((one) => one.split(';')[0]).join('; ');
      return { status: response.status, cookie };
    },
    async call(path, init = {}) {
      const response = await fetch(`${base}${path}`, {
        ...init,
        headers: {
          ...(cookie === '' ? {} : { cookie }),
          ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(init.headers ?? {}),
        },
      });
      const text = await response.text();
      let body;
      try { body = JSON.parse(text); } catch { body = text; }
      return { status: response.status, body };
    },
  };
}

async function main() {
  const proxy = configureE2eProxy();
  const bin = resolveDshBin();
  run(bin, ['--version']);
  const home = await mkdtemp(join(tmpdir(), 'dsh-invest-lake-e2e-'));
  const releaseMarketCache = await attachMarketCache(home, { mode: 'shared-lake', root: ROOT, log: (line) => console.log(line) });
  const documents = join(home, 'documents');
  const workspace = defaultWorkspace(documents);
  const env = { ...process.env, HOME: home, USERPROFILE: home, DSH_HOME: home };
  let dsh;
  let exitCode = 1;

  try {
    await mkdir(workspace, { recursive: true });
    run(bin, ['plugin', '--profile', 'web', 'add', CORE_DIR, BINANCE_DIR, CCXT_DIR], { env });
    env.DSH_INVEST_CCXT_MODULE = join(ROOT, 'e2e', 'fixtures', 'mock-ccxt.mjs');
    await writeFile(join(home, 'profiles', 'web', 'cordis.patch.yml'), `${workspacePatch(documents)}\n${welcomeNoticePatch()}\n`, 'utf8');

    if (proxy.url) {
      const dir = join(workspace, '.dsh', 'invest');
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, 'settings.json'), JSON.stringify({ proxy: { enabled: true, url: proxy.url } }), 'utf8');
    }
    dsh = startDsh({ dshHome: home, workspace, env: { ...env, ...proxy.env }, root: ROOT });
    const appUrl = await dsh.url;
    const parsed = new URL(appUrl);
    const token = parsed.searchParams.get('token') ?? '';
    const base = `${parsed.protocol}//${parsed.host}`;
    console.log(`\n[e2e-lake] DSH: ${base}  (home=${home})`);

    const api = apiClient(base, token);
    const login = await api.login();
    console.log(`[e2e-lake] 登录: HTTP ${login.status}, cookie=${login.cookie === '' ? '(无)' : '有'}`);

    let status = await api.call('/dsh-invest/lake/status');
    if (status.status === 401) {
      // 有些宿主只认 Bearer；再试一次。
      status = await api.call('/dsh-invest/lake/status', { headers: { authorization: `Bearer ${token}` } });
    }
    check(status.status === 200, 'GET /lake/status 200', `HTTP ${status.status} ${JSON.stringify(status.body).slice(0, 200)}`);
    console.log('[e2e-lake] status.root =', status.body?.root);
    check(status.body?.readOnly === false, '写者拿到了锁（readOnly=false）');
    const root = status.body.root;
    const venues = status.body.venues;
    check(venues.some(v => v.venue === 'binance' && v.marketType === 'linear-usdt'), 'status 里有 binance/linear-usdt');
    const drivers = (await api.call('/dsh-invest/lake/venues')).body.drivers;
    check(drivers.some(d => d.id === 'binance' && d.marketTypes.includes('linear-usdt')
      && d.kinds.includes('trade') && d.weightPerMinute === 2400), '/lake/venues 报告 binance 驱动');
    check(drivers.some(d => d.id === 'ccxt.gate' && d.kinds.includes('trade') && d.marketTypes.includes('spot')),
      '/lake/venues 报告 ccxt.gate 驱动');

    const get = path => api.call('/dsh-invest/lake/' + path);
    const post = (path, body) => api.call('/dsh-invest/lake/' + path, { method: 'POST', body: JSON.stringify(body) });
    const to = Math.floor(Date.now() / 300_000) * 300_000 - 300_000;
    const from = to - 12 * 3_600_000;
    const request = (venue, marketType, symbol) => ({
      venue, marketType, selector: { kind: 'list', symbols: [symbol] },
      kinds: ['trade'], tfs: ['5m'], from, requestId: [venue, marketType, from].join('-'),
    });
    const written = async (id, venue, marketType, symbol) => {
      const dir = join(root, venue, marketType, encodeURIComponent(symbol), 'trade', '5m');
      const deadline = Date.now() + 150_000;
      let row;
      while (Date.now() < deadline) {
        const listed = await get('series?intentId=' + encodeURIComponent(id));
        if (listed.status !== 200) throw new Error(JSON.stringify(listed.body));
        row = listed.body.series.find(item => item.symbol === symbol && item.tf === '5m' && item.kind === 'trade');
        if (row?.lastTs > 0 && row.bytes > 0) break;
        if (row?.segments?.some(segment => segment.status === 'blocked')) break;
        await new Promise(resolveWait => { setTimeout(resolveWait, 2_000); });
      }
      check(row?.lastTs > 0 && row.bytes > 0, venue + '/' + marketType + ' 序列有覆盖', JSON.stringify(row));
      const files = await readdir(dir).catch(() => []);
      check(files.some(name => name === 'tail.jsonl' || name.endsWith('.parquet')), '磁盘有 tail/part', dir);
    };

    // 本地 CCXT 用例只验证控制面和文件布局，不依赖公网。现行订阅按 requestId 去重。
    const before = await get('subscriptions');
    check(before.status === 200 && typeof before.body.revision === 'number', 'GET /lake/subscriptions');
    const body = request('ccxt.gate', 'spot', 'BTC/USDT');
    const created = await post('subscriptions', body);
    const id = created.body.intent?.id;
    if (created.status !== 202 || !id) throw new Error('创建订阅失败 ' + JSON.stringify(created.body));
    check(created.body.revision === before.body.revision + 1, '创建订阅后 revision+1');
    const again = await post('subscriptions', body);
    const after = await get('subscriptions');
    check(again.status === 202 && again.body.intent?.id === id && after.body.revision === created.body.revision
      && after.body.intents.filter(intent => intent.id === id).length === 1, '重复请求不产生新订阅或版本');
    await written(id, body.venue, body.marketType, 'BTC/USDT');
    const control = 'intents/' + encodeURIComponent(id);
    const pause = await post(control + '/pause', {});
    check(pause.status === 200 && (await get(control)).body.intent?.state === 'paused', '暂停订阅生效');
    const rebuild = await post('rebuild-cache', {});
    check(rebuild.status === 202 && (await get('status')).status === 200, '缓存重建后仍可读取状态');
    const resume = await post(control + '/resume', {});
    const restored = (await get(control)).body.intent;
    check(resume.status === 200 && restored?.id === id && restored.state !== 'paused', '恢复订阅生效');
    await access(join(root, '_cache', 'lake.sqlite'));

    for (const [market, service] of [['spot', 'spotData'], ['linear-usdt', 'linearData']]) {
      const reason = await unavailable(service);
      if (reason) {
        skipped.push('真实行情回填（' + reason + '）');
        continue;
      }
      const download = await post('downloads/static', { ...request('binance', market, 'BTCUSDT'), to });
      if (download.status !== 202 || !download.body.intent?.id) throw new Error('创建下载失败 ' + JSON.stringify(download.body));
      await written(download.body.intent.id, 'binance', market, 'BTCUSDT');
    }
  } finally {
    await stopChild(dsh?.child);
    await releaseMarketCache();
    await rm(home, { recursive: true, force: true });
  }

  console.log('');
  if (skipped.length > 0) console.log(`[e2e-lake] 跳过 ${skipped.length} 项：${skipped.join('；')}`);
  if (failures.length > 0) {
    console.error(`[e2e-lake] 失败 ${failures.length} 项。`);
    process.exitCode = 1;
    return;
  }
  exitCode = 0;
  console.log('[e2e-lake] 已执行的检查全部通过。');
  process.exitCode = exitCode;
}

await main();
