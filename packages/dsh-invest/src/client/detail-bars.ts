/**
 * 详情 K 线的 bars 读取：宿主 `/router/history` 或插件直连 provider。
 *
 * 从 `instrument-detail-chart` 抽出，因为新的详情实例与插件 tab 都要取 bars，
 * 而它们不该 import 一个 React 组件。provider 按 venue 缓存：切标的只换请求，
 * 不重建目录/能力缓存。
 *
 * @module dsh-invest/client/detail-bars
 */

import type { BarRange, DataProvider, OHLCV } from '@luxalgo/vela';
import { parseDetailSymbol } from './detail-model.ts';
import { createHostProvider } from './chart/host-provider.ts';
import { clientChartProviderOf } from './chart/provider-registry.ts';
import { barsHistory } from './history/bars-store.ts';
import { cachedBarsFor } from './history/query.ts';

/** 图上一屏的根数；与 Vela 深度的缺省档一致。 */
export const DETAIL_BARS = 240;

/** 取 bars 的等待上限：上游挂住时也要落到可重试的说明，不能永远转圈。 */
export const BARS_TIMEOUT_MS = 20_000;

/**
 * 一个 venue 一个 provider 实例。
 *
 * 详情页每次切标的都重建图，但 provider 的目录/能力缓存没有必要跟着重建。
 */
const PROVIDERS = new Map<string, DataProvider>();

/**
 * 取某个 venue 的 bars provider。
 * @param venue - 数据源 id。
 * @returns provider；第一次调用时才创建并缓存。
 */
export function detailProviderOf(venue: string): DataProvider {
  const cached = PROVIDERS.get(venue);
  if (cached !== undefined) return cached;
  const direct = clientChartProviderOf(venue)?.create;
  const provider = direct === undefined
    ? createHostProvider(venue, undefined, { router: true })
    : direct() as DataProvider;
  PROVIDERS.set(venue, provider);
  return provider;
}

/**
 * 默认取 bars。`symbol` 是 `venue:ticker`。
 * @param symbol - 标的 id。
 * @param timeframe - Vela 周期。
 * @param range - Vela 的区间；缺省取一屏。
 * @returns 升序 bars；认不出 venue/ticker 时抛错（由调用方落成可重试的说明）。
 */
export async function loadDetailBars(
  symbol: string,
  timeframe: string,
  range: BarRange = { limit: DETAIL_BARS },
): Promise<readonly OHLCV[]> {
  const { venue, ticker } = parseDetailSymbol(symbol);
  if (venue === '' || ticker === '') throw new Error(`无法解析标的:${symbol}`);
  const identity = {
    venue,
    ticker,
    timeframe,
    ...(range.session === undefined ? {} : { session: range.session }),
  };
  const cached = await cachedBarsFor(identity, range, { store: barsHistory() });
  if (cached !== undefined) return cached;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => { reject(new Error('K 线读取超时。')); }, BARS_TIMEOUT_MS);
  });
  try {
    const bars = await Promise.race([
      detailProviderOf(venue).getBars(ticker, timeframe, range),
      timeout,
    ]);
    if (bars.length > 0) {
      await barsHistory().merge(identity, bars, { closedOnly: true, coveredFrom: bars[0]?.time });
    }
    return bars;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
