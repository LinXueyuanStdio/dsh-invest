/**
 * 上交所的两个 `dataset` 面：ETF 份额（万份）与上证 e 互动问答。
 *
 * 两者都是全市场横截面，没有标的与周期轴。份额按交易日取整张表；e 互动取
 * 全市场最新问答 —— 单公司维度要先在官网公司列表里查 uid（倍增 + 二分），
 * 这一版不做，所以**不声明** `code` 参数。
 *
 * 三条上游事实：
 *  · 份额端点要求 Referer，且 `pageHelp.data` 才是行数组；服务端会把
 *    `pageHelp.pageSize=10000` 压到 2000，所以行数对不上自报总数就是上游异常，
 *    不是「少了几只」。
 *  · 非交易日的份额查询回空表 —— 折成 `not-covered`，不是空 dataset。
 *  · e 互动的回复时间是相对写法（`昨天 18:22`），按北京时间换算；认不出就报错，
 *    不把 null 塞给调用方。
 *
 * @module dsh-invest-provider-sse/host/datasets
 */

import type { DatasetProvider, DatasetReadContext } from 'dsh-invest';
import {
  E_INTERACTION_DATASET,
  ETF_SHARES_DATASET,
  INTERACTION_BASE,
  INTERACTION_LIMIT_DEFAULT,
  INTERACTION_LIMIT_MAX,
  INTERACTION_LIMIT_MIN,
  INTERACTION_MIN_INTERVAL_MS,
  INTERACTION_REFERER,
  SHARES_BASE,
  SHARES_MIN_INTERVAL_MS,
  SHARES_REFERER,
  SHARES_SQL_ID,
  type EInteractionPayload,
  type EInteractionRow,
  type EtfShareRow,
  type EtfSharesPayload,
} from '../shared/datasets.ts';
import { A_SHARE_HOLIDAYS } from './facets.ts';

/** 数据面能折给核心的错误码。 */
type DatasetErrorCode = 'bad-args' | 'not-covered' | 'rate-limited' | 'upstream-error';

const DAY_MS = 86_400_000;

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

/** `YYYY-MM-DD` 加减天数。 */
function shiftDay(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** 合法且真实存在的 `YYYY-MM-DD`。 */
function isDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const at = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(at) && new Date(at).toISOString().slice(0, 10) === value;
}

/** 最近一个交易日：今天或往回跳周末与休市日。 */
export function latestTradingDay(nowMs: number): string {
  const holidays = new Set<string>(A_SHARE_HOLIDAYS);
  let day = shanghaiToday(nowMs);
  for (;;) {
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
    if (weekday !== 0 && weekday !== 6 && !holidays.has(day)) return day;
    day = shiftDay(day, -1);
  }
}

/** 份额查询 URL。 */
export function sharesUrl(date: string, base: string = SHARES_BASE): string {
  const params = new URLSearchParams({
    sqlId: SHARES_SQL_ID,
    STAT_DATE: date,
    isPagination: 'true',
    'pageHelp.pageSize': '10000',
    'pageHelp.pageNo': '1',
    'pageHelp.beginPage': '1',
    'pageHelp.cacheSize': '1',
    'pageHelp.endPage': '1',
  });
  return `${base}/commonQuery.do?${params.toString()}`;
}

/** 份额行里的金额/份额：字符串也要认；空串与占位符必须拒绝。 */
function numberOf(value: unknown, where: string): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  throw failed('upstream-error', `上交所 ETF 份额的 ${where} 不是数字：${String(value)}`);
}

/**
 * 解析份额响应。
 *
 * 行数必须等于 `pageHelp.total`：服务端把每页压到 2000，total 更大时这一页
 * 已经不全，静默返回半张表会被当成「沪深 ETF 少了」。
 * @param payload - `commonQuery.do` 的响应。
 * @param date - 请求的交易日。
 * @returns 份额载荷。
 */
