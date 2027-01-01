/**
 * 中证/国证官方文件 → dataset。
 *
 * 两个上游都是「下载一份 Excel」：中证是 BIFF8 `.xls`（成分 + 权重 + 估值三份），
 * 国证是 OOXML `.xlsx`（成分带权重）。`EgressPort.fetchJson({ binary: true })`
 * 拿原始字节，SheetJS 只在这一层出现；不把解析器泄漏到其它包。
 *
 * 失败语义：
 *  - 404/410 → `not-covered`（这个指数不在该家覆盖范围）
 *  - 429 → `rate-limited`
 *  - 文件在、但表头/字段变了 → `upstream-error`（绝不截断成“部分成分”）
 *  - 空表 → 合法空表
 *
 * @module dsh-invest-provider-cnindex/host/datasets
 */

import type { DatasetProvider, EgressPort, LocalizedText } from 'dsh-invest';
import { valuationOf } from './valuation.ts';
import * as XLSX from 'dsh-invest-shared';
import {
  CNI_CONSTITUENTS_DATASET,
  CSI_CONSTITUENTS_DATASET,
  INDEX_VALUATION_DATASET,
  isIndexCode,
  numberOf,
  officialDate,
  type ConstituentRow,
  type ConstituentsPayload,
  type IndexValuationPayload,
} from '../shared/datasets.ts';

/** 出站 UA（官方文件站更喜欢带 UA 的请求）。 */
const UA = 'dsh-invest-provider-cnindex/0.1 (+https://github.com/LinXueyuanStdio/dsh-invest)';

/** 官方文件域名内的来源页。 */
const CSI_REFERER = 'https://www.csindex.com.cn/';
const CNI_REFERER = 'https://www.cnindex.com.cn/';

/** 成分/权重/估值都是日频快照，6h 足够；下限 1h 避免页面反复打开时重复下载。 */
const SNAPSHOT_MIN_INTERVAL_MS = 3_600_000;
const SNAPSHOT_CACHE_TTL_MS = 21_600_000;

/** 本包认识的失败码。 */
type FailureCode = 'bad-args' | 'not-covered' | 'rate-limited' | 'upstream-error';

/** 带分类的失败；核心的 `datasetErrorOf` 按 `.code` 认。 */
export class OfficialError extends Error {
  readonly code: FailureCode;

  constructor(code: FailureCode, message: string) {
    super(message);
    this.name = 'OfficialError';
    this.code = code;
  }
}

/** `classifyError` 只负责把错误码交给核心；bad-args 交给结构化分类。 */
function classify(error: unknown): 'not-covered' | 'rate-limited' | 'upstream-error' | undefined {
  if (!(error instanceof OfficialError)) return undefined;
  return error.code === 'bad-args' ? undefined : error.code;
}

/** 失败码 → 一句话；不把 URL/查询串写进消息。 */
function failureOf(status: number, what: string): OfficialError | undefined {
  if (status === 404 || status === 410) return new OfficialError('not-covered', `${what}没有这个指数的文件。`);
  if (status === 429) return new OfficialError('rate-limited', `${what}被上游限速（HTTP 429）。`);
  if (status < 200 || status >= 300) {
    return new OfficialError('upstream-error', `${what}返回 HTTP ${status}。`);
  }
  return undefined;
}

/**
 * 下载一份官方文件，只要字节。
 * @param port - 出站面。
 * @param url - 文件 URL。
 * @param what - 诊断名。
 * @param referer - 来源页。
 * @returns 原始字节。
 */
