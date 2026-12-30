/**
 * 深交所 ETF 份额（万份）的 `dataset` 面。
 *
 * 历史份额来自基金规模日表（XLSX），基金列表报表只提供最新快照。
 * 最新份额来自基金列表报表（`/api/report/ShowReport/data`）：响应是**数组**，`tab1`
 * 那一项的 `metadata` 带快照日期与总条数，`data` 里每行是带 HTML 的单元格。
 * 份额一天只发布一张最新快照 —— 请求的 `date` 与 `metadata.subname` 不符就是
 * `not-covered`，不能拿旧快照冒充当天的数据。
 *
 * 翻页时 `subname` / `pagecount` / `recordcount` 必须与第一页一致；最终行数
 * 必须等于 `recordcount`。两者任一不成立都是上游在翻页途中换了快照。
 *
 * @module dsh-invest-provider-szse/host/datasets
 */

import * as XLSX from 'dsh-invest-shared';
import { SITE_BASE } from '../shared/descriptor.ts';
import type { DatasetProvider, DatasetReadContext } from 'dsh-invest';
import {
  CALENDAR_BASE,
  CALENDAR_MIN_INTERVAL_MS,
  ETF_SHARES_DATASET,
  ETF_SHARE_HISTORY_DATASET,
  SHARES_BASE,
  SHARES_CATALOG_ID,
  SHARES_MIN_INTERVAL_MS,
  SHARES_TABKEY,
  TRADING_CALENDAR_DATASET,
  type SzseCalendarDay,
  type SzseCalendarPayload,
  type SzseShareRow,
  type SzseSharesPayload,
} from '../shared/datasets.ts';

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

/** 上海时区的当前月份 `YYYY-MM`；理由同上。 */
export function shanghaiMonth(nowMs: number): string {
  return shanghaiToday(nowMs).slice(0, 7);
}

