/**
 * World Bank Open Data API v2 → 四个 dataset：指标序列、指标目录、国家、数据库。
 *
 * 上游响应统一是 `[meta, rows]`；`rows` 为 `null` 表示没有记录。HTTP 200 也可能是
 * `[{"message":[...]}]`（参数无效 / 指标不存在 / 数据库不存在），所以状态码不是成功
 * 判据，必须看响应形状。
 *
 * 两个上游约定写在这里就够：
 *  - 时间粒度由 date 参数的写法决定（`2024` = 年度、`2024M06` = 月度、`2024Q2` =
 *    季度），不是由指标决定 —— 同一个 GEM 指标既能取年度也能取月度。
 *  - `value: null` 是缺测，跳过；`topic` 之类的数组字段可能带尾随空格，入库前 trim。
 *
 * 失败语义：
 *  - 参数错 / 上游 `message` 校验失败 → `bad-args`
 *  - 429 → `rate-limited`
 *  - 其它 HTTP / 响应形状变化 / 缺字段 → `upstream-error`
 *  - 匹配为空是合法载荷（空数组 / 空 points），不是错误
 *
 * @module dsh-invest-provider-worldbank/host/indicators
 */

import type { DatasetProvider, EgressPort } from 'dsh-invest';
import {
  API_BASE,
  CATALOG_INTERVAL_MS,
  CATALOG_LIMIT_DEFAULT,
  CATALOG_LIMIT_MAX,
  CATALOG_LIMIT_MIN,
  CATALOG_SCAN_MAX,
  COUNTRIES_DATASET,
  COUNTRY_CODE_MAX,
  GRANULARITIES,
  INDICATOR_CODE_MAX,
  INDICATOR_DATASET,
  INDICATOR_INTERVAL_MS,
  INDICATOR_PAGE_SIZE,
  INDICATOR_ROWS_MAX,
  INDICATORS_DATASET,
  LIMIT_DEFAULT,
  LIMIT_MAX,
  LIMIT_MIN,
  META_INTERVAL_MS,
  QUERY_MAX,
  SERIES_MAX,
  SOURCE_DEFAULT,
  SOURCE_PATTERN,
  SOURCES_DATASET,
  apiPeriod,
  currentPeriod,
  earliestPeriod,
  granularityOf,
  normalizePeriod,
  shiftPeriod,
  type CountriesPayload,
  type CountryInfo,
  type Granularity,
  type IndicatorCatalogPayload,
  type IndicatorInfo,
  type IndicatorPayload,
  type IndicatorReading,
  type NamedRef,
  type SourceInfo,
  type SourcesPayload,
} from '../shared/indicators.ts';
import { USER_AGENT } from '../shared/datasets.ts';
import { DatasetError, messageOf, numberOf, textOf } from './datasets.ts';

export { DatasetError };

/** 出站的 JSON 读取函数。 */
type FetchJson = EgressPort['fetchJson'];

/** 普通对象。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 解出来的一页：上游 meta + 行（`rows` 为 null 时是空数组）。 */
interface WbPage {
  readonly page: number;
  readonly pages: number;
  readonly total: number;
  readonly rows: readonly unknown[];
}

/**
 * 上游的错误体：`[{"message":[{"id","key","value"}, ...]}]`（HTTP 仍是 200）。
 *
 * 数组长度不固定：无效的 source 会回**两个** `{"message": ...}` 元素（实测 `source=99`），
 * 所以不能只认 `body.length === 1`。正常响应是 `[meta, rows]`，meta 与行里没有
 * `message` 字段，走完这一遍就是 undefined。
 * @param body - 整个响应体。
 * @returns 拼起来的错误文本；不是错误体时 undefined。
 */
function messageProblem(body: unknown): string | undefined {
  if (Array.isArray(body)) {
    const parts = body
      .map((entry) => messageProblem(entry))
      .filter((one): one is string => one !== undefined);
    return parts.length === 0 ? undefined : [...new Set(parts)].join('; ');
  }
  if (!isRecord(body) || !Array.isArray(body['message'])) return undefined;
  const parts = body['message']
    .map((entry) => (isRecord(entry)
      ? [textOf(entry['key']), textOf(entry['value'])].filter((one) => one !== undefined).join(': ')
      : textOf(entry)))
    .filter((one): one is string => one !== undefined && one !== '');
  return parts.length === 0 ? 'Invalid value' : parts.join('; ');
}

