/**
 * 从 Natural Earth 1:110m Admin 0 Countries 生成 dsh-invest 的简化边界表。
 * 原始文件不进包；保留国家名称、标签坐标、ISO 对齐与两位小数的国界坐标。
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const SOURCE_URL = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson';
const LOCAL = new URL('../../../.tmp/world/ne_110m_admin_0_countries.geojson', import.meta.url);
const OUT = new URL('../src/shared/countries.generated.ts', import.meta.url);

const input = process.env['NATURAL_EARTH_GEOJSON'];
let text;
if (input !== undefined && input !== '') {
  text = await readFile(input, 'utf8');
} else {
  try {
    text = await readFile(LOCAL, 'utf8');
  } catch {
    const response = await fetch(SOURCE_URL);
    if (!response.ok) throw new Error(`Natural Earth download failed: HTTP ${response.status}`);
    text = await response.text();
  }
}
const source = JSON.parse(text);

function textOf(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

function coordinate(value) {
  return Math.round(value * 100) / 100;
}

function ring(points) {
  const out = [];
  for (const point of points) {
    if (!Array.isArray(point) || point.length < 2) continue;
    const next = [coordinate(point[0]), coordinate(point[1])];
    const previous = out[out.length - 1];
    if (previous !== undefined && previous[0] === next[0] && previous[1] === next[1]) continue;
    out.push(next);
  }
  const first = out[0];
  const last = out[out.length - 1];
  if (first !== undefined && last !== undefined && (first[0] !== last[0] || first[1] !== last[1])) {
    out.push([first[0], first[1]]);
  }
  return out;
}

function geometry(value) {
  if (value.type === 'Polygon') {
    return { type: 'Polygon', coordinates: value.coordinates.map(ring) };
  }
  if (value.type === 'MultiPolygon') {
    return {
      type: 'MultiPolygon',
      coordinates: value.coordinates.map((polygon) => polygon.map(ring)),
    };
  }
  throw new Error(`unsupported geometry ${value.type}`);
}

const countries = [];
const seen = new Set();
for (const feature of source.features) {
  if (feature.geometry === null) continue;
  const p = feature.properties ?? {};
  const code = [p['WB_A3'], p['ISO_A3'], p['ISO_A3_EH'], p['ADM0_A3']]
    .map(textOf)
    .find((one) => one !== undefined && !one.startsWith('-'));
  if (code === undefined) continue;
  const id = code === 'KSV' || code === 'KOS' ? 'XKX' : code;
  if (seen.has(id)) throw new Error(`duplicate country id ${id}`);
  seen.add(id);
  const iso2 = textOf(p['ISO_A2']) ?? textOf(p['ISO_A2_EH']) ?? textOf(p['WB_A2']) ?? '';
  const labelX = Number(p['LABEL_X']);
  const labelY = Number(p['LABEL_Y']);
  countries.push({
    id,
    iso2: iso2.startsWith('-') ? '' : iso2,
    name: textOf(p['ADMIN']) ?? textOf(p['NAME_EN']) ?? id,
    nameZh: textOf(p['NAME_ZH']) ?? null,
    continent: textOf(p['CONTINENT']) ?? '',
    subregion: textOf(p['SUBREGION']) ?? '',
    labelRank: Number.isFinite(Number(p['LABELRANK'])) ? Number(p['LABELRANK']) : 99,
    label: Number.isFinite(labelX) && Number.isFinite(labelY) ? [labelX, labelY] : null,
    geometry: geometry(feature.geometry),
  });
}
countries.sort((left, right) => left.id.localeCompare(right.id));

const body = [
  '/**',
  ' * 由 `scripts/derive-geometry.mjs` 生成，不要手改。',
  ` * 来源：Natural Earth 1:110m Admin 0 Countries（${SOURCE_URL}）。`,
  ' */',
  "import type { NaturalEarthCountry } from './countries.ts';",
  '',
  `export const NATURAL_EARTH_COUNTRIES: readonly NaturalEarthCountry[] = ${JSON.stringify(countries)};`,
  '',
].join('\n');
await writeFile(fileURLToPath(OUT), body, 'utf8');
const bytes = Buffer.byteLength(body);
console.log(`natural-earth: ${countries.length} countries, ${bytes} bytes -> ${OUT.pathname}`);
if (bytes > 480 * 1024) throw new Error(`generated boundaries are too large: ${bytes} bytes`);
