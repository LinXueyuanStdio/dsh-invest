/**
 * 深交所 ETF 份额（万份）的 `dataset` 面。
 *
 * 上游是基金列表报表（`/api/report/ShowReport/data`）：响应是**数组**，`tab1`
 * 那一项的 `metadata` 带快照日期与总条数，`data` 里每行是带 HTML 的单元格。
 * 份额一天只发布一张最新快照 —— 请求的 `date` 与 `metadata.subname` 不符就是
 * `not-covered`，不能拿旧快照冒充当天的数据。
 *
 * 翻页时 `subname` / `pagecount` / `recordcount` 必须与第一页一致；最终行数
 * 必须等于 `recordcount`。两者任一不成立都是上游在翻页途中换了快照。
 *
 * @module dsh-invest-provider-szse/host/datasets
 */

import type { DatasetProvider, DatasetReadContext, EgressPort } from 'dsh-invest';
import {
  ETF_SHARES_DATASET,
  SHARES_BASE,
  SHARES_CATALOG_ID,
  SHARES_MIN_INTERVAL_MS,
  SHARES_REFERER,
  SHARES_TABKEY,
  type SzseShareRow,
  type SzseSharesPayload,
} from '../shared/datasets.ts';

/** 出站面只用到 fetchJson。 */
type Port = Pick<EgressPort, 'fetchJson'>;

/** 数据面能折给核心的错误码。 */
type DatasetErrorCode = 'bad-args' | 'not-covered' | 'rate-limited' | 'upstream-error';

/** 带 `code` 的错误；核心按它折成数据面码（`bad-args` 折成 `bad-request`）。 */
function failed(code: DatasetErrorCode, message: string): Error {
  return Object.assign(new Error(message), { code });
}

/** 对象但不是数组。 */
function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