/**
 * 把 `[meta, rows]` 解成一页；识别 `message` 错误体。
 * @param body - 响应体。
 * @param what - 诊断里用的面名字。
 * @returns meta 与行。
 * @throws DatasetError `bad-args` / `upstream-error`。
 */
function wbPageOf(body: unknown, what: string): WbPage {
  const problem = messageProblem(body);
  if (problem !== undefined) {
    throw new DatasetError('bad-args', `World Bank 拒绝这次查询：${problem}（检查指标 / 国家 / 数据库 id 是否存在）。`);
  }
  if (!Array.isArray(body) || body.length !== 2 || !isRecord(body[0])
    || (body[1] !== null && !Array.isArray(body[1]))) {
    throw new DatasetError('upstream-error', `World Bank ${what}响应形状不认识（上游改版？）。`);
  }
  const meta = body[0];
  const rows = body[1] === null ? [] : body[1] as readonly unknown[];
  const page = numberOf(meta['page']) ?? 1;
  const pages = numberOf(meta['pages']) ?? 1;
  const total = numberOf(meta['total']) ?? rows.length;
  return { page, pages, total, rows };
}

/**
 * 取一页 JSON；状态码 + 响应形状一起判。
 * @param fetch - 出站面。
 * @param url - 完整地址。
 * @param what - 诊断里用的面名字。
 * @returns 解出来的一页。
 * @throws DatasetError `rate-limited` / `upstream-error`（`bad-args` 由 wbPageOf 抛）。
 */
async function getPage(fetch: FetchJson, url: string, what: string): Promise<WbPage> {
  let response: Awaited<ReturnType<FetchJson>>;
  try {
    response = await fetch(url, { headers: { 'user-agent': USER_AGENT } });
  } catch (error) {
    throw new DatasetError('upstream-error', `World Bank 请求失败：${messageOf(error)}`);
  }
  if (response.status === 429) {
    throw new DatasetError('rate-limited', 'World Bank 限流（HTTP 429），请稍后再读。');
  }
  if (response.status < 200 || response.status >= 300) {
    throw new DatasetError('upstream-error', `World Bank 返回 HTTP ${response.status}。`);
  }
  return wbPageOf(response.body, what);
}

/** 必填的字符串列表参数（`;` 或 `,` 分隔）。 */
function codesOf(raw: unknown, name: string): readonly string[] {
  if (raw === undefined) throw new DatasetError('bad-args', `${name} 必填。`);
  if (typeof raw !== 'string') throw new DatasetError('bad-args', `${name} 必须是字符串。`);
  const parts = raw.split(/[;,]/).map((one) => one.trim()).filter((one) => one !== '');
  if (parts.length === 0) throw new DatasetError('bad-args', `${name} 必填。`);
  return [...new Set(parts)];
}

/** 指标代码列表（保留大小写：World Bank 的指标 id 是大小写混合的）。 */
function indicatorCodesOf(raw: unknown): readonly string[] {
  const codes = codesOf(raw, 'indicator');
  for (const code of codes) {
    if (code.length > INDICATOR_CODE_MAX || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(code)) {
      throw new DatasetError('bad-args', `indicator 不是合法的 World Bank 指标代码：${code}`);
    }
  }
  return codes;
}

/** 国家 / 聚合地区代码列表（统一大写）。 */
function countryCodesOf(raw: unknown): readonly string[] {
  const codes = [...new Set(codesOf(raw, 'country').map((one) => one.toUpperCase()))];
  for (const code of codes) {
    if (code.length > COUNTRY_CODE_MAX || !/^[A-Z]{2,4}$/.test(code)) {
      throw new DatasetError('bad-args', `country 不是合法的国家 / 地区代码（如 CHN、USA、WLD）：${code}`);
    }
  }
  return codes;
}

/** 数据库 id。 */
function sourceOf(raw: unknown): string {
  if (raw === undefined) return SOURCE_DEFAULT;
  const text = typeof raw === 'number' ? String(raw) : raw;
  if (typeof text !== 'string' || !SOURCE_PATTERN.test(text)) {
    throw new DatasetError('bad-args', 'source 必须是数据库 id（正整数，清单见 worldbank:sources）。');
  }
  return text;
}

/** 整数参数。 */
function integerOf(raw: unknown, name: string, min: number, max: number, fallback: number): number {
  if (raw === undefined) return fallback;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < min || raw > max) {
    throw new DatasetError('bad-args', `${name} 必须是 ${min}–${max} 的整数。`);
  }
  return raw;
}

