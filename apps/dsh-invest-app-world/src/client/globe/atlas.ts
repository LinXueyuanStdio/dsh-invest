import type { NaturalEarthCountry } from '../../shared/contracts.ts';

/**
 * 等距圆柱纹理，0 留给海洋。逐扫描线按奇偶规则填充，保留内湖和飞地。
 * 存索引而非 RGB，避免国界处抗锯齿混合出第三个国家，换指标只需更新色表。
 * 原点在左下角，与 SphereGeometry 的 UV 一致。
 */
export function countryAtlas(countries: readonly NaturalEarthCountry[], width: number): Uint8Array {
  const height = width / 2;
  const pixels = new Uint8Array(width * height);
  const scale = width / 360;
  countries.forEach(({ geometry }, index) => {
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
    for (const polygon of polygons) {
      const rows = new Map<number, number[]>();
      for (const ring of polygon) {
        let previous = ring.at(-1);
        if (!previous) continue;
        for (const point of ring) {
          const [lon, lat] = previous;
          previous = point;
          const y0 = (lat + 90) * scale - 0.5;
          const y1 = (point[1] + 90) * scale - 0.5;
          const start = Math.max(0, Math.ceil(Math.min(y0, y1)));
          const end = Math.min(height, Math.max(y0, y1));
          for (let y = start; y < end; y++) {
            const x = (lon + 180 + (point[0] - lon) * (y - y0) / (y1 - y0)) * scale;
            const xs = rows.get(y) ?? [];
            xs.push(Math.max(0, Math.min(width, Math.ceil(x - 0.5))));
            rows.set(y, xs);
          }
        }
      }
      for (const [y, xs] of rows) {
        xs.sort((a, b) => a - b);
        for (let i = 1; i < xs.length; i += 2) {
          pixels.fill(index + 1, y * width + xs[i - 1]!, y * width + xs[i]!);
        }
      }
    }
  });
  return pixels;
}
