import { describe, expect, it, vi } from 'vitest';
import { apply, name } from '../src/index.ts';
import type { InjectedCtxLike } from '../src/shared/register.ts';
import { host } from './helpers.ts';

describe('apply', () => {
  it('插件名与宿主 loader 的诊断名一致', () => {
    expect(name).toBe('dsh-invest-provider-longbridge');
  });

  it('行情源注册为 manifest，执行器/交易所/详情仍注册', () => {
    const { ctx, manifests, sources, executors, exchanges } = host();
    apply(ctx);

    expect(manifests).toHaveLength(1);
    const manifest = manifests[0]!;
    expect(manifest.id).toBe('longbridge');
    expect(manifest.defaultInstrument).toBe('LONGBRIDGE.HOST:700.HK');
    expect(manifest.display.zh).toBeTruthy();
    expect(manifest.display.en).toBeTruthy();
    expect(manifest.markets[0]!.family).toBe('stock');
    expect(sources.entries).toEqual([]);

    expect(executors.entries).toHaveLength(2);
    const factory = executors.entries[0] as {
      id: string;
      venue?: string;
      create: (scope: unknown) => { id: string; modes: readonly string[]; snapshot?: unknown };
    };
    expect(factory.id).toBe('testnet:longbridge:stock');
    expect(factory.venue).toBe('longbridge');
    const executor = factory.create({
      root: '/tmp/work',
      now: () => 0,
      egress: async () => {
        throw new Error('not used');
      },
    });
    expect(executor.id).toBe('testnet:longbridge:stock');
    expect(executor.modes).toEqual(['testnet']);
    // 真实账户必须能给出快照;缺了它核心会报 snapshot-unavailable。
    expect(typeof executor.snapshot).toBe('function');

    expect(exchanges.entries).toHaveLength(1);
    expect((exchanges.entries[0] as { id: string }).id).toBe('longbridge');
  });

  it('详情 provider 注册到 investDetails', () => {
    const { ctx, details } = host();
    apply(ctx);

    expect(details.entries).toHaveLength(1);
    const provider = details.entries[0] as {
      id: string;
      accepts: (query: { venue: string; ticker: string }) => boolean;
      depth?: unknown;
      news?: unknown;
      profile?: unknown;
    };
    expect(provider.id).toBe('longbridge:stock');
    expect(provider.accepts({ venue: 'longbridge', ticker: '700.HK' })).toBe(true);
    expect(provider.accepts({ venue: 'longbridge', ticker: '600519' })).toBe(false);
    expect(typeof provider.depth).toBe('function');
    expect(typeof provider.news).toBe('function');
    expect(typeof provider.profile).toBe('function');
  });

  it('卸载时撤销全部注册', () => {
    const { ctx, manifests, sources, executors, exchanges, details, disposers } = host();
    apply(ctx);
    expect(disposers).toHaveLength(4);
    for (const dispose of disposers) dispose();
    expect(manifests).toEqual([]);
    expect(sources.entries).toEqual([]);
    expect(executors.entries).toEqual([]);
    expect(exchanges.entries).toEqual([]);
    expect(details.entries).toEqual([]);
  });

  it('没有 ctx.inject 时只告警,不抛(宿主启动链不被拖下去)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() => apply({} as never)).not.toThrow();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('注册表形状不符时只告警', () => {
    const warn = console.warn;
    const messages: string[] = [];
    console.warn = (message: string) => { messages.push(String(message)); };
    try {
      apply({
        inject(_deps: readonly string[], fn: (injected: InjectedCtxLike) => void) {
          fn({ get: () => undefined, effect: (callback: () => (() => void) | void) => { callback(); } });
        },
        effect: (callback: () => (() => void) | void) => { callback(); },
        invest: { provideVenues: () => () => {} },
      } as never);
    } finally {
      console.warn = warn;
    }
    expect(messages.length).toBeGreaterThanOrEqual(3);
    expect(messages.every((message) => message.includes('dsh-invest-provider-longbridge'))).toBe(true);
  });
});