/** 文本参数；空串当没给。 */
function queryOf(raw: unknown, name: string): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string') throw new DatasetError('bad-args', `${name} 必须是字符串。`);
  const text = raw.trim();
  if (text === '') return undefined;
  if (text.length > QUERY_MAX) {
    throw new DatasetError('bad-args', `${name} 最多 ${QUERY_MAX} 个字符。`);
  }
  return text;
}

/** 时间参数（`YYYY` / `YYYY-MM` / `YYYY-Qn`，也收上游的 `2024M06` / `2024Q2`）。 */
function periodParamOf(raw: unknown, name: string): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string') {
    throw new DatasetError('bad-args', `${name} 必须是 YYYY / YYYY-MM / YYYY-Qn。`);
  }
  const period = normalizePeriod(raw);
  if (period === undefined) {
    throw new DatasetError('bad-args', `${name} 必须是 YYYY / YYYY-MM / YYYY-Qn（如 2024 / 2024-06 / 2024-Q2）。`);
  }
  return period;
}

/** 频率参数。 */
function frequencyOf(raw: unknown): Granularity | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string' || !(GRANULARITIES as readonly string[]).includes(raw)) {
    throw new DatasetError('bad-args', `frequency 只能是 ${GRANULARITIES.join(' / ')}。`);
  }
  return raw as Granularity;
}

/** `worldbank:indicator` 规范化后的参数。 */
export interface IndicatorParams {
  readonly indicators: readonly string[];
  readonly countries: readonly string[];
  readonly source: string;
  readonly granularity: Granularity;
  readonly from?: string;
  readonly to?: string;
  readonly limit: number;
}

/**
 * 校验 `worldbank:indicator` 的参数。
 * @param params - 调用方参数。
 * @returns 规范化后的参数。
 * @throws DatasetError `bad-args`。
 */
export function indicatorParamsOf(params: Readonly<Record<string, unknown>>): IndicatorParams {
  const indicators = indicatorCodesOf(params['indicator']);
  const countries = countryCodesOf(params['country']);
  const series = indicators.length * countries.length;
  if (series > SERIES_MAX) {
    throw new DatasetError(
      'bad-args',
      `一次最多 ${SERIES_MAX} 条序列（指标数 × 国家数），现在是 ${indicators.length} × ${countries.length} = ${series}。`,
    );
  }
  const from = periodParamOf(params['from'], 'from');
  const to = periodParamOf(params['to'], 'to');
  const frequency = frequencyOf(params['frequency']);
  const shapes = new Set(
    [from, to].filter((one): one is string => one !== undefined).map((one) => granularityOf(one)),
  );
  if (shapes.size > 1) {
    throw new DatasetError('bad-args', 'from 与 to 的粒度必须一致（YYYY / YYYY-MM / YYYY-Qn 三选一）。');
  }
  const shape = [...shapes][0];
  if (frequency !== undefined && shape !== undefined && shape !== frequency) {
    throw new DatasetError('bad-args', `frequency=${frequency} 与 from/to 的形状（${shape}）不一致。`);
  }
  if (from !== undefined && to !== undefined && from > to) {
    throw new DatasetError('bad-args', `from（${from}）不能晚于 to（${to}）。`);
  }
  return {
    indicators,
    countries,
    source: sourceOf(params['source']),
    granularity: frequency ?? shape ?? 'year',
    ...(from === undefined ? {} : { from }),
    ...(to === undefined ? {} : { to }),
    limit: integerOf(params['limit'], 'limit', LIMIT_MIN, LIMIT_MAX, LIMIT_DEFAULT),
  };
}

/** 一次指标查询实际用的时间窗口。 */
export interface IndicatorWindow {
  readonly from: string;
  readonly to: string;
}

/**
 * 缺省往回看多少个周期：至少 60，且是 `limit` 的 4 倍。
 *
 * 不是直接 `limit` 个周期 —— 上游数据有滞后（2026-12-24 实测 GEM 月度到 2026-07），
 * 推出的窗口可能整个落在数据末尾之后，序列变空。4 倍给足余量，同时避免月度默认
 * 从 1960 起拉 780 行（实测冷请求 12.76 s，会撞 8 s 读超时）。
 */
function lookbackOf(limit: number): number {
  return Math.max(60, limit * 4);
}

