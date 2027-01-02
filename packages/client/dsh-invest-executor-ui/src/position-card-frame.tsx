import { memo, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactElement } from 'react';
import { resolveSymbolIdentity, type SymbolIdentityOf } from 'dsh-invest-executor-ticket';
import { DockRowFooter } from './dock-row.tsx';
import { sameInstrument } from './instrument-text.ts';
import type { PositionCardUiProps } from './types.ts';
import { ensurePositionCardStyles } from './position-card-frame-styles.ts';
import { pnlColorOf, PRICE_DOWN_COLOR, PRICE_UP_COLOR } from './price-tone.ts';
import { formatNumberText } from './number-format.ts';

export interface PositionCardVenue {
  readonly mark: string;
  readonly accent: string;
  readonly name: string;
}

export interface PositionCardFrameProps extends PositionCardUiProps {
  readonly provider: string;
  readonly venue: PositionCardVenue;
  /** 当前 executor 对旗下标的的标识实现。 */
  readonly symbolIdentity?: SymbolIdentityOf;
  /** 仅在对应票据能打开止损或止盈表单时显式开启。 */
  readonly canProtect?: boolean;
  /** 股票类持仓以「股」计；缺省只写数量，不猜单位。 */
  readonly quantityUnit?: 'shares';
}

type SideTone = 'long' | 'short' | 'flat';

interface PositionCardCopy {
  readonly long: string;
  readonly short: string;
  readonly hold: string;
  readonly avg: string;
  readonly mark: string;
  readonly value: string;
  readonly notional: string;
  readonly pnl: string;
  readonly share: string;
  readonly qty: string;
  readonly sellable: string;
  readonly today: string;
  readonly sell: string;
  readonly cost: string;
  readonly shares: string;
  readonly margin: string;
  readonly availableMargin: string;
  readonly liquidation: string;
  readonly cross: string;
  readonly isolated: string;
  readonly roiOnMargin: string;
  readonly roiOnCost: string;
  readonly marginHint: string;
  readonly marginHintInverse: string;
  readonly close: string;
  readonly protect: string;
  readonly openDetail: string;
  readonly dash: string;
  readonly mode: Readonly<Record<string, string>>;
}

const ZH: PositionCardCopy = {
  long: '多头', short: '空头', hold: '持有',
  avg: '开仓价格', mark: '标记价格', value: '市值', notional: '名义价值', pnl: '未实现盈亏', share: '持仓占比', qty: '持仓数量', sellable: '可卖', today: '今日买入', sell: '卖出', cost: '成本', shares: '股',
  margin: '保证金', availableMargin: '可开保证金', liquidation: '强平价格', cross: '全仓', isolated: '逐仓',
  roiOnMargin: '盈亏 / 保证金', roiOnCost: '盈亏 / 成本',
  marginHint: '按名义价值 ÷ 杠杆估算', marginHintInverse: '按名义价值 ÷ 杠杆 ÷ 标记价格估算',
  close: '平仓', protect: '保护单', openDetail: '打开标的详情', dash: '—',
  mode: { paper: '模拟', live: '实盘', testnet: '测试网', backtest: '回测' },
};
const EN: PositionCardCopy = {
  long: 'Long', short: 'Short', hold: 'Held',
  avg: 'Entry price', mark: 'Mark price', value: 'Value', notional: 'Notional', pnl: 'Unrealized PnL', share: 'Position share', qty: 'Position size', sellable: 'Sellable', today: 'Bought today', sell: 'Sell', cost: 'Cost', shares: 'shares',
  margin: 'Margin', availableMargin: 'Available margin', liquidation: 'Liquidation price', cross: 'Cross', isolated: 'Isolated',
  roiOnMargin: 'PnL / margin', roiOnCost: 'PnL / cost',
  marginHint: 'Estimated as notional / leverage', marginHintInverse: 'Estimated as notional / leverage / mark',
  close: 'Close', protect: 'Protect', openDetail: 'Open instrument details', dash: '—',
  mode: { paper: 'Paper', live: 'Live', testnet: 'Testnet', backtest: 'Backtest' },
};
function copyOf(locale: string | undefined): PositionCardCopy {
  return locale === 'en' ? EN : ZH;
}

