/**
 * 手动下单抽屉。
 *
 * ## 为什么 portal 到 body
 *
 * 交易页根开了 `container-type`(列优先级按面板宽度分档)。尺寸 containment 会让该
 * 元素成为其 `position: fixed` 后代的**包含块** —— 抽屉如果留在树里,遮罩只会盖住
 * 侧栏那一栏。所以这里和设置对话框、策略编辑器一样 portal 到 `document.body`。
 *
 * ## 为什么风险门不在这里
 *
 * 首次手动下单的风险清单是**抽屉之前**的一道独立确认(`manual-order-risk`),不是
 * 每次下单表单的一部分:抽屉里再放一遍等于让用户第二次读同一份告知。确认只活在
 * 组件实例里,由 `session-workspace` 按 Executor Session 持有。
 *
 * ## 为什么提交错误画在抽屉里
 *
 * 失败提示如果落在抽屉背后的 Executor Session 页上,等于没画:遮罩挡着,用户只会看到抽屉没动。
 * 所以 `onSubmit` 失败时把可读原因留在抽屉内,页面那边不再重复 setError。
 *
 * ## 不编数字
 *
 * 预估手续费没有本地数据源(引擎的 bps 只属于回测),所以画 `—`;标记价格取持仓
 * 里的真实 mark,没有持仓就没有标记价。风控检查用的就是 Executor Session 的快照限额。
 *
 * @module dsh-invest/client/components/manual-order-drawer
 */

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { Info, X } from 'lucide-react';
import type { AccountSummary, ExecutionMode, HoldingView, TradingAccount, ExecutorSession } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import type { PlaceOrderInput } from '../trading-api.ts';
import { formatMoney } from '../trading-format.ts';
import { useModalLayer } from '@deepseek-ai/dsh-client-ui-primitives';

/** 执行方式 → 文案 key;用穷尽表,加一种模式时编译期报错而不是画原始值。 */
const MODE_KEYS: Readonly<Record<ExecutionMode, string>> = {
  paper: 'trading.mode.paper',
  testnet: 'trading.mode.testnet',
  live: 'trading.mode.live',
};

/** 缺失数据的占位符(与交易页其它缺失值同一套记号)。 */
const MISSING = '—';

/** 快捷比例。 */
const SCALES = [0.25, 0.5, 0.75, 1] as const;

/** 数量文本:最多 8 位小数,去掉尾随 0(与持仓表同一套口径)。 */
function qtyText(value: number): string {
  return Number.isFinite(value) && value > 0 ? String(Number(value.toFixed(8))) : '';
}

/** 抽屉入参。 */
export interface ManualOrderDrawerProps {
  readonly t: Translate;
  /** 打开状态由页面持有(Header 按钮是唯一的开关)。 */
  readonly open: boolean;
  /** 请求关闭;调用方负责把焦点还给 Header 按钮。 */
  readonly onClose: () => void;
  readonly executorSession: ExecutorSession;
  readonly account: TradingAccount;
  /** 账户聚合;读不到时 Available 画 —。 */
  readonly summary?: AccountSummary;
  /** 当前持仓;标记价格与「Max 卖出」来自它,读不到就不给 Max。 */
  readonly positions?: readonly HoldingView[];
  /** 下单;reject 时抽屉留在原地显示原因(已翻成可读文案)。 */
  readonly onSubmit: (order: PlaceOrderInput) => Promise<void>;
}

/**
 * 手动下单抽屉。
 * @param props - 见 {@link ManualOrderDrawerProps}。
 * @returns portal 到 body 的对话框;关闭时渲染空。
 */