/**
 * 把参数补成闭合的时间窗口。
 *
 * 缺 `to` 用当前周期；缺 `from` 回看 `lookbackOf(limit)` 个周期，但不早于 1960。
 * 真正「最新 N 个观测」由解析后的 `slice(-limit)` 完成，窗口只是读取范围。
 * @param params - 规范化后的参数。
 * @param now - 当前时间。
 * @returns 规范时间的闭区间。
 */
export function indicatorWindowOf(params: IndicatorParams, now: Date): IndicatorWindow {
  const to = params.to ?? currentPeriod(now, params.granularity);
  const earliest = earliestPeriod(params.granularity);
  const computed = shiftPeriod(to, -(lookbackOf(params.limit) - 1));
  const from = params.from ?? (computed < earliest ? earliest : computed);
  if (from > to) {
    throw new DatasetError('bad-args', `from（${from}）不能晚于 to（${to}）。`);
  }
  return { from, to };
}

/**
 * 拼一页指标数据地址。
 * @param params - 规范化后的参数。
 * @param window - 时间窗口。
 * @param page - 页码（从 1 起）。
 * @returns 完整地址。
 */
export function indicatorUrl(params: IndicatorParams, window: IndicatorWindow, page = 1): string {
  const url = new URL(
    `${API_BASE}/country/${params.countries.join(';')}/indicator/${params.indicators.join(';')}`,
  );
  url.searchParams.set('format', 'json');
  url.searchParams.set('source', params.source);
  url.searchParams.set('date', `${apiPeriod(window.from)}:${apiPeriod(window.to)}`);
  url.searchParams.set('per_page', String(INDICATOR_PAGE_SIZE));
  url.searchParams.set('page', String(page));
  return url.toString();
}

/** 引用字段：`{ id, value }` → `{ id, name }`；空 id 返回 null。 */
function refOf(value: unknown): NamedRef | null {
  if (!isRecord(value)) return null;
  const id = textOf(value['id']);
  if (id === undefined) return null;
  return { id, name: textOf(value['value']) ?? id };
}

/** 字典序比较，稳定且不受 locale 影响。 */
function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/**
 * 把指标数据行折成 `{ readings }`。
 *
 * `country.id` 在上游数据行里是 ISO2（`CN`），而查询与目录用的是 ISO3（`CHN`）——
 * 行上还带着 `countryiso3code`，优先用它，这样 reading 的 country.id 与请求的代码一致。
 * 年份行里 `value: null` 是缺测，跳过；日期保留本包的规范写法（月度 `YYYY-MM`、
 * 季度 `YYYY-Qn`），与 `worldbank:commodities` 的月份写法一致。
 *
 * @param rows - 上游数据行。
 * @param params - 规范化后的参数。
 * @param window - 时间窗口。
 * @returns 载荷。
 * @throws DatasetError `upstream-error`（行的形状变了）。
 */
export function parseIndicatorRows(
  rows: readonly unknown[],
  params: IndicatorParams,
  window: IndicatorWindow,
): IndicatorPayload {
  const groups = new Map<string, {
    country: NamedRef;
    indicator: NamedRef;
    points: Array<{ date: string; value: number }>;
  }>();

  for (const raw of rows) {
    if (!isRecord(raw)) throw new DatasetError('upstream-error', 'World Bank 指标响应里有不是对象的行。');
    const indicatorNode = raw['indicator'];
    const countryNode = raw['country'];
    const indicatorId = isRecord(indicatorNode) ? textOf(indicatorNode['id']) : undefined;
    const countryId = textOf(raw['countryiso3code']) ?? (isRecord(countryNode) ? textOf(countryNode['id']) : undefined);
    if (!isRecord(indicatorNode) || !isRecord(countryNode) || indicatorId === undefined || countryId === undefined) {
      throw new DatasetError('upstream-error', 'World Bank 指标响应缺 indicator / country id。');
    }
    const rawDate = raw['date'];
    const period = typeof rawDate === 'string' ? normalizePeriod(rawDate) : undefined;
    if (period === undefined) {
      throw new DatasetError('upstream-error', `World Bank 指标的日期形状变了：${String(rawDate)}`);
    }
    const value = numberOf(raw['value']);
    if (value === undefined) continue;
    if (granularityOf(period) !== params.granularity) continue;
    if (period < window.from || period > window.to) continue;

    const indicator: NamedRef = {
      id: indicatorId,
      name: textOf(indicatorNode['value']) ?? indicatorId,
    };
    const country: NamedRef = {
      id: countryId,
      name: textOf(countryNode['value']) ?? countryId,
    };
    const key = `${indicator.id}\u0000${country.id}`;
    let group = groups.get(key);
    if (group === undefined) {
      group = { country, indicator, points: [] };
      groups.set(key, group);
    }
    group.points.push({ date: period, value });
  }

  const readings: IndicatorReading[] = [...groups.values()].map((group) => ({
    country: group.country,
    indicator: group.indicator,
    points: group.points
      .sort((left, right) => compareText(left.date, right.date))
      .slice(-params.limit),
  }));
  readings.sort((left, right) => compareText(left.country.id, right.country.id)
    || compareText(left.indicator.id, right.indicator.id));
  return { readings };
}

