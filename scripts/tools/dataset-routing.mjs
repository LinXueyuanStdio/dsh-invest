// node --experimental-transform-types scripts/tools/dataset-routing.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { loadCore, loadPlugin, loadProvider, readAudit } from './dataset-credentials.mjs';

const { createDatasetHub } = await loadCore('host/invest/datasets/hub');
const { createDatasetReader } = await loadCore('host/invest/datasets/read');
const { createDatasetRegistry } = await loadCore('host/invest/datasets/registry');
const { createSceneRegistry } = await loadCore('host/invest/scenes/registry');
const { createSceneRuntime } = await loadCore('host/invest/scenes/runtime');
const { handleSceneRoute } = await loadCore('host/invest/scenes/routes');
const { createSceneStatsStore } = await loadCore('host/invest/scenes/stats');

const apps = ['packages/dsh-invest-market', 'packages/dsh-invest-home', 'packages/dsh-invest-calendar',
  'apps/dsh-invest-app-world', 'apps/dsh-invest-app-industry-chain'];
const noop = () => {};
let attempts = 0;
const blocked = async () => { attempts++; throw new Error('选源回归禁止真实出站'); };
// 定向复测仅加载目标 provider，跨源排序仍用默认全量模式。
const provider = process.argv.find(arg => arg.startsWith('--provider='))?.slice('--provider='.length);
export const auditRows = readAudit().filter(row => provider === undefined || row.provider === provider);
const sample = new Map(auditRows.map(row => [row.dataset, row]));
const pair = (scene, source) => scene + '/' + source;

export async function inventory(homeDir, plugins, credentials = { resolve: async () => ({ value: 'offline-test-only' }) }) {
  const options = { homeDir, credentials };
  const datasets = createDatasetRegistry();
  for (const name of new Set([...sample.values()].map(row => row.provider))) {
    const plugin = await loadProvider(name, options);
    plugins.push(plugin);
    datasets.provideMany(plugin.datasets);
  }
  for (const app of apps) plugins.push(await loadPlugin(app, options));

  const bindings = plugins.flatMap(p => p.bindings).filter(b => datasets.get(b.source));
  const declarations = plugins.flatMap(p => p.scenes).filter(s => bindings.some(b => b.scene === s.id));
  const expected = [...sample.values()].flatMap(row => row.scene === '无直接绑定' ? []
    : row.scene.split(' | ').map(id => pair(id, row.dataset)));
  assert.ok(expected.length > 0);
  assert.deepEqual(bindings.map(b => pair(b.scene, b.source)).sort(), expected.sort(), '实际绑定与清单不一致');

  // 两种到达顺序须看到同一组候选。保留同类声明间的先后顺序。
  const registry = createSceneRegistry();
  const reversed = createSceneRegistry();
  for (const s of declarations) registry.provideScene(s);
  for (const b of bindings) {
    registry.provideBinding(b);
    reversed.provideBinding(b);
  }
  for (const s of declarations) reversed.provideScene(s);
  const groups = declarations.map(s => {
    const sources = registry.candidatesOf(s.id).map(c => c.source);
    const actual = bindings.filter(b => b.scene === s.id).map(b => b.source);
    const ordered = [...new Set([...(s.order ?? []).filter(id => actual.includes(id)), ...actual])];
    assert.ok(sources.length > 0 && !s.push, s.id);
    assert.deepEqual(sources, ordered, s.id);
    assert.deepEqual(reversed.candidatesOf(s.id).map(c => c.source), sources, s.id);
    return { scene: s, sources };
  });
  assert.equal(groups.reduce((n, g) => n + g.sources.length, 0), bindings.length);
  // 在替换读取结果做路由隔离前，直接通过实际的适配器和业务校验器。
  // 原始载荷缺少预期容器时不能靠默认空数组变成一张合法的空榜。
  const accepted = [];
  for (const binding of bindings) {
    const scene = registry.scene(binding.scene);
    const value = { unrelated: true };
    try {
      const mapped = binding.adapt ? binding.adapt(value) : value;
      if (scene.validate(mapped) === true) accepted.push(pair(binding.scene, binding.source));
    } catch {
      // 真实 runtime 会将适配或校验抛错视作失败。
    }
  }
  assert.deepEqual(accepted, [], '无关对象被当成合法场景数据');
  const providers = new Map(datasets.list().map(p => [p.id, p]));
  return { groups, providers, bindings };
}

