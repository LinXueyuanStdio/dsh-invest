import type { ScriptMarket, ScriptTrade } from '../shared/indicator/engine.ts';
import { instrumentSymbolOf, type InstrumentParts } from '../shared/invest/identity.ts';
import { instrumentOfVelaSymbol } from '../shared/invest/vela-symbol.ts';
import { velaTimeframe, velaTimeframeMs } from '../shared/invest/timeframe.ts';
import { normalizeVenueClock, velaSessionOf } from '../shared/venue-clock.ts';
import type { HostFeed } from './feed/index.ts';

export interface ScriptSeries extends InstrumentParts {
  timeframe: string;
  session?: 'regular' | 'extended';
  chartStyle?: string;
}

export type TradeReader = (ref: InstrumentParts, range?: { from: number; to: number }) => Promise<readonly ScriptTrade[] | AsyncIterable<readonly ScriptTrade[]>>;

/** 主序列由调用方提供，次级查询沿用当前工作区的行情路由。 */
export async function scriptMarket(query: ScriptSeries, feed?: HostFeed, trades?: TradeReader): Promise<ScriptMarket> {
  const timeframe = velaTimeframe(query.timeframe);
  if (!timeframe) throw new Error('不支持的脚本周期 ' + query.timeframe);
  // Pine 用 tickerid 区分同名现货和合约，原生 Vela 键会丢失市场轴。
  const tickerId = (ref: InstrumentParts) => instrumentSymbolOf(ref);
  const symbol = tickerId(query);
  function refOf(id: string) {
    if (id === symbol || id === query.ticker) return query;
    const other = instrumentOfVelaSymbol(id);
    if (!other) return { ...query, ticker: id };
    return other.venue === query.venue && !other.market ? { ...other, market: query.market } : other;
  }
  async function symbolInfoOf(id: string) {
    const ref = refOf(id);
    const row = await feed?.symbolInfo?.(ref.venue, ref.ticker, ref.market).catch(() => undefined);
    const clock = normalizeVenueClock(row?.clock);
    const spec = velaSessionOf(clock);
    return {
      ticker: ref.ticker, tickerid: tickerId(ref), prefix: ref.venue,
      timezone: clock?.timezone ?? 'Etc/UTC',
      session: query.session === 'extended' ? spec.sessionExtended ?? spec.session : spec.session,
      ...(row?.mintick ? { mintick: row.mintick, pricescale: Math.round(1 / row.mintick), minmove: 1 } : {}),
      ...(row?.type ? { type: row.type } : {}),
      ...(row?.base ? { basecurrency: row.base } : {}),
      ...(row?.quote ? { currency: row.quote } : {}),
      ...(row?.description ? { description: row.description } : {}),
    };
  }
  return {
    symbol, timeframe, symbolInfo: await symbolInfoOf(symbol), symbolInfoOf,
    session: query.session, chartStyle: query.chartStyle,
    ...(trades ? { trades: (id: string, range: { from: number; to: number }) => trades(refOf(id), range) } : {}),
    async fetchSeries(id, tf, range) {
      const resolution = velaTimeframe(tf);
      if (!feed || !resolution) throw new Error('缺少行情服务或周期不可用 ' + tf);
      const { venue, market, ticker } = refOf(id);
      // PineTS 的日期窗口已含二级序列预热期。未指定 calc_bars_count 时，
      // 不能让行情源用默认 300 根截掉窗口尾部。两端都可能正好是开盘时间。
      const step = velaTimeframeMs(resolution);
      const limit = range.limit ?? (step && range.from !== undefined && range.to !== undefined
        ? Math.floor((range.to - range.from) / step) + 1
        : undefined);
      const result = await feed.bars({ venue, ticker, market, timeframe: resolution, session: query.session, ...range, limit });
      if (result.stale) throw new Error('二级行情已过期');
      return result.bars;
    },
  };
}