/**
 * 取 `worldbank:indicator` 的全部数据行；超过上限就报参数错而不是硬拉。
 * @param fetch - 出站面。
 * @param params - 规范化后的参数。
 * @param window - 时间窗口。
 * @returns 载荷。
 */
async function readIndicator(
  fetch: FetchJson,
  params: IndicatorParams,
  window: IndicatorWindow,
): Promise<IndicatorPayload> {
  const first = await getPage(fetch, indicatorUrl(params, window), '指标');
  if (first.total > INDICATOR_ROWS_MAX) {
    throw new DatasetError(
      'bad-args',
      `这次查询有 ${first.total} 行观测，超过单次上限 ${INDICATOR_ROWS_MAX}；请缩小 from/to 或减少指标 / 国家。`,
    );
  }
  const rows: unknown[] = [...first.rows];
  for (let page = 2; page <= first.pages; page += 1) {
    const next = await getPage(fetch, indicatorUrl(params, window, page), '指标');
    rows.push(...next.rows);
  }
  return parseIndicatorRows(rows, params, window);
}

/**
 * 从源指标行里找数据库名（目录载荷的 source.name）。
 * @param rows - 上游指标目录行。
 * @returns 名称；一行都没有时 undefined。
 */
function sourceNameOf(rows: readonly unknown[]): string | undefined {
  for (const raw of rows) {
    if (!isRecord(raw)) continue;
    const source = raw['source'];
    if (!isRecord(source)) continue;
    const name = textOf(source['value']);
    if (name !== undefined) return name;
  }
  return undefined;
}

/** 指标目录的一行 → `IndicatorInfo`。 */
function indicatorInfoOf(raw: unknown): IndicatorInfo {
  if (!isRecord(raw)) throw new DatasetError('upstream-error', 'World Bank 指标目录里有不是对象的行。');
  const id = textOf(raw['id']);
  const name = textOf(raw['name']);
  if (id === undefined || name === undefined) {
    throw new DatasetError('upstream-error', 'World Bank 指标目录行缺 id / name。');
  }
  const topics = Array.isArray(raw['topics'])
    ? raw['topics']
      .map((entry) => (isRecord(entry) ? textOf(entry['value']) : undefined))
      .filter((entry): entry is string => entry !== undefined)
    : [];
  return { id, name, unit: textOf(raw['unit']) ?? '', topics };
}

/** 指标目录能否命中关键字（id / name / topic 三处做大小写不敏感的子串匹配）。 */
function indicatorMatches(info: IndicatorInfo, query: string): boolean {
  const needle = query.toLowerCase();
  return info.id.toLowerCase().includes(needle)
    || info.name.toLowerCase().includes(needle)
    || info.topics.some((one) => one.toLowerCase().includes(needle));
}

/** `worldbank:indicators` 规范化后的参数。 */
export interface CatalogParams {
  readonly source: string;
  readonly query?: string;
  readonly limit: number;
  readonly offset: number;
}

/**
 * 校验 `worldbank:indicators` 的参数。
 * @param params - 调用方参数。
 * @returns 规范化后的参数。
 * @throws DatasetError `bad-args`。
 */
export function catalogParamsOf(params: Readonly<Record<string, unknown>>): CatalogParams {
  const query = queryOf(params['query'], 'query');
  const limit = integerOf(params['limit'], 'limit', CATALOG_LIMIT_MIN, CATALOG_LIMIT_MAX, CATALOG_LIMIT_DEFAULT);
  const offset = integerOf(params['offset'], 'offset', 0, 1_000_000, 0);
  return {
    source: sourceOf(params['source']),
    ...(query === undefined ? {} : { query }),
    limit,
    offset,
  };
}

