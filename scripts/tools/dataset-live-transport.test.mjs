import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createProbeTransport } from './dataset-live-transport.mjs';

const url = 'https://example.invalid/a';
const init = { signal: new AbortController().signal };
const evidence = (dataset = 'test:one') => ({ dataset, hosts: new Set(), http: [] });

function harness(overrides = {}) {
  let clock = 0;
  const calls = [];
  const transport = createProbeTransport({
    now: () => clock,
    wait: async ms => { clock += ms; },
    network: async () => { calls.push(clock); return new Response(null); },
    reject: reason => new Error(reason),
    hostGate: { cooling: () => 0 },
    ...overrides,
  });
  return { transport, calls };
}

test('并发提交的同主机请求共享间隔，普通样本第 25 次不再拨号', async () => {
  const { transport, calls } = harness();
  const send = transport(evidence());
  await Promise.all(Array.from({ length: 24 }, () => send(url, init)));
  await assert.rejects(send(url, init), /budget/);
  assert.deepEqual(calls, Array.from({ length: 24 }, (_, i) => i * 1000));
});

test('分页样本另有间隔和硬上限', async () => {
  const { transport, calls } = harness();
  const send = transport(evidence('tencent:ticks'));
  for (let i = 0; i < 55; i++) await send(url, init);
  await assert.rejects(send(url, init), /budget/);
  assert.deepEqual(calls, Array.from({ length: 55 }, (_, i) => i * 550));
});

for (const status of [401, 403, 412, 418, 429]) {
  test('HTTP ' + status + ' 会拦下已排队的同主机其他接口，独立主机仍可用', async () => {
    const calls = [];
    const { transport } = harness({
      network: async target => {
        calls.push(target);
        return new Response(null, { status: target === url ? status : 200 });
      },
    });
    const second = evidence('test:two');
    const first = transport(evidence())(url, init);
    const queued = transport(second)(url + '/b', init);
    await first;
    await assert.rejects(queued, new RegExp('HTTP ' + status));
    assert.deepEqual(second.http, []);
    const other = 'https://other.invalid/';
    await transport(evidence())(other, init);
    assert.deepEqual(calls, [url, other]);
  });
}

test('排队期间发生冷却或取消时不发包', async () => {
  const controller = new AbortController();
  let cooling = 0;
  const { transport, calls } = harness({
    hostGate: { cooling: () => cooling },
    wait: async () => { cooling = 1000; controller.abort(); },
  });
  await transport(evidence())(url, init);
  await assert.rejects(transport(evidence())(url, init), /cooling/);
  await assert.rejects(transport(evidence())(url, { signal: controller.signal }), { name: 'AbortError' });
  assert.deepEqual(calls, [0]);
});

test('按实际读取字节限制响应，超限后停止翻页', async () => {
  const row = evidence();
  const { transport } = harness({ maxBytes: 4, network: async () => new Response('测试') });
  const send = transport(row);
  await assert.rejects((await send(url, init)).text(), /上限/);
  await assert.rejects(send(url, init), /response-too-large/);
  assert.deepEqual(row.http, [200]);
});
