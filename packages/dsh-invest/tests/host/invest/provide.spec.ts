/**
 * `provideInvest` 的装配契约。
 *
 * 三个副作用（提供 `invest`、挂生命周期、提供 `investMarket`）必须彼此独立：
 * 任何一个失败只该少一个面，不能让这次 apply 的 runtime 失去 dispose 链，
 * 也不能让另一个面一起消失。
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { provideInvest } from '../../../src/host/invest/index.ts';
import { createInvestRuntime } from '../../../src/host/invest/runtime.ts';
import { sampleManifest } from '../../shared/invest/helpers.ts';

/** 最小 ctx：`failOn` 指定的服务键在 provide 时抛「已被提供」。 */
function ctxOf(failOn?: string) {
  const services = new Map<string, unknown>();
  const cleanups: Array<() => void> = [];
  return {
    services,
    cleanups,
    provide(name: string, value?: unknown): void {
      if (name === failOn) throw new Error(`${name} 已被提供`);
      services.set(name, value);
    },
    effect(fn: () => (() => void) | void): { dispose(): void } {
      const cleanup = fn();
      if (typeof cleanup === 'function') cleanups.push(cleanup);
      return { dispose() { /* 由 apply 的清理链统一调用 */ } };
    },
  };
}

describe('provideInvest', () => {
  const warnings: string[] = [];
  afterEach(() => {
    vi.restoreAllMocks();
    warnings.length = 0;
  });
  const quiet = (): void => {
    vi.spyOn(console, 'warn').mockImplementation((message: unknown) => {
      warnings.push(String(message));
    });
  };

  it('invest 已被提供 → 生命周期仍挂上、investMarket 仍提供', () => {
    quiet();
    const ctx = ctxOf('invest');
    const runtime = createInvestRuntime();
    provideInvest(ctx as never, runtime);

    expect(ctx.services.has('invest')).toBe(false);
    expect(ctx.services.has('investMarket')).toBe(true);
    const market = ctx.services.get('investMarket') as object;
    expect(Object.isFrozen(market)).toBe(true);
    expect(Object.keys(market).sort()).toEqual(['revision', 'sources', 'venues']);
    expect(ctx.cleanups).toHaveLength(1);
    expect(warnings.join('\n')).toContain('invest 未提供');

    // 清理链真的指向这个 runtime。
    ctx.cleanups[0]!();
    expect(() => runtime.provideVenue(sampleManifest())).toThrow(/释放/);
  });

  it('investMarket 失败 → invest 与生命周期不受影响', () => {
    quiet();
    const ctx = ctxOf('investMarket');
    const runtime = createInvestRuntime();
    provideInvest(ctx as never, runtime);

    expect(ctx.services.has('invest')).toBe(true);
    expect(ctx.services.has('investMarket')).toBe(false);
    const seam = ctx.services.get('invest') as object;
    expect(Object.isFrozen(seam)).toBe(true);
    expect(Object.keys(seam).sort()).toEqual(['credentialStore', 'credentials', 'features', 'provideProviderConfig', 'provideVenue', 'provideVenues', 'providerConfigs', 'venues']);
    expect(ctx.cleanups).toHaveLength(1);
    expect(warnings.join('\n')).toContain('investMarket 未提供');
  });

  it('effect 挂不上时仍提供 invest 与 investMarket', () => {
    quiet();
    const ctx = ctxOf();
    ctx.effect = () => { throw new Error('no effect'); };
    const runtime = createInvestRuntime();
    provideInvest(ctx as never, runtime);

    expect(ctx.services.has('invest')).toBe(true);
    expect(ctx.services.has('investMarket')).toBe(true);
    expect(warnings.join('\n')).toContain('生命周期未能挂上');
  });
});