/** 指标目录一页的地址。 */
function catalogUrl(source: string, perPage: number, page: number): string {
  const url = new URL(`${API_BASE}/source/${source}/indicator`);
  url.searchParams.set('format', 'json');
  url.searchParams.set('per_page', String(perPage));
  url.searchParams.set('page', String(page));
  return url.toString();
}

/**
 * 指标目录：没有 query 时直接按 limit / offset 翻上游页；有 query 时拉整份 source
 * 指标表在内存里筛（上游没有服务端搜索）。
 *
 * 大数据库（Education Statistics 8450、Global Findex 3313）会越过 {@link CATALOG_SCAN_MAX}，
 * 此时无 query 的翻页仍可用，带 query 的搜索直接报 `bad-args` —— 不假装配了搜索。
 *
 * @param fetch - 出站面。
 * @param params - 规范化后的参数。
 * @returns 载荷。
 */
async function readCatalog(fetch: FetchJson, params: CatalogParams): Promise<IndicatorCatalogPayload> {
  if (params.query === undefined) {
    if (params.offset % params.limit !== 0) {
      throw new DatasetError('bad-args', '没有 query 时 offset 必须是 limit 的整数倍。');
    }
    const page = params.offset / params.limit + 1;
    const pageData = await getPage(fetch, catalogUrl(params.source, params.limit, page), '指标目录');
    const indicators = pageData.rows.map(indicatorInfoOf);
    return {
      source: { id: params.source, name: sourceNameOf(pageData.rows) ?? params.source },
      total: pageData.total,
      matched: pageData.total,
      offset: params.offset,
      limit: params.limit,
      indicators,
    };
  }

  const probe = await getPage(fetch, catalogUrl(params.source, 1, 1), '指标目录');
  if (probe.total > CATALOG_SCAN_MAX) {
    throw new DatasetError(
      'bad-args',
      `数据库 ${params.source} 有 ${probe.total} 个指标，超过关键字搜索的扫描上限 ${CATALOG_SCAN_MAX}；`
      + '去掉 query 翻页浏览，或改读具体指标（worldbank:indicator）。',
    );
  }
  if (probe.total === 0) {
    return { source: { id: params.source, name: params.source }, total: 0, matched: 0,
      offset: params.offset, limit: params.limit, indicators: [] };
  }
  const all = await getPage(fetch, catalogUrl(params.source, probe.total, 1), '指标目录');
  const infos = all.rows.map(indicatorInfoOf);
  const matched = infos.filter((info) => indicatorMatches(info, params.query as string));
  return {
    source: { id: params.source, name: sourceNameOf(all.rows) ?? params.source },
    total: probe.total,
    matched: matched.length,
    offset: params.offset,
    limit: params.limit,
    indicators: matched.slice(params.offset, params.offset + params.limit),
  };
}

/** `worldbank:countries` 规范化后的参数。 */
export interface CountriesParams {
  readonly query?: string;
  readonly region?: string;
  readonly income?: string;
}

/**
 * 校验 `worldbank:countries` 的参数。
 * @param params - 调用方参数。
 * @returns 规范化后的参数。
 */
export function countriesParamsOf(params: Readonly<Record<string, unknown>>): CountriesParams {
  const query = queryOf(params['query'], 'query');
  const region = queryOf(params['region'], 'region');
  const income = queryOf(params['income'], 'income');
  return {
    ...(query === undefined ? {} : { query }),
    ...(region === undefined ? {} : { region }),
    ...(income === undefined ? {} : { income }),
  };
}

/** 名称或 id 命中文本（大小写不敏感）。 */
function refMatches(ref: NamedRef | null, needle: string | undefined): boolean {
  if (needle === undefined) return true;
  if (ref === null) return false;
  const lower = needle.toLowerCase();
  return ref.id.toLowerCase().includes(lower) || ref.name.toLowerCase().includes(lower);
}

/** 国家目录的行 → `CountryInfo`。 */
function countryInfoOf(raw: unknown): CountryInfo {
  if (!isRecord(raw)) throw new DatasetError('upstream-error', 'World Bank 国家目录里有不是对象的行。');
  const id = textOf(raw['id']);
  const name = textOf(raw['name']);
  if (id === undefined || name === undefined) {
    throw new DatasetError('upstream-error', 'World Bank 国家目录行缺 id / name。');
  }
  const region = refOf(raw['region']);
  const latitude = numberOf(raw['latitude']);
  const longitude = numberOf(raw['longitude']);
  return {
    id,
    iso2: textOf(raw['iso2Code']) ?? '',
    name,
    region,
    incomeLevel: refOf(raw['incomeLevel']),
    lendingType: refOf(raw['lendingType']),
    capitalCity: textOf(raw['capitalCity']) ?? null,
    latitude: latitude ?? null,
    longitude: longitude ?? null,
    aggregate: region?.id === 'NA',
  };
}