export function parseEtfShares(payload: unknown, date: string): EtfSharesPayload {
  const record = recordOf(payload);
  const pageHelp = recordOf(record?.['pageHelp']);
  const rawRows = pageHelp?.['data'];
  const total = pageHelp?.['total'];
  if (!Array.isArray(rawRows) || typeof total !== 'number' || !Number.isFinite(total)) {
    throw failed('upstream-error', '上交所 ETF 份额缺 pageHelp.data 或 pageHelp.total。');
  }
  if (rawRows.length !== total) {
    throw failed('upstream-error', `上交所 ETF 份额只回 ${rawRows.length} 行，自报 ${total} 行。`);
  }
  if (rawRows.length === 0) {
    throw failed('not-covered', `${date} 没有上交所 ETF 份额（非交易日或尚未发布）。`);
  }

  const rows: EtfShareRow[] = [];
  for (const raw of rawRows) {
    const row = recordOf(raw);
    if (row === undefined) throw failed('upstream-error', '上交所 ETF 份额的行不是对象。');
    if (row['STAT_DATE'] !== date) {
      throw failed('upstream-error', `请求 ${date} 的 ETF 份额，却拿到 ${String(row['STAT_DATE'])} 的行。`);
    }
    const code = row['SEC_CODE'];
    const name = row['SEC_NAME'];
    const etfType = row['ETF_TYPE'];
    if (typeof code !== 'string' || code === ''
      || typeof name !== 'string' || name === ''
      || typeof etfType !== 'string' || etfType === '') {
      throw failed('upstream-error', `上交所 ETF 份额的行缺字段：${JSON.stringify(row)}`);
    }
    rows.push({ code, name, etfType, shares10k: numberOf(row['TOT_VOL'], 'TOT_VOL') });
  }
  return { date, total, rows };
}

/** e 互动 URL；`pageSize` 跟着 `limit` 走，上游实测 1–50 都认。 */
export function interactionUrl(limit: number, base: string = INTERACTION_BASE): string {
  const params = new URLSearchParams({
    type: '11',
    pageSize: String(limit),
    lastid: '-1',
    show: '1',
    page: '1',
  });
  return `${base}/ajax/feeds.do?${params.toString()}`;
}

/** 常见 HTML 实体。上游正文目前没有实体，但标题与正文都可能带 `&amp;`。 */
function decodeEntities(text: string): string {
  return text
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&');
}

/** 去掉标签、解码实体、压掉多余空白。 */
function textOf(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/** `m_feed_txt` 的内部 HTML；没有就是页面结构变了。 */
function feedHtml(block: string, what: string): string {
  const match = /<div class="m_feed_txt"[^>]*>([\s\S]*?)<\/div>/.exec(block);
  if (match === null) throw failed('upstream-error', `上证 e 互动${what}缺 m_feed_txt。`);
  return match[1] as string;
}

/** 提问者：问题块的 face 链接上有 `title`。 */
function askerOf(block: string): string | undefined {
  for (const tag of block.matchAll(/<a\b[^>]*>/g)) {
    if (!/\brel="face"/.test(tag[0])) continue;
    const title = /\btitle="([^"]*)"/.exec(tag[0]);
    const name = title === null ? '' : textOf(title[1] as string);
    if (name !== '') return name;
  }
  return undefined;
}

/** `m_feed_from` 里的时间。 */
function feedTime(block: string, nowMs: number, what: string): string {
  const match = /<div class="m_feed_from"[^>]*>\s*<span>([\s\S]*?)<\/span>/.exec(block);
  if (match === null) throw failed('upstream-error', `上证 e 互动${what}缺时间。`);
  return normalizeFeedTime(textOf(match[1] as string), nowMs, what);
}

/** 合法且存在的一天；不合法时抛 `upstream-error`。 */
function checkedDay(year: number, month: number, day: number, raw: string, what: string): string {
  const at = Date.UTC(year, month - 1, day);
  const date = new Date(at);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    throw failed('upstream-error', `上证 e 互动${what}的日期不存在：${raw}`);
  }
  return date.toISOString().slice(0, 10);
}

