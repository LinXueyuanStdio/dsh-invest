/**
 * hover K 线的取数与短缓存。
 *
 * 预取与卡片打开走同一条请求：鼠标在行上停一下就开始读，等 hover 卡真正挂载时
 * 直接复用这条 in-flight/刚完成的 promise，不重复打宿主。窗口结束后由卡片自己
 * 订阅实时 bar；这里只负责历史与一次性预取。
 *
 * @module dsh-invest/client/quote-chart-data
 */

import type { BarRange, OHLCV } from '@luxalgo/vela';
import type { ContractSpec, MarketFamily } from '../shared/invest/identity.ts';
import type { WatchlistChartTarget } from '../shared/watchlist.ts';
import { marketIdentityIn, venueMarketOf } from './chart/venue-market.ts';
import { venueInfoOf } from './chart/venue-timeframes.ts';
import { loadDetailBars } from './detail-bars.ts';
import { quoteChartPlanOf, type QuoteChartPlan } from './quote-chart-plan.ts';

/** 自选行交给 hover 图的结构化标的；family 给实时订阅兜底。 */
export interface QuoteChartTarget extends WatchlistChartTarget {
  readonly family?: MarketFamily;
}

/** 实时订阅用的市场身份，由 venue 的市场声明补出来。 */
export interface QuoteChartIdentity {
  readonly family: MarketFamily;
  readonly contract?: ContractSpec;
}

/** 一次 hover 需要的全部数据。 */
export interface QuoteChartData {
  readonly plan: QuoteChartPlan;
  readonly bars: readonly OHLCV[];
  readonly identity?: QuoteChartIdentity;
}

/** 预取结果的短暂保留：跨过 hover 的悬停延迟，不成为永久数据缓存。 */
const CACHE_MS = 15_000;
const CACHE_MAX = 12;
const CACHE = new Map<string, { readonly at: number; readonly promise: Promise<QuoteChartData> }>();

function cacheKeyOf(target: QuoteChartTarget, locale: 'zh' | 'en'): string {
  return [
    locale,
    target.venue,
    target.market ?? '',
    target.ticker,
    target.family ?? '',
  ].join('\u0000');
}

function evictExpired(now: number): void {
  for (const [key, entry] of CACHE) {
    if (now - entry.at >= CACHE_MS) CACHE.delete(key);
  }
  while (CACHE.size > CACHE_MAX) {
    const oldest = CACHE.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    CACHE.delete(oldest);
  }
}

function withinPlan(bars: readonly OHLCV[], plan: QuoteChartPlan): OHLCV[] {
  const from = plan.from;
  const to = plan.to;
  const filtered = bars
    .filter((bar) => Number.isFinite(bar.time)
      && (from === undefined || bar.time >= from)
      && (to === undefined || bar.time <= to))
    .sort((left, right) => left.time - right.time);
  return filtered.length > plan.limit ? filtered.slice(-plan.limit) : filtered;
}

function rangeOf(plan: QuoteChartPlan): BarRange {
  return {
    limit: plan.limit,
    ...(plan.from === undefined ? {} : { from: plan.from }),
    ...(plan.to === undefined ? {} : { to: plan.to }),
    ...(plan.mode === 'intraday' ? { session: 'regular' } : {}),
  };
}

/**
 * 读一次 hover 图的数据。相同标的在短缓存窗口内复用同一条 promise。
 * @param target - 结构化标的。
 * @param locale - 界面语言（venue 投影按它登记展示名）。
 * @param now - 当前时刻；单测可注入。
 * @returns 计划、历史 bar 与实时订阅身份。
 */
export function loadQuoteChartData(
  target: QuoteChartTarget,
  locale: 'zh' | 'en',
  now = Date.now(),
): Promise<QuoteChartData> {
  const key = cacheKeyOf(target, locale);
  const cached = CACHE.get(key);
  if (cached !== undefined && now - cached.at < CACHE_MS) return cached.promise;
  const promise = (async (): Promise<QuoteChartData> => {
    const info = await venueInfoOf(target.venue, locale);
    const plan = quoteChartPlanOf({
      ...(info?.timeframes === undefined ? {} : { timeframes: info.timeframes }),
      ...(info?.clock === undefined ? {} : { clock: info.clock }),
      now,
    });
    const bars = withinPlan(
      await loadDetailBars(
        {
          venue: target.venue,
          ticker: target.ticker,
          ...(target.market === undefined ? {} : { market: target.market }),
        },
        plan.timeframe,
        rangeOf(plan),
      ),
      plan,
    );
    const declared = target.market === undefined
      ? (info === undefined ? undefined : venueMarketOf(info, target.market))
      : marketIdentityIn(info, target.market)
        ?? (info === undefined ? undefined : venueMarketOf(info, target.market));
    const identity: QuoteChartIdentity | undefined = declared !== undefined
      ? {
        family: declared.family,
        ...(declared.contract === undefined ? {} : { contract: declared.contract }),
      }
      : target.family === undefined ? undefined : { family: target.family };
    return {
      plan,
      bars,
      ...(identity === undefined ? {} : { identity }),
    };
  })();
  CACHE.set(key, { at: now, promise });
  void promise.catch(() => {
    if (CACHE.get(key)?.promise === promise) CACHE.delete(key);
  });
  evictExpired(now);
  return promise;
}

/**
 * hover 前的预取：把 Vela 模块与这段历史先拉到本地。
 *
 * 失败不外抛：卡片打开时会按正常错误态再读一次，预取不该制造未处理的拒绝。
 * @param target - 结构化标的。
 * @param locale - 界面语言。
 */
export async function preloadQuoteHoverChart(
  target: QuoteChartTarget,
  locale: 'zh' | 'en',
): Promise<void> {
  void import('@luxalgo/vela').catch(() => undefined);
  void import('./chart/vela-locale.ts').catch(() => undefined);
  try {
    await loadQuoteChartData(target, locale);
  } catch {
    // 打开卡片时重新请求并显示错误态。
  }
}
