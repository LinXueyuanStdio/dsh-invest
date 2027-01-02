import { describe, expect, it } from 'vitest';
import type { VenueManifest } from 'dsh-invest';
import { apply, inject, name } from '../src/index.ts';

describe('插件入口', () => {
  it('一次注册，plugin 归属正确', () => {
    const batches: VenueManifest[][] = [];
    const ctx = {
      effect(callback: () => (() => void) | void) { callback(); },
      invest: { provideVenues(manifests: VenueManifest[]) { batches.push(manifests); return () => undefined; } },
    };
    apply(ctx as never);
    expect(batches).toHaveLength(1);
    expect(batches[0]![0]!.plugin).toBe(name);
    expect(inject).toEqual(['invest']);
  });
  it('注册 provider 配置后端，供 settings.list_providers / settings.configure_provider 使用', () => {
    const backends: Array<{ id: string }> = [];
    const ctx = {
      effect(callback: () => (() => void) | void) { callback(); },
      invest: {
        provideVenues() { return () => undefined; },
        provideProviderConfig(backend: { id: string }) { backends.push(backend); return () => undefined; },
      },
    };
    apply(ctx as never);
    expect(backends.map((backend) => backend.id)).toEqual(['twelvedata']);
  });
});
