/**
 * 盘口 tab：五档阶梯 + 逐笔成交。
 *
 * 两条订阅互相独立：`orderbook` 给档位，`trades` 给逐笔。逐笔被源拒绝
 * （`not-covered`）时整列隐藏、五档占满宽度；任一列失败都不影响另一列。
 * header 的最新价/涨跌/量额不在这里重复。
 *
 * 订阅随组件挂载：tab 切走即卸载、退订；隐藏实例由 `active` 暂停。
 *
 * @module dsh-invest/client/instrument/book-body
 */

import { createElement, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { DepthLevel, DepthSnapshot } from '../../shared/detail.ts';
import type { StreamTrade } from '../../shared/invest/stream.ts';
import type { Need } from '../mux/needs.ts';
import { copy, parseDetailSymbol } from '../detail-model.ts';
import { formatClock, formatDateTime, formatPrice, formatQuantity, formatVolume } from '../detail-format.ts';
import { useDataJournal, useDataNeed } from '../use-data-need.ts';
import { marketOfTicker } from './market.ts';
import type { DetailContext } from './types.ts';

/** 逐笔最多留多少笔；再多用户也读不完，还会把窄栏撑长。 */
const TRADE_LIMIT = 60;
/** 多久没有首帧就给出可重试的说明。 */
const SLOW_MS = 10_000;

/** `loading` 持续超过 {@link SLOW_MS} 后翻真。 */
function useSlow(status: string): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (status !== 'loading') {
      setSlow(false);
      return undefined;
    }
    const timer = setTimeout(() => { setSlow(true); }, SLOW_MS);
    return () => { clearTimeout(timer); };
  }, [status]);
  return slow;
}

/** 一档。 */
function LevelRow(props: {
  readonly side: 'ask' | 'bid';
  readonly level: number;
  readonly price?: number;
  readonly volume?: number;
  readonly maxVolume: number;
  readonly tone: string;
}): ReactNode {
  const { side, level, price, volume, maxVolume, tone } = props;
  const width = volume !== undefined && maxVolume > 0 ? Math.min(100, (volume / maxVolume) * 100) : 0;
  return createElement('div', {
    className: 'dsh-invest-detail-depth-row',
    'data-testid': `stock-detail-${side}-${level}`,
    'data-side': side,
  },
  createElement('span', { className: 'dsh-invest-detail-depth-label' }, `${side === 'ask' ? '卖' : '买'}${level}`),
  createElement('span', { className: 'dsh-invest-detail-depth-price', style: { color: tone } }, price === undefined ? '—' : formatPrice(price)),
  createElement('span', { className: 'dsh-invest-detail-depth-volume' }, volume === undefined ? '—' : formatVolume(volume)),
  createElement('span', { className: 'dsh-invest-detail-depth-bar', style: { width: `${width}%` } }));
}

/** 买一/卖一/价差。 */
function MidStrip(props: {
  readonly bids: readonly DepthLevel[];
  readonly asks: readonly DepthLevel[];
  readonly locale: 'zh' | 'en';
}): ReactNode {
  const bid = props.bids[0]?.price;
  const ask = props.asks[0]?.price;
  const spread = bid === undefined || ask === undefined ? undefined : ask - bid;
  const mid = bid === undefined || ask === undefined ? undefined : (ask + bid) / 2;
  const spreadPct = spread === undefined || mid === undefined || mid === 0 ? undefined : (spread / mid) * 100;
  return createElement('div', { className: 'dsh-invest-detail-depth-mid', 'data-testid': 'stock-detail-depth-mid' },
    createElement('span', { 'data-testid': 'stock-detail-best-bid' }, `${copy(props.locale, '买一', 'Bid')} ${formatPrice(bid)}`),
    createElement('span', { 'data-testid': 'stock-detail-best-ask' }, `${copy(props.locale, '卖一', 'Ask')} ${formatPrice(ask)}`),
    createElement('span', { 'data-testid': 'stock-detail-spread' },
      spread === undefined
        ? copy(props.locale, '价差 —', 'Spread —')
        : `${copy(props.locale, '价差', 'Spread')} ${formatPrice(spread)}${spreadPct === undefined ? '' : ` (${spreadPct.toFixed(2)}%)`}`));
}

/** 一笔成交。 */
function TradeRow(props: {
  readonly trade: StreamTrade;
  readonly timezone?: string;
}): ReactNode {
  const { trade, timezone } = props;
  const tone = trade.side === 'buy'
    ? 'var(--dsh-detail-up)'
    : trade.side === 'sell'
      ? 'var(--dsh-detail-down)'
      : undefined;
  return createElement('div', {
    className: 'dsh-invest-detail-tape-row',
    'data-testid': 'stock-detail-trade',
    'data-side': trade.side ?? 'unknown',
  },
  createElement('span', { className: 'dsh-invest-detail-tape-time' }, formatClock(trade.timestamp, timezone)),
  createElement('span', { className: 'dsh-invest-detail-tape-price', style: tone === undefined ? {} : { color: tone } }, formatPrice(trade.price)),
  createElement('span', { className: 'dsh-invest-detail-tape-amount' }, formatQuantity(trade.amount)));
}

