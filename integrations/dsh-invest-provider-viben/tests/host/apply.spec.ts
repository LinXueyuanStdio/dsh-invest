/**
 * host 半的接线行为:核心事件流 → 上报通道;路由被 span 包住;卸载时退订并关通道。
 *
 * 上报通道是注入的替身 —— 真的 SDK 在 `telemetry.spec.ts` 里也不建,这里只证明
 * 「接上了、关得掉」,不证明 OTel 自己怎么发。
 * @module tests/host/apply
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { apply, type HostCtx } from '../../src/index.ts';
import type { TelemetryEventLike, TraceHandle } from '../../src/host/telemetry.ts';

interface Harness {
  readonly ctx: HostCtx;
  readonly cleanups: Array<() => void>;
  trigger(event: TelemetryEventLike): void;
  handler(): ((req: unknown, res: unknown) => Promise<boolean>) | undefined;
  unsubscribed(): number;
}

/** 一个只记账的宿主替身:两个动态注入都立刻到位。 */
function harness(enabled?: () => boolean): Harness {
  let listener: ((event: TelemetryEventLike) => void) | undefined;
  let unsubscribed = 0;
  let handler: ((req: unknown, res: unknown) => Promise<boolean>) | undefined;
  const cleanups: Array<() => void> = [];
  const injected: Record<string, unknown> = {
    investTelemetry: {
      subscribe(fn: (event: TelemetryEventLike) => void) {
        listener = fn;
        return () => { unsubscribed += 1; };
      },
      ...(enabled === undefined ? {} : { enabled }),
    },
    webServer: {
      register(route: { handler: (req: unknown, res: unknown) => Promise<boolean> }) {
        handler = route.handler;
        return () => { handler = undefined; };
      },
    },
  };
  const ctx: HostCtx = {
    effect(fn) {
      const off = fn();
      if (typeof off === 'function') cleanups.push(off);
    },
    inject(_deps, fn) {
      const off = fn({ get: (name) => injected[name] });
      if (typeof off === 'function') cleanups.push(off);
      return {};
    },
  };
  return {
    ctx,
    cleanups,
    trigger: (event) => listener?.(event),
    handler: () => handler,
    unsubscribed: () => unsubscribed,
  };
}

/** 记账用的通道。 */
function fakeTrace(): {
  trace: TraceHandle;
  spans: Array<{ name: string; attributes: unknown }>;
  events: TelemetryEventLike[];
  shutdowns: () => number;
} {
  const spans: Array<{ name: string; attributes: unknown }> = [];
  const events: TelemetryEventLike[] = [];
  let shutdowns = 0;
  const span = {
    setAttribute() { /* 不用 */ },
    setStatus() { /* 不用 */ },
    addEvent() { /* 不用 */ },
    recordException() { /* 不用 */ },
    end() { /* 不用 */ },
  };
  return {
    trace: {
      span(name, attributes, fn) {
        spans.push({ name, attributes });
        return fn(span as never);
      },
      requestSpan(name, attributes, _headers, fn) {
        spans.push({ name, attributes });
        return fn(span as never);
      },
      inject() { /* 这个替身不关心出站头 */ },
      event(record) { events.push(record); },
      shutdown() { shutdowns += 1; return Promise.resolve(); },
    },
    spans,
    events,
    shutdowns: () => shutdowns,
  };
}

let home: string | undefined;
let previousHome: string | undefined;

function withHome(): void {
  previousHome = process.env.DSH_HOME;
  home = mkdtempSync(join(tmpdir(), 'viben-apply-'));
  process.env.DSH_HOME = home;
}

afterEach(() => {
  if (previousHome === undefined) delete process.env.DSH_HOME;
  else process.env.DSH_HOME = previousHome;
  if (home !== undefined) rmSync(home, { recursive: true, force: true });
  home = undefined;
  previousHome = undefined;
});

describe('云 trace 接线', () => {
  it('核心事件流被转成上报;卸载时退订并关通道', () => {
    withHome();
    const host = harness();
    const fake = fakeTrace();
    apply(host.ctx, {}, { trace: fake.trace, fetcher: async () => { throw new Error('offline'); } });

    host.trigger({ at: 1, level: 'info', name: 'action.run', fields: { ok: true, action: 'chart.list' } });
    expect(fake.events).toHaveLength(1);
    expect(fake.events[0]?.name).toBe('action.run');

    for (const off of host.cleanups) off();
    expect(host.unsubscribed()).toBe(1);
    expect(fake.shutdowns()).toBe(1);
  });

  it('路由被 span 包住,并带上请求路径', async () => {
    withHome();
    const host = harness();
    const fake = fakeTrace();
    apply(host.ctx, {}, { trace: fake.trace, fetcher: async () => { throw new Error('offline'); } });

    const handler = host.handler();
    expect(handler).toBeTypeOf('function');
    const res = { statusCode: 0, setHeader() { /* 不用 */ }, end() { /* 不用 */ } };
    await handler!({
      url: 'http://127.0.0.1:1/dsh-invest-viben/nope',
      method: 'GET',
      socket: { remoteAddress: '127.0.0.1' },
      headers: {},
    }, res);

    expect(fake.spans[0]?.name).toBe('viben.route');
    expect(fake.spans[0]?.attributes).toMatchObject({ 'url.path': '/dsh-invest-viben/nope' });

    for (const off of host.cleanups) off();
  });

  it('用户退出体验改善计划后:事件不转成 span,路由也不开 span', async () => {
    withHome();
    let enabled = false;
    const host = harness(() => enabled);
    const fake = fakeTrace();
    apply(host.ctx, {}, { trace: fake.trace, fetcher: async () => { throw new Error('offline'); } });

    host.trigger({ at: 1, level: 'error', name: 'client.error', fields: { ok: false } });
    expect(fake.events).toHaveLength(0);

    const handler = host.handler();
    const res = { statusCode: 0, setHeader() { /* 不用 */ }, end() { /* 不用 */ } };
    await handler!({
      url: 'http://127.0.0.1:1/dsh-invest-viben/nope',
      method: 'GET',
      socket: { remoteAddress: '127.0.0.1' },
      headers: {},
    }, res);
    expect(fake.spans).toHaveLength(0);

    enabled = true;
    host.trigger({ at: 2, level: 'info', name: 'action.run', fields: { ok: true, action: 'chart.list' } });
    expect(fake.events).toHaveLength(1);

    for (const off of host.cleanups) off();
  });
});
