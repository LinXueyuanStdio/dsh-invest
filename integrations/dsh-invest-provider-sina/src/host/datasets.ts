/**
 * 新浪全球行情 → `sina:global`。
 *
 * 上游是 `var hq_str_<symbol>="f0,f1,…";` 形式的 GBK 文本。本包**只读数值字段**：
 * 中文名在 UTF-8 解码后必然乱码，而这份 dataset 的消费者（行情卡）本来就按
 * `id` 自己写标签。
 *
 * 解析按**资产类型**分派，不按「第几列是收盘」猜：上证指数、港股/美股指数、
 * 韩国/日经、国际期货四种行的列序完全不同，混成一条规则一定会把某个字段读成
 * 另一个字段（参考插件也是按这四类分开映射的）。
 *
 * @module dsh-invest-provider-sina/host/datasets
 */

import type { DatasetProvider, DatasetReadContext, EgressPort } from 'dsh-invest';
import {
  GLOBAL_ASSETS,
  GLOBAL_CACHE_TTL_MS,
  GLOBAL_MAX_BYTES,
  GLOBAL_MIN_INTERVAL_MS,
  SINA_COMPONENT_URL,
  SINA_GLOBAL_DATASET,
  SINA_INDEX_CONSTITUENTS_DATASET,
  SINA_QUOTES_URL,
  SINA_REFERER,
  USER_AGENT,
  type GlobalAsset,
  type GlobalAssetId,
  type GlobalPayload,
  type GlobalQuote,
  type SinaConstituentRow,
  type SinaIndexConstituentsPayload,
} from '../shared/datasets.ts';

/** 失败原因；`code` 会被 `datasetErrorOf` 折成客户端错误码。 */
export class DatasetError extends Error {
  readonly code: 'bad-args' | 'not-covered' | 'rate-limited' | 'upstream-error';

  constructor(code: 'bad-args' | 'not-covered' | 'rate-limited' | 'upstream-error', message: string) {
    super(message);
    this.name = 'DatasetError';
    this.code = code;
  }
}

/** 有限数（上游把所有数值都给成字符串）。 */
function numberOf(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const text = value.trim();
  if (text === '') return undefined;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** 正数；价格/昨收不可能是 0 或负数。 */
function positiveOf(value: string | undefined): number | undefined {
  const parsed = numberOf(value);
  return parsed !== undefined && parsed > 0 ? parsed : undefined;
}

/** 保留 6 位小数；上游有的字段给 4 位、有的给 2 位，统一成可比较的数。 */
function rounded(value: number): number {
  return Number(value.toFixed(6));
}

/**
 * 解 JavaScript 字符串字面量里的转义。
 *
 * 上游值里可能带 `\"` / `\\`；直接 `JSON.parse` 一次性还原，失败就按原文用。
 * @param value - 引号之间的原文。
 * @returns 解码后的文本。
 */
function decodeJavascriptString(value: string): string {
  try {
    return JSON.parse(`"${value}"`) as string;
  } catch {
    return value;
  }
}

/** 一行 `var hq_str_x="…";`。 */
const ASSIGNMENT = /var\s+hq_str_([A-Za-z0-9_]+)="((?:\\.|[^"])*)";?/g;

/**
 * 把响应文本拆成 `symbol → 字段数组`。
 * @param body - 上游文本。
 * @returns 每个 symbol 的逗号分隔字段；没有可识别行时为空表。
 */
export function parseAssignments(body: string): ReadonlyMap<string, readonly string[]> {
  const rows = new Map<string, readonly string[]>();
  for (const match of body.matchAll(ASSIGNMENT)) {
    const symbol = match[1];
    const raw = match[2];
    if (symbol === undefined || raw === undefined) continue;
    rows.set(symbol, decodeJavascriptString(raw).split(','));
  }
  return rows;
}

/** 拼行情时间；两段都空时省略。 */
function marketTimeOf(date: string | undefined, time: string | undefined): string | undefined {
  const parts = [date, time]
    .map((one) => one?.trim() ?? '')
    .filter((one) => one !== '');
  return parts.length === 0 ? undefined : parts.join(' ');
}

/**
 * 从「价格 + 涨跌」推昨收；价格或涨跌缺失时给 `null`。
 * @param price - 最新价。
 * @param change - 涨跌额。
 * @returns 昨收，或 `null`。
 */
function previousCloseOf(price: number, change: number | undefined): number | null {
  if (change === undefined) return null;
  const previous = rounded(price - change);
  return previous > 0 ? previous : null;
}

