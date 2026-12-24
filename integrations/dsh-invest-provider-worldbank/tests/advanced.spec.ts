/**
 * 多维数据库（4 个 concept）的高级接口：dimensions 参数、URL 拼法、对象形状的
 * 解析、XML 160 与 concept 诊断。
 *
 * 上游响应全部内联构造，字段形状照 2026-12-24 实测。
 */

import { describe, expect, it } from 'vitest';
import type { DatasetProvider, EgressPort } from 'dsh-invest';
import {
  DatasetError,
  dimensionsParamsOf,
  indicatorParamsOf,
  indicatorWindowOf,
  parseAdvancedRows,
  worldbankOpenDatasets,
} from '../src/host/indicators.ts';
import {
  ADVANCED_ROWS_MAX,
  DIMENSIONS_DATASET,
  INDICATOR_DATASET,
  type DimensionsPayload,
  type IndicatorPayload,
} from '../src/shared/indicators.ts';

const NOW = new Date('2026-12-24T00:00:00Z');
const SIGNAL = new AbortController().signal;

interface Reply {
  readonly status?: number;
  readonly body?: unknown;
}

function fakePort(handler: (url: URL) => Reply): {
  port: EgressPort;
  calls: string[];
} {
  const calls: string[] = [];
  return {
    calls,
    port: {
      async fetchJson(url: string) {
        calls.push(url);
        const reply = handler(new URL(url));
        return { status: reply.status ?? 200, body: reply.body };
      },
    } as EgressPort,
  };
}

function providerOf(id: string): DatasetProvider {
  const found = worldbankOpenDatasets({ now: () => NOW }).find((one) => one.id === id);
  if (found === undefined) throw new Error(`没有 dataset ${id}`);
  return found;
}

/** concepts 的对象形状响应。 */
function conceptsBody(concepts: readonly string[], source = '6'): unknown {
  return {
    page: 1,
    pages: 1,
    per_page: 50,
    total: concepts.length,
    source: [{
      id: source,
      name: 'International Debt Statistics',
      concept: concepts.map((id) => ({ id, value: id })),
    }],
  };
}

/** 多维数据里的一行：variable 的顺序故意与 concepts 不同（实测如此）。 */
function advRow(options: {
  country?: string;
  counterpart?: string;
  series?: string;
  timeId: string;
  timeValue?: string;
  value: number | null;
}): Record<string, unknown> {
  return {
    variable: [
      { concept: 'Series', id: options.series ?? 'DT.AMT.DECB.CD', value: 'Principal repayments' },
      { concept: 'Time', id: options.timeId, value: options.timeValue ?? options.timeId.replace('YR', '') },
      { concept: 'Counterpart-Area', id: options.counterpart ?? '994', value: 'Multiple Lenders' },
      { concept: 'Country', id: options.country ?? 'CHN', value: 'China' },
    ],
    value: options.value,
  };
}

/** 多维数据的对象形状响应。 */
function advancedBody(rows: readonly unknown[], total = rows.length): unknown {
  return {
    page: 1,
    pages: 1,
    per_page: 5000,
    total,
    lastupdated: '2026-11-05',
    source: { id: '6', name: 'International Debt Statistics', data: rows },
  };
}

const ADVANCED_PARAMS = indicatorParamsOf({
  indicator: 'DT.AMT.DECB.CD',
  country: 'CHN',
  source: '6',
  dimensions: { counterpartArea: '994' },
  from: '1995',
  to: '1997',
});

const ADVANCED_WINDOW = indicatorWindowOf(ADVANCED_PARAMS, NOW);

describe('dimensions 参数', () => {
  it('保留原键、支持数组与数字，多个值用 ; 连接', () => {
    const parsed = indicatorParamsOf({
      indicator: 'DT.AMT.DECB.CD',
      country: 'CHN',
      dimensions: { counterpartArea: '730', Classification: ['CD', 'ZS'], Version: 199704 },
    });
    expect(parsed.dimensions).toEqual({
      counterpartArea: '730',
      Classification: 'CD;ZS',
      Version: '199704',
    });
  });

  it('空对象等于没给；三个核心轴不允许写进 dimensions', () => {
    const base = { indicator: 'X', country: 'CHN' };
    expect(indicatorParamsOf({ ...base, dimensions: {} }).dimensions).toBeUndefined();
    for (const dimensions of [
      { country: 'CHN' },
      { series: 'X' },
      { time: 'YR2024' },
      null,
      'x',
      { '': 'x' },
      { counterpartArea: '' },
      { counterpartArea: { a: 1 } },
    ]) {
      expect(() => indicatorParamsOf({ ...base, dimensions }), JSON.stringify(dimensions))
        .toThrow(DatasetError);
    }
  });
});

