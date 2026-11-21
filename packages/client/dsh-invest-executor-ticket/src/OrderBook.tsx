import type { ReactElement } from 'react';

export interface OrderBookLevel {
  readonly price: string;
  readonly qty: string;
  readonly side: 'bid' | 'ask';
}

export interface OrderBookProps {
  readonly levels: readonly OrderBookLevel[];
  readonly priceUnit: string;
  readonly quantityUnit?: string;
  readonly maxLevels?: number;
}

function numeric(value: string): number | undefined {
  const parsed = Number(value.replaceAll(',', ''));
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function OrderBook({ levels, priceUnit, quantityUnit, maxLevels = 5 }: OrderBookProps): ReactElement {
  if (levels.length === 0) {
    return (
      <div className="dsh-invest-ticket-book" data-ticket-book>
        <div className="dsh-invest-ticket-book-head"><b>盘口</b><span>{priceUnit}</span></div>
        <div className="dsh-invest-ticket-book-empty" data-ob-empty>
          <b>暂无盘口</b>
          <span>接上行情后显示五档买卖。</span>
        </div>
      </div>
    );
  }
  const asks = levels.filter((level) => level.side === 'ask').slice(0, maxLevels);
  const bids = levels.filter((level) => level.side === 'bid').slice(0, maxLevels);
  const maxQty = (rows: readonly OrderBookLevel[]): number => rows.reduce((max, level) => Math.max(max, numeric(level.qty) ?? 0), 0);
  const askMax = maxQty(asks);
  const bidMax = maxQty(bids);
  const row = (level: OrderBookLevel, sideMax: number) => {
    const qty = numeric(level.qty);
    const width = sideMax > 0 && qty !== undefined ? Math.max(2, Math.min(100, (qty / sideMax) * 100)) : 0;
    return (
      <div key={`${level.side}-${level.price}`} className="dsh-invest-ticket-ob-row" data-ob-row data-side={level.side}>
        <i className={`dsh-invest-ticket-ob-depth dsh-invest-ticket-ob-depth-${level.side === 'ask' ? 'ask' : 'bid'}`} style={{ width: `${width}%` }} aria-hidden="true" />
        <span className="dsh-invest-ticket-ob-price" data-ob-price>{level.price} {priceUnit}</span>
        <span className="dsh-invest-ticket-ob-qty" data-ob-qty>{level.qty}{quantityUnit === undefined ? '' : ` ${quantityUnit}`}</span>
      </div>
    );
  };
  const bestAsk = numeric(asks[asks.length - 1]?.price ?? '');
  const bestBid = numeric(bids[0]?.price ?? '');
  const askTotal = asks.reduce((sum, level) => sum + (numeric(level.qty) ?? 0), 0);
  const bidTotal = bids.reduce((sum, level) => sum + (numeric(level.qty) ?? 0), 0);
  const sideTotal = askTotal + bidTotal;
  const bidShare = sideTotal > 0 ? Math.round((bidTotal / sideTotal) * 100) : undefined;
  const decimals = Math.min(8, levels.reduce((max, level) => {
    const fraction = level.price.split('.')[1];
    return Math.max(max, fraction === undefined ? 0 : fraction.length);
  }, 0));
  const spread = bestAsk !== undefined && bestBid !== undefined ? (bestAsk - bestBid).toFixed(decimals) : undefined;
  return (
    <div className="dsh-invest-ticket-book" data-ticket-book>
      <div className="dsh-invest-ticket-book-head">
        <b>盘口</b>
        <span>{priceUnit} · 五档</span>
      </div>
      <div className="dsh-invest-ticket-ob-cols"><span>价格</span><span>数量</span></div>
      <div className="dsh-invest-ticket-ob-asks" data-ob-asks>{asks.map((level) => row(level, askMax))}</div>
      <div className="dsh-invest-ticket-ob-mid" data-ob-mid>
        <b>{bestAsk !== undefined && bestBid !== undefined ? ((bestAsk + bestBid) / 2).toFixed(decimals) : '—'}</b>
        <span>{spread === undefined ? '价差 —' : `价差 ${spread}`}</span>
      </div>
      <div className="dsh-invest-ticket-ob-bids" data-ob-bids>{bids.map((level) => row(level, bidMax))}</div>
      {bidShare === undefined ? null : (
        <div className="dsh-invest-ticket-ob-foot" data-ob-foot>
          <span>买 {bidShare}%</span>
          <span>卖 {100 - bidShare}%</span>
        </div>
      )}
    </div>
  );
}