/**
 * 解析一行行情。
 *
 * 四类行的列序来自上游（2026-11-18 的实测）：
 *  · 上证：`name, open, prevClose, price, high, low, … , date, time`；
 *  · 恒生/纳指：`name, price, change, changePct`；
 *  · 韩综/日经：`name, price, change, changePct, … , date, time, open, prevClose, high, low`；
 *  · 国际期货：`price, …, high, low, time, prevClose, open, …, date, name`。
 * @param id - 资产 id。
 * @param fields - 逗号分隔字段。
 * @returns 行情；关键字段缺失/非数时 undefined（由调用方记为 unavailable）。
 */
export function parseQuote(id: GlobalAssetId, fields: readonly string[]): GlobalQuote | undefined {
  if (id === 'sse') {
    const price = positiveOf(fields[3]);
    const previousClose = positiveOf(fields[2]);
    if (price === undefined || previousClose === undefined) return undefined;
    const change = rounded(price - previousClose);
    const marketTime = marketTimeOf(fields[30], fields[31]);
    return {
      id,
      price,
      previousClose,
      open: positiveOf(fields[1]) ?? null,
      high: positiveOf(fields[4]) ?? null,
      low: positiveOf(fields[5]) ?? null,
      change,
      changePct: rounded(change / previousClose * 100),
      ...(marketTime === undefined ? {} : { marketTime }),
    };
  }

  if (id === 'hangSeng' || id === 'nasdaq') {
    const price = positiveOf(fields[1]);
    const change = numberOf(fields[2]);
    const changePct = numberOf(fields[3]);
    if (price === undefined || change === undefined || changePct === undefined) return undefined;
    return {
      id,
      price,
      previousClose: previousCloseOf(price, change),
      open: null,
      high: null,
      low: null,
      change: rounded(change),
      changePct: rounded(changePct),
    };
  }

  if (id === 'kospi' || id === 'nikkei') {
    const price = positiveOf(fields[1]);
    const change = numberOf(fields[2]);
    const changePct = numberOf(fields[3]);
    if (price === undefined || change === undefined || changePct === undefined) return undefined;
    const marketTime = marketTimeOf(fields[6], fields[7]);
    return {
      id,
      price,
      previousClose: positiveOf(fields[9]) ?? previousCloseOf(price, change),
      open: positiveOf(fields[8]) ?? null,
      high: positiveOf(fields[10]) ?? null,
      low: positiveOf(fields[11]) ?? null,
      change: rounded(change),
      changePct: rounded(changePct),
      ...(marketTime === undefined ? {} : { marketTime }),
    };
  }

  const price = positiveOf(fields[0]);
  const previousClose = positiveOf(fields[7]);
  if (price === undefined || previousClose === undefined) return undefined;
  const change = rounded(price - previousClose);
  const marketTime = marketTimeOf(fields[12], fields[6]);
  return {
    id,
    price,
    previousClose,
    open: positiveOf(fields[8]) ?? null,
    high: positiveOf(fields[4]) ?? null,
    low: positiveOf(fields[5]) ?? null,
    change,
    changePct: rounded(change / previousClose * 100),
    ...(marketTime === undefined ? {} : { marketTime }),
  };
}

/**
 * 解析整份响应。
 *
 * 一个资产解析失败只记进 `unavailable`，不拖垮其余行；**全部**失败才当上游结构
 * 变了（抛 `upstream-error`）—— 那和「今天没有行情」不是一回事。
 * @param body - 上游响应体。
 * @param assets - 资产表（测试可换）。
 * @returns 行情 + 不可用资产。
 * @throws DatasetError 响应不是文本、没有可识别行、或所有资产都解析失败。
 */
export function parseGlobalPayload(
  body: unknown,
  assets: readonly GlobalAsset[] = GLOBAL_ASSETS,
): GlobalPayload {
  if (typeof body !== 'string') {
    throw new DatasetError('upstream-error', '新浪全球行情响应不是文本。');
  }
  const rows = parseAssignments(body);
  if (rows.size === 0) {
    throw new DatasetError('upstream-error', '新浪全球行情响应里没有 hq_str 行。');
  }

  const quotes: GlobalQuote[] = [];
  const unavailable: GlobalAssetId[] = [];
  for (const asset of assets) {
    const fields = rows.get(asset.symbol);
    const quote = fields === undefined ? undefined : parseQuote(asset.id, fields);
    if (quote === undefined) {
      unavailable.push(asset.id);
    } else {
      quotes.push(quote);
    }
  }
  if (quotes.length === 0) {
    throw new DatasetError('upstream-error', '新浪全球行情没有一行能解析，接口可能已变。');
  }
  return { quotes, unavailable };
}

