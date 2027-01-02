/**
 * World Bank Open Data API 四个 dataset 的契约：参数、时间窗口、URL、行解析与错误。
 *
 * 上游响应都是内联构造的 `[meta, rows]`（字段形状照 2026-12-24 的实测），
 * 不联网；xlsx 那条链由 `datasets.spec.ts` 覆盖。
 */

import { describe, expect, it } from 'vitest';
import type { DatasetProvider, EgressPort } from 'dsh-invest';
import {
  DatasetError,
  catalogParamsOf,
  countriesParamsOf,
  indicatorParamsOf,
  indicatorUrl,
  indicatorWindowOf,
  parseIndicatorRows,
  readSnapshot,
  snapshotParamsOf,
  snapshotUrl,
  worldbankOpenDatasets,
} from '../src/host/indicators.ts';
import {
  API_BASE,
  COUNTRIES_DATASET,
  INDICATOR_DATASET,
  INDICATORS_DATASET,
  SOURCES_DATASET,
  DIMENSIONS_DATASET,
  SNAPSHOT_DATASET,
  apiPeriod,
  currentPeriod,
  granularityOf,
  normalizePeriod,
  shiftPeriod,
  type CountriesPayload,
  type IndicatorCatalogPayload,
  type IndicatorPayload,
  type SourcesPayload,
  type SnapshotPayload,
} from '../src/shared/indicators.ts';

const NOW = new Date('2026-12-24T00:00:00Z');

/** 一个 USD 指标行（`country.id` 是 ISO2，`countryiso3code` 是 ISO3 —— 真实形态）。 */
function row(
  country: string,
  indicator: string,
  date: string,
  value: number | null,
  names: { country?: string; indicator?: string } = {},
): Record<string, unknown> {
  return {
    indicator: { id: indicator, value: names.indicator ?? indicator },
    country: { id: country.slice(0, 2), value: names.country ?? country },
    countryiso3code: country,
    date,
    value,
    unit: '',
    obs_status: '',
    decimal: 0,
  };
}

/** 一页 meta。 */
function meta(total: number, page = 1, pages = 1): Record<string, unknown> {
  return { page, pages, per_page: 50, total, sourceid: '2', lastupdated: '2026-12-16' };
}

/** 不联网的字节端口：按 URL 回一页，并记录请求。 */
interface Reply {
  readonly status?: number;
  readonly body?: unknown;
}

function fakePort(handler: (url: URL) => Reply): {
  port: EgressPort;
  calls: Array<{ url: string; headers?: Readonly<Record<string, string>> }>;
} {
  const calls: Array<{ url: string; headers?: Readonly<Record<string, string>> }> = [];
  return {
    calls,
    port: {
      async fetchJson(url: string, init?: { headers?: Readonly<Record<string, string>> }) {
        calls.push({ url, ...(init?.headers === undefined ? {} : { headers: init.headers }) });
        const reply = handler(new URL(url));
        return { status: reply.status ?? 200, body: reply.body };
      },
    },
  };
}

/** 取四个新 dataset 里的一个。 */
function providerOf(id: string): DatasetProvider {
  const found = worldbankOpenDatasets({ now: () => NOW }).find((one) => one.id === id);
  if (found === undefined) throw new Error(`没有 dataset ${id}`);
  return found;
}

const SIGNAL = new AbortController().signal;

it.each([
  { id: INDICATOR_DATASET, params: { indicator: 'SP.POP.TOTL', country: 'CHN', limit: 501 } },
  { id: INDICATORS_DATASET, params: { source: 'WDI' } },
  { id: COUNTRIES_DATASET, params: { region: 3 } },
  { id: DIMENSIONS_DATASET, params: { source: '2', offset: -1 } },
  { id: SNAPSHOT_DATASET, params: { indicator: 'SP.POP.TOTL', year: '24' } },
])('$id 非法参数不出站', async ({ id, params }) => {
  const fake = fakePort(() => ({}));
  await expect(providerOf(id).read({ params, port: fake.port, signal: SIGNAL }))
    .rejects.toMatchObject({ code: 'bad-args' });
  expect(fake.calls).toHaveLength(0);
});

it.each([
  { id: INDICATOR_DATASET, params: { indicator: 'SP.POP.TOTL', country: 'CHN' } },
  { id: COUNTRIES_DATASET, params: {} },
  { id: SOURCES_DATASET, params: {} },
  { id: SNAPSHOT_DATASET, params: { indicator: 'SP.POP.TOTL' } },
])('$id 空页可读，异常页数、重复页与取消均终止翻页', async ({ id, params }) => {
  const provider = providerOf(id);
  const empty = fakePort(() => ({ body: [meta(0, 1, 0), null] }));
  await expect(provider.read({ params, port: empty.port, signal: SIGNAL })).resolves.toBeDefined();
  for (const pages of [1.5, 100_000, -1]) {
    const fake = fakePort(() => ({ body: [meta(1, 1, pages), []] }));
    await expect(provider.read({ params, port: fake.port, signal: SIGNAL })).rejects.toMatchObject({ code: 'upstream-error' });
    expect(fake.calls).toHaveLength(1);
  }
  const repeated = fakePort(() => ({ body: [meta(2, 1, 2), [{}]] }));
  await expect(provider.read({ params, port: repeated.port, signal: SIGNAL })).rejects.toMatchObject({ code: 'upstream-error' });
  expect(repeated.calls).toHaveLength(2);
  const abort = new AbortController();
  const cancelled = fakePort(() => {
    abort.abort();
    return { body: [meta(2, 1, 2), [{}]] };
  });
  await expect(provider.read({ params, port: cancelled.port, signal: abort.signal })).rejects.toMatchObject({ name: 'AbortError' });
  expect(cancelled.calls).toHaveLength(1);
});