/**
 * 把一份分页列表读全：第一页 + 按 meta.pages 续页。
 * @param fetch - 出站面。
 * @param url - 第一页地址。
 * @param what - 诊断里用的面名字。
 * @returns 第一页的 meta 与合并后的全部行。
 */
async function everyPage(
  fetch: FetchJson,
  url: string,
  what: string,
): Promise<{ readonly first: WbPage; readonly rows: readonly unknown[] }> {
  const first = await getPage(fetch, url, what);
  const rows: unknown[] = [...first.rows];
  for (let page = 2; page <= first.pages; page += 1) {
    const next = new URL(url);
    next.searchParams.set('page', String(page));
    rows.push(...(await getPage(fetch, next.toString(), what)).rows);
  }
  return { first, rows };
}

/**
 * 读国家 / 聚合地区的元数据。
 * @param fetch - 出站面。
 * @param params - 规范化后的参数。
 * @returns 载荷。
 */
async function readCountries(fetch: FetchJson, params: CountriesParams): Promise<CountriesPayload> {
  const url = new URL(`${API_BASE}/country`);
  url.searchParams.set('format', 'json');
  url.searchParams.set('per_page', '400');
  const { rows } = await everyPage(fetch, url.toString(), '国家目录');
  const all = rows.map(countryInfoOf);
  const needle = params.query?.toLowerCase();
  const countries = all.filter((one) => {
    if (needle !== undefined && !`${one.id} ${one.iso2} ${one.name}`.toLowerCase().includes(needle)) return false;
    if (!refMatches(one.region, params.region)) return false;
    if (!refMatches(one.incomeLevel, params.income)) return false;
    return true;
  });
  return { total: all.length, matched: countries.length, countries };
}

/**
 * 读数据库清单。
 * @param fetch - 出站面。
 * @returns 载荷。
 */
async function readSources(fetch: FetchJson): Promise<SourcesPayload> {
  const url = new URL(`${API_BASE}/sources`);
  url.searchParams.set('format', 'json');
  url.searchParams.set('per_page', '100');
  const { rows } = await everyPage(fetch, url.toString(), '数据库清单');
  const sources: SourceInfo[] = rows.map((raw) => {
    if (!isRecord(raw)) throw new DatasetError('upstream-error', 'World Bank 数据库清单里有不是对象的行。');
    const id = textOf(raw['id']);
    const name = textOf(raw['name']);
    if (id === undefined || name === undefined) {
      throw new DatasetError('upstream-error', 'World Bank 数据库清单行缺 id / name。');
    }
    return {
      id,
      code: textOf(raw['code']) ?? '',
      name,
      lastUpdated: textOf(raw['lastupdated']) ?? null,
    };
  });
  return { sources };
}

/** 五个新 dataset 的构造选项（测试注入出站与时钟）。 */
export interface WorldbankOpenDataOptions {
  readonly fetch?: FetchJson;
  readonly now?: () => Date;
}

/**
 * 造 Open Data API 的四个 dataset（指标序列 / 指标目录 / 国家 / 数据库）。
 * @param options - 出站与时钟可注入（测试）。
 * @returns 四个只读 dataset。
 */