function numberOf(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * 永续才分多空；现货/港股/A 股一律「持有」。
 * 方向和数量分开画：投影里的负数量是空头记号，不该以「-1.5」出现在界面上。
 */
function sideOf(position: PositionCardUiProps['position'], kind: string): SideTone {
  if (kind !== 'perp' && kind !== 'prediction') return 'flat';
  const qty = numberOf(position.qty);
  if (qty === undefined || qty === 0) return 'flat';
  return qty < 0 ? 'short' : 'long';
}

function sideLabel(copy: PositionCardCopy, side: SideTone): string {
  return side === 'long' ? copy.long : side === 'short' ? copy.short : copy.hold;
}

/** 带符号的金额/百分比；0 不加正号，保持和记录页同一个口径。 */
function signed(text: string, value: number): string {
  return value > 0 ? `+${text}` : text;
}

function percentText(value: number | undefined, locale: string, signedValue = true): string | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined;
  // 小额盈亏（0.004%）在两位小数下会变成「0.00%」，看起来像没动；小额多留一位。
  const digits = Math.abs(value) >= 1 ? 2 : 3;
  const text = `${formatNumberText(Math.abs(value), locale, digits, digits)}%`;
  if (!signedValue || value === 0) return text;
  return `${value > 0 ? '+' : '-'}${text}`;
}

/** 单位标签：`盈亏 (USDT)`。没有币种时不加括号，不猜。 */
function withUnit(label: string, unit: string | undefined): string {
  return unit === undefined ? label : `${label} (${unit})`;
}

/** 金额显示：小额（BTC 计价的保证金/PnL）多留几位，别显示成 0.00。 */
function amountText(value: number, locale: string): string {
  return Math.abs(value) < 0.01 && value !== 0
    ? formatNumberText(value, locale, 6, 2)
    : formatNumberText(value, locale, 2, 2);
}

/** 共享持仓卡和交易详情摘要使用相同的保证金口径。可开额属于整个账户。 */
export function positionMarginFacts({ position, account, executor }: Pick<PositionCardUiProps, 'position' | 'account' | 'executor'>) {
  const leverage = position.leverage ?? account.leverage;
  const marginMode = position.marginMode ?? account.marginMode;
  const inverse = (position.instrument.market ?? executor.marketType)?.startsWith('inverse-');
  const notional = numberOf(position.notional);
  const price = inverse ? numberOf(position.mark) : 1;
  const reported = numberOf(position.margin);
  const margin = reported !== undefined && reported > 0 ? reported
    : leverage !== undefined && leverage > 0 && notional !== undefined && notional !== 0 && price !== undefined && price > 0
      ? Math.abs(notional) / leverage / price : undefined;
  const available = numberOf(account.availableCash);
  const equity = numberOf(account.equity ?? undefined);
  const used = numberOf(account.margin);
  const frozen = numberOf(account.frozenCash);
  // 缺少分项不能把权益当作可用额，也不能只扣当前这一笔仓位。
  const availableMargin = available ?? (marginMode !== 'isolated' && equity !== undefined
    && used !== undefined && used >= 0 && frozen !== undefined && frozen >= 0
    ? Math.max(0, equity - used - frozen) : undefined);
  return { leverage, marginMode, margin, availableMargin, estimatedAvailable: available === undefined && availableMargin !== undefined };
}

