/**
 * 首页黄金白银：用 `infoway.fx` 的最近两根日线算涨跌幅。
 *
 * @module tests/metals
 */

import { describe, expect, it, vi } from 'vitest';
import type { DatasetReadContext } from 'dsh-invest';
import { createMetalsDataset } from '../src/host/metals.ts';
import { klineEnvelope, keyOptions, portOf, quietClient } from './helpers.ts';

/** 两根日线。 */
function rowsOf(prev: number, last: number): Array<Record<string, unknown>> {
  return [
    { t: String(Date.parse('2026-11-20T00:00:00Z') / 1000), o: String(prev), h: String(prev), l: String(prev), c: String(prev), v: '1' },
    { t: String(Date.parse('2026-11-21T00:00:00Z') / 1000), o: String(last), h: String(last), l: String(last), c: String(last), v: '1' },
  ];
}

/** 按请求里的产品路由。 */
function portFor(xau: Array<Record<string, unknown>>, xag: Array<Record<string, unknown>>) {
  return portOf((call) => {
    const body = JSON.stringify(call.body ?? {});
    return body.includes('XAUUSD') ? klineEnvelope('XAUUSD', xau) : klineEnvelope('XAGUSD', xag);
  });
}

/** 读一次。 */
async function read(port: ReturnType<typeof portFor>): Promise<unknown> {
  const dataset = createMetalsDataset({
    client: quietClient(),
    ...keyOptions(),
    now: () => Date.parse('2026-11-21T12:00:00Z'),
  });
  const ctx: DatasetReadContext = { params: {}, port, signal: new AbortController().signal };
  return await dataset.read(ctx);
}

describe('infoway:metals', () => {
  it('金银其中一个请求触发 429 后不重试，并阻止另一工作区用相同 Key 强刷', async () => {
    const port = portOf(() => ({ status: 429, body: null }));
    const dataset = createMetalsDataset({ client: quietClient(), ...keyOptions() });
    const read = (workspace: string) =>
      dataset.read({ params: {}, workspace, port, signal: new AbortController().signal });
    await expect(read('one')).rejects.toMatchObject({ code: 'rate-limited' });
    await expect(read('two')).rejects.toMatchObject({ code: 'rate-limited' });
    expect(port.calls).toHaveLength(1);
  });

  it('周末只给到周五的日线时仍取到两根', async () => {
    const thursday = { t: String(Date.parse('2026-11-19T00:00:00Z') / 1000), o: '2000', h: '2000', l: '2000', c: '2000', v: '1' };
    const friday = { t: String(Date.parse('2026-11-20T00:00:00Z') / 1000), o: '2100', h: '2100', l: '2100', c: '2100', v: '1' };
    const dataset = createMetalsDataset({
      client: quietClient(),
      ...keyOptions(),
      now: () => Date.parse('2026-11-22T12:00:00Z'),
    });
    const payload = await dataset.read({
      params: {},
      port: portFor([thursday, friday], [thursday, friday]),
      signal: new AbortController().signal,
    }) as { quotes: Array<Record<string, unknown>> };
    expect(payload.quotes[0]).toMatchObject({ id: 'xau', price: 2100, changePct: 5 });
  });

  it('两根日线算出涨跌幅', async () => {
    const payload = await read(portFor(rowsOf(2000, 2100), rowsOf(25, 24))) as {
      quotes: unknown[]; unavailable: string[];
    };
    expect(payload.quotes).toMatchObject([
      { id: 'xau', price: 2100, previousClose: 2000, change: 100, changePct: 5 },
      { id: 'xag', price: 24, changePct: -4 },
    ]);
    expect(payload.unavailable).toEqual([]);
  });

  it('一个产品没有数据时进 unavailable', async () => {
    const payload = await read(portFor(rowsOf(2000, 2100), [])) as {
      quotes: unknown[]; unavailable: string[];
    };
    expect(payload.quotes).toHaveLength(1);
    expect(payload.unavailable).toEqual(['xag']);
  });
});

it('缺 Key 不计入上游故障', async () => {
  const dataset = createMetalsDataset(keyOptions(null));
  const result = await dataset.read({ params: {}, port: portFor([], []), signal: new AbortController().signal })
    .catch(error => dataset.classifyError?.(error));
  expect(result).toBe('unconfigured');
});

it('空日线不足两根是未覆盖，畸形成功响应是上游错误', async () => {
  await expect(read(portFor([], []))).rejects.toMatchObject({ code: 'not-covered' });
  for (const data of [{}, [{}], [null], [{ respList: [null] }]]) {
    const port = portOf(() => ({ status: 200, body: { ret: 200, data } }));
    await expect(read(port)).rejects.toMatchObject({ code: 'upstream-error' });
  }
});

it('业务错误不能回显 API Key', async () => {
  const port = portOf(() => ({ status: 200, body: { ret: 401, msg: 'invalid test-key' } }));
  await expect(read(port)).rejects.toMatchObject({ message: expect.not.stringContaining('test-key') });
});

it.each([401, 200])('HTTP %i 鉴权失败，dataset 提示重新配置', async status => {
  const port = portOf(() => ({ status, body: { ret: 401, data: null } }));
  const p = createMetalsDataset({ ...keyOptions(), client: quietClient() });
  expect(await p.read({ params: {}, signal: new AbortController().signal, port })
    .catch(error => p.classifyError?.(error))).toBe('unconfigured');
});

it('金银各取一页，第二页只分得剩余时间，排队取消不再发请求', async () => {
  vi.useFakeTimers({ now: Date.parse('2026-11-21T12:00:00Z') });
  try {
    const timeouts: Array<number | undefined> = [];
    const original = portFor(rowsOf(2000, 2100), rowsOf(25, 24));
    const p = createMetalsDataset({
      credentials: () => ({ resolve: (_, root) => root === '/configured' ? { value: 'fixture' } : undefined }),
      environment: () => ({}),
      client: quietClient(),
    });
    await p.read({
      workspace: '/configured', signal: new AbortController().signal, params: {},
      port: {
        async fetchJson(url, init) {
          timeouts.push(init?.timeoutMs);
          vi.setSystemTime(Date.now() + 250);
          return original.fetchJson(url, init);
        },
      },
    });
    expect(timeouts).toEqual([7500, 7250]);
    expect(original.calls.map(call => call.hasKey && !call.keyInUrl)).toEqual([true, true]);
    const controller = new AbortController();
    const cancelled = portOf(() => {
      controller.abort();
      return klineEnvelope('XAUUSD', []);
    });
    await expect(p.read({ workspace: '/configured', params: {}, signal: controller.signal, port: cancelled }))
      .rejects.toMatchObject({ name: 'AbortError' });
    expect(cancelled.calls).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});