describe('parseAdvancedRows', () => {
  it('按 concept 名取维度、处理 null 与窗口、保留额外维度', () => {
    const body = advancedBody([
      advRow({ timeId: 'YR1997', value: 31810000 }),
      advRow({ timeId: 'YR1996', value: null }),
      advRow({ timeId: 'YR1995', value: 42 }),
      advRow({ timeId: 'YR1998', value: 7 }),
    ]);
    const payload = parseAdvancedRows(body, ADVANCED_PARAMS, ADVANCED_WINDOW);
    expect(payload.readings).toHaveLength(1);
    const reading = payload.readings[0]!;
    expect(reading.country).toEqual({ id: 'CHN', name: 'China' });
    expect(reading.indicator).toEqual({ id: 'DT.AMT.DECB.CD', name: 'Principal repayments' });
    expect(reading.dimensions).toEqual([
      { concept: 'Counterpart-Area', id: '994', label: 'Multiple Lenders' },
    ]);
    expect(reading.points).toEqual([
      { date: '1995', value: 42 },
      { date: '1997', value: 31810000 },
    ]);
  });

  it('PEFA 的 YR200506 是 2005-06 的月度时间', () => {
    const params = indicatorParamsOf({
      indicator: 'PI-01',
      country: 'AFG',
      source: '67',
      dimensions: { Classification: 'APU' },
      from: '2005-01',
      to: '2005-12',
    });
    const body = advancedBody([{
      variable: [
        { concept: 'Country', id: 'AFG', value: 'Afghanistan' },
        { concept: 'Classification', id: 'APU', value: 'Public-Annex' },
        { concept: 'Series', id: 'PI-01', value: 'PI-01: score' },
        { concept: 'Time', id: 'YR200506', value: 'Jun.05' },
      ],
      value: 1,
    }]);
    const payload = parseAdvancedRows(body, params, indicatorWindowOf(params, NOW));
    expect(payload.readings[0]!.points).toEqual([{ date: '2005-06', value: 1 }]);
    expect(payload.readings[0]!.dimensions).toEqual([
      { concept: 'Classification', id: 'APU', label: 'Public-Annex' },
    ]);
  });

  it('多个额外维度值折成多条 readings，按维度排序', () => {
    const body = advancedBody([
      advRow({ counterpart: '994', timeId: 'YR1995', value: 2 }),
      advRow({ counterpart: '730', timeId: 'YR1995', value: 1 }),
    ]);
    const payload = parseAdvancedRows(body, ADVANCED_PARAMS, ADVANCED_WINDOW);
    expect(payload.readings.map((one) => one.dimensions?.[0]?.id)).toEqual(['730', '994']);
  });

  it('行形状变了 → upstream-error；XML 160 → not-covered', () => {
    expect(() => parseAdvancedRows({ page: 1, total: 1, source: { data: [{ value: 1 }] } }, ADVANCED_PARAMS, ADVANCED_WINDOW))
      .toThrow(DatasetError);
    const xml = '<wb:error xmlns:wb="http://www.worldbank.org"><wb:message id="160" key="Data not found.">x</wb:message></wb:error>';
    expect(() => parseAdvancedRows(xml, ADVANCED_PARAMS, ADVANCED_WINDOW))
      .toThrow(expect.objectContaining({ code: 'not-covered' }));
  });
});

