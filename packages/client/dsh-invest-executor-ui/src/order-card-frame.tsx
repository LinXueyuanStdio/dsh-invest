import type { OrderCardUiProps } from './types.ts';
import type { CSSProperties, ReactElement } from 'react';
import { ensureOrderCardStyles } from './order-card-frame-styles.ts';
import { formatNumberText } from './number-format.ts';

export interface OrderCardVenue {
  readonly mark: string;
  readonly accent: string;
  readonly name: string;
}
export interface OrderCardFrameProps extends OrderCardUiProps {
  readonly provider: string;
  readonly venue: OrderCardVenue;
}

type StatusTone = 'working' | 'warn' | 'done' | 'dead' | 'bad' | 'flat';

interface OrderCardCopy {
  readonly fallback: string;
  readonly buy: string;
  readonly sell: string;
  readonly sideUnknown: string;
  readonly limit: string;
  readonly market: string;
  readonly qty: string;
  readonly price: string;
  readonly notional: string;
  readonly filled: string;
  readonly cancel: string;
  readonly reduceOnly: string;
  readonly leverage: string;
  readonly status: Readonly<Record<string, string>>;
  readonly mode: Readonly<Record<string, string>>;
}
const ZH: OrderCardCopy = {
  fallback: '委托', buy: '买入', sell: '卖出', sideUnknown: '方向未知', limit: '限价', market: '市价',
  qty: '数量', price: '价格', notional: '约合', filled: '成交', cancel: '撤单', reduceOnly: '只减仓', leverage: '杠杆',
  status: {
    new: '新单', intent: '待提交', submitted: '已提交', ack: '已受理', partial: '部分成交',
    filled: '已成交', canceled: '已撤销', cancelled: '已撤销', rejected: '已拒绝', expired: '已过期', reconciled: '已对账', unknown: '待核对',
  },
  mode: { paper: '模拟', live: '实盘', testnet: '测试网', backtest: '回测' },
};
const EN: OrderCardCopy = {
  fallback: 'Order', buy: 'Buy', sell: 'Sell', sideUnknown: 'Side n/a', limit: 'Limit', market: 'Market',
  qty: 'Qty', price: 'Price', notional: 'Notional', filled: 'Filled', cancel: 'Cancel', reduceOnly: 'Reduce only', leverage: 'Leverage',
  status: {
    new: 'New', intent: 'Pending submit', submitted: 'Submitted', ack: 'Acknowledged', partial: 'Partially filled',
    filled: 'Filled', canceled: 'Canceled', cancelled: 'Canceled', rejected: 'Rejected', expired: 'Expired', reconciled: 'Reconciled', unknown: 'Checking',
  },
  mode: { paper: 'Paper', live: 'Live', testnet: 'Testnet', backtest: 'Backtest' },
};
function copyOf(locale: string | undefined): OrderCardCopy {
  return locale === 'en' ? EN : ZH;
}

function toneOf(status: string): StatusTone {
  if (status === 'filled') return 'done';
  if (status === 'rejected') return 'bad';
  if (status === 'canceled' || status === 'cancelled' || status === 'expired' || status === 'reconciled') return 'dead';
  if (status === 'intent' || status === 'partial') return 'warn';
  if (status === 'new' || status === 'submitted' || status === 'ack') return 'working';
  return 'flat';
}

function numberText(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value);
}

function notionalOf(order: OrderCardUiProps['order'], account: OrderCardUiProps['account'], locale: string): string | undefined {
  const qty = Number(order.qty);
  const price = Number(order.price);
  if (!Number.isFinite(qty) || !Number.isFinite(price) || price <= 0) return undefined;
  const value = numberText(qty * price, locale);
  return account.currency === null || account.currency === '' ? value : `${value} ${account.currency}`;
}

function fillOf(order: OrderCardUiProps['order']): { filled: string; pct: number } | undefined {
  const raw = order.filledQty ?? (order.status === 'filled' ? order.qty : '');
  const filled = Number(raw);
  const total = Number(order.qty);
  if (!Number.isFinite(filled) || filled <= 0 || !Number.isFinite(total) || total <= 0) return undefined;
  return { filled: raw, pct: Math.max(0, Math.min(100, (filled / total) * 100)) };
}