/** 上海时区的今天。宿主的进程时区不可信，必须显式换算。 */
export function shanghaiToday(nowMs: number): string {
  return new Date(nowMs + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** 合法且真实存在的 `YYYY-MM-DD`。 */
function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const at = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(at) && new Date(at).toISOString().slice(0, 10) === value;
}

/** 一页的 URL；页宽由服务端给，请求里只带 `PAGENO`。 */
export function sharesUrl(page: number, base: string = SHARES_BASE): string {
  const params = new URLSearchParams({
    SHOWTYPE: 'JSON',
    CATALOGID: SHARES_CATALOG_ID,
    TABKEY: SHARES_TABKEY,
    selectJjlb: 'ETF',
    PAGENO: String(page),
  });
  return `${base}/api/report/ShowReport/data?${params.toString()}`;
}

/** 去掉标签、解码实体、压掉多余空白。 */
function textOf(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 一页的元数据与行。 */
export interface SzseSharesPage {
  readonly subname: string;
  readonly pagecount: number;
  readonly recordcount: number;
  readonly rows: readonly SzseShareRow[];
}

/** `tab1` 那一项；响应里的另两个页签不是 ETF 列表。 */
function tabEntryOf(payload: unknown): Record<string, unknown> {
  if (!Array.isArray(payload)) {
    throw failed('upstream-error', '深交所 ETF 份额响应不是数组。');
  }
  for (const item of payload) {
    const entry = recordOf(item);
    const metadata = recordOf(entry?.['metadata']);
    if (metadata?.['tabkey'] === SHARES_TABKEY) return entry as Record<string, unknown>;
  }
  throw failed('upstream-error', '深交所 ETF 份额响应里没有 tab1。');
}

/** 单元格里的份额：字符串带千分位，空值不能当 0。 */
function sharesOf(value: unknown, code: string): number {
  const text = typeof value === 'string' ? textOf(value) : '';
  const parsed = Number(text.replaceAll(',', ''));
  if (text === '' || !Number.isFinite(parsed)) {
    throw failed('upstream-error', `深交所 ETF ${code} 的份额不是数字：${String(value)}`);
  }
  return parsed;
}

/** 解析一页；结构不符时抛 `upstream-error`。 */
export function parseSharesPage(payload: unknown, page: number): SzseSharesPage {
  const entry = tabEntryOf(payload);
  const metadata = recordOf(entry['metadata']);
  const subname = metadata?.['subname'];
  const pagecount = metadata?.['pagecount'];
  const recordcount = metadata?.['recordcount'];
  if (typeof subname !== 'string' || !isDay(subname)
    || typeof pagecount !== 'number' || !Number.isInteger(pagecount) || pagecount < 0
    || typeof recordcount !== 'number' || !Number.isInteger(recordcount) || recordcount < 0) {
    throw failed('upstream-error', `深交所 ETF 份额第 ${page} 页的 metadata 不完整。`);
  }
  const data = entry['data'];
  if (!Array.isArray(data)) {
    throw failed('upstream-error', `深交所 ETF 份额第 ${page} 页缺 data 数组。`);
  }

  const rows: SzseShareRow[] = [];
  for (const raw of data) {
    const row = recordOf(raw);
    if (row === undefined) throw failed('upstream-error', `深交所 ETF 份额第 ${page} 页的行不是对象。`);
    const code = textOf(typeof row['sys_key'] === 'string' ? row['sys_key'] : '');
    if (!/^\d{6}$/.test(code)) {
      throw failed('upstream-error', `深交所 ETF 份额第 ${page} 页的行没有 6 位代码。`);
    }
    const name = textOf(typeof row['jjjcurl'] === 'string' ? row['jjjcurl'] : '');
    if (name === '') throw failed('upstream-error', `深交所 ETF ${code} 没有名称。`);
    const fundCategory = typeof row['jjlb'] === 'string' ? row['jjlb'].trim() : '';
    if (fundCategory === '') throw failed('upstream-error', `深交所 ETF ${code} 没有基金类别。`);
    rows.push({ code, name, fundCategory, shares10k: sharesOf(row['dqgm'], code) });
  }
  return { subname, pagecount, recordcount, rows };
}

/** 读一页；429 / 非 2xx 折成数据面码。 */
async function fetchPage(port: Port, page: number): Promise<unknown> {
  const response = await port.fetchJson(sharesUrl(page), {
    headers: { Referer: SHARES_REFERER },
  });
  if (response.status === 429) {
    throw failed('rate-limited', '深交所 ETF 份额接口被限流（HTTP 429）。');
  }
  if (response.status < 200 || response.status >= 300) {
    throw failed('upstream-error', `深交所 ETF 份额第 ${page} 页返回 HTTP ${response.status}。`);
  }
  return response.body;
}

/** 参数里的 `date`；缺省交给调用方。 */
function dateParamOf(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !isDay(value)) {
    throw failed('bad-args', 'date 必须是 YYYY-MM-DD。');
  }
  return value;
}

/** 错误码 → 核心的数据面码。 */
function classifyDatasetError(error: unknown): 'rate-limited' | 'not-covered' | 'upstream-error' | undefined {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  if (code === 'rate-limited' || code === 'not-covered' || code === 'upstream-error') return code;
  return undefined;
}

/**
 * 造 ETF 份额 dataset。
 * @param options - 时钟可注入（测试）。
 * @returns dataset 列表。
 */
export function szseDatasets(options: { readonly now?: () => number } = {}): readonly DatasetProvider[] {
  const now = options.now ?? (() => Date.now());

  const etfShares: DatasetProvider = {
    id: ETF_SHARES_DATASET,
    title: { zh: '深交所 ETF 份额', en: 'SZSE ETF shares' },
    description: {
      zh: '深交所最新一张 ETF 份额快照（万份），一行一只；上游只提供最新一天',
      en: 'The latest SZSE ETF shares snapshot (10k units), one row per fund',
    },
    minIntervalMs: SHARES_MIN_INTERVAL_MS,
    cacheTtlMs: SHARES_MIN_INTERVAL_MS,
    params: {
      date: { type: 'string', description: '快照日期 YYYY-MM-DD，缺省北京时间今天；只接受最新快照的日期' },
    },
    classifyError: classifyDatasetError,
    async read(ctx: DatasetReadContext): Promise<SzseSharesPayload> {
      const requested = dateParamOf(ctx.params['date']) ?? shanghaiToday(now());
      const port = ctx.port;
      const first = parseSharesPage(await fetchPage(port, 1), 1);
      if (first.subname !== requested) {
        throw failed('not-covered', `深交所 ETF 份额只有 ${first.subname} 的最新快照，没有 ${requested}。`);
      }

      const rows: SzseShareRow[] = [...first.rows];
      for (let page = 2; page <= first.pagecount; page += 1) {
        const next = parseSharesPage(await fetchPage(port, page), page);
        if (next.subname !== first.subname
          || next.pagecount !== first.pagecount
          || next.recordcount !== first.recordcount) {
          throw failed('upstream-error', `深交所 ETF 份额翻到第 ${page} 页时快照变了（${next.subname}）。`);
        }
        rows.push(...next.rows);
      }
      if (rows.length !== first.recordcount) {
        throw failed('upstream-error', `深交所 ETF 份额只读到 ${rows.length} 行，自报 ${first.recordcount} 行。`);
      }
      return { date: first.subname, total: first.recordcount, rows };
    },
  };

  return [etfShares];
}
