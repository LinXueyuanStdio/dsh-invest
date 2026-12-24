/**
 * 世界页测试数据面：按 dataset id + 参数返回固定的、形状真实的载荷。
 */
import { vi } from 'vitest';
import type { InvestDataApi } from 'dsh-invest/client/service';
import type {
  CountriesPayload,
  CountryInfo,
  IndicatorCatalogPayload,
  IndicatorPayload,
  NaturalEarthCountriesPayload,
  NaturalEarthCountry,
  SnapshotPayload,
  SnapshotRow,
  SourcesPayload,
} from '../../../src/shared/contracts.ts';
import {
  CURATED_METRICS,
  PROFILE_METRIC_IDS,
  WORLD_PULSE_IDS,
  curatedMetricOf,
} from '../../../src/shared/metrics.ts';

const WORLDBANK_NAMES: Record<string, string> = Object.fromEntries(
  CURATED_METRICS.map((one) => [one.id, one.name.en]),
);

export const TEST_COUNTRIES: readonly CountryInfo[] = [
  {
    id: 'CHN',
    iso2: 'CN',
    name: 'China',
    region: { id: 'EAS', name: 'East Asia & Pacific' },
    incomeLevel: { id: 'UMC', name: 'Upper middle income' },
    lendingType: { id: 'IBD', name: 'IBRD' },
    capitalCity: 'Beijing',
    latitude: 39.9,
    longitude: 116.4,
    aggregate: false,
  },
  {
    id: 'IND',
    iso2: 'IN',
    name: 'India',
    region: { id: 'SAS', name: 'South Asia' },
    incomeLevel: { id: 'LMC', name: 'Lower middle income' },
    lendingType: { id: 'IBD', name: 'IBRD' },
    capitalCity: 'New Delhi',
    latitude: 28.6,
    longitude: 77.2,
    aggregate: false,
  },
  {
    id: 'USA',
    iso2: 'US',
    name: 'United States',
    region: { id: 'NAC', name: 'North America' },
    incomeLevel: { id: 'HIC', name: 'High income' },
    lendingType: { id: 'LNX', name: 'Not classified' },
    capitalCity: 'Washington D.C.',
    latitude: 38.9,
    longitude: -77.0,
    aggregate: false,
  },
];

export const TEST_COUNTRIES_PAYLOAD: CountriesPayload = {
  total: TEST_COUNTRIES.length,
  matched: TEST_COUNTRIES.length,
  countries: TEST_COUNTRIES,
};

function box(
  id: string,
  iso2: string,
  name: string,
  nameZh: string,
  west: number,
  south: number,
  east: number,
  north: number,
): NaturalEarthCountry {
  return {
    id,
    iso2,
    name,
    nameZh,
    continent: 'Asia',
    subregion: '',
    labelRank: 2,
    label: [(west + east) / 2, (south + north) / 2],
    geometry: {
      type: 'Polygon',
      coordinates: [[
        [west, south], [east, south], [east, north], [west, north], [west, south],
      ]],
    },
  };
}

export const TEST_SHAPES: readonly NaturalEarthCountry[] = [
  box('CHN', 'CN', 'China', '中国', 73, 18, 135, 53),
  box('IND', 'IN', 'India', '印度', 68, 8, 97, 35),
  box('USA', 'US', 'United States', '美国', -125, 25, -65, 49),
];

export const TEST_SHAPES_PAYLOAD: NaturalEarthCountriesPayload = {
  attribution: { name: 'Natural Earth', url: 'https://www.naturalearthdata.com/', license: 'Public Domain' },
  countries: TEST_SHAPES,
};

export const TEST_SOURCES_PAYLOAD: SourcesPayload = {
  sources: [{
    id: '2',
    code: 'WDI',
    name: 'World Development Indicators',
    lastUpdated: '2026-12-16',
    conceptCount: 3,
  }],
};

