/**
 * 盘口 tab：五档阶梯 + 逐笔成交。
 *
 * 两条订阅互相独立：`orderbook` 给档位，`trades` 给逐笔。逐笔被源拒绝
 * （`not-covered`）时整列隐藏、五档占满宽度；任一列失败都不影响另一列。
 * header 的最新价/涨跌/量额不在这里重复。
 *
 * 列按品种分两套：股票是「档位 / 价格 / 数量(股) / 合计(股)」，加密是
 * 「价格 / 数量(币) / 合计(计价币)」——加密的价格与数量按量级给小数位、合计用
 * K/M，而不是股票的 2 位小数与万/亿。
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
import {
  formatClock,
  formatCompact,
  formatDateTime,
  formatMarketPrice,
  formatPrice,
  formatVolume,
} from '../detail-format.ts';
import { useDataJournal, useDataNeed } from '../use-data-need.ts';
import { marketOfTicker } from './market.ts';
import type { DetailContext } from './types.ts';

/** 逐笔最多留多少笔；再多用户也读不完，还会把窄栏撑长。 */
const TRADE_LIMIT = 60;
/** 多久没有首帧就给出可重试的说明。 */
const SLOW_MS = 10_000;

/** 盘口按品种分两套列。 */
type BookMarket = 'stock' | 'crypto';

/** 一套列格式：价格、数量、累计合计，以及各列单位。 */
interface BookFormat {
  readonly price: (value: number | undefined) => string;
  readonly quantity: (value: number | undefined) => string;
  readonly total: (value: number | undefined) => string;
  readonly showLevel: boolean;
  readonly priceUnit?: string;
  readonly quantityUnit?: string;
  readonly totalUnit?: string;
}

/** 计价币种 → 单位（按界面语言）；认不出就不加括号。 */
const CURRENCY_UNITS: Readonly<Record<string, { readonly zh: string; readonly en: string }>> = {
  CNY: { zh: '元', en: 'CNY' },
  HKD: { zh: '港元', en: 'HKD' },
  USD: { zh: '美元', en: 'USD' },
  JPY: { zh: '日元', en: 'JPY' },
  EUR: { zh: '欧元', en: 'EUR' },
  GBP: { zh: '英镑', en: 'GBP' },
};

/** 常见的加密计价币；长尾后缀认不出时宁可少标单位，也不猜错。 */
const QUOTE_SUFFIXES = ['USDT', 'USDC', 'FDUSD', 'BUSD', 'USD', 'EUR', 'TRY', 'BTC', 'ETH', 'BNB', 'JPY'];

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

/**
 * 这个标的的盘口该用哪套列。
 *
 * `assetClass` 是调用方已经知道的；缺省按 venue 判——币安、CCXT 与 Infoway 的
 * 加密市场。预测市场/期货仍走股票那套（数量是份/张，合计是累计数量）。
 */
function bookMarketOf(venue: string, assetClass: string | undefined): BookMarket {
  if (assetClass === 'crypto') return 'crypto';
  const id = venue.toLowerCase();
  return id === 'binance' || id === 'binance-testnet' || id === 'infoway.crypto' || id.startsWith('ccxt.')
    ? 'crypto'
    : 'stock';
}

/** 加密交易对的两个币种；认不出时只给能认出的那一段。 */
function pairUnitsOf(ticker: string): { base?: string; quote?: string } {
  const at = ticker.indexOf(':');
  const raw = at >= 0 ? ticker.slice(at + 1) : ticker;
  if (raw.includes('/')) {
    const [base, rest] = raw.split('/');
    const quote = rest?.split(':')[0];
    return {
      ...(base === undefined || base === '' ? {} : { base }),
      ...(quote === undefined || quote === '' ? {} : { quote }),
    };
  }
  for (const quote of QUOTE_SUFFIXES) {
    if (raw.length > quote.length && raw.toUpperCase().endsWith(quote)) {
      return { base: raw.slice(0, -quote.length), quote };
    }
  }
  return {};
}

