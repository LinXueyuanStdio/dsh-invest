/**
 * `natural-earth:countries` 的载荷契约。
 *
 * 顺序按 ISO3 升序；几何是 WGS84 经纬度，坐标为 `[经度, 纬度]`。`id` 与
 * World Bank country API 的 `id` 对齐（`XKX` 代替 Kosovo 的 `KSV` / `KOS`），
 * 这样同一个地图块可以直接接 `worldbank:countries` 与 `worldbank:snapshot`。
 *
 * @module dsh-invest-provider-natural-earth/shared/countries
 */

/** dataset id。 */
export const COUNTRIES_DATASET = 'natural-earth:countries';

/** 边界数据十天一变已经足够：国界的发布节奏按月计。 */
export const CACHE_TTL_MS = 10 * 24 * 60 * 60 * 1000;

/** 简单边界的最大环点数保护：当前 1:110m 是 289 个环 / 10,654 个点。 */
export const MAX_RINGS = 500;

/** 一个环：`[lon, lat]` 的数组，首尾闭合（生成器保证）。 */
export type LonLat = readonly [number, number];

/** GeoJSON Polygon 的坐标：外环 + 洞。 */
export type PolygonCoordinates = readonly LonLat[][];

/** GeoJSON MultiPolygon 的坐标：多边形数组。 */
export type MultiPolygonCoordinates = readonly PolygonCoordinates[];

/** 本包只产生 Polygon 与 MultiPolygon 两种形状。 */
export type NaturalEarthGeometry =
  | { readonly type: 'Polygon'; readonly coordinates: PolygonCoordinates }
  | { readonly type: 'MultiPolygon'; readonly coordinates: MultiPolygonCoordinates };

/** 中国大陆的 `id` 是 `CHN`，与 World Bank 一致。 */
export interface NaturalEarthCountry {
  readonly id: string;
  readonly iso2: string;
  readonly name: string;
  /** Natural Earth 自带的中文名；没有时是 null。 */
  readonly nameZh: string | null;
  readonly continent: string;
  readonly subregion: string;
  /** 标注优先级，越小越优先。 */
  readonly labelRank: number;
  /** 标注中心 `[经度, 纬度]`；没有时是 null。 */
  readonly label: LonLat | null;
  readonly geometry: NaturalEarthGeometry;
}

/** 署名信息随每个载荷返回，客户端不需再带另一份常量。 */
export interface NaturalEarthAttribution {
  readonly name: string;
  readonly url: string;
  readonly license: string;
}

/** `natural-earth:countries` 的载荷。 */
export interface NaturalEarthCountriesPayload {
  readonly attribution: NaturalEarthAttribution;
  readonly countries: readonly NaturalEarthCountry[];
}

/** 边界数据的署名。 */
export const ATTRIBUTION: NaturalEarthAttribution = {
  name: 'Natural Earth',
  url: 'https://www.naturalearthdata.com/',
  license: 'Public Domain',
};

/** 把任意值收窄成国家边界载荷的行形状（客户端/测试共用）。 */
export function isNaturalEarthCountry(value: unknown): value is NaturalEarthCountry {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  const geometry = record['geometry'];
  if (typeof record['id'] !== 'string' || typeof record['name'] !== 'string') return false;
  if (typeof geometry !== 'object' || geometry === null) return false;
  const type = (geometry as Record<string, unknown>)['type'];
  return type === 'Polygon' || type === 'MultiPolygon';
}