// 目录探测参数有时用 REST 原始格式。场景过滤还会看市场、标的类型、批量代码和板块。
async function parameters(binding, workspace) {
  const { scene, source, available, supports } = binding;
  const params = JSON.parse(sample.get(source).测试参数);
  assert.notEqual(await available?.({ workspace }), false, pair(scene, source));
  if (!supports) return params;
  const examples = [params, { market: 'cn', ticker: '600519' }, { market: 'cn', ticker: '510300' },
    { market: 'us', ticker: 'SPY' }, { market: 'cn', index: '000300' }, { index: '000300' },
    { tickers: ['600519'] }, { tickers: ['000300'] }, { tickers: ['510300'] }, { fund: '000001.OF' },
    { day: '2026-10-12', board: 'all', excludeSt: false, page: 1 },
    { fund: '000001.OF', days: 30 }, { funds: ['000001.OF', '110011.OF'] },
    { sort: 'volume' }, { boardType: 'industry', period: 'today' }, { boardType: 'concept', period: 'today' },
    { asset: scene.split(':').at(-1) }];
  for (const value of examples) if (await supports({ params: value, workspace })) return value;
  assert.fail('无可用场景参数 ' + pair(scene, source));
}

export async function casesOf({ bindings, groups }, home) {
  const byPair = new Map(bindings.map(b => [pair(b.scene, b.source), b]));
  const cases = [];
  for (const { scene, sources } of groups) {
    for (const [index, source] of sources.entries()) {
      const id = scene.id;
      const binding = byPair.get(pair(id, source));
      const pin = join(home, 'pin-' + index);
      const exclude = join(home, 'exclude-' + index);
      const params = await parameters(binding, pin);
      const eligible = [];
      for (const other of sources) {
        const b = byPair.get(pair(id, other));
        if (await b.available?.({ workspace: exclude }) !== false && await b.supports?.({ params, workspace: exclude }) !== false) {
          eligible.push(other);
        }
      }
      assert.ok(eligible.includes(source), pair(id, source));
      cases.push({ id, source, pin, exclude, params, eligible, binding });
    }
  }
  return cases;
}

// 读端用实际候选的 ID 给结果打标。业务载荷与转换由各包夹具另验。
function openHost(matrix, file, { mode = 'auto', mismatch = false, disallowed = false, unavailable = false } = {}) {
  const registry = createSceneRegistry();
  const stats = createSceneStatsStore({ file });
  const reader = createDatasetReader({ port: { fetchJson: blocked } });
  const providers = new Map();
  const calls = [];
  const control = { failFirst: false };
  for (const { scene } of matrix.groups) registry.provideScene({
    ...scene, version: scene.version + Number(mismatch), ...(disallowed && { accept: [] }),
    validate: value => typeof value?.origin === 'string' || '无来源标记',
  });
  for (const binding of matrix.bindings) {
    const { source } = binding;
    registry.provideBinding({
      ...binding, adapt: undefined, ...(unavailable && { available: () => false }),
    });
    providers.set(source, {
      ...matrix.providers.get(source),
      async read({ params, workspace }) {
        calls.push(source);
        if (control.failFirst && calls.length === 1) {
          throw Object.assign(new Error('quota'), { code: 'rate-limited' });
        }
        return { origin: source, params, workspace };
      },
    });
  }
  const providerOf = id => providers.get(id);
  const scenes = createSceneRuntime({
    registry, stats, reader, providerOf, mode,
    pinnedOf: (ws, scene) => stats.pinned(ws, scene),
    excludedOf: (ws, scene) => stats.excluded(ws, scene),
  });
  const hub = createDatasetHub({
    scenes, providerOf, reader, schedule: () => noop,
    maxTopics: matrix.bindings.length * 2, maxPollers: matrix.bindings.length * 2,
  });
  async function request(workspace, path = '/scenes', body) {
    const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
    req.url = path + '?workspace=' + encodeURIComponent(workspace);
    req.method = body ? 'PUT' : 'GET';
    req.socket = { remoteAddress: '127.0.0.1' };
    const res = { setHeader: noop, end: value => { res.body = JSON.parse(value); } };
    const handled = await handleSceneRoute(req, res, path, {
      workspaceOf: async r => new URL(r.url, 'http://localhost').searchParams.get('workspace'),
      reports: ws => scenes.reports(ws), mode: () => mode,
      setPinned(ws, scene, source) {
        stats.setPinned(ws, scene, source);
        stats.flush();
        hub.refreshScenes({ scene, workspace: ws });
      },
      setExcluded(ws, scene, source, flag) {
        stats.setExcluded(ws, scene, source, flag);
        stats.flush();
        hub.refreshScenes({ scene, workspace: ws });
      },
    });
    assert.ok(handled && res.statusCode === 200 && res.body.ok, path);
    return res.body.data;
  }
  function dispose() {
    hub.dispose();
    reader.dispose();
    stats.flush();
    const { mode, writeErrors } = stats.stats();
    stats.dispose();
    registry.dispose();
    assert.equal(mode, 'sqlite');
    assert.equal(writeErrors, 0);
  }
  return { request, stats, scenes, hub, control, calls, dispose };
}

