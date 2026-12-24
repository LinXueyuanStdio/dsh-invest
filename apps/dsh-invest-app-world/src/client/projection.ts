/**
 * 正交投影、反投影与经纬度命中判断。
 *
 * 球面坐标是 WGS84 经纬度（度）；屏幕坐标相对画布。没有第三方地球库：投影与命中
 * 都是纯函数，画布渲染器和测试用同一套。
 */
import type { NaturalEarthCountry, NaturalEarthGeometry } from '../shared/contracts.ts';

const DEG = Math.PI / 180;

export interface GlobeView {
  /** 球心经度（度）。 */
  lon: number;
  /** 球心纬度（度）。 */
  lat: number;
  /** 相对基准半径的缩放。 */
  zoom: number;
}

export interface GlobePoint {
  readonly x: number;
  readonly y: number;
  /** 是否在可见半球。 */
  readonly visible: boolean;
  /** 法线与视线的点积：1 是正对观察者，0 在边缘。 */
  readonly depth: number;
}

/** 把经度包回 [−180, 180]。 */
export function normalizeLon(lon: number): number {
  return ((lon + 180) % 360 + 360) % 360 - 180;
}

/** 把点投影到屏幕。 */
export function projectPoint(
  lon: number,
  lat: number,
  view: GlobeView,
  centerX: number,
  centerY: number,
  radius: number,
): GlobePoint {
  const phi = lat * DEG;
  const phi0 = view.lat * DEG;
  const delta = (lon - view.lon) * DEG;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const cosPhi0 = Math.cos(phi0);
  const sinPhi0 = Math.sin(phi0);
  const cosDelta = Math.cos(delta);
  const depth = sinPhi0 * sinPhi + cosPhi0 * cosPhi * cosDelta;
  const x = cosPhi * Math.sin(delta);
  const y = cosPhi0 * sinPhi - sinPhi0 * cosPhi * cosDelta;
  return {
    x: centerX + radius * view.zoom * x,
    y: centerY - radius * view.zoom * y,
    visible: depth >= 0,
    depth,
  };
}

/** 从屏幕点反投影到可见半球的经纬度；球外返回 null。 */
export function unprojectPoint(
  x: number,
  y: number,
  view: GlobeView,
  centerX: number,
  centerY: number,
  radius: number,
): { readonly lon: number; readonly lat: number } | null {
  const scale = radius * view.zoom;
  if (scale <= 0) return null;
  const px = (x - centerX) / scale;
  const py = (centerY - y) / scale;
  const rho2 = px * px + py * py;
  if (rho2 > 1) return null;
  const rho = Math.sqrt(rho2);
  if (rho <= 1e-9) return { lon: normalizeLon(view.lon), lat: view.lat };
  const sinC = rho;
  const cosC = Math.sqrt(Math.max(0, 1 - rho2));
  const phi0 = view.lat * DEG;
  const sinPhi0 = Math.sin(phi0);
  const cosPhi0 = Math.cos(phi0);
  const lat = Math.asin(Math.max(-1, Math.min(1, cosC * sinPhi0 + (py * sinC * cosPhi0) / rho)));
  const lon = view.lon * DEG + Math.atan2(px * sinC, rho * cosC * cosPhi0 - py * sinC * sinPhi0);
  return { lon: normalizeLon(lon / DEG), lat: lat / DEG };
}

/** 球面上两点之间的最短经度差（度，−180..180）。 */
export function shortestLonDelta(from: number, to: number): number {
  return ((to - from + 540) % 360) - 180;
}

function pointInRing(lon: number, lat: number, ring: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const current = ring[index];
    const prior = ring[previous];
    if (current === undefined || prior === undefined) continue;
    const [x1, y1] = current;
    const [x2, y2] = prior;
    const crosses = (y1 > lat) !== (y2 > lat);
    if (!crosses) continue;
    const crossingX = ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1;
    if (lon < crossingX) inside = !inside;
  }
  return inside;
}

function pointInGeometry(lon: number, lat: number, geometry: NaturalEarthGeometry): boolean {
  if (geometry.type === 'Polygon') {
    let hit = false;
    for (const ring of geometry.coordinates) {
      if (pointInRing(lon, lat, ring)) hit = !hit;
    }
    return hit;
  }
  for (const polygon of geometry.coordinates) {
    let hit = false;
    for (const ring of polygon) {
      if (pointInRing(lon, lat, ring)) hit = !hit;
    }
    if (hit) return true;
  }
  return false;
}

/**
 * 一个经纬度是否落在这个国家 / 地区的轮廓里。
 * 日界线附近的点会同时尝试 ±360 度，避免把太平洋岛国漏掉。
 */
export function pointInCountry(lon: number, lat: number, country: NaturalEarthCountry): boolean {
  for (const shift of [0, 360, -360]) {
    if (pointInGeometry(lon + shift, lat, country.geometry)) return true;
  }
  return false;
}

/** 屏幕点下方的国家；没有命中返回 undefined。 */
export function countryUnderPoint(
  x: number,
  y: number,
  view: GlobeView,
  centerX: number,
  centerY: number,
  radius: number,
  countries: readonly NaturalEarthCountry[],
): NaturalEarthCountry | undefined {
  const coordinate = unprojectPoint(x, y, view, centerX, centerY, radius);
  if (coordinate === null) return undefined;
  for (const country of countries) {
    if (pointInCountry(coordinate.lon, coordinate.lat, country)) return country;
  }
  return undefined;
}

/** 国家的标注点（优先 Natural Earth 的 label，其次取第一个外环的首点）。 */
export function labelPointOf(country: NaturalEarthCountry): readonly [number, number] {
  if (country.label !== null) return country.label;
  const geometry = country.geometry;
  const first = geometry.type === 'Polygon'
    ? geometry.coordinates[0]?.[0]
    : geometry.coordinates[0]?.[0]?.[0];
  return first ?? [0, 0];
}

/** 两个经纬度之间的大圆角距（度）。 */
export function angularDistance(lonA: number, latA: number, lonB: number, latB: number): number {
  const phiA = latA * DEG;
  const phiB = latB * DEG;
  const delta = (lonB - lonA) * DEG;
  const cos = Math.max(-1, Math.min(1, Math.sin(phiA) * Math.sin(phiB) + Math.cos(phiA) * Math.cos(phiB) * Math.cos(delta)));
  return Math.acos(cos) / DEG;
}