describe('声明', () => {
  it('六个只读 dataset，id 与周期都对', () => {
    const all = worldbankOpenDatasets({ now: () => NOW });
    expect(all.map((one) => one.id)).toEqual([
      INDICATOR_DATASET,
      INDICATORS_DATASET,
      COUNTRIES_DATASET,
      SOURCES_DATASET,
      DIMENSIONS_DATASET,
      SNAPSHOT_DATASET,
    ]);
    for (const one of all) expect(one.subscribe).toBeUndefined();
    const indicator = providerOf(INDICATOR_DATASET);
    expect(indicator.minIntervalMs).toBe(6 * 60 * 60 * 1000);
    expect(indicator.cacheTtlMs).toBe(6 * 60 * 60 * 1000);
    expect(providerOf(COUNTRIES_DATASET).minIntervalMs).toBe(24 * 60 * 60 * 1000);
    expect(providerOf(SOURCES_DATASET).minIntervalMs).toBe(24 * 60 * 60 * 1000);
    // 慢源（多维库冷请求 6–24 秒）用 provider 自己声明的读超时，不缺省 8 秒。
    expect(indicator.readTimeoutMs).toBe(60_000);
    expect(providerOf(INDICATORS_DATASET).readTimeoutMs).toBe(20_000);
    expect(providerOf(DIMENSIONS_DATASET).readTimeoutMs).toBe(90_000);
    expect(providerOf(SNAPSHOT_DATASET).readTimeoutMs).toBe(60_000);
    expect(providerOf(SNAPSHOT_DATASET).minIntervalMs).toBe(6 * 60 * 60 * 1000);
    expect(providerOf(COUNTRIES_DATASET).readTimeoutMs).toBeUndefined();
    expect(Object.keys(providerOf(DIMENSIONS_DATASET).params ?? {}).sort()).toEqual(
      ['dimension', 'limit', 'offset', 'source'],
    );
    expect(Object.keys(indicator.params ?? {}).sort()).toEqual(
      ['country', 'dimensions', 'frequency', 'from', 'indicator', 'limit', 'source', 'to'],
    );
    expect(Object.keys(providerOf(INDICATORS_DATASET).params ?? {}).sort()).toEqual(
      ['limit', 'offset', 'query', 'source'],
    );
    expect(Object.keys(providerOf(COUNTRIES_DATASET).params ?? {}).sort()).toEqual(
      ['income', 'query', 'region'],
    );
    expect(providerOf(SOURCES_DATASET).params).toBeUndefined();
    expect(Object.keys(providerOf(SNAPSHOT_DATASET).params ?? {}).sort()).toEqual(
      ['indicator', 'source', 'year'],
    );
  });
});

describe('时间工具', () => {
  it('normalizePeriod 收规范写法与上游写法', () => {
    expect(normalizePeriod('1960')).toBe('1960');
    expect(normalizePeriod('1960M01')).toBe('1960-01');
    expect(normalizePeriod('1960M1')).toBe('1960-01');
    expect(normalizePeriod('1960-01')).toBe('1960-01');
    expect(normalizePeriod('2024Q1')).toBe('2024-Q1');
    expect(normalizePeriod('2024-Q1')).toBe('2024-Q1');
    expect(normalizePeriod('2024M13')).toBeUndefined();
    expect(normalizePeriod('2024Q5')).toBeUndefined();
    expect(normalizePeriod('2024-05-01')).toBeUndefined();
    expect(normalizePeriod('bad')).toBeUndefined();
  });

  it('granularityOf / apiPeriod 互逆', () => {
    expect(granularityOf('2024')).toBe('year');
    expect(granularityOf('2024-06')).toBe('month');
    expect(granularityOf('2024-Q2')).toBe('quarter');
    expect(apiPeriod('2024')).toBe('2024');
    expect(apiPeriod('2024-06')).toBe('2024M06');
    expect(apiPeriod('2024-Q2')).toBe('2024Q2');
  });

  it('shiftPeriod 跨年 / 跨季', () => {
    expect(shiftPeriod('2024', -1)).toBe('2023');
    expect(shiftPeriod('2024-01', -1)).toBe('2023-12');
    expect(shiftPeriod('2024-12', 1)).toBe('2025-01');
    expect(shiftPeriod('2024-Q1', -1)).toBe('2023-Q4');
    expect(shiftPeriod('2024-Q4', 1)).toBe('2025-Q1');
  });

  it('currentPeriod 用 UTC', () => {
    expect(currentPeriod(NOW, 'year')).toBe('2026');
    expect(currentPeriod(NOW, 'month')).toBe('2026-12');
    expect(currentPeriod(NOW, 'quarter')).toBe('2026-Q4');
    expect(currentPeriod(new Date('2026-01-01T00:00:00Z'), 'quarter')).toBe('2026-Q1');
  });
});

