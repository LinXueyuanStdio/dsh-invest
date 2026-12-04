/**
 * 「数据发布」列表页与 PMI 文章页的纯解析。
 *
 * 两页都是静态 HTML（响应头不带 charset，靠 meta 声明 UTF-8）；这里不碰网络：
 * 字节 → 文本 → 数值，`datasets.ts` 负责取数与错误分类。
 *
 * 正文的坑：一句话常被切成多个 `<span>`，把标签换成空格就会得到
 * 「（ PMI ）为 49.4%」——只压括号里的空格会一条都匹配不到，所以先整段删空白。
 *
 * @module dsh-invest-provider-nbs/host/parse
 */

import { PMI_TITLE_KEYWORD, type PmiPayload } from '../shared/pmi.ts';

/** 数据面错误码（核心按 `code` 折成客户端错误码）。 */
export class NbsError extends Error {
  readonly code: 'rate-limited' | 'upstream-error';

  constructor(code: 'rate-limited' | 'upstream-error', message: string) {
    super(message);
    this.name = 'NbsError';
    this.code = code;
  }
}

/** 先严格 UTF-8，失败再 GBK。Node 的 `TextDecoder` 只有在 full-icu 构建里认 `gbk`。 */
export function decodeText(bytes: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('gbk').decode(bytes);
  }
  return text.replace(/^\uFEFF/, '');
}

/** 列表页的条目：标题里含「采购经理指数」的第一个链接（同一篇文章有 PC / 移动三个副本）。 */
const ANCHOR = /<a\b[^>]*href="([^"]+)"[^>]*>[\s\S]*?<\/a>/g;

/**
 * 找最新一期 PMI 文章的相对链接。
 * @param html - 列表页。
 * @returns `href` 原文（相对列表页）；没有时 undefined。
 */
export function findPmiHref(html: string): string | undefined {
  for (const match of html.matchAll(ANCHOR)) {
    const href = match[1];
    if (href !== undefined && match[0].includes(PMI_TITLE_KEYWORD)) return href;
  }
  return undefined;
}

/**
 * 去掉 script/style 与标签，再删掉**全部**空白与 `&nbsp;`。
 *
 * 删空白不是美化：正文的 `（PMI）为49.4%` 被切成多个 span，任何按标签切词的做法
 * 都会在括号与数字两侧留下空格。
 * @param html - 文章页。
 * @returns 连成一段的正文。
 */
export function textOf(html: string): string {
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, '');
}

/** 一个百分数。 */
const PCT = String.raw`(\d+(?:\.\d+)?)%`;

/** 三个主指标。标题句是必需的；附注里的同名字样不带 `为 x%`，不会误中。 */
const MANUFACTURING = new RegExp(String.raw`制造业采购经理指数（PMI）为${PCT}`);
const NON_MANUFACTURING = new RegExp(String.raw`非制造业商务活动指数为${PCT}`);
const COMPOSITE = new RegExp(String.raw`综合PMI产出指数为${PCT}`);

/** 分档版式 ①：三者一句。 */
const TIERS_ALL = new RegExp(String.raw`大、中、小型企业PMI分别为${PCT}、${PCT}和${PCT}`);
/** 分档版式 ②：大型单说，中、小型合说。 */
const TIER_LARGE = new RegExp(String.raw`大型企业PMI为${PCT}`);
const TIERS_MIDS_MALL = new RegExp(String.raw`中、小型企业PMI分别为${PCT}和${PCT}`);
/** 分档版式 ③：三者各自成句。 */
const TIER_MEDIUM = new RegExp(String.raw`中型企业PMI为${PCT}`);
const TIER_SMALL = new RegExp(String.raw`小型企业PMI为${PCT}`);

/** 取第 `group` 个捕获组；没命中或不是有限数时 undefined。 */
function numOf(match: RegExpExecArray | null, group = 1): number | undefined {
  const raw = match?.[group];
  if (raw === undefined) return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

/** 分档缺失留 null，不编。 */
function nullable(value: number | undefined): number | null {
  return value ?? null;
}

/** 标题里的 `YYYY年M月` → `YYYY-MM`。 */
function periodOf(text: string): string {
  const match = /(\d{4})年(\d{1,2})月/.exec(text);
  const year = match?.[1];
  const month = match?.[2];
  if (year === undefined || month === undefined) {
    throw new NbsError('upstream-error', '统计局 PMI 文章里读不到「YYYY年M月」。');
  }
  return `${year}-${month.padStart(2, '0')}`;
}

/** 三种分档版式；都读不到就整组 null。 */
function tiersOf(text: string): Pick<PmiPayload, 'large' | 'medium' | 'small'> {
  const all = TIERS_ALL.exec(text);
  if (all !== null) {
    return { large: nullable(numOf(all, 1)), medium: nullable(numOf(all, 2)), small: nullable(numOf(all, 3)) };
  }
  const midSmall = TIERS_MIDS_MALL.exec(text);
  return {
    large: nullable(numOf(TIER_LARGE.exec(text))),
    medium: nullable(numOf(midSmall, 1) ?? numOf(TIER_MEDIUM.exec(text))),
    small: nullable(numOf(midSmall, 2) ?? numOf(TIER_SMALL.exec(text))),
  };
}

/**
 * 解析一篇文章。
 *
 * 三个主指标缺一个就抛 `upstream-error`：把它们折成 null 会让调用方以为「这个月
 * 没有 PMI」，而实际是版式变了。
 * @param html - 文章页。
 * @param sourceUrl - 文章地址（进载荷）。
 * @returns 最新一期。
 * @throws NbsError `upstream-error` 当正文为空、标题/主指标读不到。
 */
export function parsePmiArticle(html: string, sourceUrl: string): PmiPayload {
  const text = textOf(html);
  if (text === '') throw new NbsError('upstream-error', '统计局 PMI 文章正文为空。');

  const manufacturing = numOf(MANUFACTURING.exec(text));
  const nonManufacturing = numOf(NON_MANUFACTURING.exec(text));
  const composite = numOf(COMPOSITE.exec(text));
  if (manufacturing === undefined || nonManufacturing === undefined || composite === undefined) {
    throw new NbsError(
      'upstream-error',
      '统计局 PMI 文章里读不到制造业 / 非制造业 / 综合产出指数，版式可能变了。',
    );
  }

  return {
    period: periodOf(text),
    manufacturing,
    nonManufacturing,
    composite,
    ...tiersOf(text),
    sourceUrl,
  };
}