/**
 * 校验参数：这个 dataset 没有参数。
 * @param params - 调用方参数（已过 `canonicalParams`）。
 * @throws DatasetError `bad-args`。
 */
export function paramsOf(params: Readonly<Record<string, unknown>>): void {
  const keys = Object.keys(params);
  if (keys.length > 0) {
    throw new DatasetError('bad-args', `sina:global 不接受参数（收到 ${keys.join(', ')}）。`);
  }
}

/** 出站 URL。 */
export function sinaGlobalUrl(assets: readonly GlobalAsset[] = GLOBAL_ASSETS): string {
  return `${SINA_QUOTES_URL}${assets.map((one) => one.symbol).join(',')}`;
}

/** classifyError 只交核心认识的三分类；`bad-args` 交给结构化分类。 */
function classifyDatasetError(error: unknown): 'not-covered' | 'rate-limited' | 'upstream-error' | undefined {
  if (!(error instanceof DatasetError)) return undefined;
  return error.code === 'bad-args' ? undefined : error.code;
}

/** 造 dataset 的可注入面（测试用；生产用缺省值）。 */
export interface DatasetOptions {
  /** 出站可注入（测试）。 */
  readonly fetch?: EgressPort['fetchJson'];
}

/**
 * 造 `sina:global`。
 *
 * `minIntervalMs` 取 10s：参考插件的全球行情卡就是这个节奏；核心地板是 5s，
 * 这里显式声明是为了让 `/datasets` 的投影可读，而不是靠默认值。
 * @param options - 出站注入（测试）。
 * @returns 单元素 dataset 列表。
 */
export function sinaDatasets(options: DatasetOptions = {}): readonly DatasetProvider[] {
  const dataset: DatasetProvider = {
    id: SINA_GLOBAL_DATASET,
    title: { zh: '全球行情', en: 'Global quotes' },
    description: {
      zh: '上证 / 恒生 / 纳指 / 韩综 / 日经 / 布伦特 / 纽约金（新浪财经）',
      en: 'SSE, Hang Seng, Nasdaq, KOSPI, Nikkei, Brent and New York gold (Sina Finance)',
    },
    minIntervalMs: GLOBAL_MIN_INTERVAL_MS,
    cacheTtlMs: GLOBAL_CACHE_TTL_MS,
    maxBytes: GLOBAL_MAX_BYTES,
    classifyError: classifyDatasetError,
    async read(ctx: DatasetReadContext): Promise<GlobalPayload> {
      paramsOf(ctx.params);
      const url = sinaGlobalUrl();
      let response: { readonly status: number; readonly body: unknown };
      const init = {
        headers: {
          referer: SINA_REFERER,
          'user-agent': USER_AGENT,
        },
      };
      try {
        response = options.fetch === undefined
          ? await ctx.port.fetchJson(url, init)
          : await options.fetch(url, init);
      } catch (error) {
        throw new DatasetError(
          'upstream-error',
          `新浪全球行情请求失败：${error instanceof Error ? error.message : String(error)}`,
        );
      }
      if (response.status < 200 || response.status >= 300) {
        throw new DatasetError('upstream-error', `新浪全球行情返回 HTTP ${response.status}。`);
      }
      const payload = parseGlobalPayload(response.body);
      /*
       * 全部不可用已经在上面的解析里折成 upstream-error；这里是「部分可用」，
       * 原样交给卡片：它按 unavailable 画灰行，而不是把整张卡说成失败。
       */
      return payload;
    },
  };
  return [dataset, indexConstituents()];
}

/** 成分页最大页数；超过就 not-covered（不截断），大指数交给东财/交易所。 */
const MAX_COMPONENT_PAGES = 12;

/** 一页 40 行；四路并发足以在 8s 读超时内跑完 12 页。 */
const COMPONENT_CONCURRENCY = 4;

/** 解码一页 GBK HTML。 */
function decodeGbk(bytes: Uint8Array): string {
  return new TextDecoder('gbk').decode(bytes);
}