describe('indicatorParamsOf', () => {
  it('缺省 source=2 / year / limit=60，国家与指标支持 ; 与 ,', () => {
    expect(indicatorParamsOf({ indicator: 'NY.GDP.MKTP.CD', country: 'chn' })).toEqual({
      indicators: ['NY.GDP.MKTP.CD'],
      countries: ['CHN'],
      source: '2',
      granularity: 'year',
      limit: 60,
    });
    expect(indicatorParamsOf({
      indicator: 'NY.GDP.MKTP.CD; SP.POP.TOTL',
      country: 'CHN,USA',
      source: 15,
      frequency: 'month',
      limit: 12,
    })).toMatchObject({
      indicators: ['NY.GDP.MKTP.CD', 'SP.POP.TOTL'],
      countries: ['CHN', 'USA'],
      source: '15',
      granularity: 'month',
      limit: 12,
    });
  });

  it('指标代码保留大小写、国家代码转大写、重复去重；all 保持小写', () => {
    const parsed = indicatorParamsOf({
      indicator: '1.0.HCount.1.90usd',
      country: 'chn; CHN ; usa',
    });
    expect(parsed.indicators).toEqual(['1.0.HCount.1.90usd']);
    expect(parsed.countries).toEqual(['CHN', 'USA']);
    expect(indicatorParamsOf({ indicator: 'SP.POP.TOTL', country: 'ALL' }).countries).toEqual(['all']);
    // 次国家码原样保留（大小写敏感）：SNM / CPS / IDD 的码表。
    expect(indicatorParamsOf({ indicator: 'SN.SH.STA.MALN.ZS', country: 'ALB_Central_AGG008' }).countries)
      .toEqual(['ALB_Central_AGG008']);
    expect(indicatorParamsOf({ indicator: 'BPK.AUD.SUBN', country: 'ID.AC' }).countries).toEqual(['ID.AC']);
  });

  it('日期形状推断粒度；from 与 to 形状必须一致', () => {
    expect(indicatorParamsOf({ indicator: 'SP.POP.TOTL', country: 'CHN', from: '2020-01' }).granularity)
      .toBe('month');
    expect(indicatorParamsOf({ indicator: 'SP.POP.TOTL', country: 'CHN', from: '2020Q1' }).granularity)
      .toBe('quarter');
    expect(() => indicatorParamsOf({
      indicator: 'SP.POP.TOTL', country: 'CHN', from: '2020', to: '2024-01',
    })).toThrow(/粒度必须一致/);
    expect(() => indicatorParamsOf({
      indicator: 'SP.POP.TOTL', country: 'CHN', from: '2020-01', frequency: 'year',
    })).toThrow(/不一致/);
  });

  it('参数非法一律 bad-args', () => {
    const cases: Array<Record<string, unknown>> = [
      { country: 'CHN' },
      { indicator: 'SP.POP.TOTL' },
      { indicator: '', country: 'CHN' },
      { indicator: 'SP POP', country: 'CHN' },
      { indicator: 'SP.POP.TOTL', country: 'C' },
      { indicator: 'SP.POP.TOTL', country: 'CHINA!' },
      { indicator: 'SP.POP.TOTL', country: 'CHN', source: 'WDI' },
      { indicator: 'SP.POP.TOTL', country: 'CHN', source: '0' },
      { indicator: 'SP.POP.TOTL', country: 'CHN', from: '2020/01' },
      { indicator: 'SP.POP.TOTL', country: 'CHN', from: '2024-01', to: '2020-01' },
      { indicator: 'SP.POP.TOTL', country: 'CHN', frequency: 'week' },
      { indicator: 'SP.POP.TOTL', country: 'CHN', limit: 0 },
      { indicator: 'SP.POP.TOTL', country: 'CHN', limit: 501 },
      { indicator: 'SP.POP.TOTL', country: 'CHN', limit: 1.5 },
      { indicator: 'SP.POP.TOTL', country: 'CHN', limit: '10' },
    ];
    for (const params of cases) {
      expect(() => indicatorParamsOf(params), JSON.stringify(params)).toThrow(DatasetError);
      try {
        indicatorParamsOf(params);
      } catch (error) {
        expect((error as DatasetError).code).toBe('bad-args');
      }
    }
  });

  it('指标数 × 国家数最多 12 条序列', () => {
    const indicators = Array.from({ length: 4 }, (_, i) => `I${i}`).join(';');
    expect(() => indicatorParamsOf({ indicator: indicators, country: 'CHN;USA;JPN;DEU' }))
      .toThrow(/最多 12 条序列/);
    expect(() => indicatorParamsOf({ indicator: 'I0;I1;I2', country: 'CHN;USA;JPN;DEU' })).not.toThrow();
  });
});

describe('indicatorWindowOf', () => {
  it('缺 to 用当前周期，缺 from 回看 max(60, 4×limit) 个周期但不早于 1960', () => {
    const base = indicatorParamsOf({ indicator: 'NY.GDP.MKTP.CD', country: 'CHN' });
    // 4 × 60 = 240 年，早于 1960 → 夹在 1960。
    expect(indicatorWindowOf(base, NOW)).toEqual({ from: '1960', to: '2026' });

    const monthly = indicatorParamsOf({
      indicator: 'CPTOTNSXN', country: 'CHN', frequency: 'month', limit: 12,
    });
    // max(60, 48) = 60 个月：2026-12 往前 59 个月。
    expect(indicatorWindowOf(monthly, NOW)).toEqual({ from: '2022-01', to: '2026-12' });

    const wideMonthly = indicatorParamsOf({
      indicator: 'CPTOTNSXN', country: 'CHN', frequency: 'month', limit: 200,
    });
    expect(indicatorWindowOf(wideMonthly, NOW)).toEqual({ from: '1960-05', to: '2026-12' });

    const quarterly = indicatorParamsOf({
      indicator: 'DP.DOD.DECD.CR.BC', country: 'CHN', frequency: 'quarter', limit: 4,
    });
    expect(indicatorWindowOf(quarterly, NOW)).toEqual({ from: '2012-Q1', to: '2026-Q4' });
  });

  it('给了 from 就保留，to 缺省当前周期', () => {
    const params = indicatorParamsOf({
      indicator: 'SP.POP.TOTL', country: 'CHN', from: '2010',
    });
    expect(indicatorWindowOf(params, NOW)).toEqual({ from: '2010', to: '2026' });
  });

  it('from 晚于当前周期 → bad-args', () => {
    const params = indicatorParamsOf({
      indicator: 'SP.POP.TOTL', country: 'CHN', from: '2030',
    });
    expect(() => indicatorWindowOf(params, NOW)).toThrow(/不能晚于/);
  });
});

describe('indicatorUrl', () => {
  it('多国家 / 多指标 / source / date 都拼进上游 URL', () => {
    const params = indicatorParamsOf({
      indicator: 'NY.GDP.MKTP.CD;SP.POP.TOTL',
      country: 'CHN;USA',
      source: '15',
      from: '2020-01',
      to: '2024-12',
    });
    const url = new URL(indicatorUrl(params, indicatorWindowOf(params, NOW)));
    expect(`${url.origin}${url.pathname}`).toBe(
      `${API_BASE}/country/CHN;USA/indicator/NY.GDP.MKTP.CD;SP.POP.TOTL`,
    );
    expect(url.searchParams.get('format')).toBe('json');
    expect(url.searchParams.get('source')).toBe('15');
    expect(url.searchParams.get('date')).toBe('2020M01:2024M12');
    expect(url.searchParams.get('per_page')).toBe('25000');
    expect(url.searchParams.get('page')).toBe('1');
  });

  it('季度日期转成上游的 YYYYQn', () => {
    const params = indicatorParamsOf({
      indicator: 'DP.DOD.DECD.CR.BC', country: 'CHN', from: '2020-Q1', to: '2024-Q4',
    });
    const url = new URL(indicatorUrl(params, indicatorWindowOf(params, NOW)));
    expect(url.searchParams.get('date')).toBe('2020Q1:2024Q4');
  });
});

