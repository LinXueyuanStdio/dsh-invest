/**
 * 入口:导出 `Config` / `apply`,两个面各注册一次,凭据来源只报「从哪来」。
 * @module tests/index
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { apply, Config, name, readConfig } from '../src/index.ts';
import type { CtxLike } from '../src/shared/register.ts';
import { DEFAULT_API_KEY_ENV } from '../src/shared/descriptor.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

/** 记录三个服务各自的注册项。 */
function harness(): {
  ctx: CtxLike;
  sources: unknown[];
  drivers: unknown[];
  details: unknown[];
} {
  const sources: unknown[] = [];
  const drivers: unknown[] = [];
  const details: unknown[] = [];
  const ctx: CtxLike = {
    get: () => undefined,
    inject: (services, callback) => {
      const [service] = services;
      callback({
        get: () => ({ register: (entry: unknown) => {
          (service === 'investSources'
            ? sources
            : service === 'investDetails' ? details : drivers).push(entry);
          return () => { /* disposer */ };
        } }),
        effect: (fn) => { fn(); },
      });
    },
    effect: (fn) => { fn(); },
  };
  return { ctx, sources, drivers, details };
}

describe('apply', () => {
  it('插件名与包名一致', () => {
    expect(name).toBe('dsh-invest-provider-fmp');
  });

  it('注册一个 venue、一个湖驱动工厂与一个详情 provider', () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const { ctx, sources, drivers, details } = harness();
    apply(ctx);
    expect(sources).toHaveLength(1);
    expect(drivers).toHaveLength(1);
    expect(details).toHaveLength(1);
    expect((details[0] as { id: string }).id).toBe('fmp:stock');
    const source = sources[0] as { descriptor: Record<string, unknown>; venue: { id: string } };
    expect(source.descriptor['id']).toBe('fmp');
    expect(source.descriptor['assetClass']).toBe('equity');
    expect(source.descriptor['marketType']).toBe('stock');
    expect(source.venue.id).toBe('fmp');
    expect(typeof drivers[0]).toBe('function');
  });

  it('只报「Key 从哪来」,不报值', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const { ctx } = harness();
    apply(ctx, Config({ apiKey: 'super-secret-key' }) as never);
    const line = info.mock.calls.map((call) => call.join(' ')).join('\n');
    expect(line).toContain('配置明文 apiKey');
    expect(line).not.toContain('super-secret-key');
  });

  it('默认走引用名,并把它写进日志', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const { ctx } = harness();
    apply(ctx);
    expect(info.mock.calls[0]?.join(' ')).toContain(DEFAULT_API_KEY_ENV);
  });

  it('没有 ctx.inject 时只告警,不抛', () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() => apply({})).not.toThrow();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ctx.inject 不可用'));
  });

  it('周期表是全集(不随 volatile 配置漂移,免重启)', () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const { ctx, sources } = harness();
    apply(ctx, { intraday: false });
    const venue = (sources[0] as { venue: { timeframes: readonly string[] } }).venue;
    expect(venue.timeframes).toEqual(['1', '5', '15', '30', '60', '240', 'D', 'W', 'M']);
  });

  it('readConfig 从入口重新导出(宿主/测试都用同一份)', () => {
    expect(readConfig({ intraday: true }).intraday).toBe(true);
  });
});
