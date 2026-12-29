import type { PaperBar } from 'dsh-invest';
import type { BinancePaperPublic } from './binance-paper-public.ts';

const MARK_TTL_MS = 5_000;

/** 同一执行器的模拟账本共享行情。只有在本次运行中取得的报价才有采样时间。 */
export function createPaperMarks(
  now: () => number,
  publicData: BinancePaperPublic | undefined,
  lastBar: (symbol: string) => Promise<PaperBar | undefined>,
) {
  const quotes = new Map<string, { readonly at?: number; readonly price: number }>();
  return {
    restore(saved: ReadonlyMap<string, number>): void {
      // 每轮对账都会恢复账本。存档没有报价时间，只能用于断网兜底，不能覆盖已有行情或续期。
      for (const [symbol, price] of saved) {
        if (!quotes.has(symbol)) quotes.set(symbol, { price });
      }
    },
    recordFill(symbol: string, at: number, price: number): void {
      // 配了公开行情时，成交价不能替代交易所标记价。
      if (publicData === undefined) quotes.set(symbol, { at, price });
    },
    peek(symbol: string): number | undefined {
      return quotes.get(symbol)?.price;
    },
    async priceOf(symbol: string, fallback: number): Promise<number> {
      const cached = quotes.get(symbol);
      const at = now();
      if (cached?.at !== undefined && at - cached.at < MARK_TTL_MS) return cached.price;
      const price = await publicData?.markPrice(symbol) ?? (await lastBar(symbol))?.close;
      if (price === undefined || !Number.isFinite(price) || price <= 0) return cached?.price ?? fallback;
      quotes.set(symbol, { at, price });
      return price;
    },
  };
}