describe('parseIndicatorRows', () => {
  const params = indicatorParamsOf({
    indicator: 'NY.GDP.MKTP.CD;SP.POP.TOTL', country: 'CHN;USA', from: '2022', to: '2024',
  });
  const window = { from: '2022', to: '2024' };

  it('按 (指标, 国家) 分组、升序、按国家/指标排序，去掉 null 值', () => {
    const payload = parseIndicatorRows([
      row('CHN', 'SP.POP.TOTL', '2024', 1408975000),
      row('CHN', 'SP.POP.TOTL', '2023', null),
      row('CHN', 'NY.GDP.MKTP.CD', '2024', 18729668435848, { indicator: 'GDP (current US$)' }),
      row('CHN', 'NY.GDP.MKTP.CD', '2023', 18270356654533.2, { indicator: 'GDP (current US$)' }),
      row('USA', 'NY.GDP.MKTP.CD', '2023', 27811517000000),
      row('USA', 'SP.POP.TOTL', '2023', 336755052),
      // 窗口外 / 别的粒度：都不进点
      row('CHN', 'NY.GDP.MKTP.CD', '2010', 6087164524304),
      row('CHN', 'NY.GDP.MKTP.CD', '2024-06', 1),
    ], params, window);

    expect(payload.readings.map((one) => [one.country.id, one.indicator.id])).toEqual([
      ['CHN', 'NY.GDP.MKTP.CD'],
      ['CHN', 'SP.POP.TOTL'],
      ['USA', 'NY.GDP.MKTP.CD'],
      ['USA', 'SP.POP.TOTL'],
    ]);
    const gdp = payload.readings[0]!;
    expect(gdp.indicator.name).toBe('GDP (current US$)');
    expect(gdp.country.name).toBe('CHN');
    // 窗口内的季度行也保留（窗口按时间序号比较，不再按粒度丢弃）—— 这是季度库
    // 用缺省年度 frequency 也能读到的原因。
    expect(gdp.points).toEqual([
      { date: '2023', value: 18270356654533.2 },
      { date: '2024', value: 18729668435848 },
      { date: '2024-06', value: 1 },
    ]);
    expect(payload.readings[1]!.points).toEqual([{ date: '2024', value: 1408975000 }]);
  });

  it('limit 取尾部；空行是合法的空 readings', () => {
    const rows = [
      row('CHN', 'NY.GDP.MKTP.CD', '2024', 2),
      row('CHN', 'NY.GDP.MKTP.CD', '2023', 1),
      row('CHN', 'NY.GDP.MKTP.CD', '2022', 0),
    ];
    const limited = indicatorParamsOf({
      indicator: 'NY.GDP.MKTP.CD', country: 'CHN', from: '2022', to: '2024', limit: 2,
    });
    expect(parseIndicatorRows(rows, limited, { from: '2022', to: '2024' }).readings[0]!.points)
      .toEqual([{ date: '2023', value: 1 }, { date: '2024', value: 2 }]);
    expect(parseIndicatorRows([], params, window)).toEqual({ readings: [] });
  });

  it('上游的月度 / 季度日期归一成 YYYY-MM / YYYY-Qn', () => {
    const monthly = indicatorParamsOf({
      indicator: 'CPTOTNSXN', country: 'CHN', frequency: 'month', from: '2024-01', to: '2024-03',
    });
    const payload = parseIndicatorRows([
      row('CHN', 'CPTOTNSXN', '2024M03', 3),
      row('CHN', 'CPTOTNSXN', '2024M01', 1),
      row('CHN', 'CPTOTNSXN', '2024M02', 2),
    ], monthly, { from: '2024-01', to: '2024-03' });
    expect(payload.readings[0]!.points.map((one) => one.date)).toEqual(['2024-01', '2024-02', '2024-03']);
  });

  it('缺 id → upstream-error；非时间标签（GSP 的 2011-21W / GPE 的 2030 Target）跳过', () => {
    expect(() => parseIndicatorRows([{ date: '2024', value: 1 }], params, window))
      .toThrow(DatasetError);
    expect(parseIndicatorRows([
      row('CHN', 'NY.GDP.MKTP.CD', '2024', 1),
      row('CHN', 'NY.GDP.MKTP.CD', 'not a date', 2),
      row('CHN', 'NY.GDP.MKTP.CD', '2011-21W', 3),
    ], params, window).readings[0]!.points).toEqual([{ date: '2024', value: 1 }]);
  });

  it('波次 / 目标这类非时间标签保留原字符串，按开头年份判断窗口与排序', () => {
    const params = indicatorParamsOf({
      indicator: 'per_allsp.adq_ep_preT_tot', country: 'EAS', source: '29', from: '2011', to: '2011',
    });
    const payload = parseIndicatorRows([
      row('EAS', 'per_allsp.adq_ep_preT_tot', '2011-21W', 115.6),
      row('EAS', 'per_allsp.adq_ep_preT_tot', '2011', 7),
      row('EAS', 'per_allsp.adq_ep_preT_tot', '2011-21S', 115.6),
    ], params, { from: '2011', to: '2011' });
    expect(payload.readings[0]!.points).toEqual([
      { date: '2011', value: 7 },
      { date: '2011-21S', value: 115.6 },
      { date: '2011-21W', value: 115.6 },
    ]);
  });

  it('季度数据在缺省 frequency=year 下也能读到（窗口按时间序号比较）', () => {
    const params = indicatorParamsOf({ indicator: 'DP.DOD.DECD.CR.BC', country: 'AUT', source: '20' });
    expect(params.granularity).toBe('year');
    const payload = parseIndicatorRows([
      row('AUT', 'DP.DOD.DECD.CR.BC', '2024Q2', 69842739141.8),
      row('AUT', 'DP.DOD.DECD.CR.BC', '1990Q1', 1),
    ], params, indicatorWindowOf(params, NOW));
    expect(payload.readings[0]!.points.at(-1)).toEqual({ date: '2024-Q2', value: 69842739141.8 });
  });

  it('country id 缺失时用 country 名称兜底（SNP / IDD 的次国家行）', () => {
    const payload = parseIndicatorRows([{
      indicator: { id: 'BPK.AUD.SUBN', value: 'BPK Audit' },
      country: { id: '', value: 'Aceh' },
      countryiso3code: '',
      date: '2020',
      value: 7,
    }], indicatorParamsOf({ indicator: 'BPK.AUD.SUBN', country: 'ID.AC', source: '45', from: '2020', to: '2020' }), { from: '2020', to: '2020' });
    expect(payload.readings[0]!.country).toEqual({ id: 'Aceh', name: 'Aceh' });
    expect(payload.readings[0]!.points).toEqual([{ date: '2020', value: 7 }]);
  });
});

