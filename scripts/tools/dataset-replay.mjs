/**
 * node --experimental-transform-types scripts/tools/dataset-replay.mjs
 * 验证场景及无直绑项的 Hub/SQLite 和 Chrome/IndexedDB。读取与浏览器数据流使用离线夹具。
 * 按候选序号分批，不在 params 里添加 source 来绕过同一场景的身份规则。
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { inventory, casesOf } from './dataset-routing.mjs';
import { loadCore, readAudit } from './dataset-credentials.mjs';

const core = new URL('../../packages/dsh-invest/', import.meta.url);
const { build } = createRequire(core)('esbuild');
const { createDatasetSnapshotStore } = await loadCore('host/invest/datasets/snapshot-store');
const { createDatasetHub } = await loadCore('host/invest/datasets/hub');
const noop = () => {};
const blocked = async () => { throw new Error('禁止访问真实上游'); };

async function round(file, batch, phase, providers) {
  const snapshots = createDatasetSnapshotStore({ file });
  const byId = new Map(batch.map(row => [row.id, row]));
  const version = id => byId.get(id).version + Number(phase === 'upgrade');
  async function read(id) {
    if (phase !== 'seed' && phase !== 'fresh') {
      return { ok: false, error: { code: 'rate-limited', message: 'offline' } };
    }
    const row = byId.get(id);
    return {
      ok: true, source: phase === 'seed' ? row.source : row.next,
      data: { id, phase }, asOf: row.at + Number(phase === 'fresh'),
    };
  }
  const hub = createDatasetHub({
    snapshots, providerOf: id => ({ ...providers.get(id), current: version(id) }),
    reader: { read: provider => read(provider.id) }, schedule: () => noop,
    maxTopics: batch.length, maxPollers: batch.length,
    scenes: { has: id => byId.has(id), version, floorMs: () => 5000, read },
  });
  try {
    for (const row of batch) {
      const events = [];
      const errors = [];
      const workspace = phase === 'isolate' ? 'elsewhere' : 'audit';
      await hub.subscribe(row.id, row.params, workspace, {
        push(event) { events.push(event); return true; },
        error(error) { errors.push(error); },
      }, row.via);
      const replay = phase === 'replay' || phase === 'fresh';
      const success = phase === 'seed' || phase === 'fresh';
      assert.equal(events.length, Number(replay) + Number(success), row.id + ' ' + phase);
      if (!success) assert.equal(errors[0]?.code, 'rate-limited', row.id);
      if (replay) assert.deepEqual(events[0], { ...row.seed, stale: true });
      if (success) {
        const event = events.at(-1);
        assert.equal(event.source, phase === 'seed' ? row.source : row.next);
        assert.equal(event.asOf, row.at + Number(phase === 'fresh'));
        assert.equal(event.data.phase, phase);
        row[phase] = event;
      }
    }
  } finally {
    hub.dispose();
    snapshots.dispose();
  }
}

// 每轮页面均重新加载。等真实 IDB 写事务完成，避免固定 sleep。
async function browserRound(page, bundle, batch, phase) {
  await page.goto('https://dataset.invalid/');
  await page.addScriptTag({ content: bundle });
  await page.evaluate(async ({ rows, mode }) => {
    const { createDatasetStore, createIdbDatasetCachePersistence } = window.cache;
    const db = createIdbDatasetCachePersistence();
    const writes = [];
    const channels = new Map();
    const store = createDatasetStore({
      stream: {
        subscribeDataset(id, params, via, emit) {
          if (via !== rows[0].via || channels.has(id)) throw new Error('订阅类型错误或重复 ' + id);
          channels.set(id, emit);
          return { stop: () => channels.delete(id), onStatus: () => () => {} };
        },
      },
      persistence: {
        ...db,
        write(records) {
          const done = db.write(records);
          writes.push(done);
          return done;
        },
      },
    });
    await store.ready();
    for (const { id, params, seed, fresh, version, via } of rows) {
      const key = Object.fromEntries(Object.entries(params).reverse());
      const [peek, other] = via === 'scene' ? ['peekScene', 'peek'] : ['peek', 'peekScene'];
      const check = (expected, stale) => {
        const frame = store[peek](id, key);
        if (!frame || frame.source !== expected.source || frame.asOf !== expected.asOf
          || frame.data.id !== id || frame.data.phase !== expected.data.phase
          || !!frame.stale !== stale || frame.version !== version) {
          throw new Error([mode, id, expected.source, '快照不匹配'].join(' '));
        }
        if (store[peek](id, { ...params, other: true }) || store[other](id, params)) {
          throw new Error('订阅身份串值 ' + id);
        }
      };
      if (mode !== 'seed') check(mode === 'verify' ? fresh : seed, true);
      if (mode === 'verify') continue;
      store[via === 'scene' ? 'subscribeScene' : 'subscribe'](id, params, () => {});
      const event = mode === 'seed' ? seed : fresh;
      channels.get(id)({ ...event, version });
      check(event, false);
    }
    store.dispose();
    if (channels.size !== 0) throw new Error('仍有活跃订阅');
    await Promise.all(writes);
  }, { rows: batch, mode: phase });
}

async function verify(homeDir, plugins) {
  const matrix = await inventory(homeDir, plugins);
  const cases = await casesOf(matrix, homeDir);
  // 只把平台和临时目录传给构建器与浏览器。
  for (const key of ['SystemRoot', 'PATH', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA', 'TEMP', 'TMP']) {
    if (env[key]) process.env[key] = env[key];
  }
  const scenes = new Map(matrix.groups.map(group => [group.scene.id, group]));
  const batches = Map.groupBy(cases, row => scenes.get(row.id).sources.indexOf(row.source));
  const direct = readAudit().filter(r => r.scene === '无直接绑定');
  const { outputFiles } = await build({
    absWorkingDir: fileURLToPath(core),
    stdin: {
      contents: "export * from './dataset-store.ts'; export * from './dataset-cache-persistence.ts';",
      resolveDir: fileURLToPath(new URL('src/client/', core)),
    },
    bundle: true, format: 'iife', globalName: 'cache', write: false, platform: 'browser',
  });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  let switched = 0;
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    async function exercise(index, batch) {
      const file = join(homeDir, 'snapshots-' + index + '.sqlite');
      for (const phase of ['seed', 'isolate', 'upgrade', 'replay', 'fresh']) await round(file, batch, phase, matrix.providers);
      for (const phase of ['seed', 'fresh', 'verify']) await browserRound(page, outputFiles[0].text, batch, phase);
    }
    for (const [index, group] of batches) {
      await exercise(index, group.map(({ id, params, source, eligible }) => {
        const next = eligible.find(other => other !== source) ?? source;
        if (next !== source) switched++;
        return { id, params, source, next, via: 'scene', version: scenes.get(id).scene.version, at: Date.now() };
      }));
    }
    // 画布按需订阅。诊断 GET 本身不经过 Hub，不创建快照。
    for (let i = 0; i < direct.length; i += 100) {
      await exercise('direct-' + i, direct.slice(i, i + 100).map(row => ({
        via: 'dataset', id: row.dataset, params: JSON.parse(row.测试参数),
        version: matrix.providers.get(row.dataset).current ?? 1, at: Date.now(),
      })));
    }
    console.log({ scenes: scenes.size, bindings: cases.length, switched, direct: direct.length });
  } finally {
    await browser.close();
  }
}

const home = mkdtempSync(join(tmpdir(), 'invest-replay-'));
const plugins = [];
const env = process.env;
const originalFetch = globalThis.fetch;
try {
  // 演练时隔离用户配置。浏览器进程只使用 Playwright 的临时 profile。
  process.env = { DSH_HOME: home, DSH_INVEST_YAHOO_PRIVATE_RSS: '1' };
  globalThis.fetch = blocked;
  await verify(home, plugins);
} finally {
  process.env = env;
  globalThis.fetch = originalFetch;
  for (const plugin of plugins.reverse()) plugin.dispose();
  rmSync(home, { recursive: true, force: true });
}