const PROFILE_BASES: Record<string, Record<string, number>> = {
  CHN: {
    'NY.GDP.PCAP.PP.CD': 23000,
    'SP.DYN.LE00.IN': 78.6,
    'SE.SEC.ENRR': 91,
    'IT.NET.USER.ZS': 78,
    'EG.ELC.ACCS.ZS': 100,
    'SP.URB.TOTL.IN.ZS': 65,
    'SH.DYN.MORT': 7.5,
    'FP.CPI.TOTL.ZG': 0.2,
    'SL.UEM.TOTL.ZS': 5.1,
    'EN.GHG.CO2.PC.CE.AR5': 9.2,
    'AG.LND.FRST.ZS': 23.3,
    'SG.GEN.PARL.ZS': 26.5,
  },
  IND: {
    'NY.GDP.PCAP.PP.CD': 9000,
    'SP.DYN.LE00.IN': 70.8,
    'SE.SEC.ENRR': 79,
    'IT.NET.USER.ZS': 46,
    'EG.ELC.ACCS.ZS': 99,
    'SP.URB.TOTL.IN.ZS': 36,
    'SH.DYN.MORT': 30,
    'FP.CPI.TOTL.ZG': 5.5,
    'SL.UEM.TOTL.ZS': 4.1,
    'EN.GHG.CO2.PC.CE.AR5': 1.9,
    'AG.LND.FRST.ZS': 24.5,
    'SG.GEN.PARL.ZS': 14,
  },
  USA: {
    'NY.GDP.PCAP.PP.CD': 82000,
    'SP.DYN.LE00.IN': 79.3,
    'SE.SEC.ENRR': 101,
    'IT.NET.USER.ZS': 97,
    'EG.ELC.ACCS.ZS': 100,
    'SP.URB.TOTL.IN.ZS': 83,
    'SH.DYN.MORT': 6.1,
    'FP.CPI.TOTL.ZG': 2.9,
    'SL.UEM.TOTL.ZS': 3.6,
    'EN.GHG.CO2.PC.CE.AR5': 14.4,
    'AG.LND.FRST.ZS': 33.9,
    'SG.GEN.PARL.ZS': 28.7,
  },
};

const GDP_PC: Record<string, { value: number; previous: number }> = {
  CHN: { value: 25000, previous: 23000 },
  IND: { value: 9000, previous: 8000 },
  USA: { value: 85000, previous: 82000 },
};

const LIFE: Record<string, { value: number; previous: number }> = {
  CHN: { value: 78.6, previous: 78.2 },
  IND: { value: 70.8, previous: 70.3 },
  USA: { value: 79.3, previous: 79.0 },
};

function baseValue(country: string, metric: string): number {
  const fromProfile = PROFILE_BASES[country]?.[metric];
  if (fromProfile !== undefined) return fromProfile;
  if (metric === 'NY.GDP.PCAP.CD') return GDP_PC[country]?.value ?? 10000;
  if (metric === 'SP.DYN.LE00.IN') return LIFE[country]?.value ?? 72;
  if (metric === 'NY.GDP.MKTP.CD') return country === 'USA' ? 25e12 : country === 'CHN' ? 18e12 : 3e12;
  if (metric === 'SP.POP.TOTL') return country === 'IND' ? 1.4e9 : country === 'CHN' ? 1.4e9 : 0.34e9;
  return 42;
}

function series(country: string, metric: string): Array<{ date: string; value: number }> {
  const base = baseValue(country, metric);
  return ['2020', '2021', '2022', '2023', '2024'].map((date, index) => ({
    date,
    value: base * (0.9 + index * 0.025),
  }));
}

function profilePayload(country: string, metricIds: readonly string[]): IndicatorPayload {
  return {
    readings: metricIds.map((id) => ({
      country: { id: country, name: country },
      indicator: { id, name: WORLDBANK_NAMES[id] ?? id },
      points: series(country, id),
    })),
  };
}

function pulsePayload(): IndicatorPayload {
  const bases: Record<string, number> = {
    'NY.GDP.MKTP.CD': 110e12,
    'NY.GDP.PCAP.CD': 13500,
    'SP.POP.TOTL': 8.2e9,
    'SP.DYN.LE00.IN': 72.9,
    'FP.CPI.TOTL.ZG': 3.2,
  };
  return {
    readings: WORLD_PULSE_IDS.map((id, index) => ({
      country: { id: 'WLD', name: 'World' },
      indicator: { id, name: WORLDBANK_NAMES[id] ?? id },
      points: ['2022', '2023', '2024'].map((date, point) => ({
        date,
        value: bases[id]! * (0.97 + point * 0.015 + index * 0.001),
      })),
    })),
  };
}