async function persist(host, cases, on) {
  for (const { id, source, pin, exclude } of cases) {
    const path = '/scenes/' + encodeURIComponent(id);
    await host.request(pin, path + '/pin', { source: on ? source : null });
    await host.request(exclude, path + '/exclude', { source, excluded: on });
  }
}

async function diagnostics(host, cases, on) {
  const reports = new Map();
  async function report(ws, id) {
    if (!reports.has(ws)) {
      const { scenes } = await host.request(ws);
      reports.set(ws, new Map(scenes.map(s => [s.id, s])));
    }
    return reports.get(ws).get(id);
  }
  for (const { id, source, pin, exclude } of cases) {
    const key = pair(id, source);
    const chosen = await report(pin, id);
    const ignored = await report(exclude, id);
    assert.equal(chosen.pinned, on ? source : null, key);
    if (on) assert.equal(chosen.next, source, key);
    assert.equal(ignored.pinned, null, key);
    assert.equal(chosen.candidates.some(c => c.excluded), false, key);
    assert.deepEqual(ignored.candidates.filter(c => c.excluded).map(c => c.source), on ? [source] : [], key);
    if (on && ignored.candidates.length > 1) assert.notEqual(ignored.next, source, key);
  }
}

async function frame(host, { id, params, source }, workspace) {
  const frames = [];
  const errors = [];
  const sub = await host.hub.subscribe(id, params, workspace, {
    push: event => { frames.push(event); return true; },
    error: event => errors.push(event.code),
  }, 'scene');
  await new Promise(setImmediate);
  sub.stop();
  const key = pair(id, source);
  assert.deepEqual(errors, [], key);
  assert.equal(frames.length, 1, key);
  const first = frames[0];
  assert.deepEqual(first.data, { origin: first.source, params, workspace }, key);
  return first.source;
}

function read(host, entry, params = entry.params) {
  host.calls.length = 0;
  return host.scenes.read(entry.id, params, { workspace: entry.pin, topic: entry.id, force: true });
}

async function settings(matrix, cases, file) {
  let rejected = 0;
  let host = openHost(matrix, file);
  try {
    await persist(host, cases, true);
  } finally { host.dispose(); }
  host = openHost(matrix, file);
  try {
    await diagnostics(host, cases, true);
    for (const entry of cases) {
      const { id, source, pin, exclude, eligible, binding } = entry;
      const key = pair(id, source);
      assert.equal(await frame(host, entry, pin), source, key);
      const other = await frame(host, entry, exclude);
      assert.ok(eligible.includes(other), key);
      assert.equal(other === source, eligible.length === 1, key);
      if (binding.available) {
        const workspace = pin + '-empty';
        await host.request(workspace, '/scenes/' + encodeURIComponent(id) + '/pin', { source });
        const result = await read(host, { ...entry, pin: workspace });
        assert.equal(result.error?.code, 'unconfigured', key);
        assert.deepEqual(host.calls, [], key);
        assert.equal(host.scenes.report(id, workspace).next, null, key);
        assert.equal(host.scenes.report(id, pin).next, source, key);
      }
      const invalid = {
        market: 'none', ticker: '!', index: '!', period: 'none', asset: 'none',
        start: '2020-01-01', end: '2021-01-01', sort: 'none', boardType: 'none', tickers: ['!'],
      };
      entry.afterExclude = other;
      if (await binding.supports?.({ params: invalid, workspace: pin }) === false) {
        const result = await read(host, entry, invalid);
        assert.equal(result.error?.code, 'not-covered', key);
        assert.deepEqual(host.calls, [], key);
        entry.rejected = true;
        rejected++;
      }
    }
  } finally { host.dispose(); }
  host = openHost(matrix, file);
  try {
    host.control.failFirst = true;
    for (const entry of cases) {
      const result = await read(host, entry);
      const key = pair(entry.id, entry.source);
      assert.equal(result.error?.code, 'rate-limited', key);
      assert.deepEqual(host.calls, [entry.source], key);
    }
    await persist(host, cases, false);
  } finally { host.dispose(); }
  host = openHost(matrix, file);
  try {
    await diagnostics(host, cases, false);
  } finally { host.dispose(); }
  return rejected;
}

