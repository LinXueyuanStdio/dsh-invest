/**
 * Natural Earth 静态国界 → `natural-earth:countries`。
 *
 * 不联网：生成器已经把 1:110m 的轮廓裁剪到 177 个国家 / 地区并压到 140 KiB。读数
 * 直接返回同一份不可变目录，缓存由核心的 dataset 层负责。
 */
import type { DatasetProvider } from 'dsh-invest';
import {
  ATTRIBUTION,
  COUNTRIES_DATASET,
  CACHE_TTL_MS,
  MAX_RINGS,
  type NaturalEarthCountriesPayload,
  type NaturalEarthCountry,
} from '../shared/countries.ts';
import { NATURAL_EARTH_COUNTRIES } from '../shared/countries.generated.ts';

/** 环数（所有多边形合计）；用于在构建/测试里守住载荷没有失控。 */
export function ringCountOf(countries: readonly NaturalEarthCountry[]): number {
  let count = 0;
  for (const country of countries) {
    const geometry = country.geometry;
    if (geometry.type === 'Polygon') count += geometry.coordinates.length;
    else count += geometry.coordinates.reduce((sum, polygon) => sum + polygon.length, 0);
  }
  return count;
}

/** `natural-earth:countries` 的只读 dataset。 */
export const naturalEarthCountriesDataset: DatasetProvider = {
  id: COUNTRIES_DATASET,
  title: { zh: 'Natural Earth 全球国界', en: 'Natural Earth country boundaries' },
  description: {
    zh: '177 个国家 / 地区的 1:110m 简化边界、双语名称与 ISO3 对照，供地球按指标着色',
    en: '1:110m simplified boundaries, bilingual names and ISO3 keys for 177 countries and areas, for indicator-driven globe colouring',
  },
  minIntervalMs: CACHE_TTL_MS,
  cacheTtlMs: CACHE_TTL_MS,
  async read() {
    const payload: NaturalEarthCountriesPayload = {
      attribution: ATTRIBUTION,
      countries: NATURAL_EARTH_COUNTRIES,
    };
    return payload;
  },
};

/** 生成器约束的运行时断言，导出给测试核对当前数据。 */
export const NATURAL_EARTH_RING_MAX = MAX_RINGS;