/** 全仓/逐仓 + 杠杆；交易所按仓位给，缺了才用账户的出生事实。 */
function MarginTag({ copy, leverage, marginMode }: {
  readonly copy: PositionCardCopy;
  readonly leverage: number | undefined;
  readonly marginMode: 'cross' | 'isolated' | undefined;
}): ReactElement | null {
  if (leverage === undefined && marginMode === undefined) return null;
  const mode = marginMode === 'isolated' ? copy.isolated : marginMode === 'cross' ? copy.cross : undefined;
  const text = [mode, leverage === undefined ? undefined : `${leverage}x`].filter((part): part is string => part !== undefined).join(' ');
  return <span className="dsh-invest-executor-pos-margin" data-margin-mode={marginMode}>{text}</span>;
}

function ModeTag({ mode, copy }: { readonly mode: string; readonly copy: PositionCardCopy }): ReactElement | null {
  if (mode !== 'live' && mode !== 'testnet') return null;
  return <span className="dsh-invest-executor-pos-mode" data-mode={mode}>{copy.mode[mode] ?? mode}</span>;
}

/**
 * 持仓卡：一张「持仓回单」。
 *
 * 它与订单卡共用同一套语言（方形身份块、等宽数字、发丝分隔），
 * 因为它们在同一个 dock 里相邻出现；但主角不同：订单卡回答「还会成交多少」，
 * 持仓卡回答「离成本多远、现在赚亏多少」。
 *
 * 取舍：只有盈亏用涨跌色。方向色只在方向签上（不再画左侧色条——方向标签
 * 已经说了同一件事）；开仓价/标记价/市值保持中性，避免彩色数字互相打架。
 * 投影缺字段时一律画占位符，不用 0 或开仓价推算「看起来像真的」的数。
 */