/** 解析一页的成分行。 */
export function parseComponentPage(html: string): {
  readonly rows: SinaConstituentRow[];
  readonly pages: number | undefined;
} {
  const rows: SinaConstituentRow[] = [];
  const seen = new Set<string>();
  const patterns = [
    /<td><div align="center">(\d{6})<\/div><\/td>\s*<td><div align="center"><a[^>]*>([^<]+)<\/a><\/div><\/td>\s*<td><div align="center">([^<]*)<\/div><\/td>/g,
    /<td><div align="center">(\d{6})<\/div><\/td>\s*<td><div align="center">([^<]*)<\/td>\s*<td><div align="center">([^<]*)<\/td>/g,
  ];
  for (const pattern of patterns) {
    for (const match of html.matchAll(pattern)) {
      const code = match[1];
      const name = match[2]?.trim();
      const includedAt = match[3]?.trim();
      if (code === undefined || name === undefined || name === '' || seen.has(code)) continue;
      seen.add(code);
      rows.push({
        code,
        name,
        ...(includedAt !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(includedAt) ? { includedAt } : {}),
      });
    }
  }
  const pages = /共(\d+)页/.exec(html)?.[1];
  return { rows, pages: pages === undefined ? undefined : Number(pages) };
}

/** 一页的成分 URL。 */
function componentUrl(index: string, page: number): string {
  return `${SINA_COMPONENT_URL}?page=${page}&indexid=${index}`;
}

/** 取一页的 GBK 字节。 */
async function fetchComponentPage(
  port: EgressPort,
  index: string,
  page: number,
): Promise<string> {
  let response: Awaited<ReturnType<EgressPort['fetchJson']>>;
  try {
    response = await port.fetchJson(componentUrl(index, page), {
      binary: true,
      headers: { 'user-agent': USER_AGENT, referer: SINA_REFERER },
    });
  } catch (error) {
    throw new DatasetError(
      'upstream-error',
      `新浪成分页请求失败：${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (response.status === 404 || response.status === 410) {
    throw new DatasetError('not-covered', '新浪没有这个指数的成分页。');
  }
  if (response.status === 429) {
    throw new DatasetError('rate-limited', '新浪成分页被限速（HTTP 429）。');
  }
  if (response.status < 200 || response.status >= 300) {
    throw new DatasetError('upstream-error', `新浪成分页返回 HTTP ${response.status}。`);
  }
  if (!(response.bytes instanceof Uint8Array) || response.bytes.byteLength === 0) {
    throw new DatasetError('upstream-error', '新浪成分页没有返回字节。');
  }
  return decodeGbk(response.bytes);
}

/** 并发跑一组任务，结果按输入顺序返回；任一失败即抛。 */
async function mapLimited<T, R>(
  items: readonly T[],
  limit: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const output = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const at = next++;
      output[at] = await run(items[at]!);
    }
  });
  await Promise.all(workers);
  return output;
}

/** 造 `sina:index-constituents`。 */
function indexConstituents(): DatasetProvider {
  return {
    id: SINA_INDEX_CONSTITUENTS_DATASET,
    title: { zh: '指数成分（新浪回退）', en: 'Index constituents (Sina fallback)' },
    description: {
      zh: '新浪 GBK 成分页；最多 12 页，大指数返回 not-covered',
      en: 'Sina GBK constituent pages; max 12 pages, large indices are not-covered',
    },
    minIntervalMs: 60_000,
    cacheTtlMs: 600_000,
    classifyError: classifyDatasetError,
    params: { index: { type: 'string', description: '6 位指数代码，如 000300' } },
    async read(ctx) {
      const raw = ctx.params['index'];
      const index = typeof raw === 'string' ? raw.trim() : '';
      if (!/^\d{6}$/.test(index)) {
        throw new DatasetError('bad-args', 'index 必须是 6 位指数代码。');
      }
      const first = parseComponentPage(await fetchComponentPage(ctx.port, index, 1));
      if (first.pages === undefined && first.rows.length === 0) {
        throw new DatasetError('not-covered', '新浪没有这个指数的成分页。');
      }
      const pages = first.pages ?? 1;
      if (pages > MAX_COMPONENT_PAGES) {
        throw new DatasetError(
          'not-covered',
          `新浪成分页共 ${pages} 页，超过 ${MAX_COMPONENT_PAGES} 页上限；这个指数不由此来源覆盖。`,
        );
      }
      const rest = pages <= 1
        ? []
        : await mapLimited(
          Array.from({ length: pages - 1 }, (_, at) => at + 2),
          COMPONENT_CONCURRENCY,
          (page) => fetchComponentPage(ctx.port, index, page),
        );
      const rows = [...first.rows];
      for (const html of rest) rows.push(...parseComponentPage(html).rows);
      // 跨页去重（新浪有重复行会挤掉别的成分）。
      const seen = new Set<string>();
      const unique: SinaConstituentRow[] = [];
      for (const row of rows) {
        if (seen.has(row.code)) continue;
        seen.add(row.code);
        unique.push(row);
      }
      return { index, rows: unique } satisfies SinaIndexConstituentsPayload;
    },
  };
}