/** 按品种造列格式。 */
function bookFormatOf(
  market: BookMarket,
  ticker: string,
  locale: 'zh' | 'en',
  currency?: string,
): BookFormat {
  if (market === 'crypto') {
    const units = pairUnitsOf(ticker);
    return {
      price: formatMarketPrice,
      quantity: formatCompact,
      total: formatCompact,
      showLevel: false,
      ...(units.quote === undefined ? {} : { priceUnit: units.quote, totalUnit: units.quote }),
      ...(units.base === undefined ? {} : { quantityUnit: units.base }),
    };
  }
  const unit = currency === undefined ? undefined : CURRENCY_UNITS[currency.toUpperCase()]?.[locale];
  const share = locale === 'en' ? 'shares' : '股';
  return {
    price: formatPrice,
    quantity: formatVolume,
    total: formatVolume,
    showLevel: true,
    ...(unit === undefined ? {} : { priceUnit: unit }),
    quantityUnit: share,
    totalUnit: share,
  };
}

/** 带单位的表头文字。 */
function columnLabel(label: string, unit?: string): string {
  return unit === undefined ? label : `${label}(${unit})`;
}

/** 表头：价格 / 数量 / 合计。 */
function DepthHead(props: {
  readonly format: BookFormat;
  readonly locale: 'zh' | 'en';
}): ReactNode {
  const { format, locale } = props;
  return createElement('div', {
    className: 'dsh-invest-detail-depth-head',
    'data-testid': 'stock-detail-depth-head',
  },
  format.showLevel ? createElement('span', { className: 'dsh-invest-detail-depth-head-label' }, '') : null,
  createElement('span', null, columnLabel(copy(locale, '价格', 'Price'), format.priceUnit)),
  createElement('span', null, columnLabel(copy(locale, '数量', 'Size'), format.quantityUnit)),
  createElement('span', null, columnLabel(copy(locale, '合计', 'Total'), format.totalUnit)));
}

/** 一档。 */
function LevelRow(props: {
  readonly side: 'ask' | 'bid';
  readonly level: number;
  readonly price?: number;
  readonly volume?: number;
  readonly total?: number;
  readonly maxTotal: number;
  readonly tone: string;
  readonly format: BookFormat;
}): ReactNode {
  const { side, level, price, volume, total, maxTotal, tone, format } = props;
  const width = total !== undefined && maxTotal > 0 ? Math.min(100, (total / maxTotal) * 100) : 0;
  return createElement('div', {
    className: 'dsh-invest-detail-depth-row',
    'data-testid': `stock-detail-${side}-${level}`,
    'data-side': side,
  },
  format.showLevel
    ? createElement('span', { className: 'dsh-invest-detail-depth-label' }, `${side === 'ask' ? '卖' : '买'}${level}`)
    : null,
  createElement('span', { className: 'dsh-invest-detail-depth-price', style: { color: tone } }, format.price(price)),
  createElement('span', { className: 'dsh-invest-detail-depth-volume' }, format.quantity(volume)),
  createElement('span', { className: 'dsh-invest-detail-depth-total' }, format.total(total)),
  createElement('span', {
    className: 'dsh-invest-detail-depth-bar',
    'data-side': side,
    style: { width: `${width}%` },
  }));
}

/** 买一/卖一/价差。 */
function MidStrip(props: {
  readonly bids: readonly DepthLevel[];
  readonly asks: readonly DepthLevel[];
  readonly locale: 'zh' | 'en';
  readonly price: (value: number | undefined) => string;
}): ReactNode {
  const bid = props.bids[0]?.price;
  const ask = props.asks[0]?.price;
  const spread = bid === undefined || ask === undefined ? undefined : ask - bid;
  const mid = bid === undefined || ask === undefined ? undefined : (ask + bid) / 2;
  const spreadPct = spread === undefined || mid === undefined || mid === 0 ? undefined : (spread / mid) * 100;
  return createElement('div', { className: 'dsh-invest-detail-depth-mid', 'data-testid': 'stock-detail-depth-mid' },
    createElement('span', { 'data-testid': 'stock-detail-best-bid' }, `${copy(props.locale, '买一', 'Bid')} ${props.price(bid)}`),
    createElement('span', { 'data-testid': 'stock-detail-best-ask' }, `${copy(props.locale, '卖一', 'Ask')} ${props.price(ask)}`),
    createElement('span', { 'data-testid': 'stock-detail-spread' },
      spread === undefined
        ? copy(props.locale, '价差 —', 'Spread —')
        : `${copy(props.locale, '价差', 'Spread')} ${props.price(spread)}${spreadPct === undefined ? '' : ` (${spreadPct.toFixed(2)}%)`}`));
}