export function ManualOrderDrawer({ t, open, onClose, executorSession, account, summary, positions, onSubmit }: ManualOrderDrawerProps): ReactElement | null {
  const allowlist = executorSession.riskRuleConfigSnapshot?.limits.symbolAllowlist ?? [];
  /*
   * 空串是「还没读到/还没选」,不是一个可以提交的值。预填 `BTC/USDT`、`0.01`、
   * `60000` 会让用户把三个编出来的数字当成行情直接下出去 —— 这是在拿假数据下单。
   */
  const [instrumentId, setInstrumentId] = useState('');
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [qty, setQty] = useState('');
  const [price, setPrice] = useState('');
  const [reduceOnly, setReduceOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const formRef = useRef<HTMLFormElement | null>(null);
  const dialogRef = useRef<HTMLElement | null>(null);
  /** 用户亲手改过限价:改过就不再被标记价覆盖,否则输入会被下一次报价偷走。 */
  const priceTouched = useRef(false);

  const close = useCallback((): void => {
    /* 焦点归还在页面:它才知道 Header 按钮是哪一个。 */
    onClose();
  }, [onClose]);

  /*
   * 抽屉是**自定义模态面**,不是居中的 `Modal`(官方 SettingsRoot 也是这条路线):
   * 遮罩/布局留在这里,键盘层与焦点归还交给宿主的 `useModalLayer` —— 它保证只有
   * 最上层拿 Esc、关闭后把焦点还给打开它的控件。下单请求在飞的时候不关。
   */
  useModalLayer(dialogRef, open, () => { if (!busy) close(); });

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

  const allowlistKey = allowlist.join('\n');
  /*
   * 每次打开都从**真实值**重新起算:标的是账户白名单第一项,限价是该标的的标记
   * 价格。两个都读不到就留空 —— 留空会被 canSubmit 挡住,而编一个数字不会。
   */
  useEffect(() => {
    if (!open) return;
    priceTouched.current = false;
    setSide('buy');
    setQty('');
    setPrice('');
    setReduceOnly(false);
    setError(undefined);
    /*
     * 标的有两个**真实**来源:账户白名单第一项;白名单为空时,当前持仓的标的
     * (你正持有它,它当然是一个可选项)。都没有就留空等用户输入。
     */
    setInstrumentId(allowlist[0] ?? (positions ?? [])[0]?.instrumentId ?? '');
  }, [open, allowlistKey]);

  const position = (positions ?? []).find((item) => item.instrumentId === instrumentId);
  const markPrice = position?.markPrice;
  // 标记价晚到(账户事实还在读)时才补进限价;用户改过之后永远不动它。
  useEffect(() => {
    if (!open || priceTouched.current || markPrice === undefined) return;
    setPrice(String(markPrice));
  }, [open, instrumentId, markPrice]);

  if (!open) return null;

  const qtyNumber = Number(qty);
  const priceNumber = Number(price);
  const riskLimit: number | undefined = executorSession.riskRuleConfigSnapshot?.limits.maxOrderNotional;
  const orderValue = Number.isFinite(qtyNumber) && Number.isFinite(priceNumber) && qtyNumber > 0 && priceNumber > 0
    ? qtyNumber * priceNumber
    : undefined;
  // 允许极小的浮点误差:0.1 * 3 = 0.30000000000000004 不该被判成超额。
  const withinLimit = orderValue !== undefined && (riskLimit === undefined || orderValue <= riskLimit + 1e-9);
  const filled = instrumentId.trim() !== '' && orderValue !== undefined;
  // paper 现在也按成交收费（spot 10bps / perp 5bps），但界面没有执行器的费率表：
  // 画 — 比画一个已经不对的 0 诚实。
  const estFee = undefined;
  /*
   * Max 的口径按方向分开:买入上限是可用现金,卖出上限是持仓数量。两者都不知道
   * 就不给按钮(禁用的 Max 比一个猜出来的数字诚实)。
   */
  const maxQty = side === 'buy'
    ? (summary !== undefined && priceNumber > 0 ? summary.cash / priceNumber : undefined)
    : (position === undefined ? undefined : Math.abs(position.qty));
  const maxText = maxQty === undefined ? '—' : qtyText(maxQty);
  const canSubmit = executorSession.status === 'running' && !busy && filled && withinLimit;

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await onSubmit({
        executorSessionId: executorSession.id,
        instrumentId,
        side,
        qty: qtyNumber,
        limitPrice: priceNumber,
        ...(reduceOnly ? { reduceOnly: true } : {}),
      });
      close();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  /** 按比例填数量;比例是当前可用的比例,不是账户总额。 */
  function applyScale(scale: number): void {
    if (maxQty === undefined) return;
    setQty(qtyText(maxQty * scale));
  }

  /** 换标的:限价回到该标的的标记价(用户之前手改过的价不属于新标的)。 */
  function chooseInstrument(next: string): void {
    priceTouched.current = false;
    setInstrumentId(next);
  }

  return createPortal(
    <div
      className="dsh-invest-order-drawer-overlay"
      onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) close(); }}
    >
      <aside ref={dialogRef} className="dsh-invest-order-drawer" role="dialog" aria-modal="true" aria-label={t('trading.order')}>
        <header className="dsh-invest-order-drawer-head">
          <div>
            <h2>{t('trading.order')}</h2>
            {/* 设计稿的一行副标题:执行方式 · 账户 · Executor Session。 */}
            <p>{`${executorSession.execution.kind === 'backtest' ? t('trading.mode.backtest') : t(MODE_KEYS[executorSession.execution.kind])} · ${account.label} · ${executorSession.name}`}</p>
          </div>
          <button type="button" aria-label={t('trading.order.drawerClose')} disabled={busy} onClick={close}>
            <X size={12} aria-hidden="true" />
          </button>
        </header>
        <form
          ref={formRef}
          className="dsh-invest-order-drawer-body"
          onSubmit={(event) => { void submit(event); }}
        >
          <div className="dsh-invest-order-drawer-side" role="group" aria-label={t('trading.order.side')}>
            <button type="button" data-testid="order-side-buy" data-side="buy" aria-pressed={side === 'buy'} onClick={() => { setSide('buy'); }}>{t('trading.order.buy')}</button>
            <button type="button" data-testid="order-side-sell" data-side="sell" aria-pressed={side === 'sell'} onClick={() => { setSide('sell'); }}>{t('trading.order.sell')}</button>
          </div>

          <label>
            <span>{t('trading.order.instrument')}</span>
            {allowlist.length === 0 ? (
              <input data-testid="order-instrument" value={instrumentId} placeholder={t('trading.order.instrumentPlaceholder')} onChange={(event) => { chooseInstrument(event.target.value); }} />
            ) : (
              <select data-testid="order-instrument" value={instrumentId} onChange={(event) => { chooseInstrument(event.target.value); }}>
                {allowlist.map((symbol: string) => <option key={symbol} value={symbol}>{symbol}</option>)}
              </select>
            )}
          </label>

          <label>
            <span>{t('trading.order.qty')}</span>
            <input data-testid="order-qty" value={qty} inputMode="decimal" onChange={(event) => { setQty(event.target.value); }} />
            <small className="dsh-invest-order-drawer-hint" data-testid="order-max">{t('trading.order.maxHint', { qty: maxText })}</small>
          </label>
          <div className="dsh-invest-order-drawer-scales" role="group" aria-label={t('trading.order.qty')}>
            {SCALES.map((scale) => (
              <button
                key={scale}
                type="button"
                data-testid={`order-qty-${Math.round(scale * 100)}`}
                disabled={maxQty === undefined}
                onClick={() => { applyScale(scale); }}
              >
                {scale === 1 ? 'Max' : `${Math.round(scale * 100)}%`}
              </button>
            ))}
          </div>

          <label>
            <span>{t('trading.order.price')}</span>
            <input data-testid="order-price" value={price} inputMode="decimal" placeholder={t('trading.order.pricePlaceholder')} onChange={(event) => { priceTouched.current = true; setPrice(event.target.value); }} />
            <small className="dsh-invest-order-drawer-hint" data-testid="order-mark">{t('trading.order.markPrice')} {formatMoney(markPrice)}</small>
          </label>

          <label className="dsh-invest-order-drawer-check">
            <input type="checkbox" checked={reduceOnly} onChange={(event) => { setReduceOnly(event.target.checked); }} />
            {t('trading.order.reduceOnly')}
          </label>

          <section className="dsh-invest-order-drawer-summary" aria-label={t('trading.order.summary')}>
            <div><span>{t('trading.order.orderValue')}</span><strong data-testid="order-value">{formatMoney(orderValue)}</strong></div>
            <div><span>{t('trading.order.estFee')}</span><strong data-testid="order-fee">{formatMoney(estFee)}</strong></div>
            <div><span>{t('trading.order.available')}</span><strong data-testid="order-available">{formatMoney(side === 'buy' ? summary?.cash : maxQty)}</strong></div>
            <div>
              <span>{t('trading.order.riskPolicy')}</span>
              <strong data-testid="order-risk" data-ok={String(withinLimit)}>{orderValue === undefined ? MISSING : t(withinLimit ? 'trading.order.riskPass' : 'trading.order.riskBlocked')}</strong>
            </div>
          </section>

          {error === undefined ? null : <p className="dsh-invest-trade-error" role="alert">{error}</p>}
          {executorSession.status === 'running' ? null : <p className="dsh-invest-trade-muted">{t('trading.session.notRunning')}</p>}

          <p className="dsh-invest-order-drawer-note">
            <Info size={11} aria-hidden="true" />
            {t('trading.order.submitNote')}
          </p>

          <div className="dsh-invest-order-drawer-actions">
            <button type="button" disabled={busy} onClick={close}>{t('trading.order.drawerCancel')}</button>
            <button type="submit" data-testid="order-place" data-side={side} disabled={!canSubmit}>
              {t(side === 'buy' ? 'trading.order.placeBuy' : 'trading.order.placeSell')}
            </button>
          </div>
        </form>
      </aside>
    </div>,
    document.body,
  );
}
