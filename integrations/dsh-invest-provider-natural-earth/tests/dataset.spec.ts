import { describe, expect, it } from 'vitest';
import type { DatasetProvider, EgressPort, InvestHostCtx } from 'dsh-invest';
import { apply, inject, name } from '../src/index.ts';
import {
  naturalEarthCountriesDataset,
  NATURAL_EARTH_RING_MAX,
  ringCountOf,
} from '../src/host/dataset.ts';
import {
  ATTRIBUTION,
  COUNTRIES_DATASET,
  isNaturalEarthCountry,
  type NaturalEarthCountriesPayload,
} from '../src/shared/countries.ts';
import { NATURAL_EARTH_COUNTRIES } from '../src/shared/countries.generated.ts';

const PORT = {
  fetchJson: async () => { throw new Error('static dataset must not fetch'); },
} as unknown as EgressPort;

describe('natural-earth:countries', () => {
  it('注册一条 dataset 并在撤销时清空', () => {
    const datasets: DatasetProvider[] = [];
    const disposers: Array<() => void> = [];
    const ctx = {
      effect(run: () => (() => void) | void) {
        const dispose = run();
        disposers.push(typeof dispose === 'function' ? dispose : () => {});
      },
      invest: {
        provideDatasets(batch: readonly DatasetProvider[]) {
          datasets.push(...batch);
          return () => { datasets.splice(0, datasets.length); };
        },
      },
    } as unknown as InvestHostCtx;

    expect(name).toBe('dsh-invest-provider-natural-earth');
    expect(inject).toEqual(['invest']);
    apply(ctx);
    expect(datasets.map((one) => one.id)).toEqual([COUNTRIES_DATASET]);
    expect(datasets[0]!.plugin).toBe('dsh-invest-provider-natural-earth');
    for (const dispose of disposers) dispose();
    expect(datasets).toEqual([]);
  });

  it('载荷低于 512 KiB，177 个国家 / 地区、id 唯一、环数有界', async () => {
    const payload = await naturalEarthCountriesDataset.read({
      params: {},
      port: PORT,
      signal: new AbortController().signal,
    }) as NaturalEarthCountriesPayload;
    expect(payload.attribution).toEqual(ATTRIBUTION);
    expect(payload.countries).toHaveLength(177);
    expect(new Set(payload.countries.map((one) => one.id)).size).toBe(177);
    expect(Buffer.byteLength(JSON.stringify(payload), 'utf8')).toBeLessThan(512 * 1024);
    expect(ringCountOf(payload.countries)).toBeLessThanOrEqual(NATURAL_EARTH_RING_MAX);
    expect(payload.countries.every(isNaturalEarthCountry)).toBe(true);
  });

  it('中国 / 法国 / 科索沃的 id、名称与几何都能和 World Bank 对齐', () => {
    const byId = new Map(NATURAL_EARTH_COUNTRIES.map((one) => [one.id, one]));
    const china = byId.get('CHN')!;
    expect(china).toMatchObject({ iso2: 'CN', name: 'China', nameZh: '中华人民共和国', continent: 'Asia' });
    expect(china.label).not.toBeNull();
    expect(china.geometry.type === 'MultiPolygon' || china.geometry.type === 'Polygon').toBe(true);
    expect(byId.get('FRA')).toBeDefined();
    expect(byId.get('XKX')).toMatchObject({ name: 'Kosovo' });
    expect(byId.has('KSV')).toBe(false);
    expect(byId.has('KOS')).toBe(false);
  });

  it('经纬度落在合法范围，所有环首尾闭合', () => {
    for (const country of NATURAL_EARTH_COUNTRIES) {
      const polygons = country.geometry.type === 'Polygon'
        ? [country.geometry.coordinates]
        : country.geometry.coordinates;
      for (const polygon of polygons) {
        for (const ring of polygon) {
          const first = ring[0]!;
          const last = ring[ring.length - 1]!;
          expect(first).toEqual(last);
          for (const point of ring) {
            expect(point[0]).toBeGreaterThanOrEqual(-180);
            expect(point[0]).toBeLessThanOrEqual(180);
            expect(point[1]).toBeGreaterThanOrEqual(-90);
            expect(point[1]).toBeLessThanOrEqual(90);
          }
        }
      }
    }
  });

  it('读数只返回静态目录，不声明订阅面', async () => {
    expect(naturalEarthCountriesDataset.subscribe).toBeUndefined();
    const first = await naturalEarthCountriesDataset.read({ params: {}, port: PORT, signal: new AbortController().signal });
    expect((first as NaturalEarthCountriesPayload).countries).toBe(NATURAL_EARTH_COUNTRIES);
  });
});