/** 时分校验后补零。 */
function clockOf(hour: string, minute: string, raw: string, what: string): string {
  const h = Number(hour);
  const m = Number(minute);
  if (!Number.isInteger(h) || h < 0 || h > 23 || !Number.isInteger(m) || m < 0 || m > 59) {
    throw failed('upstream-error', `上证 e 互动${what}的时间不合法：${raw}`);
  }
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * 上游时间 → 北京时间 `YYYY-MM-DD HH:MM`。
 *
 * 两种绝对写法都认（`2026-10-21 17:47` 与 `2026年11月27日 13:36`），
 * 相对写法只认 `今天` / `昨天` —— 认不出就报错，不猜。
 * @param raw - 上游文本。
 * @param nowMs - 读取时刻（相对写法的基准）。
 * @param what - 问题 / 回复（诊断用）。
 * @returns 规范化时间。
 */
export function normalizeFeedTime(raw: string, nowMs: number, what: string): string {
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})\s+(\d{1,2}):(\d{2})$/.exec(raw);
  if (match === null) match = /^(\d{4})年(\d{1,2})月(\d{1,2})日\s+(\d{1,2}):(\d{2})$/.exec(raw);
  if (match !== null) {
    const day = checkedDay(Number(match[1]), Number(match[2]), Number(match[3]), raw, what);
    return `${day} ${clockOf(match[4] as string, match[5] as string, raw, what)}`;
  }
  const relative = /^(今天|昨天)\s+(\d{1,2}):(\d{2})$/.exec(raw);
  if (relative !== null) {
    const day = shiftDay(shanghaiToday(nowMs), relative[1] === '昨天' ? -1 : 0);
    return `${day} ${clockOf(relative[2] as string, relative[3] as string, raw, what)}`;
  }
  throw failed('upstream-error', `上证 e 互动${what}的时间认不出：${raw}`);
}

/** 一条问答。 */
function parseInteractionItem(id: string, chunk: string, nowMs: number): EInteractionRow {
  const answerAt = chunk.indexOf('class="m_feed_detail m_qa"');
  const questionBlock = answerAt === -1 ? chunk : chunk.slice(0, answerAt);
  const answerBlock = answerAt === -1 ? '' : chunk.slice(answerAt);
  if (!questionBlock.includes('class="m_feed_detail m_qa_detail"')) {
    throw failed('upstream-error', `上证 e 互动 ${id} 不是问答结构。`);
  }

  const questionHtml = feedHtml(questionBlock, '问题');
  const company = /<a\b[^>]*>([\s\S]*?)\((\d{6})\)<\/a>/.exec(questionHtml);
  if (company === null) throw failed('upstream-error', `上证 e 互动 ${id} 的问题里没有公司代码。`);
  const name = textOf(company[1] as string).replace(/^[:：]\s*/, '');
  const code = company[2] as string;
  if (name === '') throw failed('upstream-error', `上证 e 互动 ${id} 的问题里没有公司名。`);
  const question = textOf(questionHtml.replace(company[0], ''));
  if (question === '') throw failed('upstream-error', `上证 e 互动 ${id} 的问题正文是空的。`);

  const asker = askerOf(questionBlock);
  const row: EInteractionRow = {
    id,
    code,
    name,
    ...(asker === undefined ? {} : { asker }),
    question,
    questionTime: feedTime(questionBlock, nowMs, '问题'),
  };

  if (answerBlock === '') return row;
  const answer = textOf(feedHtml(answerBlock, '回复'));
  if (answer === '') throw failed('upstream-error', `上证 e 互动 ${id} 的回复正文是空的。`);
  return { ...row, answer, answerTime: feedTime(answerBlock, nowMs, '回复') };
}

/**
 * 解析一页问答。
 *
 * 没有 `m_feed_item` 时，页面上的「暂无 / 暂时没有」才表示真的没有问答；
 * 两者都没有说明页面结构变了。
 * @param html - `feeds.do` 的响应文本。
 * @param nowMs - 读取时刻（相对时间的基准）。
 * @returns 问答载荷。
 */
export function parseInteractionPage(html: string, nowMs: number): EInteractionPayload {
  const items = [...html.matchAll(/<div class="m_feed_item" id="item-(\d+)">/g)];
  if (items.length === 0) {
    if (/暂无|暂时没有/.test(html)) return { rows: [] };
    throw failed('upstream-error', '上证 e 互动页面既没有问答，也没有「暂无」提示。');
  }
  const rows: EInteractionRow[] = [];
  for (const [index, item] of items.entries()) {
    const start = item.index;
    const end = items[index + 1]?.index ?? html.length;
    rows.push(parseInteractionItem(item[1] as string, html.slice(start, end), nowMs));
  }
  return { rows };
}

