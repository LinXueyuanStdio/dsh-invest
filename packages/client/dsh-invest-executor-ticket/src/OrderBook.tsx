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

export function OrderBook({ levels, priceUnit, quantityUnit, maxLevels = 5 }: OrderBookProps): ReactElement {
  if (levels.length === 0) {
    return <div className="dsh-invest-ticket-book" data-ticket-book><p data-ob-empty>暂无盘口</p></div>;
  }
  const asks = levels.filter((level) => level.side === 'ask').slice(0, maxLevels);
  const bids = levels.filter((level) => level.side === 'bid').slice(0, maxLevels);
  const row = (level: OrderBookLevel) => (
    <div key={`${level.side}-${level.price}`} className="dsh-invest-ticket-ob-row" data-ob-row data-side={level.side}>
      <span data-ob-price>{level.price} {priceUnit}</span>
      <span data-ob-qty>{level.qty}{quantityUnit === undefined ? '' : ` ${quantityUnit}`}</span>
    </div>
  );
  return (
    <div className="dsh-invest-ticket-book" data-ticket-book>
      <div data-ob-asks>{asks.map(row)}</div>
      <div data-ob-mid>盘口</div>
      <div data-ob-bids>{bids.map(row)}</div>
    </div>
  );
}