function PositionCardFrameComponent({
  t, venue, provider, executor, variant, position, account, onAction, onOpenInstrument, readOnly, strategyWeight, canProtect, quantityUnit, symbolIdentity,
}: PositionCardFrameProps): ReactElement {
  if (typeof document !== 'undefined') ensurePositionCardStyles(document);
  const locale = t?.locale === 'en' ? 'en-US' : 'zh-CN';
  const copy = copyOf(t?.locale);
  const strategy = strategyWeight !== undefined;
  const side = strategy && Number(position.qty) < 0 ? 'short' : sideOf(position, executor.kind);
  const symbol = resolveSymbolIdentity(symbolIdentity, {
    ticker: position.instrument.ticker,
    ...(position.instrument.name === undefined ? {} : { name: position.instrument.name }),
    executor,
  });
  const qty = numberOf(position.qty);
  // 平仓按实际委托方向着色。现货的方向标签是“持有”，也要读取数量判断买卖。
  const closeColor = !qty ? undefined : qty < 0 ? PRICE_UP_COLOR : PRICE_DOWN_COLOR;
  const qtyText = qty === undefined ? position.qty : formatNumberText(Math.abs(qty), locale);
  const sellable = numberOf(position.sellable);
  const today = numberOf(position.todayQty);
  const avg = numberOf(position.avg);
  const mark = numberOf(position.mark);
  const value = numberOf(position.notional);
  const notional = executor.kind === 'perp' && value !== undefined ? Math.abs(value) : value;
  const pnl = numberOf(position.unrealizedPnl);
  const cost = avg !== undefined && qty !== undefined ? avg * Math.abs(qty) : undefined;
  const equity = numberOf(account.equity ?? undefined);
  const pnlTone = pnl === undefined ? undefined : pnlColorOf(pnl);
  const currency = account.currency === null || account.currency === '' ? undefined : account.currency;
  /*
   * 单位不是「账户币种」一个答案：反向合约的 PnL/保证金以结算币（BTC）计，
   * 价格与名义价值以 USD 计；线性永续两者都是 USDT。市场键是唯一稳定的来源，
   * 没写市场键的旧执行器才退回账户币种。
   */
  const marketType = position.instrument.market ?? executor.marketType ?? '';
  const inverse = marketType.startsWith('inverse-');
  const quoteOfMarket = marketType.startsWith('linear-')
    ? marketType.slice('linear-'.length).toUpperCase()
    : undefined;
  const priceUnit = inverse ? 'USD' : quoteOfMarket ?? currency;
  const valueUnit = inverse ? 'USD' : priceUnit;
  const settleUnit = currency;
  // 策略反向合约只有宿主知道报价币面值是否可用，不能用张数 × 标记价估算保证金。
  const facts = positionMarginFacts({ position, account, executor });
  const { leverage, marginMode, availableMargin, estimatedAvailable } = facts;
  const margin = strategy && inverse && position.margin === undefined ? undefined : facts.margin;
  const liquidation = numberOf(position.liquidationPrice);
  const isPerp = executor.kind === 'perp';
  const showAvailable = isPerp && !strategy;
  const cashEquity = !isPerp && sellable !== undefined;
  const marginHint = position.margin !== undefined ? undefined : inverse ? copy.marginHintInverse : copy.marginHint;
  /*
   * 回报率跟卡片的主角走：衍生品按保证金（和交易所一致），现货/股票按成本。
   * 两者混用会让 20x 的仓看起来只有百分之几的收益。
   */
  const costBasis = inverse ? undefined : cost;
  const roiBase = isPerp ? margin ?? costBasis : cost;
  const marginReturn = isPerp ? numberOf(position.marginReturn) : undefined;
  const roi = marginReturn !== undefined ? marginReturn * 100
    : pnl !== undefined && roiBase !== undefined && roiBase > 0 ? (pnl / roiBase) * 100 : undefined;
  const roiOnMargin = isPerp && (margin !== undefined || marginReturn !== undefined);
  const marginUnit = inverse ? settleUnit : priceUnit;
  const marginText = (amount: number | undefined) => amount === undefined ? copy.dash
    : inverse ? formatNumberText(amount, locale, 8, 2) : amountText(amount, locale);
  const availableText = `${estimatedAvailable ? '≈ ' : ''}${marginText(availableMargin)}`;
  const qtyUnit = quantityUnit === 'shares' ? copy.shares : undefined;
  /*
   * 策略占比直接取组合权重，方向由标签表示。账户持仓占比 = 名义价值 / 权益。反向合约的两边不同量纲（名义 USD、权益结算币），
   * 没有一个能在卡片里拿到的换算价（权益是 BTC 计价，而仓位可能是 ETH 的），
   * 所以这里只对线性/现货算；反向画占位符，不画一个假的 100%。
   */
  const ratio = strategy ? Math.abs(strategyWeight) * 100 : inverse
    ? undefined
    : notional !== undefined && equity !== undefined && equity > 0 ? Math.min(100, (notional / equity) * 100) : undefined;
  // 反向合约的「成本」= 价格 × 张数不是同一个量纲；宁可不画，也不画错。
  const showCost = !inverse;
  const showFooter = showCost || (readOnly !== true && onAction !== undefined);
  const onCardClick = onOpenInstrument === undefined
    ? undefined
    : (event: ReactMouseEvent<HTMLElement>): void => {
      const target = event.target;
      if (target instanceof Element && target.closest('button') !== null) return;
      onOpenInstrument(position);
    };
  const identity = (
    <>
      <b className="dsh-invest-executor-pos-name">{symbol.name}</b>
      {symbol.code === undefined ? null : <span className="dsh-invest-executor-pos-code">{symbol.code}</span>}
    </>
  );
  const instrument = onOpenInstrument === undefined ? (
    <span className="dsh-invest-executor-pos-identity" title={symbol.title}>{identity}</span>
  ) : (
    <button
      type="button"
      className="dsh-invest-executor-pos-identity dsh-invest-executor-pos-identity-action"
      title={symbol.title}
      aria-label={`${copy.openDetail} ${symbol.title}`}
      onClick={(event) => {
        event.stopPropagation();
        onOpenInstrument(position);
      }}
    >
      {identity}
    </button>
  );
  const actions = readOnly === true || onAction === undefined ? null : (
    <span className="dsh-invest-executor-pos-actions">
      <button className="dsh-invest-executor-pos-action" type="button" data-pos-action="close" style={{ color: closeColor }} onClick={() => { onAction({ kind: 'close', position }); }}>{isPerp || (qty !== undefined && qty < 0) ? copy.close : copy.sell}</button>
      {canProtect !== true ? null : (
        <button className="dsh-invest-executor-pos-action" type="button" data-pos-action="protect" onClick={() => { onAction({ kind: 'protect', position }); }}>{copy.protect}</button>
      )}
    </span>
  );
  if (variant === 'dock') {
    return (
      <article className="dsh-invest-executor-dock-row" data-pos-row data-pos-side={side} data-prediction={executor.kind === 'prediction' ? '' : undefined}
        data-pos-clickable={onOpenInstrument ? 'true' : undefined}
        data-executor-ui={provider} data-executor-ui-slot="position">
        <header onClick={onCardClick}>
          <div className="dsh-invest-executor-row-symbol">
            {instrument}
            <div className="dsh-invest-executor-row-tags">
              <span data-pos-side={side}>{sideLabel(copy, side)}</span>
              {isPerp ? <MarginTag copy={copy} leverage={leverage} marginMode={marginMode} /> : null}
              {cashEquity ? <span>{copy.sellable} {formatNumberText(sellable, locale)}{qtyUnit}</span> : null}
            </div>
          </div>
          <div className="dsh-invest-executor-row-pnl" style={{ color: pnlTone }}>
            <b>{pnl === undefined ? copy.dash : signed(formatNumberText(pnl, locale, 4, 2), pnl)}</b>
            <div>
              <small>{withUnit(copy.pnl, settleUnit)}</small>
              {roi === undefined ? null : <span title={roiOnMargin ? copy.roiOnMargin : copy.roiOnCost}>{percentText(roi, locale)}</span>}
            </div>
          </div>
        </header>
        <div className="dsh-invest-executor-row-grid" data-cols="3" onClick={onCardClick}>
          <div><small>{withUnit(copy.qty, qtyUnit)}</small><b>{qtyText}</b></div>
          <div><small>{withUnit(copy.avg, priceUnit)}</small><b title={position.avg}>{avg === undefined ? position.avg || copy.dash : formatNumberText(avg, locale)}</b></div>
          <div><small>{withUnit(copy.mark, priceUnit)}</small><b>{mark === undefined ? copy.dash : formatNumberText(mark, locale)}</b></div>
        </div>
        {isPerp ? (
          <div className="dsh-invest-executor-row-grid" onClick={onCardClick}>
            <div><small>{withUnit(copy.margin, marginUnit)}</small><b title={marginHint}>{marginText(margin)}</b></div>
            <div><small>{withUnit(copy.availableMargin, settleUnit)}</small><b>{availableText}</b></div>
          </div>
        ) : null}
        <DockRowFooter locale={locale} actions={actions} summary={<>{isPerp ? copy.notional : copy.value} <b>{notional === undefined ? copy.dash : formatNumberText(notional, locale, 2, 2)} {valueUnit}</b></>}>
          <div className="dsh-invest-executor-row-grid">
            {showCost ? <div><small>{withUnit(copy.cost, currency)}</small><b>{cost === undefined ? copy.dash : amountText(cost, locale)}</b></div> : null}
            {cashEquity ? <div><small>{withUnit(copy.today, qtyUnit)}</small><b>{today === undefined ? copy.dash : formatNumberText(today, locale)}</b></div> : null}
            {isPerp ? <div><small>{withUnit(copy.liquidation, priceUnit)}</small><b>{liquidation === undefined ? copy.dash : formatNumberText(liquidation, locale)}</b></div> : null}
            {inverse ? null : <div><small>{copy.share}</small><b>{ratio === undefined ? copy.dash : `${ratio.toFixed(1)}%`}</b></div>}
          </div>
        </DockRowFooter>
      </article>
    );
  }
  return (
    <article
      className="dsh-invest-executor-pos-card"
      data-pos-row
      {...(onOpenInstrument === undefined ? {} : { 'data-pos-clickable': 'true' })}
      data-executor-ui={provider}
      data-executor-ui-slot="position"
      data-pos-side={side}
      style={{ '--dsh-pos-venue': venue.accent } as CSSProperties}
      onClick={onCardClick}
    >
      <header className="dsh-invest-executor-pos-head">
        <span className="dsh-invest-executor-pos-mark" aria-hidden="true">{venue.mark}</span>
        {instrument}
        <span className="dsh-invest-executor-pos-side" data-pos-side={side}>{sideLabel(copy, side)}</span>
        <MarginTag copy={copy} leverage={isPerp ? leverage : undefined} marginMode={isPerp ? marginMode : undefined} />
        {strategy ? null : <ModeTag mode={position.mode} copy={copy} />}
      </header>
      <div className="dsh-invest-executor-pos-hero">
        <span className="dsh-invest-executor-pos-pnl">
          <span className="dsh-invest-executor-pos-pnl-figure" style={pnlTone === undefined ? undefined : { color: pnlTone }}>
            <b>{pnl === undefined ? copy.dash : signed(formatNumberText(pnl, locale, 4, 2), pnl)}</b>
            {roi === undefined ? null : <span title={roiOnMargin ? copy.roiOnMargin : copy.roiOnCost}>{percentText(roi, locale)}</span>}
          </span>
          <small className="dsh-invest-executor-pos-label">{withUnit(copy.pnl, settleUnit)}</small>
        </span>
        <span className="dsh-invest-executor-pos-value">
          <b title={notional === undefined ? undefined : formatNumberText(notional, locale, 2, 2)}>
            {notional === undefined ? copy.dash : formatNumberText(notional, locale, 2, 2)}
          </b>
          <small className="dsh-invest-executor-pos-label">{withUnit(isPerp ? copy.notional : copy.value, valueUnit)}</small>
        </span>
      </div>
      <div className="dsh-invest-executor-pos-facts" data-cols={isPerp || cashEquity ? '3' : '2'}>
        <div className="dsh-invest-executor-pos-cell">
          <span className="dsh-invest-executor-pos-label">{copy.qty}</span>
          <b>
            {qtyText}
            {qtyUnit === undefined ? null : <small>{qtyUnit}</small>}
          </b>
        </div>
        {cashEquity ? (
          <div className="dsh-invest-executor-pos-cell">
            <span className="dsh-invest-executor-pos-label">{copy.sellable}</span>
            <b>
              {formatNumberText(sellable, locale)}
              {qtyUnit === undefined ? null : <small>{qtyUnit}</small>}
            </b>
          </div>
        ) : null}
        {cashEquity ? (
          <div className="dsh-invest-executor-pos-cell dsh-invest-executor-pos-end">
            <span className="dsh-invest-executor-pos-label">{copy.today}</span>
            <b>
              {today === undefined ? copy.dash : formatNumberText(today, locale)}
              {today === undefined || qtyUnit === undefined ? null : <small>{qtyUnit}</small>}
            </b>
          </div>
        ) : null}
        {isPerp ? (
          <div className="dsh-invest-executor-pos-cell">
            <span className="dsh-invest-executor-pos-label">{withUnit(copy.margin, marginUnit)}</span>
            <b title={marginHint}>{marginText(margin)}</b>
          </div>
        ) : null}
        <div className={cashEquity ? 'dsh-invest-executor-pos-cell' : 'dsh-invest-executor-pos-cell dsh-invest-executor-pos-end'}>
          <span className="dsh-invest-executor-pos-label">{showAvailable ? withUnit(copy.availableMargin, settleUnit) : copy.share}</span>
          <b>{showAvailable ? availableText : ratio === undefined ? copy.dash : `${ratio.toFixed(1)}%`}</b>
        </div>
        <div className="dsh-invest-executor-pos-cell">
          <span className="dsh-invest-executor-pos-label">{withUnit(copy.avg, priceUnit)}</span>
          <b title={position.avg}>{avg === undefined ? position.avg || copy.dash : formatNumberText(avg, locale)}</b>
        </div>
        <div className={isPerp ? 'dsh-invest-executor-pos-cell' : 'dsh-invest-executor-pos-cell dsh-invest-executor-pos-end'}>
          <span className="dsh-invest-executor-pos-label">{withUnit(copy.mark, priceUnit)}</span>
          <b>{mark === undefined ? copy.dash : formatNumberText(mark, locale)}</b>
        </div>
        {isPerp ? (
          <div className="dsh-invest-executor-pos-cell dsh-invest-executor-pos-end">
            <span className="dsh-invest-executor-pos-label">{withUnit(copy.liquidation, priceUnit)}</span>
            <b>{liquidation === undefined ? copy.dash : formatNumberText(liquidation, locale)}</b>
          </div>
        ) : null}
      </div>
      {showFooter ? (
        <footer className="dsh-invest-executor-pos-foot">
          {showCost ? (
            <span className="dsh-invest-executor-pos-account" title={copy.cost}>
              {copy.cost} {cost === undefined ? copy.dash : amountText(cost, locale)}
              {cost === undefined || currency === undefined ? null : ` ${currency}`}
              {showAvailable && ratio !== undefined ? ` · ${copy.share} ${ratio.toFixed(1)}%` : null}
            </span>
          ) : null}
          {actions}
        </footer>
      ) : null}
    </article>
  );
}

