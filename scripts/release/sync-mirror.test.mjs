/**
 * 发布后的镜像同步:缺版本才触发、轮询到任务成功、再等清单里真的出现。
 * 全部用注入的假 fetch / 假时钟,不碰真的 npmmirror。
 *
 *   node --test scripts/release/
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { syncMirrorRelease } from './sync-mirror.mjs';

/**
 * 一套假镜像:包清单 + 同步任务。
 * @param options.versions - 包名 → 清单里已有的版本。
 * @param options.states - 包名 → 每次查询同步任务依次返回的状态,最后一项会一直重复。
 * @returns 注入点。
 */
function harness(options = {}) {
  const versions = new Map(Object.entries(options.versions ?? {}).map(([name, list]) => [name, new Set(list)]));
  const states = options.states ?? {};
  const polls = new Map();
  const tasks = new Map();
  const calls = [];
  let nextId = 0;
  let clock = 0;
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET' });
    const taskMatch = /\/-\/package\/([^/]+)\/syncs\/([^/]+)$/u.exec(url);
    if (taskMatch !== null) {
      const name = decodeURIComponent(taskMatch[1]);
      const sequence = states[name] ?? ['success'];
      const index = Math.min(polls.get(name) ?? 0, sequence.length - 1);
      polls.set(name, index + 1);
      const state = sequence[index];
      if (state === 'success') {
        versions.get(name).add(tasks.get(taskMatch[2]).version);
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, state }) };
    }
    const syncMatch = /\/-\/package\/([^/]+)\/syncs$/u.exec(url);
    if (syncMatch !== null && init.method === 'PUT') {
      const name = decodeURIComponent(syncMatch[1]);
      const id = `task-${String(nextId += 1)}`;
      tasks.set(id, { name, version: options.version ?? '1.0.0' });
      return { ok: true, status: 200, json: async () => ({ ok: true, id, state: 'waiting' }) };
    }
    const name = decodeURIComponent(url.slice(url.lastIndexOf('/') + 1));
    return {
      ok: true,
      status: 200,
      json: async () => ({ versions: Object.fromEntries([...versions.get(name)].map((version) => [version, {}])) }),
    };
  };
  return {
    calls,
    options: {
      members: [{ name: 'a', version: '1.0.0' }],
      fetchImpl,
      now: () => clock,
      sleep: async (ms) => { clock += ms; },
    },
  };
}

test('镜像已有这些版本:一个同步都不触发', async () => {
  const { calls, options } = harness({ versions: { a: ['1.0.0'] } });
  const triggered = await syncMirrorRelease({ ...options, log: () => {} });
  assert.deepEqual(triggered, []);
  assert.equal(calls.some((call) => call.method === 'PUT'), false);
});

test('镜像缺版本:触发同步,等任务成功且清单出现后才返回', async () => {
  const { calls, options } = harness({ versions: { a: [] }, states: { a: ['waiting', 'success'] } });
  const triggered = await syncMirrorRelease({ ...options, pollMs: 1000, log: () => {} });
  assert.deepEqual(triggered, ['a']);
  assert.equal(calls.filter((call) => call.method === 'PUT').length, 1);
  assert.ok(calls.some((call) => call.url.endsWith('/-/package/a/syncs/task-1')));
});

test('同步任务失败:直接报错,不等到超时', async () => {
  const { options } = harness({ versions: { a: [] }, states: { a: ['failed'] } });
  await assert.rejects(
    () => syncMirrorRelease({ ...options, log: () => {} }),
    /a 的镜像同步失败/u,
  );
});

test('任务成功但清单一直是旧的:超时报出还在等的包', async () => {
  const versions = new Map([['a', new Set()]]);
  let clock = 0;
  const options = {
    members: [{ name: 'a', version: '1.0.0' }],
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    pollMs: 10,
    timeoutMs: 30,
  };
  const fetchImpl = async (url, init = {}) => {
    if (url.includes('/syncs/task-')) return { ok: true, status: 200, json: async () => ({ ok: true, state: 'success' }) };
    if (url.endsWith('/syncs') && init.method === 'PUT') return { ok: true, status: 200, json: async () => ({ ok: true, id: 'task-1' }) };
    return {
      ok: true,
      status: 200,
      json: async () => ({ versions: Object.fromEntries([...versions.get('a')].map((version) => [version, {}])) }),
    };
  };
  await assert.rejects(
    () => syncMirrorRelease({ ...options, fetchImpl, log: () => {} }),
    /等镜像同步超时/u,
  );
});

test('触发同步的请求不是 2xx:报错并指出包名', async () => {
  const options = {
    members: [{ name: 'a', version: '1.0.0' }],
    fetchImpl: async (url, init = {}) => {
      if (url.endsWith('/syncs') && init.method === 'PUT') {
        return { ok: false, status: 502, json: async () => ({}) };
      }
      return { ok: true, status: 200, json: async () => ({ versions: {} }) };
    },
    log: () => {},
  };
  await assert.rejects(
    () => syncMirrorRelease(options),
    /触发 a 的镜像同步失败:HTTP 502/u,
  );
});
