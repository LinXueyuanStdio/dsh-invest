/**
 * 「世界」页消费的三个 dataset 载荷结构的本地重述。
 *
 * 这些字段是各 provider 已发布的 wire 契约；核心不从 provider 转发类型，所以这里
 * 只做结构读取与必要校验，不 value-import 任何 provider 代码。
 */

export interface NamedRef {
  readonly id: string;
  readonly name: string;
}

export interface CountryInfo {
  readonly id: string;
  readonly iso2: string;
  readonly name: string;
  readonly region: NamedRef | null;
  readonly incomeLevel: NamedRef | null;
  readonly lendingType: NamedRef | null;
  readonly capitalCity: string | null;
  readonly latitude: number | null;
  readonly longitude: number | null;
  readonly aggregate: boolean;
}

export interface CountriesPayload {
  readonly total: number;
  readonly matched: number;
  readonly countries: readonly CountryInfo[];
}

export interface SeriesPoint {
  readonly date: string;
  readonly value: number;
}

export interface IndicatorReading {
  readonly country: NamedRef;
  readonly indicator: NamedRef;
  readonly points: readonly SeriesPoint[];
}

export interface IndicatorPayload {
  readonly readings: readonly IndicatorReading[];
}

export interface IndicatorInfo {
  readonly id: string;
  readonly name: string;
  readonly unit: string;
  readonly topics: readonly string[];
}

export interface IndicatorCatalogPayload {
  readonly source: NamedRef;
  readonly total: number;
  readonly matched: number;
  readonly offset: number;
  readonly limit: number;
  readonly indicators: readonly IndicatorInfo[];
}

export interface SnapshotRow {
  readonly id: string;
  readonly name: string;
  readonly value: number;
  readonly date: string;
  readonly previous: { readonly value: number; readonly date: string } | null;
  readonly change: number | null;
  readonly changePct: number | null;
}

export interface SnapshotPayload {
  readonly indicator: NamedRef;
  readonly source: string;
  readonly lastUpdated: string | null;
  readonly year: string | null;
  readonly rows: readonly SnapshotRow[];
}

export interface SourceInfo {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly lastUpdated: string | null;
  readonly conceptCount: number;
}

export interface SourcesPayload {
  readonly sources: readonly SourceInfo[];
}

export type LonLat = readonly [number, number];
export type NaturalEarthGeometry =
  | { readonly type: 'Polygon'; readonly coordinates: readonly (readonly LonLat[])[] }
  | { readonly type: 'MultiPolygon'; readonly coordinates: readonly (readonly (readonly LonLat[])[])[] };

export interface NaturalEarthCountry {
  readonly id: string;
  readonly iso2: string;
  readonly name: string;
  readonly nameZh: string | null;
  readonly continent: string;
  readonly subregion: string;
  readonly labelRank: number;
  readonly label: LonLat | null;
  readonly geometry: NaturalEarthGeometry;
}

export interface NaturalEarthAttribution {
  readonly name: string;
  readonly url: string;
  readonly license: string;
}

export interface NaturalEarthCountriesPayload {
  readonly attribution: NaturalEarthAttribution;
  readonly countries: readonly NaturalEarthCountry[];
}

export interface WorldFocus {
  readonly country?: string;
  readonly indicator?: string;
  readonly mode?: 'level' | 'change';
  readonly year?: string | null;
  readonly lens?: string;
  readonly compare?: readonly string[];
}

/** 数据是否是可接受的对象。 */
export function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}
