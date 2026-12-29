import type { ScriptTrade, SubscribeTrades } from 'dsh-invest';
import type { FootprintBar, FootprintSource } from '@luxalgo/vela-pinets';

/** 只累计有主动方向的成交。缺失的价位数据保留 na，不用挂单量或 K 线猜测。 */
export function footprintsOf(trades: readonly ScriptTrade[], windows: readonly { openTime: number; closeTime: number }[]): FootprintBar[] {
  const builder = footprintBuilder(windows);
  builder.add(trades);
  return builder.finish();
}

/** 已校验的归档分批喂入同一价格网格，不持有全区间逐笔或 ID 集合。 */
export function footprintBuilder(windows: readonly { openTime: number; closeTime: number }[]) {
  const groups = new Map<number, Map<number, FootprintBar['levels'][number]>>();
  const shortfalls = new Map<number, number>();
  function add(trades: readonly ScriptTrade[]) {
    const seen = new Set<string>();
    for (const trade of trades) {
      if ((trade.side !== 'buy' && trade.side !== 'sell') || !(trade.price > 0 && trade.amount > 0) || !Number.isFinite(trade.price + trade.amount + trade.timestamp)) continue;
      if (trade.id && seen.has(trade.id)) continue;
      if (trade.id) seen.add(trade.id);
      let lo = 0, hi = windows.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (windows[mid]!.openTime <= trade.timestamp) lo = mid + 1;
        else hi = mid;
      }
      const bar = windows[lo - 1];
      if (!bar || trade.timestamp >= bar.closeTime) continue;
      const bound = trade.maxAmountShortfall;
      if (bound && bound > 0 && Number.isFinite(bound)) {
        shortfalls.set(bar.openTime, (shortfalls.get(bar.openTime) ?? 0) + bound);
      }
      const levels = groups.get(bar.openTime) ?? new Map<number, FootprintBar['levels'][number]>();
      groups.set(bar.openTime, levels);
      const level = levels.get(trade.price) ?? { price: trade.price, buyVolume: 0, sellVolume: 0 };
      if (trade.side === 'buy') level.buyVolume += trade.amount;
      else level.sellVolume += trade.amount;
      levels.set(trade.price, level);
    }
  }
  function finish() {
    return [...groups].sort(([a], [b]) => a - b).map(([openTime, levels]) => ({
      openTime, levels: [...levels.values()].sort((a, b) => a.price - b.price),
    }));
  }
  return { add, finish, maxShortfall: (openTime: number) => shortfalls.get(openTime) ?? 0 };
}

/** Vela 按实际 request.footprint 调用订退，普通指标不订阅逐笔。 */
export function chartFootprints(subscribe: SubscribeTrades): FootprintSource {
  const tapes = new Map<string, { rows: ScriptTrade[]; stop(): void; listeners: Set<() => void> }>();
  const source: FootprintSource = async (symbol, tf, range) => {
    const rows = tapes.get(symbol)?.rows ?? [];
    const minutes = Number(tf);
    const duration = /^(\d*)([sdw])$/i.exec(tf);
    const scale: Record<string, number> = { s: 1000, d: 86400000, w: 604800000 };
    const step = minutes > 0 ? minutes * 60000
      : duration ? Number(duration[1] || 1) * scale[duration[2]!.toLowerCase()]! : 0;
    if (!step || !rows.length) return [];
    const start = range.from ?? 0;
    const end = range.to ?? Date.now() + 1;
    const times = new Set(rows.filter(row => row.timestamp >= start && row.timestamp < end)
      .map(row => start + Math.floor((row.timestamp - start) / step) * step));
    return footprintsOf(rows, [...times].sort((a, b) => a - b).map(openTime => ({ openTime, closeTime: Math.min(end, openTime + step) })));
  };
  source.onChange = (symbol, _tf, listener) => {
    let tape = tapes.get(symbol);
    if (!tape) {
      const rows: ScriptTrade[] = [];
      const listeners = new Set<() => void>();
      const stop = subscribe(symbol, trade => {
        rows.push(trade);
        // 第一笔到达时补一次图，之后由 Vela 行情尾帧推进，避免逐笔全量重算。
        if (rows.length === 1) for (const changed of listeners) changed();
        if (rows.length > 8192) rows.splice(0, 2048);
      });
      tape = { rows, stop, listeners };
      tapes.set(symbol, tape);
    }
    tape.listeners.add(listener);
    return () => {
      if (tape.listeners.delete(listener) && tape.listeners.size === 0) { tape.stop(); tapes.delete(symbol); }
    };
  };
  return source;
}
