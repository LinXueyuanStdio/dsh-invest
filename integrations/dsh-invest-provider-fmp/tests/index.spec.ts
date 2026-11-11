/**
 * 入口:导出 `Config` / `apply`,manifest + 湖 + 详情各注册一次,凭据来源只报「从哪来」。
 * @module tests/index
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InvestHostCtx, VenueManifest } from 'dsh-invest';
import { apply, Config, name, readConfig } from '../src/index.ts';
import type { CtxLike } from '../src/shared/register.ts';
import { DEFAULT_API_KEY_ENV } from '../src/shared/descriptor.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

/** 记录 manifest 与两个动态服务各自的注册项。 */
function harness(): {
  ctx: InvestHostCtx & CtxLike;
  manifests: VenueManifest[];
  drivers: unknown[];
  details: unknown[];
} {
  const manifests: VenueManifest[] = [];
  const drivers: unknown[] = [];
  const details: unknown[] = [];
  const ctx = {
    get: () => undefined,
    inject: (services: readonly string[], callback: (injected: { get(): unknown; effect(fn: () => (() => void) | void): unknown }) => void) => {
      const [service] = services;
      callback({
        get: () => ({ register: (entry: unknown) => {
          (service === 'investDetails' ? details : drivers).push(entry);
          return () => { /* disposer */ };
        } }),
        effect: (fn: () => (() => void) | void) => fn(),
      });
    },
    effect: (fn: () => (() => void) | void) => { fn(); },
    invest: {
      provideVenues(batch: readonly VenueManifest[]) {
        manifests.push(...batch);
        return () => { manifests.splice(0, manifests.length); };
      },
    },
  } as unknown as InvestHostCtx & CtxLike;
  return { ctx, manifests, drivers, details };
}

describe('apply', () => {
  it('插件名与包名一致', () => {
    expect(name).toBe('dsh-invest-provider-fmp');
  });

  it('注册一份 fmp manifest，并保留湖驱动与详情 provider', () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const { ctx, manifests, drivers, details } = harness();
    apply(ctx);
    expect(manifests).toHaveLength(1);
    expect(manifests[0]!.id).toBe('fmp');
    expect(manifests[0]!.assetClass).toBe('equity');
    expect(manifests[0]!.marketType).toBe('stock');
    expect(Object.keys(manifests[0]!.facets).sort()).toEqual(['catalog', 'detail', 'history']);
    expect(drivers).toHaveLength(1);
    expect(details).toHaveLength(0);
    expect(manifests[0]!.facets.detail).toBeDefined();
    expect(manifests[0]!.facets.detail!.caps.sections).toEqual(['profile', 'news']);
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
    const ctx = {
      effect: () => {},
      invest: { provideVenues: () => () => {} },
    } as unknown as InvestHostCtx & CtxLike;
    expect(() => apply(ctx)).not.toThrow();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ctx.inject 不可用'));
  });

  it('周期表是全集(不随 volatile 配置漂移,免重启)', () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const { ctx, manifests } = harness();
    apply(ctx, { intraday: false });
    expect(manifests[0]!.facets.history!.caps.timeframes)
      .toEqual(['1m', '5m', '15m', '30m', '60m', '4h', '1d', '1w', '1M']);
  });

  it('readConfig 从入口重新导出(宿主/测试都用同一份)', () => {
    expect(readConfig({ intraday: true }).intraday).toBe(true);
  });
});
