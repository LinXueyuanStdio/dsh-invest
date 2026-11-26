/**
 * 盘口 tab：只画 orderbook（档位），不重复 header 的报价摘要。
 *
 * 订阅随组件挂载：tab 切走即卸载、退订；隐藏实例由 `active` 暂停。
 *
 * @module dsh-invest/client/instrument/book-body
 */

import { createElement, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { DepthLevel, DepthSnapshot } from '../../shared/detail.ts';
import { formatDateTime, formatPrice, formatVolume } from '../detail-format.ts';
import { copy, parseDetailSymbol } from '../detail-model.ts';
import { useDataNeed } from '../use-data-need.ts';
import type { Need } from '../mux/needs.ts';
import { marketOfTicker } from './market.ts';
import type { DetailContext } from './types.ts';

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
    createElement('span', { 'data-testid': 'stock-detail-spread' },
      spread === undefined
        ? copy(props.locale, '价差 —', 'Spread —')
        : `${copy(props.locale, '价差', 'Spread')} ${formatPrice(spread)}${spreadPct === undefined ? '' : ` (${spreadPct.toFixed(2)}%)`}`),
    createElement('span', { 'data-testid': 'stock-detail-best-ask' }, `${copy(props.locale, '卖一', 'Ask')} ${formatPrice(ask)}`));
}

/** 盘口内容。 */
export function BookBody({ ctx }: { readonly ctx: DetailContext }): ReactNode {
  const parsed = parseDetailSymbol(ctx.target.instrumentId);
  const market = marketOfTicker(parsed.ticker, ctx.target.market);
  const need = useMemo<Need | undefined>(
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
  const state = useDataNeed<DepthSnapshot>(need, { active: ctx.visible });
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    if (state.status !== 'loading') {
      setSlow(false);
      return undefined;
    }
    const timer = setTimeout(() => { setSlow(true); }, 10_000);
    return () => { clearTimeout(timer); };
  }, [state.status]);

  if (state.status === 'loading') {
    return createElement('div', { className: 'dsh-invest-detail-state', 'data-testid': 'stock-detail-loading' },
      slow
        ? copy(ctx.locale, '暂未收到盘口，可重试。', 'No order book yet. Retry?')
        : copy(ctx.locale, '正在读取盘口…', 'Loading order book…'),
      slow
        ? createElement('button', {
          type: 'button',
          className: 'dsh-invest-detail-retry',
          'data-testid': 'stock-detail-retry',
          onClick: () => { state.retry(); setSlow(false); },
        }, copy(ctx.locale, '重试', 'Retry'))
        : null);
  }
  if (state.status === 'empty') {
    return createElement('div', { className: 'dsh-invest-detail-state', 'data-testid': 'stock-detail-empty' },
      copy(ctx.locale, '暂无盘口数据。', 'No order book.'));
  }
  if (state.status === 'error') {
    const message = state.code === 'not-covered'
      ? copy(ctx.locale, '该标的暂不支持盘口。', 'No order book for this instrument.')
      : state.message || copy(ctx.locale, '盘口读取失败。', 'Failed to load the order book.');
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
      onClick: () => { state.retry(); },
    }, copy(ctx.locale, '重试', 'Retry')));
  }

  const snapshot = state.value;
  if (!Array.isArray(snapshot?.bids) || !Array.isArray(snapshot?.asks)) {
    return createElement('div', { className: 'dsh-invest-detail-state', 'data-testid': 'stock-detail-empty' },
      copy(ctx.locale, '暂无盘口数据。', 'No order book.'));
  }
  const maxVolume = Math.max(0, ...snapshot.bids.map((one) => one.volume), ...snapshot.asks.map((one) => one.volume));
  const asks = Array.from({ length: Math.max(5, snapshot.asks.length) }, (_, index) => snapshot.asks[index]);
  const bids = Array.from({ length: Math.max(5, snapshot.bids.length) }, (_, index) => snapshot.bids[index]);
  const stale = snapshot.stale === true || state.stale;
  return createElement('div', { className: 'dsh-invest-detail-depth', 'data-testid': 'stock-detail-depth' },
    createElement('div', { className: 'dsh-invest-detail-ladder' },
      ...asks.slice().reverse().map((level, index) => LevelRow({
        side: 'ask',
        level: asks.length - index,
        price: level?.price,
        volume: level?.volume,
        maxVolume,
        tone: 'var(--dsh-detail-up)',
      })),
      MidStrip({ bids: snapshot.bids, asks: snapshot.asks, locale: ctx.locale }),
      ...bids.map((level, index) => LevelRow({
        side: 'bid',
        level: index + 1,
        price: level?.price,
        volume: level?.volume,
        maxVolume,
        tone: 'var(--dsh-detail-down)',
      }))),
    createElement('div', { className: 'dsh-invest-detail-depth-foot' },
      createElement('span', { 'data-testid': 'stock-detail-depth-time' }, formatDateTime(state.asOf, snapshot.timezone)),
      snapshot.marketClosed === true
        ? createElement('span', { className: 'dsh-invest-detail-badge', 'data-testid': 'stock-detail-market-closed' }, copy(ctx.locale, '休市', 'Closed'))
        : null,
      stale
        ? createElement('span', { className: 'dsh-invest-detail-stale', 'data-testid': 'stock-detail-stale' },
          snapshot.note ?? copy(ctx.locale, '非实时行情。', 'Not a live quote.'))
        : null));
}
