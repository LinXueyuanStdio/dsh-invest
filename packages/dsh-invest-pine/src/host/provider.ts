import type { ScriptBar, ScriptMarket } from 'dsh-invest';
import type { Context, Indicator, IProvider, ISymbolInfo, Kline, PeriodType } from 'pinets';
import { contractSession } from './contract.ts';
import { footprintBuilder } from '../shared/footprint.ts';

type Runtime = typeof import('pinets');

function periodOf(runtime: Runtime, timeframe: string) {
  const tf = timeframe.toUpperCase();
  if (runtime.TIMEFRAME_PERIOD_INFO[tf]) return runtime.TIMEFRAME_PERIOD_INFO[tf];
  const match = /^(\d+)([SDWMY]?)$/.exec(tf);
  if (!match) throw new Error('无法确定收盘时间 ' + timeframe);
  const units: Record<string, PeriodType> = { S: 'second', D: 'day', W: 'week', M: 'month', Y: 'month' };
  return { periodType: units[match[2]!] ?? 'minute', multiplier: Number(match[1]) * (match[2] === 'Y' ? 12 : 1) };
}

function convert(runtime: Runtime, tf: string, info: Record<string, unknown>, bar: ScriptBar): Kline {
  const { periodType, multiplier } = periodOf(runtime, tf);
  // 部分连续市场的收盘时间为周期内最后一毫秒。统一到半开区间，真实缺口仍由覆盖检查拒绝。
  const continuousEnd = info.session === '24x7' ? runtime.computeNextPeriodStart(bar.time, periodType, multiplier) : undefined;
  const closeTime = continuousEnd !== undefined && bar.closeTime === continuousEnd - 1 ? continuousEnd
    : bar.closeTime ?? continuousEnd ?? (typeof info.session === 'string' && info.session !== '24x7' && typeof info.timezone === 'string'
    ? runtime.computeSessionClose(bar.time, info.session, info.timezone, periodType, multiplier)
    : runtime.computeNextPeriodStart(bar.time, periodType, multiplier));
  return {
    openTime: bar.time, closeTime, open: bar.open, high: bar.high, low: bar.low, close: bar.close, volume: bar.volume ?? 0,
    quoteAssetVolume: 0, numberOfTrades: 0, takerBuyBaseAssetVolume: 0, takerBuyQuoteAssetVolume: 0, ignore: 0,
  };
}

// Vela 在浏览器挂载图表时才注册变换。宿主在原始 K 线上逐根生成同一视图。
function heikinAshi(bar: Kline, previous?: Kline): Kline {
  const open = previous ? (previous.open + previous.close) / 2 : (bar.open + bar.close) / 2;
  const close = (bar.open + bar.high + bar.low + bar.close) / 4;
  return { ...bar, open, close, high: Math.max(bar.high, open, close), low: Math.min(bar.low, open, close) };
}

function unavailable(message: string) {
  return Object.assign(new Error(message), { code: 'data-unavailable' });
}

