import { useEffect, useRef, useState } from 'react';
import type { OrderBookLevel } from './types.ts';

/**
 * Provider ticket 的盘口数据接缝。
 *
 * 和通用 Ticket 同一条规则：HTTP `loadBook` 只负责首屏，后续更新走
 * `subscribeBook`（核心接 `/dsh-invest/detail/ws` 的 depth section），不轮询。
 * provider 自定义卡只需要拿返回的 levels 画 `OrderBook`，不用自己管订阅生命周期。
 */
export interface OrderBookFeedOptions {
  readonly venue: string;
  readonly instrument: string;
  readonly book?: readonly OrderBookLevel[];
  readonly loadBook?: (venue: string, instrument: string) => Promise<readonly OrderBookLevel[]>;
  readonly subscribeBook?: (venue: string, instrument: string, onLevels: (levels: readonly OrderBookLevel[]) => void) => () => void;
}

export function useOrderBook(options: OrderBookFeedOptions): readonly OrderBookLevel[] {
  const { venue, instrument } = options;
  const [levels, setLevels] = useState<readonly OrderBookLevel[]>(() => options.book ?? []);
  const loadBookRef = useRef(options.loadBook);
  const subscribeBookRef = useRef(options.subscribeBook);
  const liveBook = useRef(false);
  useEffect(() => { loadBookRef.current = options.loadBook; }, [options.loadBook]);
  useEffect(() => { subscribeBookRef.current = options.subscribeBook; }, [options.subscribeBook]);
  useEffect(() => {
    let alive = true;
    liveBook.current = false;
    setLevels(options.book ?? []);
    if (instrument === '') return () => { alive = false; };
    const load = loadBookRef.current;
    if (load !== undefined) {
      void load(venue, instrument).then((next) => { if (alive && !liveBook.current) setLevels(next); }).catch(() => { /* 保留上一份 */ });
    }
    const off = subscribeBookRef.current?.(venue, instrument, (next) => {
      if (!alive) return;
      liveBook.current = true;
      setLevels(next);
    });
    return () => {
      alive = false;
      off?.();
    };
  }, [venue, instrument]);
  return levels;
}
