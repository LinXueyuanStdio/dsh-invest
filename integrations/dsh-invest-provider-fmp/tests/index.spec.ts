/**
 * 入口:导出 `Config` / `apply`,manifest + 湖 + 详情各注册一次,凭据来源只报「从哪来」。
 * @module tests/index
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InvestHostCtx, VenueManifest } from 'dsh-invest';
import { apply, Config, name, readConfig } from '../src/index.ts';
import { DEFAULT_API_KEY_ENV } from '../src/shared/descriptor.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

/** 造一个替身宿主：只有 `ctx.invest` 与 `ctx.effect`（注册面已收敛到 manifest）。 */
function harness(): { ctx: InvestHostCtx; manifests: VenueManifest[] } {
  const manifests: VenueManifest[] = [];
  const ctx = {
    get: () => undefined,
    effect: (fn: () => (() => void) | void) => { fn(); },
    invest: {
      provideVenues(batch: readonly VenueManifest[]) {
        manifests.push(...batch);
        return () => { manifests.splice(0, manifests.length); };
      },
    },
  } as unknown as InvestHostCtx;
  return { ctx, manifests };
}

describe('apply', () => {
  it('插件名与包名一致', () => {
    expect(name).toBe('dsh-invest-provider-fmp');
  });

  it('注册一份 fmp manifest（含详情与湖切面）', () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const { ctx, manifests } = harness();
    apply(ctx);
    expect(manifests).toHaveLength(1);
    expect(manifests[0]!.id).toBe('fmp');
    expect(manifests[0]!.assetClass).toBe('equity');
    expect(manifests[0]!.marketType).toBe('stock');
    expect(Object.keys(manifests[0]!.facets).sort()).toEqual(['catalog', 'detail', 'history', 'lake']);
    expect(manifests[0]!.facets.detail).toBeDefined();
    expect(manifests[0]!.facets.detail!.caps.sections).toEqual(['profile', 'news']);
    expect(manifests[0]!.facets.lake).toBeDefined();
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

  it('最小 ctx 下 apply 不抛（已经没有动态注入面）', () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const ctx = {
      effect: () => {},
      invest: { provideVenues: () => () => {} },
    } as unknown as InvestHostCtx;
    expect(() => apply(ctx)).not.toThrow();
  });

  it('周期表按注册期的 intraday 决定(改开关要重载,不再「菜单里有、点了报错」)', () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const closed = harness();
    apply(closed.ctx, { intraday: false });
    expect(closed.manifests[0]!.facets.history!.caps.timeframes).toEqual(['1d', '1w', '1M']);

    const open = harness();
    apply(open.ctx, { intraday: true });
    expect(open.manifests[0]!.facets.history!.caps.timeframes)
      .toEqual(['1m', '5m', '15m', '30m', '60m', '4h', '1d', '1w', '1M']);
  });

  it('日志说明「关」时周期表只有日/周/月，且要重载插件才换表', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const { ctx } = harness();
    apply(ctx, { intraday: false });
    const line = info.mock.calls.map((call) => call.join(' ')).join('\n');
    expect(line).toContain('1D/1W/1M');
    expect(line).toContain('重新加载插件');
  });

  it('readConfig 从入口重新导出(宿主/测试都用同一份)', () => {
    expect(readConfig({ intraday: true }).intraday).toBe(true);
  });
});


describe('effect 失败回滚', () => {
  it('effect 在回调之后抛错时，注册被显式撤销', () => {
    let disposed = 0;
    const dispose = (): void => { disposed += 1; };
    const ctx = {
      effect(callback: () => (() => void) | void) {
        callback();
        throw new Error('effect failed');
      },
      invest: {
        provideVenue: () => dispose,
        provideVenues: () => dispose,
      },
    };
    try {
      apply(ctx as never);
    } catch {
      // 有的包让 effect 错误冒泡，有的折成告警；两种都必须先撤销注册。
    }
    expect(disposed).toBe(1);
  });
});
