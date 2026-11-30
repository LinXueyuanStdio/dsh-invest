/**
 * 「运行详情」采样:进程读数、目录体积缓存、工作区不可用时的降级。
 *
 * 这里不扫真实磁盘:体积、卷容量、进程读数全部注入,断言的是拼装与缓存行为。
 * @module tests/host/runtime
 */

import { describe, expect, test, vi } from 'vitest';
import { createRuntimeSampler } from '../../src/host/runtime.ts';

const NOW = Date.parse('2026-11-30T00:00:00.000Z');

function sampler(overrides: Partial<Parameters<typeof createRuntimeSampler>[0]> = {}) {
  return createRuntimeSampler({
    workspaceRoot: async () => '/ws',
    counts: () => ({ routes: 10, actions: 4, venues: 3 }),
    codeOf: () => ({ hostBytes: 100, clientBytes: 200, totalBytes: 300 }),
    sizeOf: async (root) => (root.startsWith('/ws/') ? 1024 : 2048),
    diskOf: async (path) => ({ path, totalBytes: 4096, freeBytes: 1024 }),
    now: () => NOW,
    uptime: () => 3600,
    cpuSample: async () => ({ userMs: 1000, systemMs: 500, totalMs: 1500, percent: (1500 / 3_600_000) * 100 }),
    memoryUsage: () => ({
      rss: 10,
      heapUsed: 6,
      heapTotal: 8,
      external: 1,
      arrayBuffers: 0,
    }),
    cores: () => 8,
    load: () => [1.5, 0.5, 0.25],
    ...overrides,
  });
}

describe('运行详情采样', () => {
  test('进程、卷、插件三段都来自注入值', async () => {
    const snap = await sampler().read();
    expect(snap.ok).toBe(true);
    expect(snap.sampledAt).toBe('2026-11-30T00:00:00.000Z');
    expect(snap.process.pid).toBe(process.pid);
    expect(snap.process.cpu).toMatchObject({
      userMs: 1000,
      systemMs: 500,
      totalMs: 1500,
      cores: 8,
      load: [1.5, 0.5, 0.25],
    });
    expect(snap.process.cpu.percent).toBeCloseTo((1500 / 3_600_000) * 100, 5);
    expect(snap.process.memory).toEqual({
      rss: 10,
      heapUsed: 6,
      heapTotal: 8,
      external: 1,
      arrayBuffers: 0,
    });
    expect(snap.process.startedAt).toBe('2026-11-29T23:00:00.000Z');
    expect(snap.disk).toMatchObject({ path: '/ws', totalBytes: 4096, freeBytes: 1024 });
    expect(snap.plugin).toMatchObject({
      version: expect.any(String),
      build: expect.any(String),
      code: { hostBytes: 100, clientBytes: 200, totalBytes: 300 },
      data: { workspaceBytes: 1024, globalBytes: 2048, totalBytes: 3072 },
      counts: { routes: 10, actions: 4, venues: 3 },
    });
  });

  test('同根重复读取命中缓存:目录体积与代码体积只算一次', async () => {
    const sizeOf = vi.fn(async (root: string) => (root.startsWith('/ws/') ? 1024 : 2048));
    const codeOf = vi.fn(() => ({ hostBytes: 100, clientBytes: 200, totalBytes: 300 }));
    const read = sampler({ sizeOf, codeOf });
    await read.read();
    await read.read();
    expect(sizeOf).toHaveBeenCalledTimes(2);
    expect(codeOf).toHaveBeenCalledTimes(1);
  });

  test('工作区解析失败时数据体积按 0 计,卷容量回退到全局根', async () => {
    const snap = await sampler({
      workspaceRoot: async () => { throw new Error('no workspace'); },
      diskOf: async (path) => ({ path, totalBytes: 1, freeBytes: 1 }),
    }).read();
    expect(snap.plugin.data.workspaceBytes).toBe(0);
    expect(snap.plugin.data.globalBytes).toBe(2048);
    expect(snap.disk?.path).not.toBe('/ws');
  });

  test('体积/卷读取失败不拖垮整次采样', async () => {
    const snap = await sampler({
      sizeOf: async () => { throw new Error('permission'); },
      diskOf: async () => { throw new Error('statfs'); },
    }).read();
    expect(snap.plugin.data).toEqual({ workspaceBytes: 0, globalBytes: 0, totalBytes: 0 });
    expect(snap.disk).toBeNull();
  });
});