/** 参数里的 `date`；缺省交给调用方。 */
function dateParamOf(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !isDay(value)) {
    throw failed('bad-args', 'date 必须是 YYYY-MM-DD。');
  }
  return value;
}

/** 参数里的 `limit`。 */
function limitOf(value: unknown): number {
  if (value === undefined) return INTERACTION_LIMIT_DEFAULT;
  if (typeof value !== 'number' || !Number.isInteger(value)
    || value < INTERACTION_LIMIT_MIN || value > INTERACTION_LIMIT_MAX) {
    throw failed('bad-args', `limit 必须是 ${INTERACTION_LIMIT_MIN}–${INTERACTION_LIMIT_MAX} 的整数。`);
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
 * 造两个 dataset 面。
 * @param options - 时钟可注入（测试）。
 * @returns dataset 列表。
 */
export function sseDatasets(options: { readonly now?: () => number } = {}): readonly DatasetProvider[] {
  const now = options.now ?? (() => Date.now());

  const etfShares: DatasetProvider = {
    id: ETF_SHARES_DATASET,
    title: { zh: '上交所 ETF 份额', en: 'SSE ETF shares' },
    description: {
      zh: '某交易日全部沪市 ETF 的份额（万份），一行一只',
      en: 'Shares outstanding (10k units) for every SSE ETF on one trading day',
    },
    minIntervalMs: SHARES_MIN_INTERVAL_MS,
    cacheTtlMs: SHARES_MIN_INTERVAL_MS,
    params: {
      date: { type: 'string', description: '交易日 YYYY-MM-DD，缺省最近交易日' },
    },
    classifyError: classifyDatasetError,
    async read(ctx: DatasetReadContext): Promise<EtfSharesPayload> {
      const date = dateParamOf(ctx.params['date']) ?? latestTradingDay(now());
      const response = await ctx.port.fetchJson(sharesUrl(date), {
        headers: { Referer: SHARES_REFERER },
      });
      if (response.status === 429) {
        throw failed('rate-limited', '上交所 ETF 份额接口被限流（HTTP 429）。');
      }
      if (response.status < 200 || response.status >= 300) {
        throw failed('upstream-error', `上交所 ETF 份额接口返回 HTTP ${response.status}。`);
      }
      return parseEtfShares(response.body, date);
    },
  };

  const interaction: DatasetProvider = {
    id: E_INTERACTION_DATASET,
    title: { zh: '上证 e 互动问答', en: 'SSE e-interaction Q&A' },
    description: {
      zh: '上证 e 互动全市场最新问答（只做全市场；单公司这一版不支持）',
      en: 'Latest market-wide Q&A from SSE e-interaction (market-wide only in this version)',
    },
    minIntervalMs: INTERACTION_MIN_INTERVAL_MS,
    cacheTtlMs: INTERACTION_MIN_INTERVAL_MS,
    params: {
      limit: {
        type: 'integer',
        minimum: INTERACTION_LIMIT_MIN,
        maximum: INTERACTION_LIMIT_MAX,
        description: `条数，缺省 ${INTERACTION_LIMIT_DEFAULT}`,
      },
    },
    classifyError: classifyDatasetError,
    async read(ctx: DatasetReadContext): Promise<EInteractionPayload> {
      const limit = limitOf(ctx.params['limit']);
      const response = await ctx.port.fetchJson(interactionUrl(limit), {
        headers: { Referer: INTERACTION_REFERER },
      });
      if (response.status === 429) {
        throw failed('rate-limited', '上证 e 互动接口被限流（HTTP 429）。');
      }
      if (response.status < 200 || response.status >= 300) {
        throw failed('upstream-error', `上证 e 互动接口返回 HTTP ${response.status}。`);
      }
      if (typeof response.body !== 'string') {
        throw failed('upstream-error', '上证 e 互动返回的不是 HTML 文本。');
      }
      return parseInteractionPage(response.body, now());
    },
  };

  return [etfShares, interaction];
}