function timeText(time: number | undefined, locale: string): string | undefined {
  if (time === undefined || !Number.isFinite(time)) return undefined;
  return new Intl.DateTimeFormat(locale, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(time));
}

interface CompactCardInput {
  readonly account: OrderCardUiProps['account'];
  readonly copy: OrderCardCopy;
  readonly fill: ReturnType<typeof fillOf>;
  readonly locale: string;
  readonly notional: string | undefined;
  readonly order: OrderCardUiProps['order'];
  readonly provider: string;
  readonly side: 'buy' | 'sell' | 'unknown';
  readonly time: string | undefined;
  readonly venue: OrderCardVenue;
}

/**
 * 订单历史的两行卡：head 只放标的/方向/状态，body 放报价、成交、账户与单号。
 *
 * 拖尾小数（如价格 44483.225000000006）在**展示**层收掉；完整值仍在
 * `title` 里，展开历史行的详情面板可看。历史页只读，所以即使传了 onAction
 * 也不画撤单。
 */
function compactCard(input: CompactCardInput): ReactElement {
  const { account, copy, fill, locale, notional, order, provider, side, time, venue } = input;
  const qty = formatNumberText(order.qty, locale);
  const price = order.orderType === 'market'
    ? copy.market
    : order.price === '' ? '—' : formatNumberText(order.price, locale);
  const accountLabel = account.label === '' ? account.accountId : account.label;
  // 时间放最前：右侧被裁掉时先保住「什么时候」，账户/模式仍可在展开详情里看全。
  // 模式在展开详情里；紧凑行把时间/账户/单号留在外面。
  const meta = [time, accountLabel]
    .filter((part): part is string => part !== undefined && part !== '')
    .join(' · ');
  return (
    <article
      className="dsh-invest-executor-order-card"
      data-compact="true"
      data-dock-order-row
      data-executor-ui={provider}
      data-executor-ui-slot="order"
      data-order-side={side}
      style={{ '--dsh-order-venue': venue.accent } as CSSProperties}
    >
      <span className="dsh-invest-executor-order-rail" aria-hidden="true" />
      <header className="dsh-invest-executor-order-head dsh-invest-executor-order-compact-head">
        <span className="dsh-invest-executor-order-mark" aria-hidden="true">{venue.mark}</span>
        <b className="dsh-invest-executor-order-ticker" title={order.instrument ?? copy.fallback}>{order.instrument ?? copy.fallback}</b>
        <span className="dsh-invest-executor-order-side" data-side={side}>{side === 'buy' ? copy.buy : side === 'sell' ? copy.sell : copy.sideUnknown}</span>
        <span className="dsh-invest-executor-order-status" data-order-status={order.status} data-tone={toneOf(order.status)}>
          {copy.status[order.status] ?? order.status}
        </span>
      </header>
      <div className="dsh-invest-executor-order-compact-body">
        <span className="dsh-invest-executor-order-compact-left">
          <span className="dsh-invest-executor-order-compact-amount" title={`${qty} @ ${price}`}>{qty} @ {price}</span>
          {fill === undefined ? null : (
            <span className="dsh-invest-executor-order-compact-fill" title={copy.filled}>
              {formatNumberText(fill.filled, locale)} / {qty}
            </span>
          )}
          {notional === undefined ? null : <span className="dsh-invest-executor-order-compact-notional">≈ {notional}</span>}
        </span>
        <span className="dsh-invest-executor-order-compact-right">
          <span className="dsh-invest-executor-order-compact-meta" title={meta}>{meta}</span>
          <span className="dsh-invest-executor-order-compact-id" title={order.clientOrderId}>{order.clientOrderId}</span>
        </span>
      </div>
    </article>
  );
}

/**
 * 订单卡的共享视觉骨架。
 *
 * 取舍：不画通用 SaaS 白卡。左侧 3px 方向轨 + 单行 ticker + 右对齐报价块，
 * 像一张券商的委托回单；状态是方形印章，不是彩色 pill；底部细线收住单号、
 * 场馆/模式/时间与撤单。场馆 brand 只占 18px 的字母标记，不抢方向色。
 */