describe('read worldbank:indicator', () => {
  it('一次读满 2 页、带 UA，载荷分组正确', async () => {
    const fake = fakePort((url) => (
      url.searchParams.get('page') === '1'
        ? { body: [meta(3, 1, 2), [row('CHN', 'NY.GDP.MKTP.CD', '2024', 3), row('CHN', 'NY.GDP.MKTP.CD', '2023', 2)]] }
        : { body: [meta(3, 2, 2), [row('CHN', 'NY.GDP.MKTP.CD', '2022', 1)]] }
    ));
    const provider = providerOf(INDICATOR_DATASET);
    const payload = await provider.read({
      params: { indicator: 'NY.GDP.MKTP.CD', country: 'CHN', from: '2022', to: '2024' },
      port: fake.port,
      signal: SIGNAL,
    }) as IndicatorPayload;
    expect(fake.calls).toHaveLength(2);
    expect(new URL(fake.calls[0]!.url).searchParams.get('page')).toBe('1');
    expect(new URL(fake.calls[1]!.url).searchParams.get('page')).toBe('2');
    for (const call of fake.calls) expect(call.headers?.['user-agent']).toContain('dsh-invest-provider-worldbank');
    expect(payload.readings[0]!.points.map((one) => one.value)).toEqual([1, 2, 3]);
  });

  it('缺省读用注入的 now 补窗口', async () => {
    const fake = fakePort(() => ({ body: [meta(0), null] }));
    const provider = providerOf(INDICATOR_DATASET);
    await provider.read({
      params: { indicator: 'NY.GDP.MKTP.CD', country: 'CHN', limit: 3 },
      port: fake.port,
      signal: SIGNAL,
    });
    // limit=3 → lookback max(60, 12) = 60 年：2026 往前 59 年。
    expect(new URL(fake.calls[0]!.url).searchParams.get('date')).toBe('1967:2026');

    const monthly = fakePort(() => ({ body: [meta(0), null] }));
    await provider.read({
      params: { indicator: 'CPTOTNSXN', country: 'CHN', source: '15', frequency: 'month', limit: 6 },
      port: monthly.port,
      signal: SIGNAL,
    });
    // max(60, 24) = 60 个月：2026-12 往前 59 个月 → 2022-01。
    expect(new URL(monthly.calls[0]!.url).searchParams.get('date')).toBe('2022M01:2026M12');
  });

  it('上游 message 体（HTTP 200）→ bad-args；429 → rate-limited', async () => {
    const invalid = fakePort(() => ({
      body: [{ message: [{ id: '120', key: 'Invalid value', value: 'The provided parameter value is not valid' }] }],
    }));
    const provider = providerOf(INDICATOR_DATASET);
    await expect(provider.read({
      params: { indicator: 'NOPE', country: 'CHN' }, port: invalid.port, signal: SIGNAL,
    })).rejects.toMatchObject({ code: 'bad-args' });

    // 无效 source 会回两个 message 元素（实测 source=99），也必须是 bad-args。
    const twice = fakePort(() => ({
      body: [
        { message: [{ id: '120', key: 'Invalid value', value: 'The provided parameter value is not valid' }] },
        { message: [{ id: '120', key: 'Invalid value', value: 'The provided parameter value is not valid' }] },
      ],
    }));
    await expect(provider.read({
      params: { indicator: 'NOPE', country: 'CHN' }, port: twice.port, signal: SIGNAL,
    })).rejects.toMatchObject({ code: 'bad-args' });

    const limited = fakePort(() => ({ status: 429, body: null }));
    await expect(provider.read({
      params: { indicator: 'NY.GDP.MKTP.CD', country: 'CHN' }, port: limited.port, signal: SIGNAL,
    })).rejects.toMatchObject({ code: 'rate-limited' });
  });

  it('5xx / 形状异常 / 出站抛错 → upstream-error', async () => {
    const provider = providerOf(INDICATOR_DATASET);
    for (const reply of [{ status: 500, body: null }, { body: { nope: true } }, { body: [{ a: 1 }] }]) {
      const fake = fakePort(() => reply);
      await expect(provider.read({
        params: { indicator: 'NY.GDP.MKTP.CD', country: 'CHN' }, port: fake.port, signal: SIGNAL,
      })).rejects.toMatchObject({ code: 'upstream-error' });
    }
    const throwing = { fetchJson: async () => { throw new Error('ECONNRESET'); } } as unknown as EgressPort;
    await expect(provider.read({
      params: { indicator: 'NY.GDP.MKTP.CD', country: 'CHN' }, port: throwing, signal: SIGNAL,
    })).rejects.toMatchObject({ code: 'upstream-error' });
  });

  it('total 超过单次上限 → bad-args，且不再翻页', async () => {
    const fake = fakePort(() => ({ body: [meta(30000), []] }));
    const provider = providerOf(INDICATOR_DATASET);
    await expect(provider.read({
      params: { indicator: 'NY.GDP.MKTP.CD', country: 'CHN' },
      port: fake.port,
      signal: SIGNAL,
    })).rejects.toMatchObject({ code: 'bad-args' });
    expect(fake.calls).toHaveLength(1);
  });
});

