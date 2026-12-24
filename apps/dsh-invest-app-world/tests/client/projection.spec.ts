import { describe, expect, it } from 'vitest';
import type { NaturalEarthCountry } from '../../src/shared/contracts.ts';
import {
  angularDistance,
  countryUnderPoint,
  labelPointOf,
  normalizeLon,
  pointInCountry,
  projectPoint,
  shortestLonDelta,
  unprojectPoint,
  type GlobeView,
} from '../../src/client/projection.ts';

const VIEW: GlobeView = { lon: 0, lat: 0, zoom: 1 };

function square(id: string, west: number, south: number, east: number, north: number): NaturalEarthCountry {
  return {
    id,
    iso2: '',
    name: id,
    nameZh: null,
    continent: '',
    subregion: '',
    labelRank: 1,
    label: [(west + east) / 2, (south + north) / 2],
    geometry: {
      type: 'Polygon',
      coordinates: [[
        [west, south], [east, south], [east, north], [west, north], [west, south],
      ]],
    },
  };
}

describe('正交投影', () => {
  it('球心投影到屏幕中心，90° 经度到半径，背面不可见', () => {
    const center = projectPoint(0, 0, VIEW, 100, 100, 50);
    expect(center).toMatchObject({ x: 100, y: 100, visible: true, depth: 1 });
    expect(projectPoint(90, 0, VIEW, 100, 100, 50)).toMatchObject({ x: 150, y: 100, visible: true });
    expect(projectPoint(-90, 0, VIEW, 100, 100, 50)).toMatchObject({ x: 50, y: 100, visible: true });
    expect(projectPoint(180, 0, VIEW, 100, 100, 50).visible).toBe(false);
    expect(projectPoint(0, 90, VIEW, 100, 100, 50)).toMatchObject({ x: 100, y: 50 });
  });

  it('反投影回到经纬度；球外返回 null', () => {
    const point = projectPoint(38.2, 17.3, { lon: 24, lat: 10, zoom: 1.3 }, 200, 150, 80);
    const round = unprojectPoint(point.x, point.y, { lon: 24, lat: 10, zoom: 1.3 }, 200, 150, 80);
    expect(round?.lon).toBeCloseTo(38.2, 5);
    expect(round?.lat).toBeCloseTo(17.3, 5);
    expect(unprojectPoint(400, 150, VIEW, 100, 100, 50)).toBeNull();
    expect(unprojectPoint(100, 100, VIEW, 100, 100, 50)).toEqual({ lon: 0, lat: 0 });
  });

  it('经度归一与最短差值跨日界线', () => {
    expect(normalizeLon(190)).toBe(-170);
    expect(normalizeLon(-190)).toBe(170);
    expect(shortestLonDelta(170, -170)).toBe(20);
    expect(shortestLonDelta(-170, 170)).toBe(-20);
    expect(angularDistance(0, 0, 90, 0)).toBeCloseTo(90, 6);
  });
});

describe('国家命中', () => {
  const china = square('CHN', 70, 15, 140, 55);
  const dateline = square('FJI', 175, -25, 179, -15);
  const shifted = square('TON', 179, -25, 181, -15);

  it('落在多边形里才算命中；带洞时按奇偶规则', () => {
    expect(pointInCountry(103, 35, china)).toBe(true);
    expect(pointInCountry(10, 35, china)).toBe(false);
    const holed: NaturalEarthCountry = {
      ...china,
      geometry: {
        type: 'Polygon',
        coordinates: [
          [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]],
          [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]],
        ],
      },
    };
    expect(pointInCountry(2, 2, holed)).toBe(true);
    expect(pointInCountry(5, 5, holed)).toBe(false);
  });

  it('日界线两侧的轮廓都会尝试 ±360°', () => {
    expect(pointInCountry(178, -20, dateline)).toBe(true);
    expect(pointInCountry(-179.5, -20, shifted)).toBe(true);
  });

  it('屏幕命中经过反投影；屏幕外没有国家', () => {
    const hit = countryUnderPoint(100, 100, VIEW, 100, 100, 50, [square('BOX', -10, -10, 10, 10)]);
    expect(hit?.id).toBe('BOX');
    expect(countryUnderPoint(160, 100, VIEW, 100, 100, 50, [square('BOX', -10, -10, 10, 10)])).toBeUndefined();
    expect(countryUnderPoint(100, 100, VIEW, 100, 100, 50, [])).toBeUndefined();
  });

  it('标注点优先 label，缺省回退到外环首点', () => {
    expect(labelPointOf(china)).toEqual([105, 35]);
    expect(labelPointOf({ ...china, label: null })).toEqual([70, 15]);
  });
});
