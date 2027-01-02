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
  ADVANCED_ROWS_MAX,
  API_BASE,
  CATALOG_INTERVAL_MS,
  CATALOG_LIMIT_DEFAULT,
  CATALOG_LIMIT_MAX,
  CATALOG_LIMIT_MIN,
  CATALOG_SCAN_MAX,
  COUNTRIES_DATASET,
  COUNTRY_CODE_MAX,
  DIMENSIONS_DATASET,
  DIMENSION_LIMIT_DEFAULT,
  DIMENSION_LIMIT_MAX,
  DIMENSION_LIMIT_MIN,
  GRANULARITIES,
  INDICATOR_CODE_MAX,
  INDICATOR_DATASET,
  INDICATOR_INTERVAL_MS,
  INDICATOR_READ_TIMEOUT_MS,
  CATALOG_READ_TIMEOUT_MS,
  DIMENSION_READ_TIMEOUT_MS,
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
  SNAPSHOT_DATASET,
  SNAPSHOT_INTERVAL_MS,
  SNAPSHOT_MAX_PAGES,
  SNAPSHOT_PAGE_SIZE,
  apiPeriod,
  currentPeriod,
  earliestPeriod,
  granularityOf,
  normalizePeriod,
  shiftPeriod,
  type CountriesPayload,
  type CountryInfo,
  type DimensionValueInfo,
  type DimensionsPayload,
  type Granularity,
  type IndicatorCatalogPayload,
  type IndicatorInfo,
  type IndicatorPayload,
  type IndicatorReading,
  type NamedRef,
  type ReadingDimension,
  type SourceInfo,
  type SourcesPayload,
  type SnapshotPayload,
  type SnapshotRow,
} from '../shared/indicators.ts';
import { USER_AGENT } from '../shared/datasets.ts';
import { DatasetError, fetchFor, messageOf, numberOf, preserveStop, textOf } from './datasets.ts';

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
  readonly lastUpdated: string | null;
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

/** 上游 `message` 错误体（HTTP 200 的 JSON）：4 维库会被平铺接口用它挡住。 */
class WbRejectedError extends DatasetError {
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
    throw new WbRejectedError('bad-args', `World Bank 拒绝这次查询：${problem}（检查指标 / 国家 / 数据库 id 是否存在）。`);
  }
  if (!Array.isArray(body) || body.length !== 2 || !isRecord(body[0])
    || (body[1] !== null && !Array.isArray(body[1]))) {
    throw new DatasetError('upstream-error', `World Bank ${what}响应形状不认识（上游改版？）。`);
  }
  const meta = body[0];
  const rows = body[1] === null ? [] : body[1] as readonly unknown[];
  const count = (key: string, fallback: number) => {
    const value = meta[key] === undefined ? fallback : numberOf(meta[key]);
    if (value === undefined || !Number.isSafeInteger(value) || value < 0) {
      throw new DatasetError('upstream-error', `World Bank ${what}分页字段 ${key} 无效。`);
    }
    return value;
  };
  const page = count('page', 1);
  const pages = count('pages', 1);
  const total = count('total', rows.length);
  return { page, pages, total, rows, lastUpdated: textOf(meta['lastupdated']) ?? null };
}

/**
 * 发一次出站请求，把 HTTP 层错误折成数据面错误；响应体原样返回。
 * @param fetch - 出站面。
 * @param url - 完整地址。
 * @returns 响应体（JSON 对象 / 数组，或上游的 XML 文本）。
 */
async function fetchBody(fetch: FetchJson, url: string): Promise<unknown> {
  let response: Awaited<ReturnType<FetchJson>>;
  try {
    response = await fetch(url, { headers: { 'user-agent': USER_AGENT } });
  } catch (error) {
    preserveStop(error);
    throw new DatasetError('upstream-error', `World Bank 请求失败：${messageOf(error)}`);
  }
  if (response.status === 429) {
    throw new DatasetError('rate-limited', 'World Bank 限流（HTTP 429），请稍后再读。');
  }
  if (response.status < 200 || response.status >= 300) {
    throw new DatasetError('upstream-error', `World Bank 返回 HTTP ${response.status}。`);
  }
  return response.body;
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
  return wbPageOf(await fetchBody(fetch, url), what);
}

/**
 * 上游多维接口（concepts / 维度取值 / 高级数据）的错误是 HTTP 200 的 XML，
 * 即便 URL 带了 `format=json`。
 * @param body - 响应体。
 * @returns 提取出的错误文本；不是 XML 错误时 undefined。
 */
function xmlErrorOf(body: unknown): string | undefined {
  if (typeof body !== 'string' || !body.includes('<wb:error')) return undefined;
  const key = /<wb:message\b[^>]*\bkey="([^"]*)"/.exec(body)?.[1];
  const message = />([^<]*)<\/wb:message>/.exec(body)?.[1]?.trim();
  const parts = [key, message].filter((one): one is string => one !== undefined && one !== '');
  return parts.length === 0 ? 'World Bank error' : parts.join(': ');
}

/** 对象形状的一页（`{page,pages,per_page,total,source:[…]}`）。 */
interface WbObjectPage {
  readonly page: number;
  readonly pages: number;
  readonly total: number;
  readonly body: Record<string, unknown>;
}

/**
 * 解对象形状的响应。多维接口的 concepts / 维度取值 / 高级数据都是这个形状。
 * @param body - 响应体。
 * @param what - 诊断里用的面名字。
 * @param code - XML 160 折成的数据面码（数据查询是 not-covered，码表查询是 bad-args）。
 * @returns 对象页。
 */
function objectPageOf(
  body: unknown,
  what: string,
  code: 'bad-args' | 'not-covered' = 'not-covered',
): WbObjectPage {
  const xml = xmlErrorOf(body);
  if (xml !== undefined) {
    throw new DatasetError(code, `World Bank ${what}：${xml}（这组维度组合没有数据，或维度值无效）。`);
  }
  if (!isRecord(body)) {
    throw new DatasetError('upstream-error', `World Bank ${what}响应形状不认识（上游改版？）。`);
  }
  return {
    page: numberOf(body['page']) ?? 1,
    pages: numberOf(body['pages']) ?? 1,
    total: numberOf(body['total']) ?? 0,
    body,
  };
}