describe('catalogParamsOf', () => {
  it('缺省 source=2 / limit=50 / offset=0，query 前后空白去掉', () => {
    expect(catalogParamsOf({})).toEqual({ source: '2', limit: 50, offset: 0 });
    expect(catalogParamsOf({ query: '  inflation ', limit: 10, offset: 20 })).toEqual({
      source: '2', query: 'inflation', limit: 10, offset: 20,
    });
  });

  it('非法参数 → bad-args', () => {
    for (const params of [
      { source: 'WDI' }, { limit: 0 }, { limit: 201 }, { offset: -1 }, { offset: 1.5 },
      { query: 'x'.repeat(65) }, { query: 1 },
    ] as Array<Record<string, unknown>>) {
      expect(() => catalogParamsOf(params), JSON.stringify(params)).toThrow(DatasetError);
    }
  });
});

/** 指标目录行。 */
function indicatorRow(id: string, name: string, topics: string[] = []): Record<string, unknown> {
  return {
    id,
    name,
    unit: '',
    source: { id: '2', value: 'World Development Indicators' },
    sourceNote: 'long note',
    sourceOrganization: '',
    topics: topics.map((value, index) => ({ id: String(index), value: `${value}  ` })),
  };
}

describe('read worldbank:indicators', () => {
  it('没有 query：按 limit / offset 直接翻上游页', async () => {
    const fake = fakePort(() => ({
      body: [meta(1498, 3), [indicatorRow('NY.GDP.MKTP.CD', 'GDP (current US$)', ['Economy & Growth'])]],
    }));
    const provider = providerOf(INDICATORS_DATASET);
    const payload = await provider.read({
      params: { offset: 100, limit: 50 }, port: fake.port, signal: SIGNAL,
    }) as IndicatorCatalogPayload;
    const url = new URL(fake.calls[0]!.url);
    expect(url.searchParams.get('per_page')).toBe('50');
    expect(url.searchParams.get('page')).toBe('3');
    expect(payload).toMatchObject({
      source: { id: '2', name: 'World Development Indicators' },
      total: 1498, matched: 1498, offset: 100, limit: 50,
    });
    expect(payload.indicators[0]).toEqual({
      id: 'NY.GDP.MKTP.CD', name: 'GDP (current US$)', unit: '', topics: ['Economy & Growth'],
    });
  });

  it('没有 query 时 offset 不是 limit 的倍数 → bad-args', async () => {
    const fake = fakePort(() => ({ body: [meta(1), []] }));
    const provider = providerOf(INDICATORS_DATASET);
    await expect(provider.read({
      params: { limit: 50, offset: 20 }, port: fake.port, signal: SIGNAL,
    })).rejects.toMatchObject({ code: 'bad-args' });
    expect(fake.calls).toHaveLength(0);
  });

  it('有 query：先探 total，再拉整份 source 指标表做 id / name / topic 匹配', async () => {
    const rows = [
      indicatorRow('NY.GDP.MKTP.CD', 'GDP (current US$)', ['Economy & Growth']),
      indicatorRow('SP.POP.TOTL', 'Population, total', ['Health']),
      indicatorRow('SI.POV.DDAY', 'Poverty headcount ratio', ['Poverty']),
    ];
    const fake = fakePort((url) => {
      const perPage = url.searchParams.get('per_page');
      return { body: [meta(3), perPage === '1' ? rows.slice(0, 1) : rows] };
    });
    const provider = providerOf(INDICATORS_DATASET);
    const byName = await provider.read({
      params: { query: 'gdp', limit: 10 }, port: fake.port, signal: SIGNAL,
    }) as IndicatorCatalogPayload;
    expect(byName).toMatchObject({ total: 3, matched: 1, offset: 0, limit: 10 });
    expect(byName.indicators.map((one: { id: string }) => one.id)).toEqual(['NY.GDP.MKTP.CD']);
    expect(fake.calls.map((one) => new URL(one.url).searchParams.get('per_page'))).toEqual(['1', '3']);

    const byTopic = await provider.read({
      params: { query: 'poverty', limit: 10 }, port: fake.port, signal: SIGNAL,
    }) as IndicatorCatalogPayload;
    expect(byTopic.indicators.map((one: { id: string }) => one.id)).toEqual(['SI.POV.DDAY']);

    const paged = await provider.read({
      params: { query: 'o', limit: 2, offset: 1 }, port: fake.port, signal: SIGNAL,
    }) as IndicatorCatalogPayload;
    expect(paged.matched).toBeGreaterThan(1);
    expect(paged.indicators).toHaveLength(2);
    expect(paged.offset).toBe(1);
  });

  it('query 无命中是空数组，不是错误', async () => {
    const fake = fakePort((url) => ({
      body: [meta(3), url.searchParams.get('per_page') === '1' ? [] : [
        indicatorRow('SP.POP.TOTL', 'Population, total'),
      ]],
    }));
    const provider = providerOf(INDICATORS_DATASET);
    const payload = await provider.read({
      params: { query: 'nothing-matches' }, port: fake.port, signal: SIGNAL,
    }) as IndicatorCatalogPayload;
    expect(payload).toMatchObject({ total: 3, matched: 0, offset: 0, limit: 50, indicators: [] });
  });

  it('数据库指标超过扫描上限时，带 query 搜索 → bad-args', async () => {
    const fake = fakePort(() => ({ body: [meta(8450), [indicatorRow('X', 'X')]] }));
    const provider = providerOf(INDICATORS_DATASET);
    await expect(provider.read({
      params: { source: '12', query: 'education' }, port: fake.port, signal: SIGNAL,
    })).rejects.toMatchObject({ code: 'bad-args' });
  });
});