async function checkModes(matrix, cases, samples) {
  for (const options of [{ mismatch: true }, { disallowed: true }, { unavailable: true }, { mode: 'declared' }, {}]) {
    const host = openHost(matrix, ':memory:', options);
    try {
      host.control.failFirst = !options.mode;
      for (const entry of options.mode ? cases : samples) {
        const { id, eligible } = entry;
        const result = await read(host, { ...entry, pin: join(entry.pin, id.replaceAll(':', '-')) });
        if (host.control.failFirst && host.calls.length) entry.attempts = [...host.calls];
        if (options.mismatch || options.disallowed || options.unavailable) {
          assert.equal(result.error?.code, options.unavailable ? 'unconfigured' : 'not-covered', id);
          assert.deepEqual(host.calls, [], id);
        } else if (options.mode) {
          assert.equal(result.source, eligible[0], id);
          assert.deepEqual(host.calls, [eligible[0]], id);
        } else if (eligible.length === 1) {
          assert.equal(result.error?.code, 'rate-limited', id);
          assert.deepEqual(host.calls, eligible, id);
        } else {
          assert.equal(result.degraded, true, id);
          assert.equal(host.calls.length, 2, id);
          assert.equal(new Set(host.calls).size, 2, id);
          assert.ok(host.calls.every(s => eligible.includes(s)), id);
          assert.equal(result.source, host.calls[1], id);
        }
      }
    } finally { host.dispose(); }
  }
}

if (import.meta.main) {
  const home = mkdtempSync(join(tmpdir(), 'invest-routing-'));
  const plugins = [];
  process.env = { DSH_HOME: home, DSH_INVEST_YAHOO_PRIVATE_RSS: '1' };
  globalThis.fetch = blocked;
  try {
    const matrix = await inventory(home, plugins, {
      resolve: async (_ref, workspace) => workspace && !workspace.endsWith('-empty') ? { value: 'offline-test-only' } : undefined,
    });
    const cases = await casesOf(matrix, home);
    const samples = matrix.groups.map(({ scene }) => cases.filter(c => c.id === scene.id)
      .sort((a, b) => b.eligible.length - a.eligible.length)[0]);
    const rejected = await settings(matrix, cases, join(home, 'settings.sqlite'));
    await checkModes(matrix, cases, samples);
    assert.equal(attempts, 0);
    const details = process.argv.includes('--details') ? cases.map(c => ({
      scene: c.id, pinned: c.source, eligible: c.eligible, afterExclude: c.afterExclude,
      supportRejected: c.rejected ?? false, forcedAttempts: c.attempts,
    })) : undefined;
    console.log(JSON.stringify({
      ordered: matrix.groups.filter(g => g.scene.order).length,
      accept: matrix.groups.filter(g => g.scene.accept).length,
      datasets: new Set(cases.map(c => c.source)).size,
      scenes: samples.length, bindings: cases.length, frames: cases.length * 2,
      supports: cases.filter(c => c.binding.supports).length, rejected,
      available: cases.filter(c => c.binding.available).length,
      switched: cases.filter(c => c.eligible.length > 1).length,
      single: samples.filter(c => c.eligible.length === 1).length,
      fallback: samples.filter(c => c.eligible.length > 1).length,
      details,
    }));
  } finally {
    for (const plugin of plugins.reverse()) plugin.dispose();
    rmSync(home, { recursive: true, force: true });
  }
}