/** `YYYY-MM` 的天数；月份写法不合法时 undefined。 */
export function daysInMonth(month: string): number | undefined {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (match === null) return undefined;
  const monthNumber = Number(match[2]);
  if (monthNumber < 1 || monthNumber > 12) return undefined;
  // 下个月的第 0 天 = 本月最后一天；全程 UTC，避免本地时区把 1 号挪到上个月。
  return new Date(Date.UTC(Number(match[1]), monthNumber, 0)).getUTCDate();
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
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(text) || !Number.isFinite(parsed)) {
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
    || typeof pagecount !== 'number' || !Number.isSafeInteger(pagecount) || pagecount < 0
    || typeof recordcount !== 'number' || !Number.isSafeInteger(recordcount) || recordcount < 0
    || (recordcount > 0 && pagecount === 0) || pagecount > Math.max(1, recordcount)) {
    throw failed('upstream-error', `深交所 ETF 份额第 ${page} 页的 metadata 不完整。`);
  }
  const data = entry['data'];
  if (!Array.isArray(data)) {
    throw failed('upstream-error', `深交所 ETF 份额第 ${page} 页缺 data 数组。`);
  }

  if (data.length > recordcount || (recordcount > 0 && data.length === 0)) {
    throw failed('upstream-error', '深交所 ETF 份额页与声明的记录数不符。');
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

/** 与目录共用深交所公开站点。部分网络会在 HTTPS 握手后直接断开。
 * 同一张表优先沿用第一页成功的站点，明确拒绝、限流或取消时不切换。 */
async function report<T>(
  ctx: DatasetReadContext, bases: string[], url: (base: string) => string, parse: (body: unknown) => T,
): Promise<T> {
  for (const base of [...bases]) {
    ctx.signal.throwIfAborted();
    let refused = false;
    try {
      const response = await ctx.port.fetchJson(url(base), { headers: { Referer: base + '/' } });
      refused = [401, 403, 407, 412, 418, 451].includes(response.status);
      if (response.status === 429) throw failed('rate-limited', '深交所报表被限流（HTTP 429）。');
      if (response.status < 200 || response.status >= 300) throw failed('upstream-error', `深交所报表返回 HTTP ${response.status}。`);
      const result = parse(response.body);
      bases.splice(bases.indexOf(base), 1);
      bases.unshift(base);
      return result;
    } catch (error) {
      const code = recordOf(error)?.['code'];
      if (refused || code === 'rate-limited' || code === 'not-covered' || base === bases.at(-1)) throw error;
    }
  }
  throw failed('upstream-error', '深交所报表不可用。');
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

/** 按日发布的全市场报表。列以原始“份”为单位，不同于基金列表的“万份”。
 * 一个自然月共用一份简称表，避免让每个交易日都重复传输几百个简称。 */
export function parseShareHistory(rows: readonly (readonly string[])[], start: string, end: string) {
  const [header, ...body] = rows;
  if (header?.slice(0, 4).join('|') !== '日期|基金代码|基金简称|基金规模(份)') {
    throw failed('upstream-error', '深交所基金规模表的列名或单位发生变化。');
  }
  const names: Record<string, string> = {};
  const days: Record<string, Record<string, number>> = {};
  for (const [date, code, name, raw] of body) {
    const units = Number(raw?.replaceAll(',', ''));
    if (!date || !isDay(date) || date < start || date > end || !code || !/^\d{6}$/.test(code)
      || !name?.trim() || !raw || !/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.0+)?$/.test(raw.trim()) || !Number.isSafeInteger(units) || units < 0) {
      throw failed('upstream-error', '深交所基金规模表存在异常日期、代码或份额。');
    }
    const day = days[date] ??= {};
    if (day[code] !== undefined) throw failed('upstream-error', '深交所基金规模表同日代码重复。');
    day[code] = units / 10000;
    names[code] ??= name.trim();
  }
  if (!body.length) throw failed('not-covered', '深交所该区间没有基金规模记录。');
  return { names, days };
}

const shareHistory: DatasetProvider = {
  id: ETF_SHARE_HISTORY_DATASET,
  title: { zh: '深交所 ETF 历史份额', en: 'SZSE historical ETF units' },
  description: {
    zh: '深交所基金规模日表，同一自然月内按日期、代码返回 ETF 份额（万份）',
    en: 'Daily ETF units (10k) by date and ticker within a calendar month',
  },
  params: {
    start: { type: 'string', description: '起始日期 YYYY-MM-DD' },
    end: { type: 'string', description: '同月结束日期 YYYY-MM-DD，含当日' },
  },
  minIntervalMs: SHARES_MIN_INTERVAL_MS, cacheTtlMs: SHARES_MIN_INTERVAL_MS,
  readTimeoutMs: 30000, maxBytes: 1024 * 1024, classifyError: classifyDatasetError,
  async read(ctx) {
    const start = dateParamOf(ctx.params.start), end = dateParamOf(ctx.params.end);
    if (!start || !end || end < start || start.slice(0, 7) !== end.slice(0, 7)) {
      throw failed('bad-args', 'start 与 end 必须是同一自然月内有序的起止日期。');
    }
    const params = new URLSearchParams({
      SHOWTYPE: 'xlsx', CATALOGID: 'scsj_fund_jjgm', TABKEY: 'tab1', txtStart: start, txtEnd: end, jjlb: 'ETF',
    });
    const response = await ctx.port.fetchJson(SITE_BASE + '/api/report/ShowReport?' + params, {
      binary: true, headers: { Referer: SITE_BASE + '/market/fund/volume/etf/index.html' },
    });
    ctx.signal.throwIfAborted();
    if (response.status === 429) throw failed('rate-limited', '深交所历史份额被限流。');
    if (response.status !== 200 || response.bytes?.[0] !== 0x50 || response.bytes[1] !== 0x4b) {
      throw failed('upstream-error', '深交所没有返回基金规模工作簿。');
    }
    const book = XLSX.read(response.bytes, { type: 'array', sheets: 0 });
    const sheet = book.Sheets[book.SheetNames[0] ?? ''];
    if (!sheet) throw failed('upstream-error', '深交所基金规模工作表缺失。');
    return parseShareHistory(XLSX.utils.sheet_to_json<string[]>(sheet, {
      header: 1, raw: false, blankrows: false,
    }), start, end);
  },
};

/** 月历的端点；只有 `month` 一个查询参数。 */
export function calendarUrl(month: string, base: string = CALENDAR_BASE): string {
  return `${base}/api/report/exchange/onepersistenthour/monthList?month=${month}`;
}

/** 参数里的 `month`。 */
function monthParamOf(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || daysInMonth(value) === undefined) {
    throw failed('bad-args', 'month 必须是 YYYY-MM。');
  }
  return value;
}

/**
 * 解析一个月的月历。
 *
 * 空 `data` = 该月还没公布（未来月份的常态），折 `not-covered` 而不是空表 ——
 * 消费方要能把「尚未公布」与「这个月没有交易日」分开。行数少于当月天数不是错误
 * （上游可能只放出一部分），由 `complete` 如实标出。
 * @param payload - `monthList` 的响应体。
 * @param month - 请求的 `YYYY-MM`。
 * @returns 该月逐日开市标志。
 */
