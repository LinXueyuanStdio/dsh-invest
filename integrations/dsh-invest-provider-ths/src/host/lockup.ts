/**
 * 同花顺限售解禁（`market/xsjj`）：GBK HTML 表格，按解禁日升序。
 *
 * 第 1 页是完整页，第 2 页起是 ajax 片段（同一张 `J-ajax-table`），都按 GBK 取字节后
 * 自己解码。页面上的解禁数 / 市值是「万 / 亿」单位文本，这里折成股与元。
 *
 * @module dsh-invest-provider-ths/host/lockup
 */

import type { DatasetProvider, DatasetReadContext, EgressPort } from 'dsh-invest';
import {
  LOCKUP_DATASET,
  LOCKUP_DAYS_DEFAULT,
  LOCKUP_DAYS_MAX,
  LOCKUP_LIMIT_MAX,
  USER_AGENT,
  lockupPageUrl,
  type LockupPayload,
  type LockupRow,
} from '../shared/datasets.ts';

/** 同花顺解禁的错误码（`datasetErrorOf` 只读 `code`）。 */
class LockupError extends Error {
  readonly code: 'bad-args' | 'rate-limited' | 'upstream-error';

  constructor(code: 'bad-args' | 'rate-limited' | 'upstream-error', message: string) {
    super(message);
    this.name = 'LockupError';
    this.code = code;
  }
}

/** 一页最多翻到第几页：单页 50 行，20 页 = 1000 批，是上游分页变化的止损。 */
const MAX_PAGES = 20;

