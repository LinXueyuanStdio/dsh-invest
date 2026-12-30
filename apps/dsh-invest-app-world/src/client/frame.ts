import type { DatasetEvent } from 'dsh-invest/client/service';
import { asRecord, type NamedRef } from '../shared/contracts.ts';

type Row = Record<string, unknown>;
const text = (value: unknown): value is string => typeof value === 'string';
const named = (value: unknown): value is NamedRef => {
  const row = asRecord(value);
  return !!row && text(row.id) && text(row.name);
};
const rows = (value: unknown, check: (row: Row) => boolean) =>
  Array.isArray(value) && value.every(item => {
    const row = asRecord(item);
    return !!row && check(row);
  });
const point = (value: unknown) => {
  const row = asRecord(value);
  return !!row && text(row.date) && Number.isFinite(row.value);
};
const pair = (value: unknown) => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);
const polygon = (value: unknown) =>
  Array.isArray(value) && value.every(ring => Array.isArray(ring) && ring.every(pair));

// 持久化快照可能早于当前场景声明。尤其要区分同名的两种 countries 与两种 rows。
export function usableFrame(id: string, params: unknown, frame: DatasetEvent): boolean {
  if (frame.version !== undefined && frame.version !== 1) return false;
  const data = asRecord(frame.data);
  const args = asRecord(params);
  if (!data) return false;
  switch (id) {
    case 'world:boundaries':
      return rows(data.countries, country => {
        const shape = asRecord(country.geometry);
        return named(country) && text(country.iso2) && (country.label === null || pair(country.label))
          && !!shape && (shape.type === 'Polygon' ? polygon(shape.coordinates)
            : shape.type === 'MultiPolygon' && Array.isArray(shape.coordinates) && shape.coordinates.every(polygon));
      });
    case 'world:countries':
      return rows(data.countries, country => named(country) && text(country.iso2)
        && typeof country.aggregate === 'boolean' && [country.region, country.incomeLevel, country.lendingType]
          .every(value => value === null || named(value)));
    case 'world:sources':
      return rows(data.sources, source => named(source) && text(source.code));
    case 'world:indicator':
      return rows(data.readings, reading => named(reading.country) && named(reading.indicator)
        && (!args?.country || reading.country.id === args.country) && rows(reading.points, point));
    case 'world:indicators':
      return named(data.source) && (!args?.source || data.source.id === args.source)
        && rows(data.indicators, metric => named(metric) && text(metric.unit)
          && Array.isArray(metric.topics) && metric.topics.every(text));
    case 'world:snapshot':
      return named(data.indicator) && data.indicator.id === args?.indicator
        && data.year === (args?.year ?? null) && data.source === args?.source
        && rows(data.rows, row => named(row) && point(row)
          && (row.previous === null || point(row.previous))
          && [row.change, row.changePct].every(value => value === null || Number.isFinite(value)));
    case 'world:fx':
      return text(data.date) && text(data.time) && rows(data.rows, quote => text(quote.code)
        && text(quote.pair) && text(quote.name) && Number.isFinite(quote.price));
    case 'market:global':
    case 'market:world-indices':
      return rows(data.quotes, quote => text(quote.id) && Number.isFinite(quote.price)
        && Number.isFinite(quote.changePct) && (quote.marketTime === undefined || text(quote.marketTime)));
    default:
      return false;
  }
}
