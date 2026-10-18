/**
 * 内置的**模拟**行情来源。
 *
 * 为什么核心要带一个:自选主表在「没有任何真实数据源」的部署里也必须能打开
 * 并显示刷新/排序/详情,否则第一次装上它只会看到一列 `—`。模拟行情是
 * **确定性的**(同一 instrumentId 每次得到同一组数),所以它不是「随机假数据」,
 * 而是一份可以用来验证界面排序/涨跌配色的 fixture。
 *
 * ## 界面必须能看出它是模拟的
 *
 * `providerId` 固定为 {@link SIMULATED_QUOTE_SOURCE_ID};主表在状态行里显示
 * 「模拟行情」,详情页的分时/五档也标注模拟。真实 provider 插件注册自己的
 * source 后就会覆盖它(服务取最后注册的 source),不需要卸载。
 *
 * @module dsh-invest/host/watchlist/quotes
 */

import type { InstrumentId } from '../../shared/market/ids.ts';
import type {
  WatchlistQuote,
  WatchlistQuoteQuery,
  WatchlistQuoteSource,
} from '../../shared/watchlist.ts';

/** 模拟来源的 id。 */
export const SIMULATED_QUOTE_SOURCE_ID = 'core:simulated';

/** FNV-1a 32 位哈希:给每只票一个稳定的种子。 */
function hash32(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash >>> 0;
}

/** 线性同余伪随机数:同一 seed 的序列稳定。 */
function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

/** 保留两位(价格/额度的显示精度)。 */
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** 造一只票的模拟行情。 */
function quoteOf(instrumentId: InstrumentId, query: WatchlistQuoteQuery, now: number): WatchlistQuote {
  const id = String(instrumentId);
  const random = rng(hash32(id));
  const price = round2(3 + random() * 197);
  const pct = round2((random() * 2 - 1) * 4.5);
  const prevClose = round2(price / (1 + pct / 100));
  const chg = round2(price - prevClose);
  const label = query.labels?.[id];
  const code = label?.code ?? id.split(':').at(-1) ?? id;
  const spark: number[] = [];
  let point = prevClose;
  for (let index = 0; index < 48; index += 1) {
    point = Math.max(0.01, point + (random() * 2 - 1) * Math.max(0.01, prevClose * 0.004));
    spark.push(round2(point));
  }
  // 分时的最后一笔必须落在当前价上:否则 sparkline 的方向会和涨跌幅打架。
  spark[spark.length - 1] = price;
  return {
    instrumentId,
    code,
    ...(label?.name === undefined ? {} : { name: label.name }),
    ...(label?.market === undefined ? {} : { market: label.market }),
    price,
    prevClose,
    pct,
    chg,
    amount: Math.round(price * (1_000_000 + random() * 90_000_000)),
    turnover: round2(random() * 5),
    vr: round2(0.5 + random() * 2),
    spark,
    providerId: SIMULATED_QUOTE_SOURCE_ID,
    asOf: now,
    fetchedAt: now,
    stale: false,
  };
}

/**
 * 造一个确定性的模拟行情来源。
 * @param options - 时钟注入(测试用)。
 * @returns quote source。
 */
export function createSimulatedQuoteSource(options: { now?: () => number } = {}): WatchlistQuoteSource {
  const now = options.now ?? (() => Date.now());
  return {
    id: SIMULATED_QUOTE_SOURCE_ID,
    async quote(query) {
      const at = now();
      return query.instrumentIds.map((instrumentId) => quoteOf(instrumentId, query, at));
    },
  };
}