/** 北京时间的今天（`YYYY-MM-DD`）。 */
function shanghaiToday(now: number): string {
  return new Date(now + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** `YYYY-MM-DD` 加天数（UTC 运算）。 */
function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** 剥掉标签与常见实体。 */
export function plainText(html: string): string {
  return html.replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .trim();
}

/**
 * 解析同花顺的「万 / 亿」单位文本成数值。
 * @param text - 如 `322.29万`、`4.28亿`、`13.55`、`-`。
 * @returns 数值；空或认不出时 undefined。
 */
export function thsAmountOf(text: string): number | undefined {
  const clean = text.replace(/,/g, '').trim();
  const match = /^([+-]?\d+(?:\.\d+)?)\s*(万|亿)?$/.exec(clean);
  if (match === null) return undefined;
  const base = Number(match[1]);
  if (!Number.isFinite(base)) return undefined;
  const unit = match[2];
  if (unit === '万') return Math.round(base * 1e4);
  if (unit === '亿') return Math.round(base * 1e8);
  return base;
}

/** 解析结果：行 + 上游给出的总页数。 */
export interface ThsLockupPage {
  readonly rows: readonly LockupRow[];
  readonly pages?: number;
}

/**
 * 解析一页同花顺解禁表（完整页与 ajax 片段同构）。
 * @param html - GBK 已解码的 HTML。
 * @returns 行与总页数；认不出表格时行是空数组。
 */
export function parseThsLockupPage(html: string): ThsLockupPage {
  const tbody = /<tbody[^>]*>([\s\S]*?)<\/tbody>/i.exec(html)?.[1];
  const rows: LockupRow[] = [];
  if (tbody !== undefined) {
    for (const rowMatch of tbody.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells = [...rowMatch[1]!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)]
        .map((cell) => plainText(cell[1] ?? ''));
      if (cells.length < 9) continue;
      const ticker = cells[1] ?? '';
      const name = cells[2] ?? '';
      const date = cells[3] ?? '';
      if (!/^\d{6}$/.test(ticker) || name === '' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const shares = thsAmountOf(cells[4] ?? '');
      const marketCap = thsAmountOf(cells[6] ?? '');
      const ratio = thsAmountOf(cells[7] ?? '');
      const confirmed = cells[8] === '是' ? true : cells[8] === '否' ? false : undefined;
      rows.push({
        ticker,
        name,
        date,
        ...(shares === undefined ? {} : { shares }),
        ...(marketCap === undefined ? {} : { marketCap }),
        ...(ratio === undefined ? {} : { ratioPct: Math.round(ratio * 100) / 100 }),
        ...(confirmed === undefined ? {} : { confirmed }),
      });
    }
  }
  const pagesText = /<span[^>]*class="page_info"[^>]*>\s*\d+\s*\/\s*(\d+)\s*<\/span>/i.exec(html)?.[1];
  const pages = pagesText === undefined ? undefined : Number(pagesText);
  return { rows, ...(pages !== undefined && Number.isFinite(pages) ? { pages } : {}) };
}

/** 解禁 provider 的可注入面。 */
export interface ThsLockupOptions {
  readonly fetch?: EgressPort['fetchJson'];
  readonly now?: () => number;
}

/** 取一页 GBK HTML。 */
async function fetchPage(
  ctx: { readonly port: EgressPort },
  options: ThsLockupOptions,
  page: number,
): Promise<string> {
  const init = {
    binary: true as const,
    headers: {
      'user-agent': USER_AGENT,
      referer: 'https://data.10jqka.com.cn/market/xsjj/',
    },
  };
  let response: { readonly status: number; readonly body?: unknown; readonly bytes?: Uint8Array };
  try {
    response = options.fetch === undefined
      ? await ctx.port.fetchJson(lockupPageUrl(page), init)
      : await options.fetch(lockupPageUrl(page), init);
  } catch (error) {
    throw new LockupError('upstream-error', `同花顺解禁请求失败：${error instanceof Error ? error.message : String(error)}`);
  }
  if (response.status === 429) {
    throw new LockupError('rate-limited', '同花顺解禁被限速（HTTP 429）。');
  }
  if (response.status < 200 || response.status >= 300) {
    throw new LockupError('upstream-error', `同花顺解禁返回 HTTP ${response.status}。`);
  }
  if (!(response.bytes instanceof Uint8Array) || response.bytes.byteLength === 0) {
    throw new LockupError('upstream-error', '同花顺解禁没有返回字节。');
  }
  return new TextDecoder('gbk').decode(response.bytes);
}

/**
 * 造 `ths:lockup` dataset。
 * @param options - 出站与时钟注入（测试）。
 * @returns dataset provider。
 */
export function thsLockupProvider(options: ThsLockupOptions = {}): DatasetProvider {
  return {
    id: LOCKUP_DATASET,
    title: { zh: '限售解禁（同花顺）', en: 'Lock-up expiry (THS)' },
    description: {
      zh: '未来窗口内的限售解禁批次，按解禁日升序（同花顺，含是否为实际值）',
      en: 'Upcoming share lock-up expiries, earliest first (THS, with an actual-vs-estimate flag)',
    },
    minIntervalMs: 600_000,
    cacheTtlMs: 600_000,
    params: {
      from: { type: 'string', description: '北京时间起始日 YYYY-MM-DD，缺省今天' },
      days: { type: 'number', description: `1–${LOCKUP_DAYS_MAX}，缺省 ${LOCKUP_DAYS_DEFAULT}` },
      limit: { type: 'number', description: `1–${LOCKUP_LIMIT_MAX}，缺省 100` },
    },
    async read(ctx: DatasetReadContext): Promise<LockupPayload> {
      const rawDays = ctx.params['days'];
      const days = rawDays === undefined
        ? LOCKUP_DAYS_DEFAULT
        : typeof rawDays === 'number' && Number.isInteger(rawDays) && rawDays >= 1 && rawDays <= LOCKUP_DAYS_MAX
          ? rawDays
          : undefined;
      if (days === undefined) {
        throw new LockupError('bad-args', `days 必须是 1–${LOCKUP_DAYS_MAX} 的整数。`);
      }
      const rawLimit = ctx.params['limit'];
      const limit = rawLimit === undefined
        ? 100
        : typeof rawLimit === 'number' && Number.isInteger(rawLimit) && rawLimit >= 1 && rawLimit <= LOCKUP_LIMIT_MAX
          ? rawLimit
          : undefined;
      if (limit === undefined) {
        throw new LockupError('bad-args', `limit 必须是 1–${LOCKUP_LIMIT_MAX} 的整数。`);
      }
      const from = ctx.params['from'] ?? shanghaiToday(options.now?.() ?? Date.now());
      if (typeof from !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(from)
        || !Number.isFinite(Date.parse(from)) || new Date(from).toISOString().slice(0, 10) !== from) {
        throw new LockupError('bad-args', 'from 必须是有效的 YYYY-MM-DD。');
      }
      const to = addDays(from, days);

      const collected: LockupRow[] = [];
      let totalPages = 1;
      let recognized = false;
      for (let page = 1; page <= Math.min(totalPages, MAX_PAGES); page += 1) {
        const html = await fetchPage(ctx, options, page);
        const parsed = parseThsLockupPage(html);
        if (parsed.rows.length > 0) recognized = true;
        if (page === 1) {
          if (!recognized) {
            throw new LockupError('upstream-error', '同花顺解禁响应不认识，接口可能已变。');
          }
          totalPages = parsed.pages ?? 1;
        }
        collected.push(...parsed.rows);
        const last = parsed.rows[parsed.rows.length - 1];
        if (last !== undefined && last.date > to) break;
        if (parsed.rows.length === 0) break;
      }

      const rows = inWindow(collected, from, to).sort(byDate);
      return { from, to, count: rows.length, rows: rows.slice(0, limit) };
    },
  };
}

/** 解禁日升序；同日按代码升序。 */
function byDate(left: LockupRow, right: LockupRow): number {
  return left.date.localeCompare(right.date) || left.ticker.localeCompare(right.ticker);
}

/** 只留窗口内的批次。 */
function inWindow(rows: readonly LockupRow[], from: string, to: string): LockupRow[] {
  return rows.filter((row) => row.date >= from && row.date <= to);
}