describe('read worldbank:indicator（多维）', () => {
  it('给了 dimensions 就一次请求直接走多维接口', async () => {
    const fake = fakePort(() => ({
      body: advancedBody([advRow({ timeId: 'YR1996', value: 5 })]),
    }));
    const payload = await providerOf(INDICATOR_DATASET).read({
      params: {
        indicator: 'DT.AMT.DECB.CD',
        country: 'CHN',
        source: '6',
        dimensions: { counterpartArea: '994' },
        from: '1995',
        to: '1997',
      },
      port: fake.port,
      signal: SIGNAL,
    }) as IndicatorPayload;
    expect(fake.calls).toHaveLength(1);
    const url = new URL(fake.calls[0]!);
    expect(`${url.origin}${url.pathname}`).toBe(
      'https://api.worldbank.org/v2/sources/6/country/CHN/series/DT.AMT.DECB.CD/time/all/counterpart-area/994/data',
    );
    expect(url.searchParams.get('per_page')).toBe(String(ADVANCED_ROWS_MAX));
    expect(url.searchParams.get('page')).toBe('1');
    expect(payload.readings[0]!.dimensions?.[0]).toEqual({
      concept: 'Counterpart-Area', id: '994', label: 'Multiple Lenders',
    });
  });

  it('多维请求总量超过上限 → bad-args，不再翻页', async () => {
    const fake = fakePort(() => ({ body: advancedBody([], ADVANCED_ROWS_MAX + 1) }));
    await expect(providerOf(INDICATOR_DATASET).read({
      params: {
        indicator: 'DT.AMT.DECB.CD', country: 'CHN', source: '6',
        dimensions: { counterpartArea: '994' },
      },
      port: fake.port,
      signal: SIGNAL,
    })).rejects.toMatchObject({ code: 'bad-args' });
    expect(fake.calls).toHaveLength(1);
  });

  it('平铺被 175 拒绝且库有 4 个 concept → 提示缺哪个额外维度（或要 all）', async () => {
    const fake = fakePort((url) => {
      if (url.pathname.endsWith('/concepts')) {
        return { body: conceptsBody(['Country', 'Series', 'Time', 'Counterpart-Area']) };
      }
      return { body: [{ message: [{ id: '175', key: 'Invalid format', value: 'The indicator was not found.' }] }] };
    });
    await expect(providerOf(INDICATOR_DATASET).read({
      params: { indicator: 'DT.AMT.DECB.CD', country: 'CHN', source: '6' },
      port: fake.port,
      signal: SIGNAL,
    })).rejects.toThrow(/Counterpart-Area/);
    expect(fake.calls).toHaveLength(2);
    expect(new URL(fake.calls[0]!).pathname).toContain('/v2/country/CHN/indicator/DT.AMT.DECB.CD');
    expect(new URL(fake.calls[1]!).pathname).toContain('/v2/sources/6/concepts');
  });

  it('XML 160 + 维度名不对 → bad-args；维度都合规时保留 not-covered', async () => {
    const xml = '<wb:error xmlns:wb="http://www.worldbank.org"><wb:message id="160" key="Data not found.">x</wb:message></wb:error>';
    const wrong = fakePort((url) => (
      url.pathname.endsWith('/concepts')
        ? { body: conceptsBody(['Country', 'Series', 'Time', 'Counterpart-Area']) }
        : { body: xml }
    ));
    await expect(providerOf(INDICATOR_DATASET).read({
      params: {
        indicator: 'DT.AMT.DECB.CD', country: 'CHN', source: '6',
        dimensions: { sector: 'AFS' },
      },
      port: wrong.port,
      signal: SIGNAL,
    })).rejects.toThrow(/没有维度 sector/);
    expect(wrong.calls).toHaveLength(2);

    const missing = fakePort((url) => (
      url.pathname.endsWith('/concepts')
        ? { body: conceptsBody(['Country', 'Series', 'Time', 'Counterpart-Area']) }
        : { body: xml }
    ));
    await expect(providerOf(INDICATOR_DATASET).read({
      params: {
        indicator: 'DT.AMT.DECB.CD', country: 'CHN', source: '6',
        dimensions: { counterpartArea: '99999' },
      },
      port: missing.port,
      signal: SIGNAL,
    })).rejects.toMatchObject({ code: 'not-covered' });
  });

  it('3 维库传 dimensions → XML 160 后看 concept 数并报 bad-args', async () => {
    const xml = '<wb:error xmlns:wb="http://www.worldbank.org"><wb:message id="160" key="Data not found.">x</wb:message></wb:error>';
    const fake = fakePort((url) => (
      url.pathname.endsWith('/concepts')
        ? { body: conceptsBody(['Country', 'Series', 'Time'], '2') }
        : { body: xml }
    ));
    await expect(providerOf(INDICATOR_DATASET).read({
      params: {
        indicator: 'NY.GDP.MKTP.CD', country: 'CHN', source: '2',
        dimensions: { sector: 'AFS' },
      },
      port: fake.port,
      signal: SIGNAL,
    })).rejects.toThrow(/没有额外维度/);
  });
});

describe('非 Country 地区维度的三维库（SNM / CPS / IDD）', () => {
  it('平铺被拒后按 concept 名走高级接口，Admin Region 当作 country 解析', async () => {
    const fake = fakePort((url) => {
      if (url.pathname.endsWith('/concepts')) {
        return { body: conceptsBody(['Admin Region', 'Series', 'Time'], '5') };
      }
      if (url.pathname.includes('/v2/country/')) {
        return { body: [{ message: [{ id: '120', key: 'Invalid value', value: 'invalid' }] }] };
      }
      return {
        body: {
          page: 1, pages: 1, per_page: 5000, total: 1, lastupdated: '2016-03-21',
          source: {
            id: '5', name: 'Subnational Malnutrition Database',
            data: [{
              variable: [
                { concept: 'Admin Region', id: 'ALB_Central_AGG008', value: 'Albania, Central' },
                { concept: 'Series', id: 'SN.SH.STA.MALN.ZS', value: 'Prevalence of underweight' },
                { concept: 'Time', id: 'YR2014', value: '2014' },
              ],
              value: 4.9,
            }],
          },
        },
      };
    });
    const payload = await providerOf(INDICATOR_DATASET).read({
      params: {
        source: '5', indicator: 'SN.SH.STA.MALN.ZS', country: 'ALB_Central_AGG008',
        from: '2014', to: '2014',
      },
      port: fake.port,
      signal: SIGNAL,
    }) as IndicatorPayload;
    expect(fake.calls).toHaveLength(3);
    expect(fake.calls[2]).toContain('/v2/sources/5/admin%20region/ALB_Central_AGG008/series/');
    expect(payload.readings).toEqual([{
      country: { id: 'ALB_Central_AGG008', name: 'Albania, Central' },
      indicator: { id: 'SN.SH.STA.MALN.ZS', name: 'Prevalence of underweight' },
      points: [{ date: '2014', value: 4.9 }],
    }]);
  });
});

