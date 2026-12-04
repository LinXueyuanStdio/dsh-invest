/**
 * `nbs:pmi` 的取数：列表页 → 最新一期《采购经理指数运行情况》文章 → 解析。
 *
 * 没有参数。PMI 是月频，调用方只要「最新一期」；上游也没有稳定可查的历史接口，
 * 要历史只能按文章地址自己回溯。
 *
 * @module dsh-invest-provider-nbs/host/datasets
 */

import type { DatasetProvider, EgressPort } from 'dsh-invest';
import {
  CACHE_TTL_MS,
  MIN_INTERVAL_MS,
  NBS_RELEASES_PAGE2_URL,
  NBS_RELEASES_URL,
  PMI_DATASET,
  USER_AGENT,
} from '../shared/pmi.ts';
import { NbsError, decodeText, findPmiHref, parsePmiArticle } from './parse.ts';

/** 出站面只用到 fetchJson。 */
type Port = Pick<EgressPort, 'fetchJson'>;

/** 两页列表：第一页 8 条，第二页 15 条。 */
const LIST_URLS = [NBS_RELEASES_URL, NBS_RELEASES_PAGE2_URL] as const;

/**
 * 读一页 HTML。
 *
 * 编码在这里定：上游响应头不写 charset，只能拿字节自己解（实测是 UTF-8）。
 * @param port - 出站面。
 * @param url - 页面地址。
 * @param what - 诊断用。
 * @returns 页面文本。
 * @throws NbsError `rate-limited` / `upstream-error`。
 */
export async function fetchPage(port: Port, url: string, what: string): Promise<string> {
  let response: Awaited<ReturnType<EgressPort['fetchJson']>>;
  try {
    response = await port.fetchJson(url, {
      headers: { 'user-agent': USER_AGENT, accept: 'text/html,*/*' },
      binary: true,
    });
  } catch (error) {
    throw new NbsError('upstream-error', `${what}请求失败：${error instanceof Error ? error.message : String(error)}`);
  }
  if (response.status === 429) throw new NbsError('rate-limited', `${what}被限流（HTTP 429），请稍后再读。`);
  if (response.status < 200 || response.status >= 300) {
    throw new NbsError('upstream-error', `${what}返回 HTTP ${response.status}。`);
  }
  return response.bytes === undefined
    ? (typeof response.body === 'string' ? response.body : '')
    : decodeText(response.bytes);
}

/**
 * 造 PMI 数据面。
 * @returns dataset 列表。
 */
export function nbsDatasets(): readonly DatasetProvider[] {
  const pmi: DatasetProvider = {
    id: PMI_DATASET,
    title: { zh: '中国采购经理指数', en: 'China PMI' },
    description: {
      zh: '国家统计局最新一期制造业 / 非制造业 / 综合 PMI，另含大中小型企业分档（无参数，只读最新一期）',
      en: "NBS's latest China manufacturing, non-manufacturing and composite PMI, with the size-tier breakdown",
    },
    minIntervalMs: MIN_INTERVAL_MS,
    cacheTtlMs: CACHE_TTL_MS,
    async read(ctx) {
      for (const listUrl of LIST_URLS) {
        const listHtml = await fetchPage(ctx.port, listUrl, '统计局数据发布列表');
        const href = findPmiHref(listHtml);
        if (href === undefined) continue;
        const sourceUrl = new URL(href, listUrl).href;
        const articleHtml = await fetchPage(ctx.port, sourceUrl, '统计局采购经理指数文章');
        return parsePmiArticle(articleHtml, sourceUrl);
      }
      throw new NbsError('upstream-error', '统计局「数据发布」最近两页里没有《采购经理指数运行情况》。');
    },
  };

  return [pmi];
}