export function parseCalendarMonth(payload: unknown, month: string): SzseCalendarPayload {
  const total = daysInMonth(month);
  if (total === undefined) throw failed('bad-args', 'month 必须是 YYYY-MM。');
  const data = recordOf(payload)?.['data'];
  if (!Array.isArray(data)) throw failed('upstream-error', '深交所月历响应缺 data 数组。');
  if (data.length === 0) throw failed('not-covered', `深交所 ${month} 的月历尚未发布。`);

  const seen = new Set<string>();
  const days: SzseCalendarDay[] = [];
  for (const raw of data) {
    const row = recordOf(raw);
    if (row === undefined) throw failed('upstream-error', '深交所月历的行不是对象。');
    const date = typeof row['jyrq'] === 'string' ? row['jyrq'].trim() : '';
    if (!isDay(date)) {
      throw failed('upstream-error', `深交所月历里有认不出的日期：${String(row['jyrq'])}`);
    }
    if (!date.startsWith(`${month}-`)) {
      throw failed('upstream-error', `深交所 ${month} 的月历返回了 ${date}。`);
    }
    if (seen.has(date)) throw failed('upstream-error', `深交所月历里 ${date} 出现两次。`);
    // 上游 `jybz` 有时是字符串、有时是数字；只认 0/1，别的值不能猜成休市。
    const flag = String(row['jybz']);
    if (flag !== '0' && flag !== '1') {
      throw failed('upstream-error', `深交所月历 ${date} 的开市标志不认识：${flag}`);
    }
    seen.add(date);
    days.push({ date, isOpen: flag === '1' });
  }
  days.sort((left, right) => left.date.localeCompare(right.date));
  return {
    month,
    complete: days.length === total,
    days,
    openDays: days.filter((one) => one.isOpen).length,
  };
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
    // 约 40 页逐页读取，整表给独立预算。每次翻页前检查退订，避免在后台继续请求。
    readTimeoutMs: 45_000,
    params: {
      date: { type: 'string', description: 'YYYY-MM-DD 严格匹配，缺省北京时间今天；latest 取最近披露日' },
    },
    classifyError: classifyDatasetError,
    async read(ctx: DatasetReadContext): Promise<SzseSharesPayload> {
      const date = ctx.params['date'];
      const requested = date === 'latest' ? undefined : dateParamOf(date) ?? shanghaiToday(now());
      const bases = [SHARES_BASE, SHARES_BASE.replace('https:', 'http:'), SITE_BASE];
      const readPage = (page: number) => report(ctx, bases, (base) => sharesUrl(page, base), (body) => parseSharesPage(body, page));
      const first = await readPage(1);
      if (requested !== undefined && first.subname !== requested) {
        throw failed('not-covered', `深交所 ETF 份额只有 ${first.subname} 的最新快照，没有 ${requested}。`);
      }

      const rows: SzseShareRow[] = [...first.rows];
      for (let page = 2; page <= first.pagecount; page += 1) {
        ctx.signal.throwIfAborted();
        const next = await readPage(page);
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
      if (new Set(rows.map((row) => row.code)).size !== rows.length) {
        throw failed('upstream-error', '深交所 ETF 快照中有重复代码。');
      }
      return { date: first.subname, total: first.recordcount, rows };
    },
  };

  const tradingCalendar: DatasetProvider = {
    id: TRADING_CALENDAR_DATASET,
    title: { zh: '深交所交易日历', en: 'SZSE trading calendar' },
    description: {
      zh: '深交所官方整月日历，逐日 isOpen；未来月份可能只公布一部分，用 complete 分辨',
      en: 'Official SZSE month calendar with a per-day isOpen flag; future months may be partial (see complete)',
    },
    minIntervalMs: CALENDAR_MIN_INTERVAL_MS,
    cacheTtlMs: CALENDAR_MIN_INTERVAL_MS,
    params: {
      month: { type: 'string', description: '自然月 YYYY-MM，缺省北京时间当月' },
    },
    classifyError: classifyDatasetError,
    async read(ctx: DatasetReadContext): Promise<SzseCalendarPayload> {
      const month = monthParamOf(ctx.params['month']) ?? shanghaiMonth(now());
      return report(ctx, [CALENDAR_BASE, SITE_BASE], (base) => calendarUrl(month, base), (body) => parseCalendarMonth(body, month));
    },
  };

  return [etfShares, tradingCalendar, shareHistory];
}
