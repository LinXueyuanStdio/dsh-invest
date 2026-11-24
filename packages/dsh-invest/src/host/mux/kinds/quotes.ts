/**
 * 自选报价 kind：`workspace + sorted(ids)` → 宿主侧轮询合并。
 *
 * 旧路径是每个页面自己 `GET /watchlist/quotes`：两个页面 = 两倍请求，后台标签页
 * 也照发。收编之后**一个身份只查一次上游**，多个订阅者共用一帧；节奏由客户端给的
 * `refreshSec` 决定，作为宿主侧的**下限**（宿主不会比它更快，上游更慢时如实更慢）。
 *
 * 为什么 `refreshSec` 进身份：它决定轮询节奏，而节奏是这条上游的行为。两个页面
 * 偏好不同却共用一个上游，只能有一个赢 —— 那会让「设置里的 5 秒」变成谎话。
 *
 * @module dsh-invest/host/mux/kinds/quotes
 */

import type { WatchlistQuote, WatchlistQuoteResult, WatchlistScope } from '../../../shared/watchlist.ts';
import { WATCHLIST_LIMITS } from '../../../shared/watchlist.ts';
import type { KindInfo } from '../../../shared/mux/wire.ts';
import type { MuxPlanner } from '../broker.ts';
import type { MuxHandle, MuxSink } from '../server.ts';

/** kind 目录项。 */
export const QUOTES_KIND_INFO: KindInfo = {
  id: 'quotes',
  title: { zh: '自选报价', en: 'Quotes' },
  key: 'structured',
  delivery: 'latest',
  version: 1,
};

/** 归一后的 key。 */
export interface QuotesKey {
  readonly ids: readonly string[];
  /** 客户端要的最小推送间隔（秒）；宿主不会比它更快。 */
  readonly refreshSec: number;
  /** `true` = 全局自选；缺省按工作区。与 HTTP 的 `?scope=global` 同一个开关。 */
  readonly global: boolean;
}

/** 构造参数。 */
export interface QuotesPlannerOptions {
  /** 按浏览器会话解析作用域（与 HTTP 路由同一个解析器）。 */
  readonly scopeOf: (sessionId: string | undefined, global: boolean) => Promise<WatchlistScope>;
  /** 读一批报价；生产实现是 `WatchlistService.getQuotes`。 */
  readonly read: (scope: WatchlistScope, ids: readonly string[]) => Promise<WatchlistQuoteResult>;
  /** 推送间隔的绝对下限（毫秒）；只用来让测试不必真的等 5 秒。 */
  readonly minIntervalMs?: number;
}

/** 造一个 `bad-args`：server 会把它折成一条 `err(bad-args)`。 */
function badArgs(message: string): never {
  throw Object.assign(new Error(message), { code: 'bad-args' });
}

/** 失败消息的文本投影。 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** `refreshSec` 的值域：与两个子插件的偏好一致（1..300 秒）。 */
const REFRESH_SEC_MIN = 1;
const REFRESH_SEC_MAX = 300;
const DEFAULT_REFRESH_SEC = 5;

/**
 * 归一 quotes 的 key。
 *
 * `ids` 去重并**排序**：顺序不进身份，否则同一批标的换个顺序就是另一条上游。
 * @param raw - 客户端给的原始值。
 * @returns 规整后的 key；非法时抛 `bad-args`。
 */
export function normalizeQuotesKey(raw: unknown): QuotesKey {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) badArgs('key 必须是对象');
  const row = raw as Record<string, unknown>;
  const rawIds = row['ids'];
  if (!Array.isArray(rawIds) || rawIds.length === 0) badArgs('ids 必须是非空数组');
  const ids: string[] = [];
  for (const value of rawIds) {
    if (typeof value !== 'string' || value.trim() === '') badArgs('ids 只能包含非空字符串');
    ids.push(value.trim());
  }
  const unique = [...new Set(ids)].sort();
  if (unique.length > WATCHLIST_LIMITS.quoteBatch) {
    badArgs(`一次最多查 ${String(WATCHLIST_LIMITS.quoteBatch)} 只标的`);
  }
  const rawRefresh = row['refreshSec'];
  if (rawRefresh !== undefined && (typeof rawRefresh !== 'number' || !Number.isFinite(rawRefresh))) {
    badArgs('refreshSec 必须是数字');
  }
  const refreshSec = rawRefresh === undefined
    ? DEFAULT_REFRESH_SEC
    : Math.min(REFRESH_SEC_MAX, Math.max(REFRESH_SEC_MIN, Math.round(rawRefresh)));
  const global = row['global'];
  if (global !== undefined && typeof global !== 'boolean') badArgs('global 必须是布尔值');
  return { ids: unique, refreshSec, global: global === true };
}

/**
 * 造 quotes 规划器。
 * @param options - 作用域解析、读取面与节奏下限。
 * @returns 规划器。
 */
export function createQuotesPlanner(options: QuotesPlannerOptions): MuxPlanner {
  return async (request) => {
    const key = normalizeQuotesKey(request.key);
    const scope = await options.scopeOf(request.sessionId, key.global);
    const intervalMs = Math.max(
      options.minIntervalMs ?? 0,
      key.refreshSec * 1_000,
    );
    const identity = [
      'quotes',
      key.global ? 'global' : (request.sessionId ?? ''),
      String(intervalMs),
      key.ids.join(','),
    ].join('\u0000');

    return {
      identity,
      open: async (sink: MuxSink): Promise<MuxHandle> => {
        let stopped = false;
        let inFlight = false;
        let timer: ReturnType<typeof setInterval> | undefined;

        const readOnce = async (): Promise<void> => {
          // 上游比设置慢时**跳过**这一拍，而不是并发再发一次：慢就该如实慢。
          if (stopped || inFlight) return;
          inFlight = true;
          try {
            const result = await options.read(scope, key.ids);
            if (stopped) return;
            if (result.ok) {
              sink.push({ quotes: result.quotes } satisfies { quotes: readonly WatchlistQuote[] }, { asOf: Date.now() });
              return;
            }
            // 报价读失败是一条可重试的帧：订阅还在，下一拍可能就恢复。
            sink.error(result.code === 'quote-source-missing' ? 'not-implemented' : 'upstream-error', result.message);
          } catch (error) {
            if (!stopped) sink.error('upstream-error', messageOf(error));
          } finally {
            inFlight = false;
          }
        };

        // 先读一次（首屏已由 HTTP 给过，这一帧是订阅后的第一份后续快照），再按节奏轮询。
        void readOnce();
        timer = setInterval(() => { void readOnce(); }, intervalMs);
        (timer as { unref?: () => void }).unref?.();

        return {
          stop: () => {
            if (stopped) return;
            stopped = true;
            if (timer !== undefined) clearInterval(timer);
            timer = undefined;
          },
          refresh: () => { void readOnce(); },
          mode: 'poll',
          intervalMs,
        };
      },
    };
  };
}