export function OrderCardFrame({ t, executor, account, order, onAction, variant, provider, venue }: OrderCardFrameProps): ReactElement {
  if (typeof document !== 'undefined') ensureOrderCardStyles(document);
  const locale = t?.locale === 'en' ? 'en-US' : 'zh-CN';
  const copy = copyOf(t?.locale);
  const side = order.side === 'buy' || order.side === 'sell' ? order.side : 'unknown';
  const notional = notionalOf(order, account, locale);
  const fill = fillOf(order);
  const time = timeText(order.time, locale);
  const typeLabel = order.orderType === 'market' ? copy.market : order.orderType === 'limit' ? copy.limit : undefined;
  const priceValue = order.orderType === 'market' ? copy.market : order.price === '' ? '—' : `@ ${order.price}`;
  const modeLabel = copy.mode[order.mode] ?? order.mode;
  if (variant === 'history') {
    return compactCard({
      account, copy, fill, locale, notional, order, provider, side, time, venue,
    });
  }
  return (
    <article
      className="dsh-invest-executor-order-card"
      data-dock-order-row
      data-executor-ui={provider}
      data-executor-ui-slot="order"
      data-order-side={side}
      style={{ '--dsh-order-venue': venue.accent } as CSSProperties}
    >
      <span className="dsh-invest-executor-order-rail" aria-hidden="true" />
      <header className="dsh-invest-executor-order-head">
        <span className="dsh-invest-executor-order-mark" aria-hidden="true">{venue.mark}</span>
        <b className="dsh-invest-executor-order-ticker" title={order.instrument ?? copy.fallback}>{order.instrument ?? copy.fallback}</b>
        <span className="dsh-invest-executor-order-status" data-order-status={order.status} data-tone={toneOf(order.status)}>
          {copy.status[order.status] ?? order.status}
        </span>
      </header>
      <div className="dsh-invest-executor-order-sub">
        <span className="dsh-invest-executor-order-side" data-side={side}>{side === 'buy' ? copy.buy : side === 'sell' ? copy.sell : copy.sideUnknown}</span>
        {typeLabel === undefined ? null : <span className="dsh-invest-executor-order-type">{typeLabel}</span>}
        {order.reduceOnly === true ? <span className="dsh-invest-executor-order-tag">{copy.reduceOnly}</span> : null}
        {order.leverage === undefined ? null : <span className="dsh-invest-executor-order-tag">{copy.leverage} {order.leverage}x</span>}
      </div>
      <div className="dsh-invest-executor-order-quote">
        <div>
          <span className="dsh-invest-executor-order-label">{copy.qty}</span>
          <b className="dsh-invest-executor-order-value">{order.qty}</b>
        </div>
        <div className="dsh-invest-executor-order-price">
          <span className="dsh-invest-executor-order-label">{copy.price}</span>
          <b className="dsh-invest-executor-order-value">{priceValue}</b>
        </div>
        {notional === undefined ? null : (
          <div className="dsh-invest-executor-order-notional">
            <span className="dsh-invest-executor-order-label">{copy.notional}</span>
            <b className="dsh-invest-executor-order-value">≈ {notional}</b>
          </div>
        )}
      </div>
      {fill === undefined ? null : (
        <div className="dsh-invest-executor-order-fill" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fill.pct)} aria-label={copy.filled}>
          <span className="dsh-invest-executor-order-track"><i style={{ width: `${fill.pct}%` }} /></span>
          <span className="dsh-invest-executor-order-fill-text">{fill.filled} / {order.qty}</span>
        </div>
      )}
      <footer className="dsh-invest-executor-order-foot">
        <span className="dsh-invest-executor-order-id" title={order.clientOrderId}>{order.clientOrderId}</span>
        <span className="dsh-invest-executor-order-venue">{venue.name} · {modeLabel}{time === undefined ? '' : ` · ${time}`}</span>
        {onAction === undefined ? null : (
          <button className="dsh-invest-executor-order-cancel" type="button" data-order-action="cancel" onClick={() => { onAction({ kind: 'cancel', order }); }}>{copy.cancel}</button>
        )}
      </footer>
    </article>
  );
}