async function fetchBytes(
  port: EgressPort,
  url: string,
  what: string,
  referer: string,
): Promise<Uint8Array> {
  let response: Awaited<ReturnType<EgressPort['fetchJson']>>;
  try {
    response = await port.fetchJson(url, {
      binary: true,
      headers: { 'user-agent': UA, referer },
    });
  } catch (error) {
    throw new OfficialError(
      'upstream-error',
      `${what}请求失败：${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const failure = failureOf(response.status, what);
  if (failure !== undefined) throw failure;
  if (!(response.bytes instanceof Uint8Array) || response.bytes.byteLength === 0) {
    throw new OfficialError('upstream-error', `${what}没有返回文件字节。`);
  }
  return response.bytes;
}

/** 一张表的行；键是官方表头原文。 */
type SheetRow = Record<string, unknown>;

/** 读取工作簿第一张表；结构坏时抛 upstream-error。 */
function readSheet(bytes: Uint8Array, what: string, required: readonly (readonly string[])[]): SheetRow[] {
  // SheetJS 会将任意文本或短字节串当作只有表头的 CSV，不能据此推断指数没有数据。
  const xls = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  const xlsx = [0x50, 0x4b, 0x03, 0x04];
  if (![xls, xlsx].some(signature => signature.every((byte, i) => bytes[i] === byte))) {
    throw new OfficialError('upstream-error', `${what}不是官方 xls 或 xlsx 工作簿。`);
  }
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(bytes, { type: 'array' });
  } catch (error) {
    throw new OfficialError(
      'upstream-error',
      `${what}不是可解析的 Excel：${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const name = workbook.SheetNames[0];
  const sheet = name === undefined ? undefined : workbook.Sheets[name];
  if (sheet === undefined) throw new OfficialError('upstream-error', `${what}没有工作表。`);
  try {
    const rows = XLSX.utils.sheet_to_json<SheetRow>(sheet, { defval: null, raw: true });
    // 空工作表与只有正确表头的空名单必须分开。后者不需要再下载权重。
    const headers = rows.length ? Object.keys(rows[0]!) :
      XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1 })[0]?.map(String) ?? [];
    for (const columns of required) {
      if (!headers.some(key => columns.some(column => matchesColumn(key, column)))) {
        throw new OfficialError('upstream-error', `${what}缺少${columns[0]}列。`);
      }
    }
    return rows;
  } catch (error) {
    throw new OfficialError(
      'upstream-error',
      `${what}工作表读取失败：${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * 按优先级找列。
 *
 * 官方表里同时有 `指数代码` 与 `成份券代码`、`指数名称` 与 `成份券名称`；只按
 * 子串 `代码/名称` 取会先拿到指数自己的代码。所以调用方必须给从具体到宽泛的候选。
 */
function field(row: SheetRow, needles: readonly string[]): unknown {
  for (const needle of needles) {
    for (const [key, value] of Object.entries(row)) {
      if (matchesColumn(key, needle)) return value;
    }
  }
  return undefined;
}

function matchesColumn(key: string, needle: string): boolean {
  const text = key.replace(/\s+/g, '');
  if (['代码', '名称', '简称'].includes(needle) && text.includes('指数')) return false;
  return text.includes(needle);
}

/** 代码列（先具体后宽泛）。 */
const CODE_COLUMNS = ['成份券代码', '样本代码', '证券代码', '代码'] as const;
/** 名称列。 */
const NAME_COLUMNS = ['成份券名称', '样本简称', '证券简称', '名称', '简称'] as const;
/** 指数代码列。 */
const INDEX_CODE_COLUMNS = ['指数代码', '代码'] as const;

/** 行 → 成分。 */
function constituentsOf(
  rows: readonly SheetRow[],
  what: string,
  weightsByCode: ReadonlyMap<string, number> = new Map(),
): { asOf: string | undefined; rows: ConstituentRow[] } {
  if (rows.length === 0) return { asOf: undefined, rows: [] };
  const out: ConstituentRow[] = [];
  let asOf: string | undefined;
  for (const row of rows) {
    const rawCode = field(row, CODE_COLUMNS);
    const code = typeof rawCode === 'number' ? String(rawCode).padStart(6, '0') : String(rawCode ?? '').trim();
    const name = String(field(row, NAME_COLUMNS) ?? '').trim();
    if (!/^\d{6}$/.test(code) || name === '') continue;
    const date = officialDate(field(row, ['日期']));
    if (asOf === undefined && date !== undefined) asOf = date;
    const exchange = String(field(row, ['交易所']) ?? '').trim();
    const weight = weightsByCode.get(code);
    out.push({
      code,
      name,
      ...(exchange === '' ? {} : { exchange }),
      ...(weight === undefined ? {} : { weightPercent: weight }),
    });
  }
  if (out.length === 0) throw new OfficialError('upstream-error', `${what}没有任何有效成分行。`);
  return { asOf, rows: out };
}

/** 权重文件 → code → 百分数。 */
function weightsOf(rows: readonly SheetRow[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const row of rows) {
    const rawCode = field(row, CODE_COLUMNS);
    const code = typeof rawCode === 'number' ? String(rawCode).padStart(6, '0') : String(rawCode ?? '').trim();
    const weight = numberOf(field(row, ['权重']));
    if (/^\d{6}$/.test(code) && weight !== undefined) out.set(code, weight);
  }
  return out;
}

/** 中证文件 URL。 */
function csiUrl(kind: 'cons' | 'closeweight' | 'indicator', index: string): string {
  return 'https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/'
    + `${kind}/${index}${kind}.xls`;
}

/** 国证文件 URL。 */
function cniUrl(index: string): string {
  return `https://www.cnindex.com.cn/sample-detail/download-history?indexcode=${index}`;
}

/** 参数里的 6 位指数代码。 */
function indexOf(params: Readonly<Record<string, unknown>>, what: string): string {
  const raw = params['index'];
  const index = typeof raw === 'string' ? raw.trim() : '';
  if (!isIndexCode(index)) {
    throw new OfficialError('bad-args', `${what} 的 index 必须是 6 位指数代码。`);
  }
  return index;
}

/** 一个快照 provider 的公共声明。 */
function baseOf(
  id: string,
  title: LocalizedText,
  description: LocalizedText,
): Pick<DatasetProvider, 'id' | 'title' | 'description' | 'minIntervalMs' | 'cacheTtlMs' | 'classifyError'> {
  return {
    id,
    title,
    description,
    minIntervalMs: SNAPSHOT_MIN_INTERVAL_MS,
    cacheTtlMs: SNAPSHOT_CACHE_TTL_MS,
    classifyError: classify,
  };
}

/** `cnindex:csi-constituents`。 */
function csiConstituents(): DatasetProvider {
  return {
    ...baseOf(
      CSI_CONSTITUENTS_DATASET,
      { zh: '中证指数成分', en: 'CSI index constituents' },
      { zh: '中证官方 cons + closeweight 文件（含权重）', en: 'Official CSI cons + closeweight files with weights' },
    ),
    params: { index: { type: 'string', description: '6 位指数代码，如 000300' } },
    async read(ctx) {
      const index = indexOf(ctx.params, 'cnindex:csi-constituents');
      ctx.signal.throwIfAborted();
      const cons = readSheet(
        await fetchBytes(ctx.port, csiUrl('cons', index), '中证成分文件', CSI_REFERER),
        '中证成分文件', [CODE_COLUMNS, NAME_COLUMNS],
      );
      if (!cons.length) return { index, asOf: '', source: 'csi', rows: [] } satisfies ConstituentsPayload;
      ctx.signal.throwIfAborted();
      // 权重文件不是必需：拿不到时仍返回名单（weightPercent 缺席），不把整份成分拖垮。
      let weights = new Map<string, number>();
      try {
        const weightRows = readSheet(
          await fetchBytes(ctx.port, csiUrl('closeweight', index), '中证权重文件', CSI_REFERER),
          '中证权重文件', [CODE_COLUMNS, ['权重']],
        );
        weights = weightsOf(weightRows);
      } catch (error) {
        if (error instanceof OfficialError && error.code === 'not-covered') {
          weights = new Map();
        } else {
          throw error;
        }
      }
      const parsed = constituentsOf(cons, '中证成分文件', weights);
      return {
        index,
        asOf: parsed.asOf ?? '',
        source: 'csi',
        rows: parsed.rows,
      } satisfies ConstituentsPayload;
    },
  };
}

/** `cnindex:cni-constituents`。 */
function cniConstituents(): DatasetProvider {
  return {
    ...baseOf(
      CNI_CONSTITUENTS_DATASET,
      { zh: '国证指数成分', en: 'CNI index constituents' },
      { zh: '国证官方 download-history 文件（含权重）', en: 'Official CNI download-history file with weights' },
    ),
    params: { index: { type: 'string', description: '6 位指数代码，如 399006' } },
    async read(ctx) {
      const index = indexOf(ctx.params, 'cnindex:cni-constituents');
      ctx.signal.throwIfAborted();
      const rows = readSheet(
        await fetchBytes(ctx.port, cniUrl(index), '国证成分文件', CNI_REFERER),
        '国证成分文件', [CODE_COLUMNS, NAME_COLUMNS, ['权重']],
      );
      const parsed = constituentsOf(rows, '国证成分文件', weightsOf(rows));
      return {
        index,
        asOf: parsed.asOf ?? '',
        source: 'cni',
        rows: parsed.rows,
      } satisfies ConstituentsPayload;
    },
  };
}

/** `cnindex:index-valuation`。 */
function indexValuation(): DatasetProvider {
  return {
    ...baseOf(
      INDEX_VALUATION_DATASET,
      { zh: '中证指数估值', en: 'CSI index valuation' },
      { zh: '中证估值日报、历史滚动 PE 与指标文件', en: 'CSI valuations, historical trailing PE and indicator files' },
    ),
    params: {
      index: { type: 'string', description: '6 位指数代码，如 000300' },
      percentiles: { type: 'boolean', description: '沪深 300 与上证指数的滚动 PE、PB 和十年 PE 分位' },
    },
    async read(ctx) {
      const index = indexOf(ctx.params, 'cnindex:index-valuation');
      ctx.signal.throwIfAborted();
      if (ctx.params.percentiles === true) {
        const snapshot = await valuationOf(index, async path => {
          ctx.signal.throwIfAborted();
          try {
            const res = await ctx.port.fetchJson(CSI_REFERER + 'csindex-home/' + path, {
              headers: { 'user-agent': UA, referer: CSI_REFERER },
            });
            const error = failureOf(res.status, '中证估值');
            if (error) throw error;
            const body = res.body;
            if (body && typeof body === 'object' && 'code' in body && body.code === '200' && 'data' in body) return body.data;
          } catch (error) {
            ctx.signal.throwIfAborted();
            if (error && typeof error === 'object' && 'code' in error && error.code === 'rate-limited') throw error;
          }
          // 未发布、请求失败或结构变化时，保留已取得的当日数据，日报缺失再取指标文件。
          return undefined;
        });
        if (snapshot) return snapshot;
      }
      const rows = readSheet(
        await fetchBytes(ctx.port, csiUrl('indicator', index), '中证估值文件', CSI_REFERER),
        '中证估值文件', [['市盈率1'], ['日期']],
      );
      if (rows.length === 0) {
        return { market: 'cn', index } satisfies IndexValuationPayload;
      }
      const latest = rows[0]!;
      const asOf = officialDate(field(latest, ['日期']));
      if (asOf === undefined) throw new OfficialError('upstream-error', '中证估值文件缺少日期。');
      const code = String(field(latest, INDEX_CODE_COLUMNS) ?? '').trim();
      if (code !== '' && code !== index) {
        throw new OfficialError('upstream-error', `中证估值文件返回了不同指数（${code}）。`);
      }
      return {
        market: 'cn',
        index,
        asOf,
        ...(numberOf(field(latest, ['市盈率1'])) === undefined
          ? {}
          : { peTotal: numberOf(field(latest, ['市盈率1'])) }),
        ...(numberOf(field(latest, ['市盈率2'])) === undefined
          ? {}
          : { peCalculation: numberOf(field(latest, ['市盈率2'])) }),
        ...(numberOf(field(latest, ['股息率1'])) === undefined
          ? {}
          : { dividendYieldTotalPercent: numberOf(field(latest, ['股息率1'])) }),
        ...(numberOf(field(latest, ['股息率2'])) === undefined
          ? {}
          : { dividendYieldCalculationPercent: numberOf(field(latest, ['股息率2'])) }),
      } satisfies IndexValuationPayload;
    },
  };
}

/**
 * 造三个 dataset provider。
 * @returns 按固定顺序排列的 provider。
 */
export function cnindexDatasetProviders(): readonly DatasetProvider[] {
  return [csiConstituents(), cniConstituents(), indexValuation()];
}
