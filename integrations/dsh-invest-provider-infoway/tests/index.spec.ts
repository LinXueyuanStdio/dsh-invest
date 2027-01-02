/**
 * 插件入口:九个 venue + 一张配置卡片;任一块缺席都不该抛。
 */

import { describe, expect, it, vi } from 'vitest';
import type { DatasetProvider, ProviderConfigBackend, VenueManifest } from 'dsh-invest';
import { portOf } from './helpers.ts';
import { apply, inject, name } from '../src/index.ts';
import { PLUGIN_NAME } from '../src/shared/descriptor.ts';

/**
 * 一个只记录注册的宿主替身。
 * @param options - 关掉配置面,模拟旧核心。
 * @returns ctx 与三本账。
 */
function fakeCtx(options: { providerConfig?: boolean; key?: string } = {}) {
  const venues: VenueManifest[] = [];
  const backends: ProviderConfigBackend[] = [];
  const datasets: DatasetProvider[] = [];
  const bindings: Array<{ scene: string; source: string; available?: (ctx?: { workspace?: string }) => boolean | Promise<boolean> }> = [];
  const disposers: Array<() => void> = [];
  const effects: string[] = [];
  const warnings: string[] = [];
  const invest = {
    provideVenues: (manifests: readonly VenueManifest[]) => {
      venues.push(...manifests);
      return () => {
        for (const manifest of manifests) {
          const index = venues.indexOf(manifest);
          if (index >= 0) venues.splice(index, 1);
        }
      };
    },
    ...(options.providerConfig === false
      ? {}
      : {
          provideProviderConfig: (backend: ProviderConfigBackend) => {
            backends.push(backend);
            return () => {
              const index = backends.indexOf(backend);
              if (index >= 0) backends.splice(index, 1);
            };
          },
        }),
    provideDatasets: (batch: readonly DatasetProvider[]) => {
      datasets.push(...batch);
      return () => {};
    },
    provideSceneBinding: (binding: { scene: string; source: string; available?: (ctx?: { workspace?: string }) => boolean | Promise<boolean> }) => {
      bindings.push(binding);
      return () => {};
    },
    credentials: { resolve: async () => options.key },
  };
  const ctx = {
    invest,
    effect: (fn: () => (() => void) | void, label?: string) => {
      if (label !== undefined) effects.push(label);
      const dispose = fn();
      if (typeof dispose === 'function') disposers.push(dispose);
    },
    logger: () => ({ warn: (message: string) => warnings.push(message), info: () => { /* 静音 */ } }),
  };
  return { ctx, venues, backends, datasets, bindings, disposers, effects, warnings };
}

describe('apply', () => {
  it('金银和行情使用同一 Key 时共享冷却，跨工作区强读也不会多发', async () => {
    const { ctx, venues, datasets } = fakeCtx({ key: 'test' });
    apply(ctx as never);
    const port = portOf(() => ({ status: 429, body: null }));
    const read = (workspace: string) =>
      datasets[0]!.read({ workspace, port, params: {}, signal: new AbortController().signal });
    await expect(read('one')).rejects.toMatchObject({ code: 'rate-limited' });
    await expect(read('two')).rejects.toMatchObject({ code: 'rate-limited' });
    const fx = venues.find(v => v.id === 'infoway.fx')!;
    await expect(fx.facets.history!.fetch({
      series: { venue: fx.id, family: 'fx', symbol: 'XAUUSD', timeframe: '1d' },
    }, port)).rejects.toMatchObject({ code: 'rate-limited' });
    expect(port.calls).toHaveLength(1);
  });

  it('并发 26 个工作区，首请求挂起后全取消不会出站下一笔', async () => {
    const { ctx, datasets } = fakeCtx({ key: 'test' });
    apply(ctx as never);
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const port = portOf(async () => { await held; return { status: 200, body: { ret: 200, data: [] } }; });
    const controller = new AbortController();
    const jobs = Promise.allSettled(Array.from({ length: 26 }, (_, n) => datasets[0]!.read({
      workspace: 'ws' + n, params: {}, port, signal: controller.signal,
    })));
    await vi.waitFor(() => expect(port.calls).toHaveLength(1));
    controller.abort();
    release();
    await jobs;
    expect(port.calls).toHaveLength(1);
  });

  it('注册现货金银 dataset 与首页黄金白银绑定', async () => {
    const fake = fakeCtx();
    apply(fake.ctx as never);
    expect(fake.datasets.map((one) => one.id)).toEqual(['infoway:metals']);
    expect(fake.bindings).toHaveLength(2);
    expect(fake.bindings[1]).toMatchObject({ scene: 'market:metals', source: 'infoway:metals' });
    expect(fake.bindings[0]).toMatchObject({
      scene: 'home:ranking:sina.metals',
      source: 'infoway:metals',
    });
    expect(await fake.bindings[0]!.available!()).toBe(false);
  });

  it('导出宿主认识的 name 与静态 inject', () => {
    expect(name).toBe(PLUGIN_NAME);
    expect(inject).toEqual(['invest']);
  });

  it('注册九个 venue,每个都归到这个插件', () => {
    const { ctx, venues, effects } = fakeCtx();
    apply(ctx as never);
    expect(venues.map((venue) => venue.id)).toEqual([
      'infoway.us',
      'infoway.hk',
      'infoway.cn',
      'infoway.jp',
      'infoway.in',
      'infoway.kr',
      'infoway.tw',
      'infoway.crypto',
      'infoway.fx',
    ]);
    expect(venues.every((venue) => venue.plugin === PLUGIN_NAME)).toBe(true);
    expect(effects).toContain('infoway:venues');
  });

  it('注册一张配置卡片,id 是 infoway', () => {
    const { ctx, backends } = fakeCtx();
    apply(ctx as never);
    expect(backends).toHaveLength(1);
    expect(backends[0]!.id).toBe('infoway');
    expect(backends[0]!.plugin).toBe(PLUGIN_NAME);
  });

  it('撤销时把 venue 与配置卡片一起撤掉', () => {
    const { ctx, venues, backends, disposers } = fakeCtx();
    apply(ctx as never);
    for (const dispose of disposers) dispose();
    expect(venues).toHaveLength(0);
    expect(backends).toHaveLength(0);
  });

  it('旧核心没有配置面时:行情照旧注册,只告警', () => {
    const { ctx, venues, warnings } = fakeCtx({ providerConfig: false });
    expect(() => apply(ctx as never)).not.toThrow();
    expect(venues).toHaveLength(9);
    expect(warnings.join('\n')).toMatch(/配置面/);
  });
});

it('每条场景绑定按当前工作区检查凭据，不沿用其他工作区的可用性', async () => {
  vi.stubEnv('INFOWAY_API_KEY', '');
  try {
    const { ctx, bindings } = fakeCtx();
    Object.assign(ctx.invest, {
      credentials: { resolve: (_: string, root?: string) => root === '/configured' ? { value: 'fixture' } : undefined },
    });
    apply(ctx as never);
    expect(bindings.length).toBeGreaterThan(0);
    for (const binding of bindings) {
      expect(await binding.available!({ workspace: '/configured' })).toBe(true);
      expect(await binding.available!({ workspace: '/empty' })).toBe(false);
    }
  } finally {
    vi.unstubAllEnvs();
  }
});