/** concept 名 → 参数键：忽略大小写与非字母数字（`Counterpart-Area` ↔ `counterpartArea`）。 */
function conceptKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** concept 名 → URL 段（原样小写；空格由调用方编码成 `%20`）。 */
function conceptPath(concept: string): string {
  return concept.toLowerCase();
}

/**
 * 调用方给的维度键 → URL 段。
 *
 * 不查 concepts 时要靠它把 `counterpartArea` / `counterpart_area` / `Counterpart-Area`
 * 都翻成 `counterpart-area`。全小写作键（`counterpartarea`）会翻错，那条路会 160，
 * 再由 concepts 兜底给出提示。
 */
function dimensionPath(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[\s_]+/g, '-')
    .toLowerCase();
}

/** 在 dimensions 里按 conceptKey 找某个概念的值。 */
function dimensionValue(
  dimensions: Readonly<Record<string, string>> | undefined,
  concept: string,
): string | undefined {
  if (dimensions === undefined) return undefined;
  const key = conceptKey(concept);
  for (const [name, value] of Object.entries(dimensions)) {
    if (conceptKey(name) === key) return value;
  }
  return undefined;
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

/**
 * 国家 / 聚合地区 / 次国家区域代码列表。
 *
 * 2–4 位纯字母统一大写（ISO3 与聚合码）；次国家码（`ALB_Central_AGG008`、`ID.AC`、
 * `IN-TOTST`）原样保留 —— 它们来自 SNM / CPS / IDD 这类库自己的码表，大小写敏感。
 * `all` 必须保持小写：上游 `country/ALL` 回 400 HTML，`country/all` 才是「所有国家」。
 */
function countryCodesOf(raw: unknown): readonly string[] {
  const codes = [...new Set(codesOf(raw, 'country').map((one) => {
    if (one.toLowerCase() === 'all') return 'all';
    return /^[A-Za-z]{2,4}$/.test(one) ? one.toUpperCase() : one;
  }))];
  for (const code of codes) {
    if (code === 'all') continue;
    const iso = /^[A-Z]{2,4}$/.test(code);
    const region = /^[A-Za-z0-9][A-Za-z0-9._-]{1,127}$/.test(code);
    if (code.length > COUNTRY_CODE_MAX || !(iso || region)) {
      throw new DatasetError('bad-args', `country 不是合法的国家 / 地区代码（如 CHN、USA、WLD、ALB_Central_AGG008）：${code}`);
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

/**
 * 多维库的额外维度过滤参数。键按 {@link conceptKey} 规范化（`Counterpart-Area` 与
 * `counterpartArea` 等价），值是 `;` 连接的维度 id 列表。
 * @param raw - 调用方参数。
 * @returns 规范化后的映射；没给时 undefined。
 * @throws DatasetError `bad-args`。
 */
function dimensionsOf(raw: unknown): Readonly<Record<string, string>> | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) {
    throw new DatasetError('bad-args', 'dimensions 必须是对象，如 { "counterpartArea": "730" }。');
  }
  const out: Record<string, string> = {};
  for (const [rawName, value] of Object.entries(raw)) {
    const name = rawName.trim();
    const key = conceptKey(name);
    if (key === '') throw new DatasetError('bad-args', 'dimensions 的键不能是空串。');
    if (key === 'country' || key === 'series' || key === 'time') {
      throw new DatasetError(
        'bad-args',
        `dimensions 里不要写 ${name}：国家用 country，指标用 indicator，时间用 from / to。`,
      );
    }
    const parts: string[] = [];
    for (const one of Array.isArray(value) ? value : [value]) {
      if (typeof one !== 'string' && typeof one !== 'number') {
        throw new DatasetError('bad-args', `dimensions.${name} 的值必须是字符串或字符串数组。`);
      }
      for (const piece of String(one).split(';')) {
        const token = piece.trim();
        if (token !== '') parts.push(token);
      }
    }
    if (parts.length === 0) throw new DatasetError('bad-args', `dimensions.${name} 不能为空。`);
    out[name] = parts.join(';');
  }
  return Object.keys(out).length === 0 ? undefined : out;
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
  /** 多维库的额外维度（见 {@link dimensionsOf}）；3 维库没有这个字段。 */
  readonly dimensions?: Readonly<Record<string, string>>;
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
  const dimensions = dimensionsOf(params['dimensions']);
  return {
    indicators,
    countries,
    source: sourceOf(params['source']),
    granularity: frequency ?? shape ?? 'year',
    ...(from === undefined ? {} : { from }),
    ...(to === undefined ? {} : { to }),
    limit: integerOf(params['limit'], 'limit', LIMIT_MIN, LIMIT_MAX, LIMIT_DEFAULT),
    ...(dimensions === undefined ? {} : { dimensions }),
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
    const indicatorId = isRecord(indicatorNode)
      ? (textOf(indicatorNode['id']) ?? textOf(indicatorNode['value']))
      : undefined;
    const countryId = textOf(raw['countryiso3code'])
      ?? (isRecord(countryNode) ? (textOf(countryNode['id']) ?? textOf(countryNode['value'])) : undefined);
    if (!isRecord(indicatorNode) || !isRecord(countryNode) || indicatorId === undefined || countryId === undefined) {
      throw new DatasetError('upstream-error', 'World Bank 指标响应缺 indicator / country id。');
    }
    const rawDate = raw['date'];
    if (typeof rawDate !== 'string') continue;
    const normalized = normalizePeriod(rawDate);
    const span = normalized !== undefined ? ordinalOf(normalized) : looseYearSpan(rawDate);
    // 少数库有非时间标签的行（GSP 的 `2011-21W`、GPE 的 `2030 Target`、CPS 的
    // `2001-2011`）：日期原样保留，窗口按开头的年份判断。连年份都没有的跳过。
    if (span === undefined || !spanInWindow(span, window)) continue;
    const period = normalized ?? rawDate.trim();
    const value = numberOf(raw['value']);
    if (value === undefined) continue;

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

  const startOf = (date: string): number => {
    const normalized = normalizePeriod(date);
    return ordinalOf(normalized ?? date)?.start ?? looseYearSpan(date)?.start ?? 0;
  };
  const readings: IndicatorReading[] = [...groups.values()].map((group) => ({
    country: group.country,
    indicator: group.indicator,
    points: group.points
      .sort((left, right) => startOf(left.date) - startOf(right.date) || compareText(left.date, right.date))
      .slice(-params.limit),
  }));
  readings.sort((left, right) => compareText(left.country.id, right.country.id)
    || compareText(left.indicator.id, right.indicator.id));
  return { readings };
}

/** 上游一个维度（concept）。 */
interface WbConcept {
  readonly id: string;
  readonly name: string;
}

/** 一个数据库的维度清单。 */
interface ConceptList {
  readonly source: NamedRef;
  readonly concepts: readonly WbConcept[];
}

/**
 * 取一个数据库的维度清单（`/v2/sources/{id}/concepts`）。
 * @param fetch - 出站面。
 * @param source - 数据库 id。
 * @returns 数据库名与维度。
 */
async function conceptsOf(fetch: FetchJson, source: string): Promise<ConceptList> {
  const body = await fetchBody(fetch, `${API_BASE}/sources/${source}/concepts?format=json`);
  const page = objectPageOf(body, '维度清单', 'bad-args');
  const sourceNode = Array.isArray(page.body['source']) ? page.body['source'][0] : undefined;
  if (!isRecord(sourceNode)) {
    throw new DatasetError('upstream-error', 'World Bank 维度清单响应里没有 source。');
  }
  const sourceId = textOf(sourceNode['id']) ?? source;
  const rawConcepts = Array.isArray(sourceNode['concept']) ? sourceNode['concept'] : [];
  const concepts: WbConcept[] = [];
  for (const entry of rawConcepts) {
    if (!isRecord(entry)) continue;
    const id = textOf(entry['id']);
    if (id === undefined) continue;
    concepts.push({ id, name: textOf(entry['value']) ?? id });
  }
  if (concepts.length === 0) {
    throw new DatasetError('upstream-error', `World Bank 数据库 ${source} 的维度清单是空的。`);
  }
  return { source: { id: sourceId, name: textOf(sourceNode['name']) ?? sourceId }, concepts };
}

/** 规范时间 → 月序号区间（年 / 季 / 月 / 日各按整段算）。 */
function ordinalOf(period: string): { readonly start: number; readonly end: number } | undefined {
  if (/^\d{4}$/.test(period)) {
    const year = Number(period);
    return { start: year * 12, end: year * 12 + 11 };
  }
  if (/^\d{4}-\d{2}$/.test(period)) {
    const one = Number(period.slice(0, 4)) * 12 + (Number(period.slice(5)) - 1);
    return { start: one, end: one };
  }
  const quarter = /^(\d{4})-Q([1-4])$/.exec(period);
  if (quarter !== null) {
    const one = Number(quarter[1]) * 12 + (Number(quarter[2]) - 1) * 3;
    return { start: one, end: one + 2 };
  }
  return undefined;
}

/** 一个规范时间是否落在窗口里（窗口两端按整段含端点，跨粒度也成立）。 */
function inWindow(period: string, window: IndicatorWindow): boolean {
  const span = ordinalOf(period);
  const from = ordinalOf(window.from);
  const to = ordinalOf(window.to);
  if (span === undefined || from === undefined || to === undefined) return false;
  return span.end >= from.start && span.start <= to.end;
}

/**
 * 非标准时间标签按开头的 4 位年份落位。
 *
 * GSP 的 `2011-21W` / `2011-21S`（调查波次）、GPE 的 `2030 Target`（预测目标）、
 * CPS 的 `2001-2011`（区间）都不是时间点；丢掉它们会让 GSP 整个源读出来是空的
 * （实测它的非空值只在这两个波次标签上）。日期原样返回，窗口按年份判断。
 * @param label - 上游的 date 字符串。
 * @returns 年份的月份区间；没有合理年份时 undefined。
 */
function looseYearSpan(label: string): { readonly start: number; readonly end: number } | undefined {
  const match = /^\s*(\d{4})/.exec(label);
  if (match === null) return undefined;
  const year = Number(match[1]);
  if (year < 1900 || year > 2200) return undefined;
  return { start: year * 12, end: year * 12 + 11 };
}

/** 一个月份区间是否与窗口相交。 */
function spanInWindow(
  span: { readonly start: number; readonly end: number },
  window: IndicatorWindow,
): boolean {
  const from = ordinalOf(window.from);
  const to = ordinalOf(window.to);
  if (from === undefined || to === undefined) return false;
  return span.end >= from.start && span.start <= to.end;
}

/**
 * 高级接口 Time 的 id → 规范时间。
 *
 * IDS 是 `YR2024`；PEFA 是 `YR200506`（2005 年 6 月，`value` 是 `Jun.05` 这种无法解析
 * 的标签）—— 所以从 id 取。认不出时退回 `value` 的规范写法。
 * @param id - Time 维度变量的 id。
 * @param value - Time 维度变量的展示值。
 * @returns 规范时间；都没有时为 undefined。
 */
function periodOfTimeId(id: string, value: string): string | undefined {
  const match = /^YR(\d{4})(\d{2})?$/i.exec(id.trim());
  if (match !== null) {
    if (match[2] === undefined) return match[1];
    const month = Number(match[2]);
    return month >= 1 && month <= 12 ? `${match[1]}-${String(month).padStart(2, '0')}` : undefined;
  }
  return normalizePeriod(value);
}

/** 多维响应里的一条 `variable`。 */
interface RawVariable {
  readonly concept: string;
  readonly id: string;
  readonly value: string;
}

/** 多维响应的 `variable` 数组 → conceptKey → 变量。 */
function variablesOf(raw: unknown): Map<string, RawVariable> {
  const vars = new Map<string, RawVariable>();
  if (!Array.isArray(raw)) return vars;
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const concept = textOf(entry['concept']);
    const id = textOf(entry['id']);
    if (concept === undefined || id === undefined) continue;
    vars.set(conceptKey(concept), { concept, id, value: textOf(entry['value']) ?? id });
  }
  return vars;
}

/**
 * 把多维接口的行折成 `{ readings }`。
 *
 * 多维响应是对象 `{page,pages,total,source:{name,data:[{variable:[{concept,id,value}],value}]}}`；
 * `variable` 的顺序不稳定，所以按 `concept` 名取。Country / Series / Time 之外的概念
 * 进 reading 的 `dimensions`（保留 concept / id / 标签）。
 *
 * @param body - 响应体。
 * @param params - 规范化后的参数。
 * @param window - 时间窗口。
 * @returns 载荷。
 * @throws DatasetError `upstream-error`（行的形状变了）。
 */
export function parseAdvancedRows(
  body: unknown,
  params: IndicatorParams,
  window: IndicatorWindow,
): IndicatorPayload {
  const page = objectPageOf(body, '多维指标', 'not-covered');
  const sourceNode = page.body['source'];
  const data = isRecord(sourceNode) && Array.isArray(sourceNode['data'])
    ? sourceNode['data']
    : undefined;
  if (data === undefined) {
    throw new DatasetError('upstream-error', 'World Bank 多维指标响应里没有 source.data。');
  }

  const groups = new Map<string, {
    country: NamedRef;
    indicator: NamedRef;
    dimensions: ReadingDimension[];
    points: Array<{ date: string; value: number }>;
  }>();

  for (const raw of data) {
    if (!isRecord(raw)) throw new DatasetError('upstream-error', 'World Bank 多维指标响应里有不是对象的行。');
    const vars = variablesOf(raw['variable']);
    const series = vars.get('series');
    const time = vars.get('time');
    const nonCore = [...vars.values()].filter((one) => {
      const key = conceptKey(one.concept);
      return key !== 'series' && key !== 'time';
    });
    // 多数库的地区维度叫 Country；SNM / CPS / IDD 叫 Admin Region / States / Provinces。
    const region = nonCore.find((one) => conceptKey(one.concept) === 'country') ?? nonCore[0];
    if (region === undefined || series === undefined || time === undefined) {
      throw new DatasetError('upstream-error', 'World Bank 多维指标行缺区域 / Series / Time 维度。');
    }
    const period = periodOfTimeId(time.id, time.value);
    const value = numberOf(raw['value']);
    if (period === undefined || value === undefined) continue;
    if (!inWindow(period, window)) continue;

    const dimensions: ReadingDimension[] = nonCore
      .filter((one) => one !== region)
      .map((one) => ({ concept: one.concept, id: one.id, label: one.value }))
      .sort((left, right) => compareText(left.concept, right.concept) || compareText(left.id, right.id));

    // SNM 的数据行把 Admin Region 的 id 一律写成 "Subnational level data."（实测），
    // 不能拿它分组；单区域请求用调用方的 code，多区域 / all 用名称兜底。
    const singleCountry = params.countries.length === 1 && params.countries[0] !== 'all'
      ? params.countries[0]
      : undefined;
    const regionId = singleCountry
      ?? (/^[A-Za-z0-9._-]+$/.test(region.id) && !region.id.endsWith('.') ? region.id : region.value);
    const key = [regionId, series.id, ...dimensions.map((one) => `${one.concept}\u0001${one.id}`)]
      .join('\u0000');
    let group = groups.get(key);
    if (group === undefined) {
      group = {
        country: { id: regionId, name: region.value },
        indicator: { id: series.id, name: series.value },
        dimensions,
        points: [],
      };
      groups.set(key, group);
    }
    group.points.push({ date: period, value });
  }

  const readings: IndicatorReading[] = [...groups.values()].map((group) => ({
    country: group.country,
    indicator: group.indicator,
    ...(group.dimensions.length === 0 ? {} : { dimensions: group.dimensions }),
    points: group.points
      .sort((left, right) => (ordinalOf(left.date)?.start ?? 0) - (ordinalOf(right.date)?.start ?? 0))
      .slice(-params.limit),
  }));
  readings.sort((left, right) => compareText(left.country.id, right.country.id)
    || compareText(left.indicator.id, right.indicator.id)
    || compareText(
      (left.dimensions ?? []).map((one) => `${one.concept}=${one.id}`).join('|'),
      (right.dimensions ?? []).map((one) => `${one.concept}=${one.id}`).join('|'),
    ));
  return { readings };
}

/**
 * 拼多维数据地址：`/v2/sources/{source}/{concept}/{value}/.../data`。
 *
 * 段顺序不影响结果（实测），这里按调用方给的顺序拼。多值用 `%3B`（分号编码）——
 * 实测 URI 里直接写 `;` 也可以，编码后最稳。
 * @param source - 数据库 id。
 * @param segments - concept 段与值（已转成 URL 段名）。
 * @param page - 页码（从 1 起）。
 * @param perPage - 每页条数。
 * @returns 完整地址。
 */
function advancedUrl(
  source: string,
  segments: readonly (readonly [string, string])[],
  page: number,
  perPage: number,
): string {
  const path = segments
    .map(([concept, value]) => `/${encodeURIComponent(concept)}/${encodeURIComponent(value)}`)
    .join('');
  return `${API_BASE}/sources/${source}${path}/data?format=json&per_page=${perPage}&page=${page}`;
}

/**
 * 多维接口的一次读：一次请求最多 `ADVANCED_ROWS_MAX` 行。
 *
 * `per_page` 直接给上限（不再用 per_page=1 探 total —— 多维请求本身就要 5–7 秒，
 * 多一次探针就撞 8 秒读超时）。`meta.total` 超过上限就报参数错。
 * @param fetch - 出站面。
 * @param params - 规范化后的参数。
 * @param window - 时间窗口。
 * @param segments - concept 段与值。
 * @returns 载荷。
 */
async function readAdvancedOnce(
  fetch: FetchJson,
  params: IndicatorParams,
  window: IndicatorWindow,
  segments: readonly (readonly [string, string])[],
): Promise<IndicatorPayload> {
  const page = objectPageOf(
    await fetchBody(fetch, advancedUrl(params.source, segments, 1, ADVANCED_ROWS_MAX)),
    '多维指标',
    'not-covered',
  );
  if (page.total > ADVANCED_ROWS_MAX) {
    throw new DatasetError(
      'bad-args',
      `这组维度组合有 ${page.total} 行观测，超过多维查询上限 ${ADVANCED_ROWS_MAX}；`
      + '请收窄 dimensions（或减少 time）。',
    );
  }
  if (page.total === 0) return { readings: [] };
  const payload = parseAdvancedRows(page.body, params, window);
  if (JSON.stringify(payload).length > 400_000) {
    throw new DatasetError(
      'bad-args',
      '多维查询的结果载荷过大（超过约 400 KB）；请收窄 dimensions、缩小 from/to 或降低 limit。',
    );
  }
  return payload;
}

/** 一个数据库的维度角色：地区（Country / Admin Region / States …）与额外维度。 */
interface ConceptRoles {
  readonly region?: WbConcept;
  readonly extras: readonly WbConcept[];
}

/**
 * 把 concepts 分成「地区」和「额外维度」。
 *
 * 多数库的地区维度叫 Country；SNM / CPS / IDD / RWR 那几个叫 Admin Region / States /
 * Provinces / Receiving Countries —— 它们同样由 `country` 参数给值。没有 Country 时，
 * 剩下的唯一一个非 Series/Time 维度就当地区。
 * @param concepts - 该库的维度。
 * @returns 地区与额外维度。
 */
function conceptRoles(concepts: readonly WbConcept[]): ConceptRoles {
  const rest = concepts.filter((one) => {
    const key = conceptKey(one.id);
    return key !== 'series' && key !== 'time';
  });
  const named = rest.find((one) => conceptKey(one.id) === 'country');
  if (named !== undefined) return { region: named, extras: rest.filter((one) => one !== named) };
  if (rest.length === 1) return { region: rest[0]!, extras: [] };
  return { extras: rest };
}

/**
 * 按 concepts 校验 dimensions（少了哪个、哪个不存在），全部合法时返回维度角色。
 * @param concepts - 该库的维度。
 * @param params - 规范化后的参数。
 * @returns 维度角色。
 * @throws DatasetError `bad-args`。
 */
function validateDimensions(
  concepts: readonly WbConcept[],
  params: IndicatorParams,
): ConceptRoles {
  const roles = conceptRoles(concepts);
  const extra = roles.extras;
  if (extra.length === 0) {
    if (params.dimensions !== undefined) {
      throw new DatasetError('bad-args', `数据库 ${params.source} 没有额外维度，不要传 dimensions。`);
    }
    return roles;
  }
  const extraKeys = new Set(extra.map((one) => conceptKey(one.id)));
  const unknown = Object.keys(params.dimensions ?? {})
    .filter((name) => !extraKeys.has(conceptKey(name)));
  if (unknown.length > 0) {
    throw new DatasetError(
      'bad-args',
      `数据库 ${params.source} 没有维度 ${unknown.join(' / ')}；它的额外维度是 ${extra.map((one) => one.id).join(' / ')}。`,
    );
  }
  const missing = extra.filter((one) => dimensionValue(params.dimensions, one.id) === undefined);
  if (missing.length > 0) {
    const hint = missing.map((one) => `"${one.id}": "<维度值 id>"`).join('，');
    throw new DatasetError(
      'bad-args',
      `数据库 ${params.source} 还有额外维度 ${missing.map((one) => one.id).join(' / ')}；`
      + `先用 worldbank:dimensions（source=${params.source}）查维度取值，再用 dimensions: { ${hint} } 指定。`,
    );
  }
  return roles;
}

/**
 * 走多维接口读一个数据库。
 *
 * 给了 dimensions 时不先取 concepts：按 `country / series / time / 额外维度` 直接拼
 * URL（省一次请求 —— 多维读本来就接近 8 秒读超时）。上游回 XML 160 时才去查
 * concepts，把「少了哪个维度 / 维度名不对」讲清楚。没给 dimensions 时（从平铺失败
 * 转过来）用已经取到的 concepts 校验并拼段。
 * @param fetch - 出站面。
 * @param params - 规范化后的参数。
 * @param window - 时间窗口。
 * @param listed - 已经取到的维度清单（省一次请求）。
 * @returns 载荷。
 */
async function readAdvancedIndicator(
  fetch: FetchJson,
  params: IndicatorParams,
  window: IndicatorWindow,
  listed?: ConceptList,
): Promise<IndicatorPayload> {
  if (listed === undefined) {
    const segments: (readonly [string, string])[] = [
      ['country', params.countries.join(';')],
      ['series', params.indicators.join(';')],
      ['time', 'all'],
      ...Object.entries(params.dimensions ?? {})
        .map(([name, value]) => [dimensionPath(name), value] as const),
    ];
    try {
      return await readAdvancedOnce(fetch, params, window, segments);
    } catch (error) {
      if (!(error instanceof DatasetError) || error.code !== 'not-covered') throw error;
      const checked = await conceptsOf(fetch, params.source);
      validateDimensions(checked.concepts, params);
      throw error;
    }
  }
  const roles = validateDimensions(listed.concepts, params);
  const segments: (readonly [string, string])[] = listed.concepts.map((concept) => {
    const key = conceptKey(concept.id);
    if (key === 'series') return [conceptPath(concept.id), params.indicators.join(';')] as const;
    if (key === 'time') return [conceptPath(concept.id), 'all'] as const;
    if (roles.region !== undefined && concept.id === roles.region.id) {
      return [conceptPath(concept.id), params.countries.join(';')] as const;
    }
    return [conceptPath(concept.id), dimensionValue(params.dimensions, concept.id) ?? 'all'] as const;
  });
  return readAdvancedOnce(fetch, params, window, segments);
}

/**
 * `worldbank:indicator` 的读路径：3 维库走平铺接口。
 *
 * 不给 `dimensions` 时先按平铺读；上游用 message 120/175 拒绝、且这个库的 concepts
 * 多于 3 个（4 维库）时改走多维接口。给了 `dimensions` 直接走多维。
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
  if (params.dimensions !== undefined) {
    return readAdvancedIndicator(fetch, params, window);
  }
  try {
    return await readFlatIndicator(fetch, params, window);
  } catch (error) {
    if (!(error instanceof WbRejectedError)) throw error;
    let listed: ConceptList;
    try {
      listed = await conceptsOf(fetch, params.source);
    } catch {
      throw error;
    }
    const roles = conceptRoles(listed.concepts);
    if (roles.extras.length === 0 && conceptKey(roles.region?.id ?? '') === 'country') throw error;
    return readAdvancedIndicator(fetch, params, window, listed);
  }
}

/**
 * 走平铺接口（`/v2/country/{country}/indicator/{indicator}`）取全部数据行；
 * 超过上限就报参数错而不是硬拉。
 * @param fetch - 出站面。
 * @param params - 规范化后的参数。
 * @param window - 时间窗口。
 * @returns 载荷。
 */
async function readFlatIndicator(
  fetch: FetchJson,
  params: IndicatorParams,
  window: IndicatorWindow,
): Promise<IndicatorPayload> {
  const { rows } = await everyPage(fetch, indicatorUrl(params, window), '指标', 16, INDICATOR_ROWS_MAX);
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
 * @param maxPages - 本地单次读取的翻页保护，防止响应中的异常页数耗尽出站额度。
 * @param maxRows - 指标观测的行数预算。
 * @returns 第一页的 meta 与合并后的全部行。
 */
async function everyPage(
  fetch: FetchJson,
  url: string,
  what: string,
  maxPages = 16,
  maxRows?: number,
): Promise<{ readonly first: WbPage; readonly rows: readonly unknown[] }> {
  const first = await getPage(fetch, url, what);
  if (maxRows !== undefined && first.total > maxRows) {
    throw new DatasetError('bad-args', `这次查询有 ${first.total} 行观测，超过单次上限 ${maxRows}；请缩小 from/to 或减少指标 / 国家。`);
  }
  if (first.pages > maxPages || first.page !== 1 || first.rows.length > first.total) {
    throw new DatasetError('upstream-error', `World Bank ${what}分页异常或超过 ${maxPages} 页。`);
  }
  const rows: unknown[] = [...first.rows];
  for (let page = 2; page <= first.pages; page += 1) {
    const next = new URL(url);
    next.searchParams.set('page', String(page));
    const part = await getPage(fetch, next.toString(), what);
    if (part.page !== page || part.pages !== first.pages || part.total !== first.total ||
      rows.length + part.rows.length > first.total) {
      throw new DatasetError('upstream-error', `World Bank ${what}续页与第一页不一致。`);
    }
    rows.push(...part.rows);
  }
  if (rows.length !== first.total) throw new DatasetError('upstream-error', `World Bank ${what}返回的行数不完整。`);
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

/** `worldbank:snapshot` 规范化后的参数。 */
export interface SnapshotParams {
  readonly indicator: string;
  readonly source: string;
  readonly year?: string;
}

/**
 * 校验 `worldbank:snapshot` 的参数。
 * @param params - 调用方参数。
 * @returns 规范化后的参数。
 */
export function snapshotParamsOf(params: Readonly<Record<string, unknown>>): SnapshotParams {
  const rawIndicator = params['indicator'];
  if (typeof rawIndicator !== 'string') {
    throw new DatasetError('bad-args', 'indicator 必须是单个 World Bank 指标代码（如 NY.GDP.MKTP.CD）。');
  }
  const indicator = rawIndicator.trim();
  if (indicator === '' || indicator.length > INDICATOR_CODE_MAX || !/^[A-Za-z0-9_.-]+$/.test(indicator)) {
    throw new DatasetError('bad-args', 'indicator 必须是单个 World Bank 指标代码（如 NY.GDP.MKTP.CD）。');
  }
  const rawSource = params['source'];
  const source = rawSource === undefined ? SOURCE_DEFAULT : String(rawSource).trim();
  if (!SOURCE_PATTERN.test(source)) {
    throw new DatasetError('bad-args', 'source 必须是数据库 id（正整数，清单见 worldbank:sources）。');
  }
  const rawYear = params['year'];
  let year: string | undefined;
  if (rawYear !== undefined) {
    const text = typeof rawYear === 'number' ? String(rawYear) : rawYear;
    if (typeof text !== 'string' || !/^\d{4}$/.test(text.trim())) {
      throw new DatasetError('bad-args', 'year 必须是四位年份（如 2024）。');
    }
    year = text.trim();
  }
  return {
    indicator,
    source,
    ...(year === undefined ? {} : { year }),
  };
}

/**
 * 世界银行横截面查询地址。
 * @param params - 规范化后的参数。
 * @returns 不带 `page` 的第一页地址。
 */
export function snapshotUrl(params: SnapshotParams): string {
  const url = new URL(`${API_BASE}/country/all/indicator/${encodeURIComponent(params.indicator)}`);
  url.searchParams.set('format', 'json');
  url.searchParams.set('source', params.source);
  url.searchParams.set('per_page', String(SNAPSHOT_PAGE_SIZE));
  if (params.year === undefined) {
    // mrnev 跳过 null，每个经济体只回最近两个非空观测 —— 横截面不再逐国补取。
    url.searchParams.set('mrnev', '2');
  } else {
    url.searchParams.set('date', params.year);
  }
  return url.toString();
}

/** 一条横截面观测（已经过数值与年度校验）。 */
interface SnapshotObservation {
  readonly id: string;
  readonly name: string;
  readonly date: string;
  readonly value: number;
  readonly indicator: NamedRef | undefined;
}

/** 解析一条上游观测；非年度或空值返回 undefined。 */
function snapshotObservationOf(raw: unknown): SnapshotObservation | undefined {
  if (!isRecord(raw)) throw new DatasetError('upstream-error', 'World Bank 横截面里有不是对象的行。');
  const country = isRecord(raw['country']) ? raw['country'] : undefined;
  const id = textOf(raw['countryiso3code']) ?? (country === undefined ? undefined : textOf(country['id']));
  const date = textOf(raw['date']);
  const value = numberOf(raw['value']);
  if (id === undefined || date === undefined || !/^\d{4}$/.test(date) || value === undefined) return undefined;
  const indicatorNode = isRecord(raw['indicator']) ? raw['indicator'] : undefined;
  const indicatorId = indicatorNode === undefined ? undefined : textOf(indicatorNode['id']);
  const indicatorName = indicatorNode === undefined ? undefined : textOf(indicatorNode['value']);
  const indicator = indicatorId === undefined
    ? undefined
    : { id: indicatorId, name: indicatorName ?? indicatorId };
  return {
    id,
    name: (country === undefined ? undefined : textOf(country['value'])) ?? id,
    date,
    value,
    indicator,
  };
}

/** 读一份横截面的所有页。 */
async function snapshotPages(
  fetch: FetchJson,
  url: string,
  what: string,
): Promise<{ readonly rows: readonly unknown[]; readonly lastUpdated: string | null }> {
  const { first, rows } = await everyPage(fetch, url, what, SNAPSHOT_MAX_PAGES);
  return { rows, lastUpdated: first.lastUpdated };
}

/** 按经济体分组，每个日期只留一条，按日期从新到旧。 */
function observationsByCountry(rows: readonly unknown[]): Map<string, SnapshotObservation[]> {
  const grouped = new Map<string, Map<string, SnapshotObservation>>();
  for (const raw of rows) {
    const observation = snapshotObservationOf(raw);
    if (observation === undefined) continue;
    let byDate = grouped.get(observation.id);
    if (byDate === undefined) {
      byDate = new Map();
      grouped.set(observation.id, byDate);
    }
    if (!byDate.has(observation.date)) byDate.set(observation.date, observation);
  }
  const sorted = new Map<string, SnapshotObservation[]>();
  for (const [id, byDate] of grouped) {
    sorted.set(id, [...byDate.values()].sort((left, right) => right.date.localeCompare(left.date)));
  }
  return sorted;
}

/** 每个经济体只留最新一条。 */
function latestByCountry(rows: readonly unknown[]): Map<string, SnapshotObservation> {
  return new Map(
    [...observationsByCountry(rows)].map(([id, observations]) => [id, observations[0] as SnapshotObservation]),
  );
}

/** 把「本期 / 上一期」两张表折成横截面行。 */
function snapshotRowsOf(
  current: ReadonlyMap<string, SnapshotObservation>,
  previous: ReadonlyMap<string, SnapshotObservation>,
): SnapshotRow[] {
  return [...current.values()]
    .map((observation): SnapshotRow => {
      const before = previous.get(observation.id);
      const hasPrevious = before !== undefined;
      const change = hasPrevious ? observation.value - before.value : null;
      const changePct = hasPrevious && before.value !== 0
        ? (change as number) / Math.abs(before.value) * 100
        : null;
      return {
        id: observation.id,
        name: observation.name,
        value: observation.value,
        date: observation.date,
        previous: hasPrevious ? { value: before.value, date: before.date } : null,
        change,
        changePct,
      };
    })
    .sort((left, right) => left.id.localeCompare(right.id));
}

/**
 * 读一个指标在所有经济体上的最新（或指定年份）横截面。
 * @param fetch - 出站面。
 * @param params - 规范化后的参数。
 * @returns 载荷。
 */
export async function readSnapshot(fetch: FetchJson, params: SnapshotParams): Promise<SnapshotPayload> {
  const url = snapshotUrl(params);
  // 两个年份互不依赖，共用这次读的时限。首年和最新值仍只请求一次。
  const year = Number(params.year);
  const [page, before] = await Promise.all([
    snapshotPages(fetch, url, '指标横截面'),
    year > 1960
      ? snapshotPages(fetch, snapshotUrl({ ...params, year: String(year - 1) }), '指标横截面')
      : undefined,
  ]);
  const { rows: currentRows, lastUpdated } = page;
  const previousRows = before?.rows ?? [];
  let current: ReadonlyMap<string, SnapshotObservation>;
  let previous: ReadonlyMap<string, SnapshotObservation>;
  if (params.year === undefined) {
    const grouped = observationsByCountry(currentRows);
    current = new Map([...grouped].map(([id, observations]) => [id, observations[0] as SnapshotObservation]));
    previous = new Map([...grouped]
      .filter(([, observations]) => observations[1] !== undefined)
      .map(([id, observations]) => [id, observations[1] as SnapshotObservation]));
  } else {
    current = latestByCountry(currentRows);
    previous = latestByCountry(previousRows);
  }
  const rows = snapshotRowsOf(current, previous);
  const reference = [...current.values()].find((one) => one.indicator !== undefined)?.indicator
    ?? { id: params.indicator, name: params.indicator };
  return {
    indicator: reference,
    source: params.source,
    lastUpdated,
    year: params.year ?? null,
    rows,
  };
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
      conceptCount: numberOf(raw['concepts']) ?? 0,
    };
  });
  return { sources };
}

/** `worldbank:dimensions` 规范化后的参数。 */
export interface DimensionsParams {
  readonly source: string;
  readonly dimension?: string;
  readonly limit: number;
  readonly offset: number;
}

/**
 * 校验 `worldbank:dimensions` 的参数。
 * @param params - 调用方参数。
 * @returns 规范化后的参数。
 * @throws DatasetError `bad-args`。
 */
export function dimensionsParamsOf(params: Readonly<Record<string, unknown>>): DimensionsParams {
  const dimension = queryOf(params['dimension'], 'dimension');
  return {
    source: sourceOf(params['source']),
    ...(dimension === undefined ? {} : { dimension }),
    limit: integerOf(params['limit'], 'limit', DIMENSION_LIMIT_MIN, DIMENSION_LIMIT_MAX, DIMENSION_LIMIT_DEFAULT),
    offset: integerOf(params['offset'], 'offset', 0, 1_000_000, 0),
  };
}

/**
 * 读一个数据库的维度，或某个维度的取值表。
 *
 * 取值表没有服务端按名过滤（`search=` 被忽略），所以只能按 `limit` / `offset`
 * 直接翻上游页；`offset` 须为 `limit` 的整数倍。
 * @param fetch - 出站面。
 * @param params - 规范化后的参数。
 * @returns 载荷。
 */
async function readDimensions(fetch: FetchJson, params: DimensionsParams): Promise<DimensionsPayload> {
  const listed = await conceptsOf(fetch, params.source);
  const concepts = listed.concepts.map((one) => one.id);
  if (params.dimension === undefined) {
    return {
      source: listed.source,
      concepts,
      total: 0,
      matched: 0,
      offset: params.offset,
      limit: params.limit,
      values: [],
    };
  }
  const wanted = listed.concepts.find((one) => conceptKey(one.id) === conceptKey(params.dimension as string));
  if (wanted === undefined) {
    throw new DatasetError(
      'bad-args',
      `数据库 ${params.source} 没有维度「${params.dimension}」；它有：${concepts.join(' / ')}。`,
    );
  }
  if (params.offset % params.limit !== 0) {
    throw new DatasetError('bad-args', 'offset 必须是 limit 的整数倍。');
  }
  const url = new URL(`${API_BASE}/sources/${params.source}/${encodeURIComponent(conceptPath(wanted.id))}/data`);
  url.searchParams.set('format', 'json');
  url.searchParams.set('per_page', String(params.limit));
  url.searchParams.set('page', String(params.offset / params.limit + 1));
  const page = objectPageOf(await fetchBody(fetch, url.toString()), '维度取值', 'bad-args');
  const sourceNode = Array.isArray(page.body['source']) ? page.body['source'][0] : undefined;
  const conceptNode = isRecord(sourceNode) && Array.isArray(sourceNode['concept'])
    ? sourceNode['concept'][0]
    : undefined;
  const variable = isRecord(conceptNode) && Array.isArray(conceptNode['variable'])
    ? conceptNode['variable']
    : [];
  const values: DimensionValueInfo[] = variable.map((raw) => {
    if (!isRecord(raw)) throw new DatasetError('upstream-error', 'World Bank 维度取值里有不是对象的行。');
    const id = textOf(raw['id']);
    if (id === undefined) throw new DatasetError('upstream-error', 'World Bank 维度取值行缺 id。');
    return { id, name: textOf(raw['value']) ?? id };
  });
  return {
    source: listed.source,
    concepts,
    dimension: wanted.id,
    total: page.total,
    matched: page.total,
    offset: params.offset,
    limit: params.limit,
    values,
  };
}

/** Open Data dataset 的构造选项（测试注入出站与时钟）。 */
export interface WorldbankOpenDataOptions {
  readonly fetch?: FetchJson;
  readonly now?: () => Date;
}

/**
 * 造 Open Data API 的六个 dataset（指标序列 / 指标目录 / 国家 / 数据库 / 维度取值 / 横截面）。
 * @param options - 出站与时钟可注入（测试）。
 * @returns 六个只读 dataset。
 */
export function worldbankOpenDatasets(
  options: WorldbankOpenDataOptions = {},
): readonly DatasetProvider[] {
  const now = options.now ?? ((): Date => new Date());

  const indicator: DatasetProvider = {
    id: INDICATOR_DATASET,
    title: { zh: 'World Bank 指标数据', en: 'World Bank indicator data' },
    description: {
      zh: '按指标与国家 / 地区取年 / 季 / 月观测；WDI、GEM 等走平铺接口，IDS 等 4 维库用 dimensions 选维度',
      en: 'Annual, quarterly and monthly observations by indicator and country/area; flat for WDI/GEM and dimension-filtered for IDS and other 4-dimension databases',
    },
    minIntervalMs: INDICATOR_INTERVAL_MS,
    cacheTtlMs: INDICATOR_INTERVAL_MS,
    readTimeoutMs: INDICATOR_READ_TIMEOUT_MS,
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
      dimensions: {
        type: 'object',
        description: '4 维库的额外维度过滤，如 { "counterpartArea": "730" } 或 { "classification": "CD" }；'
          + '键见 worldbank:dimensions，值可多个用 ; 分隔或 all。3 维库不要传',
      },
    },
    async read(ctx) {
      const params = indicatorParamsOf(ctx.params);
      const window = indicatorWindowOf(params, now());
      return readIndicator(fetchFor(ctx, options.fetch), params, window);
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
    readTimeoutMs: CATALOG_READ_TIMEOUT_MS,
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
      return readCatalog(fetchFor(ctx, options.fetch), params);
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
      return readCountries(fetchFor(ctx, options.fetch), params);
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
      return readSources(fetchFor(ctx, options.fetch));
    },
  };

  const dimensions: DatasetProvider = {
    id: DIMENSIONS_DATASET,
    title: { zh: 'World Bank 维度取值', en: 'World Bank dimension values' },
    description: {
      zh: '一个数据库的维度清单；给 dimension 时列出该维度的取值（4 维库的 dimensions 参数就靠它找 id）',
      en: 'The dimensions of a database; give dimension to list its values (the ids used by dimensions on 4-dimension databases)',
    },
    minIntervalMs: META_INTERVAL_MS,
    cacheTtlMs: META_INTERVAL_MS,
    readTimeoutMs: DIMENSION_READ_TIMEOUT_MS,
    params: {
      source: {
        type: 'string',
        description: `数据库 id（见 worldbank:sources），缺省 ${SOURCE_DEFAULT} = World Development Indicators`,
      },
      dimension: {
        type: 'string',
        description: '维度名（如 Counterpart-Area / classification / sector / version；大小写不敏感）；不给时只列维度清单',
      },
      limit: {
        type: 'integer',
        minimum: DIMENSION_LIMIT_MIN,
        maximum: DIMENSION_LIMIT_MAX,
        description: `每页取值条数，缺省 ${DIMENSION_LIMIT_DEFAULT}`,
      },
      offset: { type: 'integer', minimum: 0, description: '偏移；须为 limit 的整数倍' },
    },
    async read(ctx) {
      const params = dimensionsParamsOf(ctx.params);
      return readDimensions(fetchFor(ctx, options.fetch), params);
    },
  };

  const snapshot: DatasetProvider = {
    id: SNAPSHOT_DATASET,
    title: { zh: 'World Bank 全球横截面', en: 'World Bank global snapshot' },
    description: {
      zh: '一个指标在全球所有经济体上的最新观测与上一期变化；可指定年份，按国家 / 聚合码取行',
      en: 'Latest observation and prior-period change for one indicator across every economy; optional year, keyed by country or aggregate code',
    },
    minIntervalMs: SNAPSHOT_INTERVAL_MS,
    cacheTtlMs: SNAPSHOT_INTERVAL_MS,
    readTimeoutMs: INDICATOR_READ_TIMEOUT_MS,
    params: {
      indicator: {
        type: 'string',
        description: '单个 World Bank 指标代码（如 NY.GDP.MKTP.CD）',
      },
      source: {
        type: 'string',
        description: `数据库 id（见 worldbank:sources），缺省 ${SOURCE_DEFAULT} = World Development Indicators`,
      },
      year: {
        type: 'string',
        description: '四位年份；省略时每个经济体各取最新非空观测，给了则固定年份并与上一年比较',
      },
    },
    async read(ctx) {
      const params = snapshotParamsOf(ctx.params);
      return readSnapshot(fetchFor(ctx, options.fetch), params);
    },
  };

  return [indicator, indicators, countries, sources, dimensions, snapshot];
}
