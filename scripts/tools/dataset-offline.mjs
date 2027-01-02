/**
 * Dataset 离线回归。用实际注册和读路径，传输边界内绝不访问上游。
 * node --experimental-transform-types scripts/tools/dataset-offline.mjs [provider ...]
 * 标准输出为逐接口 JSON，失败时退出码非零。只在独立进程运行。
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classify, loadCore, loadProvider, readAudit, resetProvider } from './dataset-credentials.mjs';

const homeDir = mkdtempSync(join(tmpdir(), 'invest-offline-'));
const credentials = { resolve: async () => ({ value: 'offline-fixture' }) };
const names = process.argv.slice(2);
const groups = Map.groupBy(readAudit(), row => row.provider);
const results = [];
let attempts = 0;
function deny() {
  attempts++;
  throw new Error('禁止外部传输');
}
globalThis.fetch = deny;
Socket.prototype.connect = deny;
process.env = { DSH_INVEST_YAHOO_PRIVATE_RSS: '1', DSH_HOME: homeDir };
const { createDatasetReader } = await loadCore('host/invest/datasets/read');
const { createDatasetRegistry, datasetCacheTtlMs, datasetMinIntervalMs } = await loadCore('host/invest/datasets/registry');
const { createDatasetPort } = await loadCore('host/invest/datasets/port');
const { createFetchJson } = await loadCore('host/feed/index');
const { createHostGate } = await loadCore('host/feed/host-gate');
const { createOutboundGuard, createSemaphore } = await loadCore('host/feed/guard');
const { DATASET_PAYLOAD_MAX_BYTES } = await loadCore('shared/invest/dataset');

// 对真实注册项逐项验证。批内重复、批外冲突都不得残留部分注册。
function registrations(datasets, rows) {
  const registry = createDatasetRegistry();
  assert.deepEqual(datasets.map(p => p.id).sort(), rows.map(row => row.dataset).sort());
  for (const p of datasets) {
    assert.equal(p.plugin, 'dsh-invest-provider-' + rows[0].provider, p.id);
    assert.throws(() => registry.provideMany([...datasets, p]));
    assert.equal(registry.list().length, 0);
    const off = registry.provide(p);
    assert.equal(registry.get(p.id), p);
    assert.throws(() => registry.provideMany(datasets));
    assert.deepEqual(registry.list(), [p]);
    off();
    assert.equal(registry.get(p.id), undefined);
  }
  const release = registry.provideMany(datasets);
  assert.equal(registry.info().length, rows.length);
  release();
  assert.equal(registry.list().length, 0);
}

// 替换 read 的返回值来单测宿主边界。UTF-8 序列化后先恰好达到该项预算，再超一个字节。
async function readerChecks(provider, row) {
  let time = 1000;
  let calls = 0;
  const reader = createDatasetReader({ now: () => time, port: {} });
  const max = provider.maxBytes ?? DATASET_PAYLOAD_MAX_BYTES;
  const ttl = datasetCacheTtlMs(provider);
  assert.equal(max, Number(row['载荷上限字节']));
  assert.equal(ttl, Number(row['TTL 毫秒']));
  assert.equal(datasetMinIntervalMs(provider), Number(row['最短间隔毫秒']));
  const p = { ...provider, async read() { return ++calls; } };
  const read = (params, workspace = 'a') => reader.read(p, params, { workspace });
  try {
    for (const params of [[], { limit: NaN }, 'string']) {
      assert.equal((await read(params)).error?.code, 'bad-request');
    }
    assert.equal(calls, 0);
    const [a, b] = await Promise.all([read({ x: 1, y: 2 }), read({ y: 2, x: 1 })]);
    assert.equal(a.data, 1);
    assert.equal(b.data, 1);
    assert.equal((await read({ x: 1, y: 3 })).data, 2);
    assert.equal((await read({ x: 1, y: 2 }, 'b')).data, 3);
    time += ttl - 1;
    assert.equal((await read({ x: 1, y: 2 })).data, 1);
    time++;
    assert.equal((await read({ x: 1, y: 2 })).data, 4);
    const boundary = '中' + 'x'.repeat(max - 5);
    p.read = async () => boundary;
    assert.equal((await read({})).data, boundary);
    p.read = async () => { calls++; return boundary + '!'; };
    assert.equal((await read({ n: 2 })).error?.code, 'upstream-error');
    assert.equal((await read({ n: 2 })).error?.code, 'upstream-error');
    assert.equal(calls, 5);
    const asOf = time;
    time += ttl;
    const stale = await read({});
    assert.equal(stale.stale, true);
    assert.equal(stale.asOf, asOf);
    assert.equal(stale.data, boundary);
    assert.equal(calls, 6);
    reader.invalidate(p.id);
    assert.equal((await read({})).ok, false);
    assert.equal(calls, 7);
  } finally {
    reader.dispose();
  }
}

// 读两次同参数，再推进两个宿主闸门的时钟。恢复探测直接调用同一出口，
// 不推进 provider 内部的账户、分钟或日限时钟，也不把宿主恢复算作供应商配额通过。
async function transport(row, mode) {
  const malformed = mode === 'malformed';
  const { provider, dataset } = row;
  await resetProvider(provider);
  const app = await loadProvider(provider, { credentials, homeDir });
  const source = app.datasets.find(p => p.id === dataset);
  const params = JSON.parse(row['测试参数']);
  let time = 1000;
  const now = () => time;
  const hostGate = createHostGate({ now, random: () => 0.5 });
  const guard = createOutboundGuard({ now });
  const targets = new Set();
  const body = { unexpected: { value: true } };
  let dials = 0;
  let ports = 0;
  let recovering = false;
  const dial = async url => {
    targets.add(url);
    dials++;
    return {
      status: malformed || recovering ? 200 : 429,
      headers: new Headers({ 'retry-after': '60' }),
      text: async () => JSON.stringify(body),
      arrayBuffer: async () => Uint8Array.of(1, 2, 3).buffer,
    };
  };
  const http = createFetchJson(dial, 1000, { hostGate, guard, semaphore: createSemaphore(6) });
  const raw = async () => {
    ports++;
    return { status: 429, body, bytes: Uint8Array.of(1, 2, 3) };
  };
  const reader = createDatasetReader({
    port: {},
    portFor: (_workspace, signal) => mode === 'raw' ? { fetchJson: raw } : createDatasetPort(async () => {
      ports++;
      return http;
    }, signal),
  });
  const read = () => reader.read(source, params, { force: true });
  try {
    const first = await read();
    if (mode === 'raw') {
      assert.ok(ports > 0, dataset);
      const sent = ports;
      await read();
      return { raw: ports - sent };
    }
    assert.ok(dials > 0, dataset + ' 未到达传输层 ' + first.error?.code);
    if (malformed) return { malformed: first.ok ? 'ok' : first.error.code };
    const before = dials;
    const sent = ports;
    const second = await read();
    assert.equal(first.error?.code, 'rate-limited', dataset);
    assert.equal(second.error?.code, 'rate-limited', dataset);
    assert.equal(dials, before, dataset);
    const extraPorts = ports - sent;
    time += 59_999;
    for (const target of targets) {
      await assert.rejects(http(target), { code: 'rate-limited' });
    }
    assert.equal(dials, before);
    time++;
    recovering = true;
    for (const target of targets) assert.equal((await http(target)).status, 200);
    assert.equal(dials, before + targets.size);
    if (extraPorts) await queueChecks(targets.values().next().value);
    return { extraPorts, recovered: targets.size };
  } finally {
    reader.dispose();
    app.dispose();
  }
}

// 将实际出站主机带入并发验证。两个工作区各 6 个并发位，共享同一主机闸门。
// 同步发出 36 个不同参数，10 个突发、24 个排队、2 个拒绝，再取消并释放首批。
async function queueChecks(target) {
  const gate = createHostGate({ now: () => 1000 });
  const held = Promise.withResolvers();
  const controller = new AbortController();
  let dials = 0;
  const dial = async () => {
    dials++;
    await held.promise;
    return { status: 200, json: async () => ({}) };
  };
  const workspaces = [0, 1].map(() => createFetchJson(dial, 1000, {
    hostGate: gate, guard: createOutboundGuard(), semaphore: createSemaphore(6),
  }));
  const pending = Promise.allSettled(Array.from({ length: 36 }, (_, index) => {
    const url = new URL(target);
    url.searchParams.set('sample', String(index));
    return workspaces[index % 2](url.href, { signal: controller.signal });
  }));
  await new Promise(resolve => setImmediate(resolve));
  const { waiting, rejected } = gate.snapshot().hosts[0];
  controller.abort();
  held.resolve();
  const done = await pending;
  assert.equal(done.filter(item => item.reason?.code === 'rate-limited').length, 2);
  assert.deepEqual([dials, waiting, rejected, gate.snapshot().hosts[0].waiting], [10, 24, 2, 0]);
}

async function availability(name, rows) {
  const keyed = new Set(rows.filter(row => classify(row)[0] === '必需').map(row => row.dataset));
  const scoped = { resolve: async (_, workspace) => workspace === homeDir ? { value: 'test-key' } : undefined };
  const app = await loadProvider(name, { credentials: scoped, homeDir });
  try {
    for (const binding of app.bindings) {
      const key = binding.scene + '/' + binding.source;
      const enabled = async workspace => await binding.available?.({ workspace }) !== false;
      assert.equal(await enabled(homeDir), true, key);
      assert.equal(await enabled(join(homeDir, 'empty')), !keyed.has(binding.source), key);
      assert.equal(await enabled(homeDir), true, key);
    }
  } finally {
    app.dispose();
  }
}

async function run(name, rows) {
  const app = await loadProvider(name, { credentials, homeDir });
  try {
    registrations(app.datasets, rows);
    await availability(name, rows);
    for (const row of rows) {
      const dataset = row.dataset;
      const p = app.datasets.find(item => item.id === dataset);
      try {
        await readerChecks(p, row);
        const result = { dataset };
        if (name !== 'baostock' && name !== 'natural-earth') {
          Object.assign(result, await transport(row, 'raw'), await transport(row, 'wired'), await transport(row, 'malformed'));
          assert.equal(result.malformed, 'upstream-error', dataset);
        }
        results.push(result);
      } catch (error) {
        console.error(dataset, error.message.slice(0, 250), error.stack.split('\n').find(line => line.includes(' at ')));
        process.exitCode = 1;
      }
    }
  } finally {
    app.dispose();
  }
}

try {
  for (const name of names.length ? names : groups.keys()) {
    assert.ok(groups.has(name), name);
    await run(name, groups.get(name));
  }
  assert.equal(attempts, 0);
  console.log(JSON.stringify(results));
  console.error('离线回归通过 ' + results.length + ' 项，HTTP ' + results.filter(r => r.recovered).length + ' 项');
} finally {
  rmSync(homeDir, { recursive: true, force: true });
}