/** 逐笔的去重键：有上游 id 用它，没有就按时间+价+量。 */
function tradeKey(trade: StreamTrade): string {
  return trade.id ?? `${trade.timestamp}\u0000${trade.price}\u0000${trade.amount}`;
}

/** 盘口内容。 */
export function BookBody({ ctx }: { readonly ctx: DetailContext }): ReactNode {
  const parsed = parseDetailSymbol(ctx.target.instrumentId);
  const market = marketOfTicker(parsed.ticker, ctx.target.market);
  const identity = [
    parsed.venue,
    market.ticker,
    market.family ?? '',
    market.contract === undefined ? '' : JSON.stringify(market.contract),
  ].join('\u0000');
  const bookNeed = useMemo<Need | undefined>(
    () => parsed.venue === '' || market.ticker === ''
      ? undefined
      : {
        kind: 'orderbook',
        venue: parsed.venue,
        symbol: market.ticker,
        ...(market.family === undefined ? {} : { family: market.family }),
        ...(market.contract === undefined ? {} : { contract: market.contract }),
      },
    [parsed.venue, market.ticker, market.family, market.contract],
  );
  const tradesNeed = useMemo<Need | undefined>(
    () => parsed.venue === '' || market.ticker === ''
      ? undefined
      : {
        kind: 'trades',
        venue: parsed.venue,
        symbol: market.ticker,
        ...(market.family === undefined ? {} : { family: market.family }),
        ...(market.contract === undefined ? {} : { contract: market.contract }),
      },
    [parsed.venue, market.ticker, market.family, market.contract],
  );

  const book = useDataNeed<DepthSnapshot>(bookNeed, { active: ctx.visible });
  const [trades, setTrades] = useState<readonly StreamTrade[]>([]);
  const [tradesOff, setTradesOff] = useState(false);

  useEffect(() => {
    setTrades([]);
    setTradesOff(false);
  }, [identity]);

  const onTrade = useCallback((trade: StreamTrade) => {
    setTrades((prev) => {
      const key = tradeKey(trade);
      if (prev.some((one) => tradeKey(one) === key)) return prev;
      const next = [trade, ...prev];
      return next.length > TRADE_LIMIT ? next.slice(0, TRADE_LIMIT) : next;
    });
  }, []);
  const tape = useDataJournal<StreamTrade>(tradesNeed, onTrade, { active: ctx.visible, enabled: !tradesOff });

  const tradesUnsupported = tape.status === 'error' && (tape.code === 'not-covered' || tape.code === 'unsupported');
  useEffect(() => {
    if (tradesUnsupported) setTradesOff(true);
  }, [tradesUnsupported]);

  const bookSlow = useSlow(book.status);
  const tapeSlow = useSlow(tape.status);

  const snapshot = book.status === 'ready'
    && Array.isArray(book.value?.bids)
    && Array.isArray(book.value?.asks)
    ? book.value
    : undefined;
  const hasTape = trades.length > 0 && !tradesUnsupported;
  const timezone = snapshot?.timezone;
  const bookAsOf = book.status === 'ready' ? book.asOf : undefined;
  const bookStale = book.status === 'ready' && book.stale;

  if (snapshot === undefined && !hasTape) {
    return bookState();
  }

  return createElement('div', {
    className: 'dsh-invest-detail-depth',
    'data-testid': 'stock-detail-depth',
    'data-tape': tradesUnsupported ? 'off' : 'on',
  },
  createElement('div', { className: 'dsh-invest-detail-book' },
    createElement('div', { className: 'dsh-invest-detail-book-side' },
      snapshot === undefined ? bookState() : ladder(snapshot),
      tradesUnsupported
        ? createElement('p', { className: 'dsh-invest-detail-tape-note', 'data-testid': 'stock-detail-trades-note' },
          copy(ctx.locale, '该源不提供逐笔成交。', 'No tick-by-tick trades for this source.'))
        : null),
    tradesUnsupported ? null : createElement('div', { className: 'dsh-invest-detail-tape', 'data-testid': 'stock-detail-trades' },
      createElement('div', { className: 'dsh-invest-detail-tape-head' },
        createElement('span', { className: 'dsh-invest-detail-tape-title' }, copy(ctx.locale, '逐笔成交', 'Trades')),
        trades.length === 0
          ? null
          : createElement('span', { className: 'dsh-invest-detail-tape-count', 'data-testid': 'stock-detail-trades-count' }, `${trades.length}`)),
      tapeState())),
  snapshot === undefined ? null : footer(snapshot));

  /** 盘口列的三种非就绪状态。 */
  function bookState(): ReactNode {
    if (book.status === 'loading') {
      return createElement('div', { className: 'dsh-invest-detail-state', 'data-testid': 'stock-detail-loading' },
        bookSlow
          ? copy(ctx.locale, '暂未收到盘口，可重试。', 'No order book yet. Retry?')
          : copy(ctx.locale, '正在读取盘口…', 'Loading order book…'),
        bookSlow
          ? createElement('button', {
            type: 'button',
            className: 'dsh-invest-detail-retry',
            'data-testid': 'stock-detail-retry',
            onClick: () => { book.retry(); },
          }, copy(ctx.locale, '重试', 'Retry'))
          : null);
    }
    if (book.status === 'error') {
      const message = book.code === 'not-covered'
        ? copy(ctx.locale, '该标的暂不支持盘口。', 'No order book for this instrument.')
        : book.message || copy(ctx.locale, '盘口读取失败。', 'Failed to load the order book.');
      return createElement('div', {
        className: 'dsh-invest-detail-state dsh-invest-detail-error',
        'data-testid': 'stock-detail-error',
        role: 'alert',
      },
      message,
      createElement('button', {
        type: 'button',
        className: 'dsh-invest-detail-retry',
        'data-testid': 'stock-detail-retry',
        onClick: () => { book.retry(); },
      }, copy(ctx.locale, '重试', 'Retry')));
    }
    return createElement('div', { className: 'dsh-invest-detail-state', 'data-testid': 'stock-detail-empty' },
      copy(ctx.locale, '暂无盘口数据。', 'No order book.'));
  }

  /** 五档阶梯。 */
  function ladder(value: DepthSnapshot): ReactNode {
    const maxVolume = Math.max(0, ...value.bids.map((one) => one.volume), ...value.asks.map((one) => one.volume));
    const asks = Array.from({ length: Math.max(5, value.asks.length) }, (_, index) => value.asks[index]);
    const bids = Array.from({ length: Math.max(5, value.bids.length) }, (_, index) => value.bids[index]);
    return createElement('div', { className: 'dsh-invest-detail-ladder' },
      ...asks.slice().reverse().map((level, index) => LevelRow({
        side: 'ask',
        level: asks.length - index,
        price: level?.price,
        volume: level?.volume,
        maxVolume,
        tone: 'var(--dsh-detail-up)',
      })),
      MidStrip({ bids: value.bids, asks: value.asks, locale: ctx.locale }),
      ...bids.map((level, index) => LevelRow({
        side: 'bid',
        level: index + 1,
        price: level?.price,
        volume: level?.volume,
        maxVolume,
        tone: 'var(--dsh-detail-down)',
      })));
  }

  /** 逐笔列的状态。 */
  function tapeState(): ReactNode {
    if (trades.length > 0) {
      return createElement('div', { className: 'dsh-invest-detail-tape-list', 'data-testid': 'stock-detail-trades-list' },
        ...trades.map((trade) => TradeRow({ trade, timezone })));
    }
    if (tape.status === 'error') {
      return createElement('div', { className: 'dsh-invest-detail-tape-state', 'data-testid': 'stock-detail-trades-error' },
        tape.message || copy(ctx.locale, '逐笔读取失败。', 'Failed to load trades.'),
        createElement('button', {
          type: 'button',
          className: 'dsh-invest-detail-retry',
          'data-testid': 'stock-detail-trades-retry',
          onClick: () => { tape.retry(); },
        }, copy(ctx.locale, '重试', 'Retry')));
    }
    if (tape.status === 'loading') {
      return createElement('div', { className: 'dsh-invest-detail-tape-state', 'data-testid': 'stock-detail-trades-loading' },
        tapeSlow
          ? copy(ctx.locale, '尚未收到逐笔成交。', 'No trades yet.')
          : copy(ctx.locale, '正在读取逐笔…', 'Loading trades…'),
        tapeSlow
          ? createElement('button', {
            type: 'button',
            className: 'dsh-invest-detail-retry',
            'data-testid': 'stock-detail-trades-retry',
            onClick: () => { tape.retry(); },
          }, copy(ctx.locale, '重试', 'Retry'))
          : null);
    }
    return createElement('div', { className: 'dsh-invest-detail-tape-state', 'data-testid': 'stock-detail-trades-empty' },
      copy(ctx.locale, '等待成交…', 'Waiting for trades…'));
  }

  /** 盘口底部：数据时间、休市、非实时。 */
  function footer(value: DepthSnapshot): ReactNode {
    const stale = value.stale === true || bookStale;
    return createElement('div', { className: 'dsh-invest-detail-depth-foot' },
      createElement('span', { 'data-testid': 'stock-detail-depth-time' }, formatDateTime(bookAsOf, value.timezone)),
      value.marketClosed === true
        ? createElement('span', { className: 'dsh-invest-detail-badge', 'data-testid': 'stock-detail-market-closed' }, copy(ctx.locale, '休市', 'Closed'))
        : null,
      stale
        ? createElement('span', { className: 'dsh-invest-detail-stale', 'data-testid': 'stock-detail-stale' },
          value.note ?? copy(ctx.locale, '非实时行情。', 'Not a live quote.'))
        : null);
  }
}
