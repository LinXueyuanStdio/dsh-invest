/**
 * `chinamoney:repo-fixing` 一个数据面：银行间回购定盘利率。
 *
 * 上游是按日更新的静态 CSV（FR 约 3 年、FDR 约 1 年），一天一行、按日期降序。
 * 这里把它翻成升序的 `{ kind, rows }`；`limit` 取最近的 N 个交易日。
 *
 * @module dsh-invest-provider-chinamoney/host/datasets
 */

import type { DatasetProvider, EgressPort } from 'dsh-invest';
import {
  CHINAMONEY_BASE,
  LIMIT_DEFAULT,
  LIMIT_MAX,
  LIMIT_MIN,
  MIN_INTERVAL_MS,
  REFERER,
  REPO_FIXING_DATASET,
  REPO_KINDS,
  REPO_KIND_FILES,
  USER_AGENT,
  type RepoFixingPayload,
  type RepoKind,
} from '../shared/datasets.ts';
import { ChinamoneyError, parseRepoFixingCsv } from './parse.ts';

/** 出站面只用到 fetchJson。 */
type Port = Pick<EgressPort, 'fetchJson'>;

/** 规范化后的参数。 */
export interface RepoFixingParams {
  /** 口径；缺省 FR。 */
  readonly kind: RepoKind;
  /** 最近几个交易日。 */
  readonly limit: number;
}

/** 口径白名单：小写也收，其余是 bad-args，不是「换个小写的文件名试试」。 */
function kindOf(value: unknown): RepoKind {
  if (value === undefined) return 'FR';
  const text = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (!(REPO_KINDS as readonly string[]).includes(text)) {
    throw new ChinamoneyError('bad-args', `kind 只能是 ${REPO_KINDS.join(' / ')}。`);
  }
  return text as RepoKind;
}

/** 行数参数。 */
function limitOf(value: unknown): number {
  if (value === undefined) return LIMIT_DEFAULT;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < LIMIT_MIN || value > LIMIT_MAX) {
    throw new ChinamoneyError('bad-args', `limit 必须是 ${LIMIT_MIN}–${LIMIT_MAX} 的整数。`);
  }
  return value;
}

/**
 * 校验回购定盘利率参数。
 * @param params - 调用方参数（已过 `canonicalParams`）。
 * @returns 规范化后的参数。
 * @throws ChinamoneyError `bad-args`。
 */
export function repoFixingParamsOf(params: Readonly<Record<string, unknown>>): RepoFixingParams {
  return { kind: kindOf(params['kind']), limit: limitOf(params['limit']) };
}

/** 某个口径的文件地址。 */
export function repoFixingUrl(kind: RepoKind): string {
  return `${CHINAMONEY_BASE}/r/cms/www/chinamoney/data/currency/${REPO_KIND_FILES[kind]}`;
}

/**
 * 读一个 CSV 文件。
 * @param port - 出站面。
 * @param url - 文件地址。
 * @returns 原始文本。
 * @throws ChinamoneyError HTTP 或响应体不是 CSV 文本。
 */
async function fetchCsv(port: Port, url: string): Promise<string> {
  let response: Awaited<ReturnType<EgressPort['fetchJson']>>;
  try {
    response = await port.fetchJson(url, {
      headers: {
        referer: REFERER,
        'user-agent': USER_AGENT,
        accept: 'text/csv,text/plain,*/*',
      },
    });
  } catch (error) {
    throw new ChinamoneyError(
      'upstream-error',
      `中国货币网请求失败：${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (response.status === 429) {
    throw new ChinamoneyError('rate-limited', '中国货币网被限流（HTTP 429），请稍后再读。');
  }
  if (response.status < 200 || response.status >= 300) {
    throw new ChinamoneyError('upstream-error', `中国货币网返回 HTTP ${response.status}。`);
  }
  if (typeof response.body !== 'string') {
    throw new ChinamoneyError('upstream-error', '中国货币网没有返回 CSV 文本。');
  }
  return response.body;
}

/**
 * 造回购定盘利率的 dataset 面。
 * @param options - 出站可注入（测试）。
 * @returns dataset 列表。
 */
export function chinamoneyDatasets(
  options: { readonly fetch?: EgressPort['fetchJson'] } = {},
): readonly DatasetProvider[] {
  const portOf = (port: Port): Port => (options.fetch === undefined ? port : { fetchJson: options.fetch });

  const repoFixing: DatasetProvider = {
    id: REPO_FIXING_DATASET,
    title: { zh: '银行间回购定盘利率', en: 'Interbank repo fixing rates' },
    description: {
      zh: '中国外汇交易中心的 FR（全市场）/ FDR（银银间）回购定盘利率，一天一行、1 / 7 / 14 天三个期限，单位 %',
      en: 'CFETS interbank repo fixing rates (FR market-wide / FDR interbank): one row per trading day with 1 / 7 / 14-day tenors, in %',
    },
    minIntervalMs: MIN_INTERVAL_MS,
    cacheTtlMs: MIN_INTERVAL_MS,
    params: {
      kind: { type: 'string', enum: [...REPO_KINDS], description: 'FR 全市场 / FDR 银银间，缺省 FR' },
      limit: {
        type: 'integer',
        minimum: LIMIT_MIN,
        maximum: LIMIT_MAX,
        description: `最近几个交易日，缺省 ${LIMIT_DEFAULT}`,
      },
    },
    async read(ctx) {
      const params = repoFixingParamsOf(ctx.params);
      const port = portOf(ctx.port);
      const rows = parseRepoFixingCsv(await fetchCsv(port, repoFixingUrl(params.kind)), params.kind);
      if (rows.length === 0) {
        throw new ChinamoneyError('upstream-error', '中国货币网的回购定盘利率文件里没有数据行。');
      }
      // 升序取尾部 = 最近的 N 个交易日。
      return { kind: params.kind, rows: rows.slice(-params.limit) } satisfies RepoFixingPayload;
    },
  };

  return [repoFixing];
}
