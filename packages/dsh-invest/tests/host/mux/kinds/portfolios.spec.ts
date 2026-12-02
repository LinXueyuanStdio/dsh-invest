/**
 * 组合 kind：只收 refreshSec 与 workspace，身份含工作区与刷新周期。
 * @module tests/host/mux/kinds/portfolios
 */

import { describe, expect, test } from 'vitest';
import {
  createPortfoliosPlanner,
  normalizePortfoliosKey,
  PORTFOLIOS_KIND_INFO,
} from '../../../../src/host/mux/kinds/portfolios.ts';
import type { MuxOpenRequest, MuxSink } from '../../../../src/host/mux/server.ts';
import { createPortfolioSubscription } from '../../../../src/host/trading/portfolio-stream.ts';

function recorder(): { sink: MuxSink; frames: unknown[]; statuses: string[]; errors: string[] } {
  const frames: unknown[] = [];
  const statuses: string[] = [];
  const errors: string[] = [];
  return {
    frames,
    statuses,
    errors,
    sink: {
      push(payload) {
        frames.push(payload);
        return true;
      },
      status(state) { statuses.push(state); },
      error(code) { errors.push(code); },
    },
  };
}

function request(key: unknown, sink: MuxSink, sessionId = 's1'): MuxOpenRequest {
  return { kind: 'portfolios', key, sessionId, sink, signal: new AbortController().signal };
}

describe('key 归一', () => {
  test('缺省 5 秒；夹在 1..300；保留工作区', () => {
    expect(normalizePortfoliosKey({})).toEqual({ refreshSec: 5 });
    expect(normalizePortfoliosKey({ refreshSec: 0 })).toEqual({ refreshSec: 1 });
    expect(normalizePortfoliosKey({ refreshSec: 10_000 })).toEqual({ refreshSec: 300 });
    expect(normalizePortfoliosKey({ refreshSec: 7.6 })).toEqual({ refreshSec: 8 });
    expect(normalizePortfoliosKey({ workspace: ' /work/demo ' })).toEqual({ refreshSec: 5, workspace: '/work/demo' });
  });

  test('未知字段与非法值抛 bad-args', () => {
    expect(() => normalizePortfoliosKey([])).toThrow(/key 必须是对象/);
    expect(() => normalizePortfoliosKey({ scope: 'x' })).toThrow(/未知字段/);
    expect(() => normalizePortfoliosKey({ refreshSec: '5' })).toThrow(/refreshSec/);
    expect(() => normalizePortfoliosKey({ workspace: '' })).toThrow(/workspace/);
  });
});

describe('规划器', () => {
  test('目录项是结构化 key、latest、v1', () => {
    expect(PORTFOLIOS_KIND_INFO).toMatchObject({
      id: 'portfolios',
      key: 'structured',
      delivery: 'latest',
      version: 1,
    });
  });

  test('身份含工作区与刷新周期；同身份可共用上游', async () => {
    const planner = createPortfoliosPlanner({
      workspaceOf: async () => '/work/demo',
      openSubscription: () => ({ stop() {}, mode: 'stream', intervalMs: 5_000 }),
    });
    const first = await planner(request({ refreshSec: 5 }, recorder().sink));
    const second = await planner(request({ refreshSec: 5 }, recorder().sink));
    const other = await planner(request({ refreshSec: 30 }, recorder().sink));
    expect(first.identity).toBe(second.identity);
    expect(other.identity).not.toBe(first.identity);
    expect(first.identity).toContain('/work/demo');
  });

  test('key 里的 workspace 优先于会话解析', async () => {
    const seen: Array<string | undefined> = [];
    const planner = createPortfoliosPlanner({
      workspaceOf: async (_sessionId, workspace) => {
        seen.push(workspace);
        return workspace ?? '/from-session';
      },
      openSubscription: () => ({ stop() {}, mode: 'stream', intervalMs: 5_000 }),
    });
    await planner(request({ workspace: '/explicit' }, recorder().sink));
    expect(seen).toEqual(['/explicit']);
  });

  test('拿不到工作区时拒绝', async () => {
    const planner = createPortfoliosPlanner({
      workspaceOf: async () => undefined,
      openSubscription: () => ({ stop() {}, mode: 'stream', intervalMs: 5_000 }),
    });
    await expect(planner(request({}, recorder().sink))).rejects.toMatchObject({ code: 'bad-args' });
  });

  test('真实订阅把首帧送进 sink', async () => {
    const planner = createPortfoliosPlanner({
      workspaceOf: async () => '/work/demo',
      openSubscription: (input) => createPortfolioSubscription({
        ...input,
        read: async () => ({ portfolios: [], failures: [] }),
        schedule: () => () => undefined,
      }),
    });
    const rec = recorder();
    const plan = await planner(request({}, rec.sink));
    const handle = await plan.open(rec.sink);
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    expect(rec.frames).toEqual([{ portfolios: [], failures: [] }]);
    handle.stop();
  });

  test('open 把帧/状态/错误接到 sink，并把 stop/refresh 透传', async () => {
    const calls: string[] = [];
    const planner = createPortfoliosPlanner({
      workspaceOf: async () => '/work/demo',
      openSubscription: (input) => {
        input.emit({ portfolios: [], failures: [] }, { asOf: 1 });
        input.status?.('live');
        input.error('upstream-error', 'nope');
        return {
          stop: () => { calls.push('stop'); },
          refresh: () => { calls.push('refresh'); },
          mode: 'stream',
          intervalMs: 5_000,
        };
      },
    });
    const rec = recorder();
    const plan = await planner(request({ refreshSec: 5 }, rec.sink));
    const handle = await plan.open(rec.sink);
    expect(rec.frames).toEqual([{ portfolios: [], failures: [] }]);
    expect(rec.statuses).toEqual(['live']);
    expect(rec.errors).toEqual(['upstream-error']);
    handle.stop();
    handle.refresh?.();
    expect(calls).toEqual(['stop', 'refresh']);
  });
});