export function worldbankOpenDatasets(
  options: WorldbankOpenDataOptions = {},
): readonly DatasetProvider[] {
  const now = options.now ?? ((): Date => new Date());

  const indicator: DatasetProvider = {
    id: INDICATOR_DATASET,
    title: { zh: 'World Bank 指标数据', en: 'World Bank indicator data' },
    description: {
      zh: '按指标与国家 / 地区取年 / 季 / 月观测（WDI、GEM 等可走平铺接口的数据库，1960 起）',
      en: 'Annual, quarterly and monthly observations by indicator and country/area (flat-query World Bank databases such as WDI and GEM, since 1960)',
    },
    minIntervalMs: INDICATOR_INTERVAL_MS,
    cacheTtlMs: INDICATOR_INTERVAL_MS,
    params: {
      indicator: {
        type: 'string',
        description: `指标代码（如 NY.GDP.MKTP.CD，必填）；多个用 ; 分隔，指标数 × 国家数 ≤ ${SERIES_MAX}`,
      },
      country: {
        type: 'string',
        description: '国家或聚合地区代码（如 CHN、USA、WLD，必填）；多个用 ; 分隔',
      },
      source: {
        type: 'string',
        description: `数据库 id（见 worldbank:sources），缺省 ${SOURCE_DEFAULT} = World Development Indicators`,
      },
      frequency: {
        type: 'string',
        enum: [...GRANULARITIES],
        description: '数据频率；缺省由 from/to 的形状推断，未给日期时 year',
      },
      from: { type: 'string', description: '起始期：YYYY（年）/ YYYY-MM（月）/ YYYY-Qn（季）' },
      to: { type: 'string', description: '结束期，格式同 from；缺省为当前周期' },
      limit: {
        type: 'integer',
        minimum: LIMIT_MIN,
        maximum: LIMIT_MAX,
        description: `每条序列保留最新几个观测，缺省 ${LIMIT_DEFAULT}`,
      },
    },
    async read(ctx) {
      const params = indicatorParamsOf(ctx.params);
      const window = indicatorWindowOf(params, now());
      return readIndicator(options.fetch ?? ctx.port.fetchJson, params, window);
    },
  };

  const indicators: DatasetProvider = {
    id: INDICATORS_DATASET,
    title: { zh: 'World Bank 指标目录', en: 'World Bank indicator catalogue' },
    description: {
      zh: '按数据库列出指标（代码 / 名称 / 单位 / 主题），可按关键字过滤；一次最多扫描 2000 条',
      en: 'Indicators of one database (id, name, unit, topics) with a keyword filter; scans up to 2000 entries',
    },
    minIntervalMs: CATALOG_INTERVAL_MS,
    cacheTtlMs: CATALOG_INTERVAL_MS,
    params: {
      source: {
        type: 'string',
        description: `数据库 id（见 worldbank:sources），缺省 ${SOURCE_DEFAULT} = World Development Indicators`,
      },
      query: { type: 'string', description: `指标代码 / 名称 / 主题的子串（大小写不敏感），最多 ${QUERY_MAX} 字符` },
      limit: {
        type: 'integer',
        minimum: CATALOG_LIMIT_MIN,
        maximum: CATALOG_LIMIT_MAX,
        description: `每页条数，缺省 ${CATALOG_LIMIT_DEFAULT}`,
      },
      offset: { type: 'integer', minimum: 0, description: '偏移；没有 query 时须为 limit 的整数倍' },
    },
    async read(ctx) {
      const params = catalogParamsOf(ctx.params);
      return readCatalog(options.fetch ?? ctx.port.fetchJson, params);
    },
  };

  const countries: DatasetProvider = {
    id: COUNTRIES_DATASET,
    title: { zh: 'World Bank 国家与地区', en: 'World Bank countries and regions' },
    description: {
      zh: '国家与聚合地区的代码、所属地区、收入组、借贷类型与首都',
      en: 'Country and aggregate codes with region, income level, lending type and capital',
    },
    minIntervalMs: META_INTERVAL_MS,
    cacheTtlMs: META_INTERVAL_MS,
    params: {
      query: { type: 'string', description: '国家名 / 代码的子串（大小写不敏感）' },
      region: { type: 'string', description: '地区：代码或名称的一段（如 EAS / East Asia）' },
      income: { type: 'string', description: '收入组：代码或名称的一段（如 HIC / High income）' },
    },
    async read(ctx) {
      const params = countriesParamsOf(ctx.params);
      return readCountries(options.fetch ?? ctx.port.fetchJson, params);
    },
  };

  const sources: DatasetProvider = {
    id: SOURCES_DATASET,
    title: { zh: 'World Bank 数据库清单', en: 'World Bank data sources' },
    description: {
      zh: 'World Bank 的数据库（source）：id / 代码 / 名称 / 更新时间，用来挑选 worldbank:indicator 的 source',
      en: 'World Bank databases (sources): id, code, name and last update, for picking source on worldbank:indicator',
    },
    minIntervalMs: META_INTERVAL_MS,
    cacheTtlMs: META_INTERVAL_MS,
    async read(ctx) {
      return readSources(options.fetch ?? ctx.port.fetchJson);
    },
  };

  return [indicator, indicators, countries, sources];
}
