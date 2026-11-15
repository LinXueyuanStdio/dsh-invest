import { describe, expect, it } from 'vitest';
import { projectVenue } from '../../../src/host/invest/project.ts';
import { createInvestRuntime } from '../../../src/host/invest/runtime.ts';
import { sourceInfoOf } from '../../../src/host/sources/project.ts';
import { sampleManifest } from '../../shared/invest/helpers.ts';

const port = { fetchJson: async () => ({ status: 200, body: {} }) };

/** 递归收集一份投影里的函数路径。 */
function functionPaths(value: unknown, path = ''): string[] {
  if (typeof value === 'function') return [path];
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, one]) =>
    functionPaths(one, path === '' ? key : `${path}.${key}`));
}

/** 一份带市场 tick 的 manifest（目录行故意混一行自带 mintick）。 */
function manifestWithTick() {
  const base = sampleManifest();
  return sampleManifest({
    markets: [{ ...base.markets[0]!, tick: { price: 0.001, amount: 0.1 } }],
    facets: {
      ...base.facets,
      catalog: {
        caps: {},
        list: async () => [{ ticker: '510050' }, { ticker: '510051', mintick: 0.5 }],
      },
    },
  });
}

describe('tick 投影', () => {
  it('markets[].tick → Venue.tick/ticks，目录行缺 mintick 时回退市场声明', async () => {
    const venue = projectVenue(manifestWithTick())!;
    expect(venue.tick).toEqual({ price: 0.001, amount: 0.1 });
    expect(venue.ticks).toEqual({ etf: { price: 0.001, amount: 0.1 } });

    const rows = await venue.symbols!(port);
    expect(rows[0]!.mintick).toBe(0.001);
    // 目录行自己的 mintick 优先，不被市场声明覆盖。
    expect(rows[1]!.mintick).toBe(0.5);
  });

  it('多市场 tick 不同：不给代表性的 Venue.tick，只给每市场 ticks', () => {
    const base = sampleManifest();
    const spot = {
      ...base.markets[0]!,
      family: 'spot' as const,
      tick: { price: 0.01, amount: 0.001 },
    };
    const perp = {
      ...base.markets[0]!,
      family: 'perp' as const,
      contract: { margin: 'linear' as const, settle: 'USDT' },
      tick: { price: 0.1, amount: 0.01 },
    };
    const venue = projectVenue(sampleManifest({ markets: [spot, perp] }))!;
    expect(venue.tick).toBeUndefined();
    expect(venue.ticks).toEqual({
      spot: { price: 0.01, amount: 0.001 },
      'linear-usdt': { price: 0.1, amount: 0.01 },
    });
  });

  it('/sources 的 venue 投影带每市场 ticks（markets 仍是字符串键）', () => {
    const manifest = manifestWithTick();
    const info = sourceInfoOf(manifest, projectVenue(manifest), false);
    expect(info.venue!.markets).toEqual(['etf']);
    expect(info.venue!.ticks).toEqual({ etf: { price: 0.001, amount: 0.1 } });
  });
});

describe('/sources 的装配', () => {
  it('runtime.sources() 的 venue 投影带每市场 ticks', () => {
    const runtime = createInvestRuntime();
    runtime.provideVenue(manifestWithTick());
    const source = runtime.sources()[0]!;
    expect(source.venue!.markets).toEqual(['etf']);
    expect(source.venue!.ticks).toEqual({ etf: { price: 0.001, amount: 0.1 } });
    runtime.dispose();
  });
});

describe('caps 的 wire 投影', () => {
  it('剥掉 stream.connKey：wire 对象里没有函数，JSON 往返稳定', () => {
    const base = sampleManifest();
    const manifest = sampleManifest({
      markets: [{ ...base.markets[0]!, tick: { price: 0.001, amount: 0.1 } }],
      facets: {
        ...base.facets,
        stream: {
          caps: {
            channels: ['bars'],
            markets: ['etf'],
            timeframes: ['1m'],
            unwatch: true,
            connKey: () => 'sse#public',
          },
          connect: async () => {
            throw new Error('unused');
          },
        },
      },
    });
    const info = sourceInfoOf(manifest, projectVenue(manifest), true);
    const stream = info.venue!.caps!.stream!;
    expect(Object.hasOwn(stream, 'connKey')).toBe(false);
    expect(stream).toMatchObject({ channels: ['bars'], markets: ['etf'], timeframes: ['1m'], unwatch: true });
    // caps 是纯数据：整份投影里不该再出现任何函数。
    expect(functionPaths(info.venue!.caps)).toEqual([]);

    const round = JSON.parse(JSON.stringify(info)) as unknown;
    expect(JSON.stringify(round)).toBe(JSON.stringify(info));
    expect(JSON.stringify(round)).not.toContain('connKey');
  });
});
