/**
 * 手动下单抽屉。
 *
 * ## 为什么 portal 到 body
 *
 * 交易页根开了 `container-type`(列优先级按面板宽度分档)。尺寸 containment 会让该
 * 元素成为其 `position: fixed` 后代的**包含块** —— 抽屉如果留在树里,遮罩只会盖住
 * 侧栏那一栏。所以这里和设置对话框、策略编辑器一样 portal 到 `document.body`。
 *
 * ## 为什么风险门是组件 state
 *
 * 「首次手动下单确认」是**这次会话里的确认**,不是账户设置:host 没有这个字段,而
 * 往 localStorage 里写一个「已确认过」会把一次性的知情确认变成永久静音。所以它只
 * 活在这个组件实例里,由 `key={run.id}` 绑定到具体 Run(见 `run-workspace`)。
 * 确认发生在**订单真的提交成功之后** —— 勾了框又取消不算确认,下一次打开仍要确认。
 *
 * ## 为什么提交错误画在抽屉里
 *
 * 失败提示如果落在抽屉背后的 Run 页上,等于没画:遮罩挡着,用户只会看到抽屉没动。
 * 所以 `onSubmit` 失败时把可读原因留在抽屉内,页面那边不再重复 setError。
 *
 * @module dsh-invest/client/components/manual-order-drawer
 */

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import type { AccountSummary, TradingAccount, TradingRun } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import type { PlaceOrderInput } from '../trading-api.ts';
import { formatMoney } from '../trading-format.ts';
import { useFocusTrap } from './focus-trap.ts';

/** 风险清单:首次确认时逐条列出,顺序即阅读顺序。 */
const RISK_KEYS = [
  'trading.order.risk.agent',
  'trading.order.risk.account',
  'trading.order.risk.record',
  'trading.order.risk.paused',
  'trading.order.risk.liability',
] as const;

/** 执行方式 → 文案 key;用穷尽表,加一种模式时编译期报错而不是画原始值。 */
const MODE_KEYS: Readonly<Record<TradingRun['executionMode'], string>> = {
  paper: 'trading.mode.paper',
  testnet: 'trading.mode.testnet',
  live: 'trading.mode.live',
};

/** 抽屉入参。 */
export interface ManualOrderDrawerProps {
  readonly t: Translate;
  /** 打开状态由页面持有(Header 按钮是唯一的开关)。 */
  readonly open: boolean;
  /** 请求关闭;调用方负责把焦点还给 Header 按钮。 */
  readonly onClose: () => void;
  readonly run: TradingRun;
  readonly account: TradingAccount;
  /** 账户聚合;读不到时 Available 画 —。 */
  readonly summary?: AccountSummary;
  /** 下单;reject 时抽屉留在原地显示原因(已翻成可读文案)。 */
  readonly onSubmit: (order: PlaceOrderInput) => Promise<void>;
}

/**
 * 手动下单抽屉。
 * @param props - 见 {@link ManualOrderDrawerProps}。
 * @returns portal 到 body 的对话框;关闭时渲染空。
 */
