import { describe, expect, it } from 'vitest';
import { countryAtlas } from '../../src/client/globe/atlas.ts';
import { pointInCountry } from '../../src/client/projection.ts';
import type { LonLat, NaturalEarthCountry } from '../../src/shared/contracts.ts';
import { TEST_SHAPES } from './helpers/world-data.ts';

describe('球面国家索引纹理', () => {
  it('原点朝南，跨半球、内孔与多岛的像素和反投影选点一致', () => {
    const box = (lon: number, lat: number, size: number): LonLat[] => [
      [lon, lat], [lon + size, lat], [lon + size, lat + size], [lon, lat + size],
    ];
    const islands: NaturalEarthCountry = {
      ...TEST_SHAPES[0]!,
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [box(-180, -40, 26), box(-175, -35, 10)],
          [box(174, -24, 6)],
        ],
      },
    };
    const countries = [islands, TEST_SHAPES[2]!];
    const atlas = countryAtlas(countries, 360);
    for (let y = 0; y < 180; y++) {
      const expected = Array.from({ length: 360 }, (_, x) => countries.findIndex(
        country => pointInCountry(x - 179.5, y - 89.5, country),
      ) + 1);
      expect([...atlas.slice(y * 360, (y + 1) * 360)]).toEqual(expected);
    }
  });

  it('共享边界两边不产生空缝或第三种索引', () => {
    const atlas = countryAtlas(TEST_SHAPES.slice(0, 2), 360);
    const at = (lon: number) => atlas[(90 + 24) * 360 + lon + 180];
    expect([at(97), at(96), at(67)]).toEqual([1, 2, 0]);
  });
});
