import { describe, expect, it } from 'vitest';
import { executorSchedulesDeclaration } from '../../src/host/trading/executor-schedule.ts';
import { lakeScheduleDeclaration } from '../../src/host/lake/schedule.ts';
import { marketWatchSchedulesDeclaration } from '../../src/host/trading/watch-schedule.ts';
import { samplerSchedulesDeclaration } from '../../src/host/trading/sampler-schedule.ts';
import type { LakeRuntime } from '../../src/host/lake/index.ts';
import type { MarketWatch } from '../../src/host/trading/market-watch.ts';
import type { TradingRuntime } from '../../src/host/trading/runtime.ts';

const T0 = Date.parse('2026-11-30T01:00:00Z');

describe('执行会话调度声明', () => {
  it('把每个会话的 nextAt / lastAt / schedule 折成子项', () => {
    const declaration = executorSchedulesDeclaration(() => [
      ['/tmp/ws', {
        host: {
          schedulerStatuses: () => [
            {
              executorSessionId: 'exec-1',
              label: 'momentum',
              status: 'running',
              nextAt: T0 + 60_000,
              lastAt: T0,
              schedule: { kind: 'every', everyMs: 60_000 },
            },
            {
              executorSessionId: 'exec-2',
              label: 'mean-revert',
              status: 'stopped',
              nextAt: T0 + 120_000,
              schedule: { kind: 'cron', expression: '*/5 * * * *', timeZone: 'Asia/Shanghai' },
            },
          ],
        },
      }],
    ]);
    expect(declaration.children?.()).toHaveLength(2);
    expect(declaration.nextAt()).toBe('2026-11-30T01:01:00.000Z');
    expect(declaration.lastRun?.()?.at).toBe('2026-11-30T01:00:00.000Z');
    const children = declaration.children?.() ?? [];
    expect(children[0]?.status).toBe('active');
    expect(children[0]?.cadence?.en).toContain('1 min');
    expect(children[1]?.status).toBe('ended');
    expect(children[1]?.cadence?.zh).toContain('*/5 * * * *');
  });
});

describe('行情湖同步声明', () => {
  it('started / readOnly / 下一拍 / 上一拍', () => {
    const runtime = {
      schedule: () => ({
        started: true,
        readOnly: false,
        nextAt: T0 + 60_000,
        lastRun: { at: T0, ok: false, error: 'upstream 429' },
      }),
    } as unknown as LakeRuntime;
    const declaration = lakeScheduleDeclaration(() => runtime);
    expect(declaration.status()).toBe('active');
    expect(declaration.nextAt()).toBe('2026-11-30T01:01:00.000Z');
    expect(declaration.lastRun?.()).toMatchObject({ ok: false, error: 'upstream 429' });
  });

  it('没有运行时为 disabled，只读实例为 paused', () => {
    expect(lakeScheduleDeclaration(() => undefined).status()).toBe('disabled');
    const readOnly = {
      schedule: () => ({ started: true, readOnly: true }),
    } as unknown as LakeRuntime;
    expect(lakeScheduleDeclaration(() => readOnly).status()).toBe('paused');
  });
});

describe('盯盘与账户采样声明', () => {
  it('盯盘按工作区给出下一拍与订阅数', () => {
    const watch = {
      status: () => ({ running: true, watches: 3, intervalMs: 5_000, lastTickAt: T0 }),
    } as unknown as MarketWatch;
    const declaration = marketWatchSchedulesDeclaration(() => [['/tmp/ws', watch]]);
    expect(declaration.status()).toBe('active');
    expect(declaration.nextAt()).toBe('2026-11-30T01:00:05.000Z');
    expect(declaration.children?.()[0]?.detail).toEqual({ zh: '3 条订阅', en: '3 subscription(s)' });
  });

  it('采样按工作区给出间隔与上次结果', () => {
    const runtime = {
      samplerStatus: () => ({ intervalMs: 60_000, running: true, lastSampleAt: T0, ok: true }),
    } as unknown as TradingRuntime;
    const declaration = samplerSchedulesDeclaration(() => [['/tmp/ws', runtime]]);
    expect(declaration.status()).toBe('active');
    expect(declaration.nextAt()).toBe('2026-11-30T01:01:00.000Z');
    expect(declaration.lastRun?.()).toMatchObject({ ok: true });
  });
});