describe('worldbank:dimensions', () => {
  it('只给 source → 列出维度清单', async () => {
    const fake = fakePort(() => ({
      body: conceptsBody(['Country', 'Series', 'Time', 'Counterpart-Area']),
    }));
    const payload = await providerOf(DIMENSIONS_DATASET).read({
      params: { source: '6' }, port: fake.port, signal: SIGNAL,
    }) as DimensionsPayload;
    expect(payload).toEqual({
      source: { id: '6', name: 'International Debt Statistics' },
      concepts: ['Country', 'Series', 'Time', 'Counterpart-Area'],
      total: 0,
      matched: 0,
      offset: 0,
      limit: 100,
      values: [],
    });
  });

  it('给 dimension → 按 limit / offset 翻维度取值表', async () => {
    const fake = fakePort((url) => {
      if (url.pathname.endsWith('/concepts')) {
        return { body: conceptsBody(['Country', 'Series', 'Time', 'Counterpart-Area']) };
      }
      return {
        body: {
          page: 2,
          pages: 102,
          per_page: 3,
          total: 304,
          source: [{
            id: '6',
            name: 'International Debt Statistics',
            concept: [{
              id: 'counterpart-area',
              name: 'counterpart-area',
              variable: [
                { id: '004', value: 'France' },
                { id: '005', value: 'Germany, Fed. Rep. of' },
                { id: '006', value: 'Greece' },
              ],
            }],
          }],
        },
      };
    });
    const payload = await providerOf(DIMENSIONS_DATASET).read({
      params: { source: '6', dimension: 'Counterpart-Area', limit: 3, offset: 3 },
      port: fake.port,
      signal: SIGNAL,
    }) as DimensionsPayload;
    expect(payload).toMatchObject({
      dimension: 'Counterpart-Area',
      total: 304,
      matched: 304,
      offset: 3,
      limit: 3,
    });
    expect(payload.values).toEqual([
      { id: '004', name: 'France' },
      { id: '005', name: 'Germany, Fed. Rep. of' },
      { id: '006', name: 'Greece' },
    ]);
    const url = new URL(fake.calls[1]!);
    expect(url.pathname).toBe('/v2/sources/6/counterpart-area/data');
    expect(url.searchParams.get('per_page')).toBe('3');
    expect(url.searchParams.get('page')).toBe('2');
  });

  it('未知维度 / offset 不是 limit 的整数倍 → bad-args', async () => {
    const fake = fakePort(() => ({
      body: conceptsBody(['Country', 'Series', 'Time', 'Counterpart-Area']),
    }));
    await expect(providerOf(DIMENSIONS_DATASET).read({
      params: { source: '6', dimension: 'sector' }, port: fake.port, signal: SIGNAL,
    })).rejects.toThrow(/没有维度/);
    await expect(providerOf(DIMENSIONS_DATASET).read({
      params: { source: '6', dimension: 'counterpart-area', limit: 50, offset: 20 },
      port: fake.port,
      signal: SIGNAL,
    })).rejects.toMatchObject({ code: 'bad-args' });
  });

  it('参数校验', () => {
    expect(dimensionsParamsOf({ source: '6' })).toEqual({ source: '6', limit: 100, offset: 0 });
    expect(dimensionsParamsOf({ source: 6, dimension: ' counterpart-area ' })).toEqual({
      source: '6', dimension: 'counterpart-area', limit: 100, offset: 0,
    });
    for (const params of [{ source: 'x' }, { source: '6', limit: 0 }, { source: '6', limit: 501 },
      { source: '6', offset: -1 }, { source: '6', dimension: 1 }] as Array<Record<string, unknown>>) {
      expect(() => dimensionsParamsOf(params), JSON.stringify(params)).toThrow(DatasetError);
    }
  });
});
