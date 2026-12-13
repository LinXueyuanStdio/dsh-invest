/**
 * 日线切面:J-Quants(`api.jquants.com/v2/equities/bars/daily`)。
 *
 * 需要 API Key(`JQUANTS_API_KEY`):免费档每分钟 5 次请求、数据延迟 12 周,付费档
 * 才有近期数据。一次读按一年一个窗口往回翻,凑够一页就停,翻页用 `pagination_key`。
 *
 * @module dsh-invest-provider-jpx/host/history
 */

import type { Bar, EgressPort, HistoryFacet, HistoryQuery } from 'dsh-invest';
import {
  CHUNK_DAYS,
  JQUANTS_BASE,
  KEY_ENV,
  MAX_CHUNKS,
  PAGE_SIZE,
  REQUEST_INTERVAL_MS,
  TIMEFRAMES,
  USER_AGENT,
  barsUrl,
  dateStampOf,
  jpxCodeOf,
  jquantsCodeOf,
} from '../shared/descriptor.ts';
import { JpxError, classifyJpxError } from './errors.ts';
import { barsOf } from './parse.ts';

const DAY = 86_400_000;

/** 日线切面的可注入面。 */
export interface HistoryOptions {
  /** API 根;测试注入。 */
  readonly base?: string;
  /** 钥匙来源;缺省读启动环境。 */
  readonly environment?: () => Record<string, string | undefined>;
  /** 时钟;测试注入。 */
  readonly now?: () => number;
  /** 两次请求之间的最小间隔;测试传 0。 */
  readonly intervalMs?: number;
}

/**
 * 造日线切面。
 * @param options - 源站、钥匙、时钟与节奏(测试)。
 * @returns `HistoryFacet`。
 */
export function jpxHistoryFacet(options: HistoryOptions = {}): HistoryFacet {
  const base = options.base ?? JQUANTS_BASE;
  const environment = options.environment ?? (() => process.env);
  const now = options.now ?? (() => Date.now());
  const interval = Math.max(0, options.intervalMs ?? REQUEST_INTERVAL_MS);
  let lastAt = 0;

  const pace = async (): Promise<void> => {
    if (interval === 0) return;
    const wait = interval - (Date.now() - lastAt);
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastAt = Date.now();
  };

  return {
    caps: {
      timeframes: [...TIMEFRAMES],
      pageSize: PAGE_SIZE,
      adjust: ['none'],
    },

    async fetch(q: HistoryQuery, port: EgressPort) {
      const code = jpxCodeOf(q.series.symbol);
      if (code === undefined) {
        throw new JpxError('not-covered', `${q.series.symbol} 不是 JPX 的四位数代码`);
      }
      if (!(TIMEFRAMES as readonly string[]).includes(q.series.timeframe)) {
        throw new JpxError('not-covered', `JPX 只有日线,没有 ${q.series.timeframe}`);
      }
      const key = environment()[KEY_ENV]?.trim();
      if (key === undefined || key === '') {
        throw new JpxError(
          'not-covered',
          `缺少 ${KEY_ENV}:J-Quants 的日线要 API Key,配在启动环境或工作区凭据里(免费档数据延迟 12 周)。`,
        );
      }

      const to = Number.isFinite(q.to) ? q.to as number : now();
      const limit = Math.max(1, Math.min(PAGE_SIZE, Math.floor(q.limit ?? PAGE_SIZE)));
      const from = Number.isFinite(q.from) ? q.from as number : to - limit * DAY;
      if (from >= to) return { bars: [] };

      const jquantsCode = jquantsCodeOf(code);
      const collected = new Map<number, Bar>();
      let windowTo = to;
      for (let chunk = 0; chunk < MAX_CHUNKS && windowTo > from; chunk += 1) {
        const windowFrom = Math.max(from, windowTo - CHUNK_DAYS * DAY);
        let cursor: string | undefined;
        for (let page = 0; page < 4; page += 1) {
          await pace();
          const response = await port.fetchJson(
            barsUrl(jquantsCode, dateStampOf(windowFrom), dateStampOf(windowTo), cursor, base),
            { headers: { 'x-api-key': key, 'user-agent': USER_AGENT } },
          );
          if (response.status === 429) {
            throw new JpxError('rate-limited', 'J-Quants 限流(HTTP 429),请稍后再读。');
          }
          if (response.status === 401 || response.status === 403) {
            throw new JpxError('not-covered', `J-Quants 拒绝了这个 Key(HTTP ${response.status})。`);
          }
          if (response.status < 200 || response.status >= 300) {
            throw new JpxError('upstream-error', `J-Quants 返回 HTTP ${response.status}`);
          }
          const parsed = barsOf(response.body);
          for (const bar of parsed.bars) {
            if (bar.eventTime < from || bar.eventTime > to) continue;
            collected.set(bar.eventTime, bar);
          }
          if (parsed.next === undefined) break;
          cursor = parsed.next;
        }
        if (collected.size >= limit) break;
        windowTo = windowFrom - 1;
      }

      const inside = [...collected.values()].sort((left, right) => left.eventTime - right.eventTime);
      const tail = inside.length > limit ? inside.slice(inside.length - limit) : inside;
      return { bars: tail };
    },

    classifyError: classifyJpxError,
  };
}
