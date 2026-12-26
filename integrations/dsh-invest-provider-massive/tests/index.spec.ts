import { describe, expect, it } from 'vitest';
import type { DatasetProvider, VenueManifest } from 'dsh-invest';
import { apply, inject, name } from '../src/index.ts';
import { readPlan } from '../src/config.ts';

function fakeCtx() {
  const venues: VenueManifest[] = [];
  const datasets: DatasetProvider[] = [];
  const backends: Array<{ id: string; plugin?: string }> = [];
  const ctx = {
    effect(callback: () => (() => void) | void) { callback(); },
    invest: {
      credentials: undefined,
      provideVenues(manifests: VenueManifest[]) { venues.push(...manifests); return () => undefined; },
      provideDatasets(providers: DatasetProvider[]) { datasets.push(...providers); return () => undefined; },
      provideProviderConfig(backend: { id: string; plugin?: string }) { backends.push(backend); return () => undefined; },
    },
  };
  return { ctx, venues, datasets, backends };
}

describe('插件入口', () => {
  it('一次注册六个 venue，plugin 归属正确', () => {
    const fake = fakeCtx();
    apply(fake.ctx as never);
    expect(fake.venues.map((one) => one.id)).toEqual(['massive', 'massive.index', 'massive.fx', 'massive.crypto', 'massive.futures', 'massive.options']);
    expect(fake.venues.every((one) => one.plugin === name)).toBe(true);
    expect(inject).toEqual(['invest']);
  });

  it('注册 58 个 dataset 与 Massive 配置后端', () => {
    const fake = fakeCtx();
    apply(fake.ctx as never);
    expect(fake.datasets).toHaveLength(58);
    expect(fake.datasets.every((one) => one.plugin === name)).toBe(true);
    expect(fake.backends.map((one) => one.id)).toEqual(['massive']);
    expect(fake.backends[0]!.plugin).toBe(name);
  });

  it('readPlan 只认 paid，其余回落 free', () => {
    expect(readPlan(undefined)).toBe('free');
    expect(readPlan({ plan: 'paid' })).toBe('paid');
    expect(readPlan({ plan: 'gold' })).toBe('free');
  });
});

it('付费档的入口会装配推送和指定标的的期权目录', () => {
  const fake = fakeCtx();
  apply(fake.ctx as never, { plan: 'paid', optionUnderlyings: ['SPY'] });
  const options = fake.venues.find((venue) => venue.id === 'massive.options')!;
  expect(options.facets.catalog).toBeDefined();
  expect(options.facets.stream!.caps).toMatchObject({
    channels: ['bars', 'ticker', 'trades', 'bidsAsks'], timeframes: ['1m'], unwatch: true, push: true,
  });
  expect(fake.venues.find((venue) => venue.id === 'massive.index')!.facets.stream!.caps.channels)
    .toEqual(['bars', 'ticker']);
});