/** PineTS 会把某些二级读取异常折成 na，执行结束时仍需检查本次读取是否完整。 */
export function createProvider(runtime: Runtime, market: ScriptMarket, initial: readonly ScriptBar[]) {
  const main = market.symbol;
  const derived = market.chartStyle === 'heikinashi';
  const ticker = derived ? runtime.withTickerModifier(main, 'heikinashi') : main;
  const ids = new Map<string, string>();
  const conditions = new Set<string>();
  const installed = new WeakSet<Context>();

  // PineTS 0.13 在 request.security 内按冒号切掉交易所，并把第二段
  // 当 ticker。给已求值的参数一个会话内别名，进 IProvider 时还原完整身份。
  function instrument(id: unknown): unknown {
    if (Array.isArray(id)) return [instrument(id[0]), ...id.slice(1)];
    if (typeof id !== 'string') return id;
    const symbol = id || ticker;
    if (!symbol.includes(':')) return symbol;
    const alias = '__dsh_' + encodeURIComponent(symbol);
    ids.set(alias, symbol);
    return alias;
  }
  function bind(ctx: Context) {
    if (installed.has(ctx)) return;
    installed.add(ctx);
    const request = ctx.pine.request;
    for (const key of ['security', 'security_lower_tf']) {
      const call = request[key].bind(request);
      request[key] = (symbol: unknown, ...args: unknown[]) => call(instrument(symbol), ...args);
    }
    const condition = ctx.pine.alertcondition;
    ctx.pine.alertcondition = (...args: unknown[]) => {
      const title = typeof args[1] === 'string' ? args[1] : ((args[1] ?? args[0]) as { title?: unknown } | undefined)?.title;
      if (typeof title === 'string') conditions.add(title);
      return condition(...args);
    };
  }
  function forSession(indicator: Indicator) {
    const compiled = indicator.prepare();
    // 转译函数的属性包含 Pine 版本和低周期切片，透传它们。缓存的 Indicator 保持只读。
    const fn = new Proxy(compiled.fn, {
      apply(target, self, args) {
        bind(args[0]);
        const call = () => Reflect.apply(target, self, args);
        return contract ? contract.run(args[0], call) : call();
      },
    });
    return new Proxy(indicator, {
      get(target, key) {
        return key === 'prepare' ? () => ({ ...compiled, fn }) : Reflect.get(target, key);
      },
    });
  }
  const info = { ticker: main, tickerid: main, ...market.symbolInfo,
    ...(market.contract ? { mintick: market.contract.tick, currency: market.contract.currency } : {}) };
  const metadata = new Map<string, Promise<Record<string, unknown>>>();
  function symbolInfo(symbol: string): Promise<Record<string, unknown>> {
    if (symbol === main || symbol === info.ticker || symbol === info.tickerid) return Promise.resolve(info);
    let value = metadata.get(symbol);
    if (!value) {
      value = market.symbolInfoOf?.(symbol) ?? Promise.resolve({ ticker: symbol, tickerid: symbol });
      metadata.set(symbol, value);
    }
    return value;
  }
  const toMain = (bar: ScriptBar) => convert(runtime, market.timeframe, info, bar);
  const raw = initial.map(toMain);
  const rows: Kline[] = derived ? [] : raw;
  if (derived) for (const bar of raw) rows.push(heikinAshi(bar, rows.at(-1)));
  const contract = market.contract && contractSession(runtime, market.contract, market, rows);
  const series = new Map<string, Kline[]>();
  let failure: Error | undefined;
  const mainSeries = (symbol: string, tf: string) =>
    (symbol === main || symbol === info.ticker || symbol === info.tickerid) && tf === market.timeframe;
  const provider: IProvider = {
    configure() {},
    async getSymbolInfo(symbol) {
      return await symbolInfo(runtime.stripTickerModifier(ids.get(symbol) ?? symbol)) as unknown as ISymbolInfo;
    },
    async getMarketData(symbol, tf, limit, from, to) {
      symbol = ids.get(symbol) ?? symbol;
      const parts = runtime.splitTickerModifier(symbol);
      const ha = parts.modifier === 'heikinashi';
      if (mainSeries(parts.symbol, tf) && (!ha || derived)) {
        const source = ha ? rows : raw;
        if (from === undefined) return source.slice();
        let i = source.length;
        while (i > 0 && source[i - 1]!.openTime >= from) i--;
        return source.slice(i);
      }
      const end = Math.min(to ?? Infinity, rows.at(-1)!.closeTime);
      const key = JSON.stringify([symbol, tf]);
      try {
        if (!market.fetchSeries) throw unavailable('未接入二级行情');
        const data = await market.fetchSeries(parts.symbol, tf, { limit, from, to: end });
        const meta = await symbolInfo(parts.symbol);
        const history = data.map(b => convert(runtime, tf, meta, b))
          .filter(b => b.openTime >= (from ?? -Infinity) && b.openTime < end);
        if (!history.length || (!series.has(key) && !history.some(b => b.closeTime <= end))) throw unavailable('没有已收盘的行情');
        // 连续市场的二级行情必须覆盖回放窗口，交易所休市的间隔交给原生时段处理。
        if (meta.session === '24x7') {
          const begin = Math.max(from ?? 0, rows[0]!.openTime);
          if (history.at(-1)!.closeTime < end || (limit == null && history[0]!.openTime > begin)
            || history.some((b, i) => i > 0 && b.openTime > begin && b.openTime > history[i - 1]!.closeTime)) {
            throw unavailable('二级行情覆盖不完整');
          }
        }
        if (ha) for (let i = 0; i < history.length; i++) history[i] = heikinAshi(history[i]!, history[i - 1]);
        // PineTS 的 lookahead_off 用当前高周期区间定位上一根。保留区间边界，
        // 不把回放截止时刻之后才能知道的 OHLCV 交给脚本。
        for (const b of history) {
          if (b.closeTime > end) b.open = b.high = b.low = b.close = b.volume = NaN;
        }
        series.set(key, history);
        return history.slice();
      } catch (error) {
        failure = unavailable(symbol + ' ' + tf + ' 行情不可用 ' + String(error));
        return [];
      }
    },
    async getFootprintData(symbol, tf, _limit, from, to) {
      symbol = ids.get(symbol) ?? symbol;
      const windows = mainSeries(runtime.stripTickerModifier(symbol), tf) ? rows : series.get(JSON.stringify([symbol, tf])) ?? [];
      const wanted = windows.filter(b => b.openTime >= (from ?? 0) && b.openTime < (to ?? Infinity)
        && b.closeTime <= rows.at(-1)!.closeTime);
      try {
        if (!wanted.length) return [];
        const trades = await market.trades?.(runtime.stripTickerModifier(symbol), {
          from: wanted[0]!.openTime, to: wanted.at(-1)!.closeTime,
        });
        const builder = footprintBuilder(wanted);
        if (trades && Symbol.asyncIterator in trades) {
          for await (const page of trades) builder.add(page);
        } else builder.add(trades ?? []);
        const result = builder.finish();
        // 逐笔窗口可能从某根 K 线中途开始。仅核对时间戳会漏掉这种截断。
        const volumes = new Map(result.map(b => [b.openTime,
          b.levels.reduce((sum, level) => sum + level.buyVolume + level.sellVolume, 0)]));
        if (!result.length) throw unavailable('所选区间没有逐笔成交');
        for (const bar of wanted) {
          const total = volumes.get(bar.openTime) ?? 0;
          const difference = bar.volume - total;
          const tolerance = bar.volume * 1e-8;
          if (difference < -tolerance || difference > tolerance + builder.maxShortfall(bar.openTime)) {
            throw unavailable('逐笔成交量未覆盖 K 线 ' + new Date(bar.openTime).toISOString());
          }
        }
        return result;
      } catch (error) {
        failure = unavailable(symbol + ' ' + tf + ' 订单流不可用 ' + String(error));
        return [];
      }
    },
  };
  return {
    provider, ticker, forSession, conditions, contract,
    hasSecondary: () => series.size > 0,
    check(ctx?: Context) {
      // 没有 mintick 时 PineTS 在调用 getFootprintData 之前就会告警并返回 na。
      // 上层不能将这类空账本当成一次成功回测。
      const warning = ctx?.warnings.find(w => w.method === 'request.footprint');
      if (warning && !failure) failure = unavailable(main + ' 订单流不可用 ' + warning.message);
      if (failure) throw failure;
    },
    append(bars: readonly ScriptBar[]) {
      failure = undefined;
      for (const bar of bars) {
        if (bar.time < rows.at(-1)!.openTime) throw new Error('历史修正需要重建脚本会话');
        if (bar.time === raw.at(-1)!.openTime) {
          raw.pop();
          if (derived) rows.pop();
        }
        const candle = toMain(bar);
        raw.push(candle);
        if (derived) rows.push(heikinAshi(candle, rows.at(-1)));
      }
    },
  };
}