/** 一笔成交。 */
function TradeRow(props: {
  readonly trade: StreamTrade;
  readonly timezone?: string;
  readonly format: BookFormat;
}): ReactNode {
  const { trade, timezone, format } = props;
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
  createElement('span', { className: 'dsh-invest-detail-tape-price', style: tone === undefined ? {} : { color: tone } }, format.price(trade.price)),
  createElement('span', { className: 'dsh-invest-detail-tape-amount' }, format.quantity(trade.amount)));
}

/** 逐笔的去重键：有上游 id 用它，没有就按时间+价+量。 */
function tradeKey(trade: StreamTrade): string {
  return trade.id ?? `${trade.timestamp}\u0000${trade.price}\u0000${trade.amount}`;
}

/** 一档的权重：股票数股数，加密数计价金额（用于「合计」与背景条）。 */
function weightOf(level: DepthLevel | undefined, market: BookMarket): number {
  if (level === undefined) return 0;
  if (market === 'crypto') return (level.price ?? 0) * (level.volume ?? 0);
  return level.volume ?? 0;
}

/** 从最优档往外累计。 */
function totalsOf(levels: readonly (DepthLevel | undefined)[], market: BookMarket): number[] {
  let sum = 0;
  return levels.map((level) => {
    sum += weightOf(level, market);
    return sum;
  });
}

/** 盘口内容。 */
export function BookBody({ ctx }: { readonly ctx: DetailContext }): ReactNode {
  const parsed = parseDetailSymbol(ctx.target.instrumentId);
  const market = marketOfTicker(parsed.ticker, ctx.target.market);
  const bookMarket = bookMarketOf(parsed.venue, ctx.target.assetClass);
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
  const format = bookFormatOf(bookMarket, parsed.ticker, ctx.locale, snapshot?.currency);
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
    'data-market': bookMarket,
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
    const asks = Array.from({ length: Math.max(5, value.asks.length) }, (_, index) => value.asks[index]);
    const bids = Array.from({ length: Math.max(5, value.bids.length) }, (_, index) => value.bids[index]);
    const askTotals = totalsOf(asks, bookMarket);
    const bidTotals = totalsOf(bids, bookMarket);
    const maxTotal = Math.max(0, askTotals[askTotals.length - 1] ?? 0, bidTotals[bidTotals.length - 1] ?? 0);
    return createElement('div', { className: 'dsh-invest-detail-ladder' },
      createElement(DepthHead, { format, locale: ctx.locale }),
      ...asks.map((level, index) => ({ level, index })).reverse().map(({ level, index }, at) => LevelRow({
        side: 'ask',
        level: asks.length - at,
        price: level?.price,
        volume: level?.volume,
        total: askTotals[index],
        maxTotal,
        tone: 'var(--dsh-detail-up)',
        format,
      })),
      MidStrip({ bids: value.bids, asks: value.asks, locale: ctx.locale, price: format.price }),
      ...bids.map((level, index) => LevelRow({
        side: 'bid',
        level: index + 1,
        price: level?.price,
        volume: level?.volume,
        total: bidTotals[index],
        maxTotal,
        tone: 'var(--dsh-detail-down)',
        format,
      })));
  }

  /** 逐笔列的状态。 */
  function tapeState(): ReactNode {
    if (trades.length > 0) {
      return createElement('div', { className: 'dsh-invest-detail-tape-list', 'data-testid': 'stock-detail-trades-list' },
        ...trades.map((trade) => TradeRow({ trade, timezone, format })));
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