describe('countriesParamsOf 与 worldbank:countries', () => {
  it('参数可省略；区域 / 收入 / query 都是字符串子串', () => {
    expect(countriesParamsOf({})).toEqual({});
    expect(countriesParamsOf({ query: ' china ', region: 'EAS', income: 'High' })).toEqual({
      query: 'china', region: 'EAS', income: 'High',
    });
    for (const params of [{ query: 1 }, { region: 2 }, { income: 3 }] as Array<Record<string, unknown>>) {
      expect(() => countriesParamsOf(params)).toThrow(DatasetError);
    }
  });

  it('读国家目录：地区 / 收入组 / 聚合标记 / 经纬度都解出来，并按参数过滤', async () => {
    const rows: Array<Record<string, unknown>> = [
      {
        id: 'CHN', iso2Code: 'CN', name: 'China',
        region: { id: 'EAS', iso2code: 'Z4', value: 'East Asia & Pacific' },
        adminregion: { id: 'EAP', iso2code: '4E', value: 'East Asia & Pacific (excluding high income)' },
        incomeLevel: { id: 'UMC', iso2code: 'XT', value: 'Upper middle income' },
        lendingType: { id: 'IBD', iso2code: 'XF', value: 'IBRD' },
        capitalCity: 'Beijing', longitude: '116.286', latitude: '40.0495',
      },
      {
        id: 'WLD', iso2Code: '1W', name: 'World',
        region: { id: 'NA', iso2code: 'NA', value: 'Aggregates' },
        adminregion: { id: '', iso2code: '', value: '' },
        incomeLevel: { id: 'NA', iso2code: 'NA', value: 'Aggregates' },
        lendingType: { id: '', iso2code: '', value: '' },
        capitalCity: '', longitude: '', latitude: '',
      },
      {
        id: 'USA', iso2Code: 'US', name: 'United States',
        region: { id: 'NAC', iso2code: 'XU', value: 'North America' },
        adminregion: { id: '', iso2code: '', value: '' },
        incomeLevel: { id: 'HIC', iso2code: 'XD', value: 'High income' },
        lendingType: { id: 'LNX', iso2code: 'XX', value: 'Not classified' },
        capitalCity: 'Washington D.C.', longitude: '-77.032', latitude: '38.8895',
      },
    ];
    const fake = fakePort(() => ({ body: [meta(3), rows] }));
    const provider = providerOf(COUNTRIES_DATASET);

    const all = await provider.read({ params: {}, port: fake.port, signal: SIGNAL }) as CountriesPayload;
    expect(all.total).toBe(3);
    expect(all.matched).toBe(3);
    expect(all.countries[0]).toMatchObject({
      id: 'CHN', iso2: 'CN', name: 'China',
      region: { id: 'EAS', name: 'East Asia & Pacific' },
      incomeLevel: { id: 'UMC', name: 'Upper middle income' },
      lendingType: { id: 'IBD', name: 'IBRD' },
      capitalCity: 'Beijing', latitude: 40.0495, longitude: 116.286, aggregate: false,
    });
    expect(all.countries[1]).toMatchObject({
      id: 'WLD', aggregate: true, capitalCity: null, latitude: null, longitude: null,
    });
    expect(new URL(fake.calls[0]!.url).searchParams.get('per_page')).toBe('400');

    const eastAsia = await provider.read({
      params: { region: 'east asia' }, port: fake.port, signal: SIGNAL,
    }) as CountriesPayload;
    expect(eastAsia.countries.map((one: { id: string }) => one.id)).toEqual(['CHN']);
    expect(eastAsia).toMatchObject({ total: 3, matched: 1 });

    const high = await provider.read({ params: { income: 'HIC' }, port: fake.port, signal: SIGNAL }) as CountriesPayload;
    expect(high.countries.map((one: { id: string }) => one.id)).toEqual(['USA']);

    const query = await provider.read({ params: { query: 'chi' }, port: fake.port, signal: SIGNAL }) as CountriesPayload;
    expect(query.countries.map((one: { id: string }) => one.id)).toEqual(['CHN']);

    const none = await provider.read({ params: { query: 'atlantis' }, port: fake.port, signal: SIGNAL }) as CountriesPayload;
    expect(none).toMatchObject({ total: 3, matched: 0, countries: [] });
  });
});

describe('worldbank:sources', () => {
  it('读数据库清单并保留 id / code / name / lastUpdated', async () => {
    const fake = fakePort(() => ({
      body: [meta(2), [
        { id: '2', lastupdated: '2026-12-16', name: 'World Development Indicators', code: 'WDI', concepts: '3' },
        { id: '15', lastupdated: '2026-12-09', name: 'Global Economic Monitor', code: 'GEM', concepts: '3' },
      ]],
    }));
    const provider = providerOf(SOURCES_DATASET);
    const payload = await provider.read({ params: {}, port: fake.port, signal: SIGNAL }) as SourcesPayload;
    expect(payload).toEqual({
      sources: [
        { id: '2', code: 'WDI', name: 'World Development Indicators', lastUpdated: '2026-12-16', conceptCount: 3 },
        { id: '15', code: 'GEM', name: 'Global Economic Monitor', lastUpdated: '2026-12-09', conceptCount: 3 },
      ],
    });
    expect(new URL(fake.calls[0]!.url).pathname).toBe('/v2/sources');
  });
});