export function ManualOrderDrawer({ t, open, onClose, run, account, summary, onSubmit }: ManualOrderDrawerProps): ReactElement | null {
  const allowlist = account.limits?.symbolAllowlist ?? [];
  const [instrumentId, setInstrumentId] = useState<string>(() => allowlist[0] ?? 'BTC/USDT');
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [qty, setQty] = useState('0.01');
  const [price, setPrice] = useState('60000');
  const [reduceOnly, setReduceOnly] = useState(false);
  /** 本次打开是否勾了确认框;关闭即复位,所以「取消」不会变成一次确认。 */
  const [agreed, setAgreed] = useState(false);
  /** 这个 Run 已经提交过手动单:之后的打开不再展示风险清单。 */
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const formRef = useRef<HTMLFormElement | null>(null);
  const dialogRef = useRef<HTMLElement | null>(null);

  useFocusTrap(dialogRef, open);

  const close = useCallback((): void => {
    /* 焦点归还在页面:它才知道 Header 按钮是哪一个。 */
    onClose();
  }, [onClose]);

  useEffect(() => {
    setAgreed(false);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const keydown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('keydown', keydown);
    return () => { document.removeEventListener('keydown', keydown); };
  }, [open, close]);

  useEffect(() => {
    if (!open) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    // 焦点进第一个字段:抽屉是模态的,键盘用户不该先 Tab 穿过背后的整页。
    formRef.current?.querySelector<HTMLElement>('input, select')?.focus();
    return undefined;
  }, [open]);

  if (!open) return null;

  const qtyNumber = Number(qty);
  const priceNumber = Number(price);
  const riskLimit: number | undefined = (run.riskLimitsSnapshot ?? account.limits)?.maxOrderNotional;
  const canSubmit = (acknowledged || agreed) && run.status === 'running' && !busy;

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await onSubmit({
        runId: run.id,
        instrumentId,
        side,
        qty: qtyNumber,
        limitPrice: priceNumber,
        ...(reduceOnly ? { reduceOnly: true } : {}),
      });
      setAcknowledged(true);
      close();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <div
      className="dsh-invest-order-drawer-overlay"
      onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}
    >
      <aside ref={dialogRef} className="dsh-invest-order-drawer" role="dialog" aria-modal="true" aria-label={t('trading.order')}>
        <header className="dsh-invest-order-drawer-head">
          <div>
            <h2>{t('trading.order')}</h2>
            {/* 设计稿的一行副标题:执行方式 · 账户 · Run。 */}
            <p>{`${t(MODE_KEYS[run.executionMode])} · ${account.label} · ${run.name}`}</p>
          </div>
          <button type="button" aria-label={t('trading.order.drawerClose')} onClick={close}>
            <X size={12} aria-hidden="true" />
          </button>
        </header>
        <form
          ref={formRef}
          className="dsh-invest-order-drawer-body"
          onSubmit={(event) => { void submit(event); }}
        >
          <label>
            <span>{t('trading.order.instrument')}</span>
            {allowlist.length === 0 ? (
              <input data-testid="order-instrument" value={instrumentId} onChange={(event) => { setInstrumentId(event.target.value); }} />
            ) : (
              <select data-testid="order-instrument" value={instrumentId} onChange={(event) => { setInstrumentId(event.target.value); }}>
                {allowlist.map((symbol) => <option key={symbol} value={symbol}>{symbol}</option>)}
              </select>
            )}
          </label>
          <div className="dsh-invest-order-drawer-fields">
            <label>
              <span>{t('trading.order.side')}</span>
              <select data-testid="order-side" value={side} onChange={(event) => { setSide(event.target.value as 'buy' | 'sell'); }}>
                <option value="buy">{t('trading.order.buy')}</option>
                <option value="sell">{t('trading.order.sell')}</option>
              </select>
            </label>
            <label>
              <span>{t('trading.order.qty')}</span>
              <input data-testid="order-qty" value={qty} inputMode="decimal" onChange={(event) => { setQty(event.target.value); }} />
            </label>
            <label>
              <span>{t('trading.order.price')}</span>
              <input data-testid="order-price" value={price} inputMode="decimal" onChange={(event) => { setPrice(event.target.value); }} />
            </label>
          </div>
          <label className="dsh-invest-order-drawer-check">
            <input type="checkbox" checked={reduceOnly} onChange={(event) => { setReduceOnly(event.target.checked); }} />
            {t('trading.order.reduceOnly')}
          </label>

          <section className="dsh-invest-order-drawer-summary" aria-label={t('trading.order.summary')}>
            <div><span>{t('trading.order.orderValue')}</span><strong data-testid="order-value">{formatMoney(qtyNumber * priceNumber)}</strong></div>
            <div><span>{t('trading.order.available')}</span><strong data-testid="order-available">{formatMoney(summary?.cash)}</strong></div>
            <div><span>{t('trading.order.riskLimit')}</span><strong data-testid="order-limit">{formatMoney(riskLimit)}</strong></div>
          </section>

          {acknowledged ? null : (
            <section className="dsh-invest-order-risk" aria-label={t('trading.order.risk.title')}>
              <h3>{t('trading.order.risk.title')}</h3>
              <ul className="dsh-invest-order-risk-list">
                {RISK_KEYS.map((key) => <li key={key}>{t(key)}</li>)}
              </ul>
              <label className="dsh-invest-order-risk-check">
                <input type="checkbox" data-testid="manual-risk-ack" checked={agreed} onChange={(event) => { setAgreed(event.target.checked); }} />
                {t('trading.order.risk.ack')}
              </label>
            </section>
          )}

          {error === undefined ? null : <p className="dsh-invest-trade-error" role="alert">{error}</p>}
          {run.status === 'running' ? null : <p className="dsh-invest-trade-muted">{t('trading.run.notRunning')}</p>}

          <div className="dsh-invest-order-drawer-actions">
            <button type="button" onClick={close}>{t('trading.order.drawerCancel')}</button>
            <button type="submit" data-testid="order-place" disabled={!canSubmit}>{t('trading.order.place')}</button>
          </div>
        </form>
      </aside>
    </div>,
    document.body,
  );
}