function snapshotPayload(metric: string, year: string | null): SnapshotPayload {
  const date = year ?? '2024';
  const previousDate = String(Number(date) - 1);
  const rows: SnapshotRow[] = TEST_COUNTRIES.map((country) => {
    const fixed = metric === 'NY.GDP.PCAP.CD' ? GDP_PC[country.id]
      : metric === 'SP.DYN.LE00.IN' ? LIFE[country.id]
        : undefined;
    const value = fixed?.value ?? baseValue(country.id, metric);
    const previous = fixed?.previous ?? value * 0.96;
    const change = value - previous;
    return {
      id: country.id,
      name: country.name,
      value,
      date,
      previous: { value: previous, date: previousDate },
      change,
      changePct: previous === 0 ? null : change / Math.abs(previous) * 100,
    };
  });
  return {
    indicator: { id: metric, name: WORLDBANK_NAMES[metric] ?? metric },
    source: '2',
    lastUpdated: '2026-12-16',
    year,
    rows,
  };
}

const CATALOG = [
  { id: 'NY.GDP.MKTP.CD', name: 'GDP (current US$)', unit: '', topics: ['Economy & Growth'] },
  { id: 'NY.GDP.PCAP.CD', name: 'GDP per capita (current US$)', unit: '', topics: ['Economy & Growth'] },
  { id: 'SP.POP.TOTL', name: 'Population, total', unit: '', topics: ['Health', 'Social Protection & Labor'] },
];

export interface WorldDataCall {
  readonly dataset: string;
  readonly params: Record<string, unknown>;
}

export interface WorldDataFake {
  readonly api: InvestDataApi;
  readonly calls: WorldDataCall[];
  readonly countOf: (dataset: string) => number;
  readonly lastParamsOf: (dataset: string) => Record<string, unknown> | undefined;
}

/**
 * 造一个数据面。`silent` 里列出的 dataset 不推帧（用于加载态测试）。
 */
export function worldData(silent: readonly string[] = []): WorldDataFake {
  const calls: WorldDataCall[] = [];
  const live = new Set<() => void>();
  const subscribe = (
    dataset: string,
    rawParams: unknown,
    onData: (event: { data: unknown; asOf: number }) => void,
    onError?: (error: unknown) => void,
    onStatus?: (status: string) => void,
  ) => {
    const params = typeof rawParams === 'object' && rawParams !== null
      ? rawParams as Record<string, unknown>
      : {};
    calls.push({ dataset, params });
    onStatus?.('live');
    const off = () => { live.delete(off); };
    live.add(off);
    if (silent.includes(dataset)) return off;
    let data: unknown;
    if (dataset === 'worldbank:countries') data = TEST_COUNTRIES_PAYLOAD;
    else if (dataset === 'natural-earth:countries') data = TEST_SHAPES_PAYLOAD;
    else if (dataset === 'worldbank:sources') data = TEST_SOURCES_PAYLOAD;
    else if (dataset === 'worldbank:snapshot') {
      data = snapshotPayload(String(params['indicator'] ?? ''), params['year'] === undefined ? null : String(params['year']));
    } else if (dataset === 'worldbank:indicators') {
      const query = String(params['query'] ?? '').toLowerCase();
      const list = CATALOG.filter((one) => one.id.toLowerCase().includes(query) || one.name.toLowerCase().includes(query));
      const payload: IndicatorCatalogPayload = {
        source: { id: '2', name: 'World Development Indicators' },
        total: 1498,
        matched: list.length,
        offset: 0,
        limit: Number(params['limit'] ?? 24),
        indicators: list,
      };
      data = payload;
    } else if (dataset === 'worldbank:indicator') {
      const indicatorText = String(params['indicator'] ?? '');
      const countryText = String(params['country'] ?? '');
      const ids = indicatorText.split(';').filter((one) => one !== '');
      if (countryText === 'WLD') data = pulsePayload();
      else if (ids.length > 1) data = profilePayload(countryText, ids);
      else {
        const id = ids[0] ?? '';
        data = { readings: [{ country: { id: countryText, name: countryText }, indicator: { id, name: WORLDBANK_NAMES[id] ?? id }, points: series(countryText, id) }] };
      }
    } else {
      onError?.({ code: 'not-covered', message: `no fixture for ${dataset}` });
      return off;
    }
    onData({ data, asOf: 1_790_000_000_000 });
    return off;
  };
  const api = {
    subscribe,
    refresh: vi.fn(),
    peek: () => undefined,
    status: () => 'live',
    scene: {
      subscribe,
      refresh: vi.fn(),
      peek: () => undefined,
    },
  } as unknown as InvestDataApi;
  return {
    api,
    calls,
    countOf: (dataset) => calls.filter((one) => one.dataset === dataset).length,
    lastParamsOf: (dataset) => [...calls].reverse().find((one) => one.dataset === dataset)?.params,
  };
}

export const TEST_PROFILE_IDS: readonly string[] = PROFILE_METRIC_IDS;
