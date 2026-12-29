import type { ScriptMarket, ScriptTrade } from 'dsh-invest';
import type { Kline } from 'pinets';

/** 顺序消费现有行情湖分页。只保留当前 K 线与当前页，同毫秒保持源端成交 ID 顺序。 */
export async function* contractTape(market: ScriptMarket, bars: readonly Kline[]) {
  try {
    const source = await market.trades?.(market.symbol, { from: bars[0]!.openTime, to: bars.at(-1)!.closeTime });
    if (!source) throw new Error('没有逐笔数据源');
    const pages = Symbol.asyncIterator in source ? source : [source];
    let index = 0;
    let rows: ScriptTrade[] = [];
    let volume = 0, shortfall = 0, low = Infinity, high = 0;
    const finish = () => {
      const bar = bars[index++]!;
      const tolerance = bar.volume * 1e-8;
      if (volume > bar.volume + tolerance || volume + shortfall + tolerance < bar.volume
        || (rows.length ? rows[0]!.price !== bar.open || rows.at(-1)!.price !== bar.close
          || bar.high !== high || bar.low !== low : bar.volume !== 0)) {
        throw new Error('逐笔与 K 线不一致 ' + new Date(bar.openTime).toISOString());
      }
      const completed = rows;
      rows = [];
      volume = shortfall = high = 0;
      low = Infinity;
      return completed;
    };
    for await (const page of pages) {
      for (const trade of page) {
        if (trade.timestamp < bars[0]!.openTime || trade.timestamp >= bars.at(-1)!.closeTime) continue;
        while (trade.timestamp >= bars[index]!.closeTime) yield finish();
        const prev = rows.at(-1);
        if (trade.timestamp < bars[index]!.openTime || (prev && prev.timestamp > trade.timestamp)
          || !Number.isFinite(trade.price + trade.amount) || !(trade.amount > 0 && trade.price > 0) || !Number.isSafeInteger(trade.timestamp)) throw new Error('无效逐笔或时间倒序');
        volume += trade.amount;
        shortfall += trade.maxAmountShortfall ?? 0;
        low = Math.min(low, trade.price);
        high = Math.max(high, trade.price);
        rows.push(trade);
      }
    }
    while (index < bars.length) yield finish();
  } catch (error) {
    throw Object.assign(new Error('合约逐笔不可用 ' + String(error)), { code: 'data-unavailable' });
  }
}