describe('worldbank:snapshot', () => {
  it('参数只收单个指标、数据库与四位年份', () => {
    expect(snapshotParamsOf({ indicator: 'NY.GDP.MKTP.CD' })).toEqual({
      indicator: 'NY.GDP.MKTP.CD',
      source: '2',
    });
    expect(snapshotParamsOf({ indicator: 'SP.POP.TOTL', source: 2, year: '2024' })).toEqual({
      indicator: 'SP.POP.TOTL',
      source: '2',
      year: '2024',
    });
    expect(() => snapshotParamsOf({})).toThrow(/indicator/);
    expect(() => snapshotParamsOf({ indicator: 'SP.POP.TOTL;NY.GDP.MKTP.CD' })).toThrow(/单个/);
    expect(() => snapshotParamsOf({ indicator: 'SP.POP.TOTL', source: 'bad' })).toThrow(/source/);
    expect(() => snapshotParamsOf({ indicator: 'SP.POP.TOTL', year: '24' })).toThrow(/year/);
  });

  it('最新横截面用 mrnev=2 取每个经济体的最近两个非空点', async () => {
    const fake = fakePort(() => ({
      body: [meta(7), [
        row('CHN', 'NY.GDP.MKTP.CD', '2025', 100, { country: 'China', indicator: 'GDP (current US$)' }),
        row('CHN', 'NY.GDP.MKTP.CD', '2024', 80, { country: 'China' }),
        row('USA', 'NY.GDP.MKTP.CD', '2025', 50, { country: 'United States' }),
        row('USA', 'NY.GDP.MKTP.CD', '2024', 100, { country: 'United States' }),
        row('AFG', 'NY.GDP.MKTP.CD', '2024', 5, { country: 'Afghanistan' }),
        row('CHN', 'NY.GDP.MKTP.CD', '2023', null, { country: 'China' }),
        {
          ...row('CHN', 'NY.GDP.MKTP.CD', '2025', 1, { country: 'China' }),
          countryiso3code: '',
          country: { id: 'XKX', value: 'Kosovo' },
        },
      ]],
    }));
    const provider = providerOf(SNAPSHOT_DATASET);
    const payload = await provider.read({
      params: { indicator: 'NY.GDP.MKTP.CD' }, port: fake.port, signal: SIGNAL,
    }) as SnapshotPayload;
    const url = new URL(fake.calls[0]!.url);
    expect(url.pathname).toBe('/v2/country/all/indicator/NY.GDP.MKTP.CD');
    expect(url.searchParams.get('mrnev')).toBe('2');
    expect(url.searchParams.get('date')).toBeNull();
    expect(url.searchParams.get('source')).toBe('2');
    expect(payload.indicator).toEqual({ id: 'NY.GDP.MKTP.CD', name: 'GDP (current US$)' });
    expect(payload.source).toBe('2');
    expect(payload.year).toBeNull();
    expect(payload.lastUpdated).toBe('2026-12-16');
    expect(payload.rows.map((one) => one.id)).toEqual(['AFG', 'CHN', 'USA', 'XKX']);
    expect(payload.rows.find((one) => one.id === 'CHN')).toEqual({
      id: 'CHN',
      name: 'China',
      value: 100,
      date: '2025',
      previous: { value: 80, date: '2024' },
      change: 20,
      changePct: 25,
    });
    expect(payload.rows.find((one) => one.id === 'AFG')).toMatchObject({
      previous: null, change: null, changePct: null,
    });
    expect(payload.rows.find((one) => one.id === 'USA')).toMatchObject({
      change: -50, changePct: -50,
    });
  });

  it('固定年份读取当年与上一年，没有上期时留空', async () => {
    const fake = fakePort((url) => {
      const year = url.searchParams.get('date');
      if (year === '2024') {
        return {
          body: [meta(2), [
            row('CHN', 'SP.POP.TOTL', '2024', 140, { country: 'China' }),
            row('USA', 'SP.POP.TOTL', '2024', 33, { country: 'United States' }),
          ]],
        };
      }
      return {
        body: [meta(1), [
          row('CHN', 'SP.POP.TOTL', '2023', 130, { country: 'China' }),
        ]],
      };
    });
    const provider = providerOf(SNAPSHOT_DATASET);
    const pending = provider.read({
      params: { indicator: 'SP.POP.TOTL', year: '2024' }, port: fake.port, signal: SIGNAL,
    });
    // 上一年不必等待当年返回。
    expect(fake.calls).toHaveLength(2);
    const payload = await pending as SnapshotPayload;
    expect(fake.calls.map((one) => new URL(one.url).searchParams.get('date'))).toEqual(['2024', '2023']);
    expect(fake.calls.map((one) => new URL(one.url).searchParams.get('mrnev'))).toEqual([null, null]);
    expect(payload.year).toBe('2024');
    expect(payload.rows.find((one) => one.id === 'CHN')).toMatchObject({
      value: 140, previous: { value: 130, date: '2023' }, change: 10, changePct: 10 / 130 * 100,
    });
    expect(payload.rows.find((one) => one.id === 'USA')).toMatchObject({
      value: 33, previous: null, change: null, changePct: null,
    });
  });

  it('空横截面不是错误，指标名称退回请求里的代码', async () => {
    const fake = fakePort(() => ({ body: [meta(0), null] }));
    const payload = await readSnapshot(fake.port.fetchJson, {
      indicator: 'XX.NO.DATA', source: '2',
    });
    expect(payload).toMatchObject({
      indicator: { id: 'XX.NO.DATA', name: 'XX.NO.DATA' },
      year: null,
      rows: [],
    });
    expect(snapshotUrl({ indicator: 'XX.NO.DATA', source: '2' })).toContain('mrnev=2');
  });

  it('横截面续页并受页数上限保护', async () => {
    const fake = fakePort((url) => {
      if (url.searchParams.get('page') === '2') {
        return {
          body: [meta(2, 2, 2), [
            row('USA', 'SP.POP.TOTL', '1960', 33, { country: 'United States' }),
          ]],
        };
      }
      return {
        body: [{ ...meta(2), pages: 2 }, [
          row('CHN', 'SP.POP.TOTL', '1960', 140, { country: 'China' }),
        ]],
      };
    });
    const payload = await readSnapshot(fake.port.fetchJson, {
      indicator: 'SP.POP.TOTL', source: '2', year: '1960',
    });
    expect(payload.rows.map((one) => one.id)).toEqual(['CHN', 'USA']);
    expect(fake.calls.every((one) => new URL(one.url).searchParams.get('date') === '1960')).toBe(true);
    expect(fake.calls).toHaveLength(2);
  });
});