function samePosition(left: PositionCardUiProps['position'], right: PositionCardUiProps['position']): boolean {
  return left.executorId === right.executorId
    && left.accountId === right.accountId
    && sameInstrument(left.instrument, right.instrument)
    && left.mode === right.mode
    && left.qty === right.qty
    && left.avg === right.avg
    && left.mark === right.mark
    && left.unrealizedPnl === right.unrealizedPnl
    && left.notional === right.notional
    && left.liquidationPrice === right.liquidationPrice
    && left.leverage === right.leverage
    && left.margin === right.margin
    && left.marginReturn === right.marginReturn
    && left.marginMode === right.marginMode
    && left.sellable === right.sellable
    && left.todayQty === right.todayQty;
}

function sameFrame(prev: PositionCardFrameProps, next: PositionCardFrameProps): boolean {
  return prev.provider === next.provider
    && prev.venue.mark === next.venue.mark
    && prev.venue.accent === next.venue.accent
    && prev.venue.name === next.venue.name
    && prev.t?.locale === next.t?.locale
    && prev.account.accountId === next.account.accountId
    && prev.account.label === next.account.label
    && prev.account.currency === next.account.currency
    && prev.account.equity === next.account.equity
    && prev.account.availableCash === next.account.availableCash
    && prev.account.margin === next.account.margin
    && prev.account.frozenCash === next.account.frozenCash
    && prev.account.leverage === next.account.leverage
    && prev.account.marginMode === next.account.marginMode
    && prev.executor.marketType === next.executor.marketType
    && prev.executor.kind === next.executor.kind
    && prev.variant === next.variant
    && prev.strategyWeight === next.strategyWeight
    && prev.readOnly === next.readOnly
    && prev.canProtect === next.canProtect
    && prev.quantityUnit === next.quantityUnit
    && prev.onAction === next.onAction
    && prev.onOpenInstrument === next.onOpenInstrument
    && samePosition(prev.position, next.position);
}

export const PositionCardFrame = memo(PositionCardFrameComponent, sameFrame);
