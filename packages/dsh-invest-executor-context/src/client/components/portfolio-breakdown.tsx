import { formatNumberText, positionMarginFacts, resolveExecutorUi, type ExecutorSessionTabProps } from 'dsh-invest-executor-ui';
import { useMemo, useState, type ReactElement } from 'react';
import { formatMoney, formatPct, formatSigned } from '../format.ts';
import type { LocaleId, Translate } from '../i18n.ts';
import { allocationOf, type AllocationMode, type DynamicsModel, type PositionRow } from '../model.ts';
import { Donut, sliceColorsOf } from './donut.tsx';

const VISIBLE_POSITIONS = 6;

interface PortfolioProps extends ExecutorSessionTabProps {
  readonly t: Translate;
  readonly locale: LocaleId;
  readonly model: DynamicsModel;
}

function tone(value: number | null): string {
  return value === null || value === 0 ? 'muted' : value > 0 ? 'up' : 'down';
}

function PositionLine({ row, view, t, locale, onOpenInstrument, color }: PortfolioProps & {
  readonly row: PositionRow;
  readonly color: string | undefined;
}): ReactElement {
  const [expanded, setExpanded] = useState(false);
  const { position, symbol, pnl, side } = row;
  const executor = view.executors.find((entry) => entry.executorId === position.executorId && entry.accountId === row.accountId);
  const account = view.accounts.find((entry) => entry.accountId === position.accountId);
  const Card = executor === undefined ? undefined : resolveExecutorUi(executor.pluginId, executor.kind)?.PositionCard;
  const facts = executor?.kind === 'perp' && account !== undefined
    ? positionMarginFacts({ position, executor, account }) : undefined;
  const leverage = facts?.leverage ?? position.leverage;
  const number = (value: string | undefined) => formatNumberText(value, locale) || '—';
  const identity = <>{symbol.name}{symbol.code === undefined ? null : <small>{symbol.code}</small>}</>;
  return (
    <li data-position>
      <div className="dsh-invest-executor-context-position">
        <div className="dsh-invest-executor-context-symbol">
          <i aria-hidden="true" style={{ background: color }} />
          <div>
            {onOpenInstrument === undefined ? <b>{identity}</b> : (
              <button type="button" data-open-instrument title={symbol.title} onClick={() => onOpenInstrument(position)}>{identity}</button>
            )}
            <small>{row.accountLabel} · {t(`executor.dynamics.account.${position.mode}`)}</small>
          </div>
        </div>
        <div data-field="qty">
          <small>{t('executor.dynamics.positions.qty')}</small>
          {number(position.qty)}
          <small>{side === null ? null : t(`executor.dynamics.positions.${side}`)} {leverage === undefined ? null : `${leverage}×`}</small>
        </div>
        <div data-field="mark">
          <small>{t('executor.dynamics.positions.mark')}</small>
          {number(position.mark)}
          <small>{t('executor.dynamics.positions.avg')} {number(position.avg)}</small>
        </div>
        <div data-field="value">
          <small>{t('executor.dynamics.positions.value')}</small>
          {formatMoney(row.value, '', locale)}
          <small>{row.valueCurrency}</small>
        </div>
        <div data-field="pnl">
          <small>{t('executor.dynamics.positions.pnl')}</small>
          <span className="dsh-invest-executor-context-pos-pnl" data-tone={tone(pnl)}>{formatSigned(pnl, '', locale)}</span>
          <small>{row.currency}</small>
        </div>
        <div data-field="more">
          {Card === undefined || executor === undefined || account === undefined ? null : (
            <button type="button" data-position-details aria-expanded={expanded}
              aria-label={t(expanded ? 'executor.dynamics.positions.hideFor' : 'executor.dynamics.positions.showFor', { name: symbol.name })} onClick={() => setExpanded(!expanded)}
              title={t(expanded ? 'executor.dynamics.positions.less' : 'executor.dynamics.positions.more')}>
              <span>{t(expanded ? 'executor.dynamics.positions.less' : 'executor.dynamics.positions.more')}</span>
              <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <path d="m3 6 5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
        </div>
        {facts === undefined || (facts.margin === undefined && facts.availableMargin === undefined) ? null : (
          <small className="dsh-invest-executor-context-margin">
            <span>{t('executor.dynamics.positions.margin')} {formatNumberText(facts.margin, locale) || '—'} {row.currency}</span>
            <span>{t('executor.dynamics.positions.availableMargin')} {facts.estimatedAvailable ? '≈ ' : ''}{formatNumberText(facts.availableMargin, locale) || '—'} {row.currency}</span>
          </small>
        )}
      </div>
      {expanded && Card !== undefined && executor !== undefined && account !== undefined ? (
        <Card t={Object.assign((...args: Parameters<Translate>) => t(...args), { locale })} executor={executor} account={account} position={position}
          {...(onOpenInstrument === undefined ? {} : { onOpenInstrument })} readOnly />
      ) : null}
    </li>
  );
}

/** 两张图只筛选下面的持仓行，不改变账户选择或图表分母。 */
export function PortfolioBreakdown(props: PortfolioProps): ReactElement {
  const { model, t, locale } = props;
  const { accounts, positions } = model;
  const [mode, setMode] = useState<AllocationMode>('positions');
  const [hover, setHover] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [order, setOrder] = useState<'value' | 'pnl'>('value');
  const [currency, setCurrency] = useState<string>();
  const [showAll, setShowAll] = useState(false);
  const currencies = [...new Set([...positions, ...accounts].map((row) => row.currency))].sort();
  const unit = currency !== undefined && currencies.includes(currency) ? currency : accounts[0]?.currency ?? positions[0]?.currency ?? '';
  const metric = positions.length === 0 ? 'equity' : mode;
  const { scoped, segments, total, denomination, byPosition, ranked } = useMemo(() => {
    const scoped = positions.filter((row) => row.currency === unit);
    const allocation = allocationOf(accounts.filter((row) => row.currency === unit), scoped, metric);
    const colors = sliceColorsOf(allocation.slices.map((slice) => slice.key));
    const segments = allocation.slices.map((slice) => ({
      ...slice,
      label: slice.label || t('executor.dynamics.composition.other'),
      color: colors.get(slice.key)!,
      pct: formatPct(slice.value / allocation.total!, locale),
    }));
    const byPosition = new Map(segments.flatMap((segment) => segment.ids.map((id) => [id, segment] as const)));
    const ranked = scoped.filter((row): row is PositionRow & { pnl: number } => row.pnl !== null)
      .sort((a, b) => Math.abs(b.pnl) - Math.abs(a.pnl));
    return { scoped, segments, total: allocation.total, denomination: allocation.currency, byPosition, ranked };
  }, [accounts, positions, unit, metric, locale, t]);
  const selected = segments.find((entry) => entry.key === picked);
  const active = segments.find((entry) => entry.key === hover) ?? selected;
  const select = (key: string) => setPicked(key === picked ? null : key);
  const max = Math.abs(ranked[0]?.pnl ?? 0);
  const rows = selected === undefined ? [...positions] : positions.filter((row) => byPosition.get(row.id) === selected);
  if (order === 'pnl') rows.sort((a, b) => a.currency.localeCompare(b.currency) || (b.pnl ?? -Infinity) - (a.pnl ?? -Infinity));
  const gains = ranked.filter((row) => row.pnl > 0);
  const losses = ranked.filter((row) => row.pnl < 0);
  const flat = ranked.length - gains.length - losses.length;
  const title = t(metric === 'positions' ? 'executor.dynamics.composition.positions' : 'executor.dynamics.composition.title');
  return (
    <>
      {currencies.length > 1 ? (
        <div className="dsh-invest-executor-context-heading" data-composition-mixed>
          <span>{t('executor.dynamics.composition.mixed')}</span>
          <div className="dsh-invest-executor-context-switch">
            {currencies.map((code) => (
              <button key={code} type="button" aria-pressed={unit === code} onClick={() => { setCurrency(code); setPicked(null); setHover(null); }}>
                {code || t('executor.dynamics.account.unknown')}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <div className="dsh-invest-executor-context-analysis">
        <section data-allocation aria-label={title}>
          <div className="dsh-invest-executor-context-heading">
            <h3>{title}</h3>
            {positions.length === 0 ? null : (
              <div className="dsh-invest-executor-context-switch">
                {(['positions', 'equity'] as const).map((option) => (
                  <button type="button" key={option} data-allocation-mode={option} aria-pressed={metric === option}
                    onClick={() => { setMode(option); setPicked(null); setHover(null); }}>
                    {t(option === 'positions' ? 'executor.dynamics.kpi.positions' : 'executor.dynamics.kpi.equity')}
                  </button>
                ))}
              </div>
            )}
          </div>
          {segments.length === 0 ? <p className="dsh-invest-executor-context-empty">{t('executor.dynamics.composition.unavailable')}</p> : (
            <div className="dsh-invest-executor-context-composition">
              <Donut label={title} segments={segments} size={138} centerTop={(active ?? segments[0]!).pct}
                centerSub={t(active === undefined ? 'executor.dynamics.composition.largest' : 'executor.dynamics.composition.weight')}
                hoverKey={active?.key ?? null} onHoverKey={setHover} onPickKey={select} selectedKey={picked} />
              <div className="dsh-invest-executor-context-legend">
                <div>{t('executor.dynamics.composition.total')} <b>{formatMoney(total, denomination, locale)}</b></div>
                {segments.map((entry) => (
                  <button key={entry.key} type="button" data-segment aria-pressed={entry === selected} data-highlight={entry === active}
                    onPointerEnter={(event) => { if (event.pointerType === 'mouse') setHover(entry.key); }}
                    onPointerLeave={() => setHover(null)} onFocus={() => setHover(entry.key)} onBlur={() => setHover(null)}
                    onClick={() => select(entry.key)}>
                    <i style={{ background: entry.color }} aria-hidden="true" />
                    <span>{entry.label}</span><span>{formatMoney(entry.value, '', locale)}</span><b>{entry.pct}</b>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
        {positions.length === 0 ? null : (
          <section data-pnl-drivers>
            <div className="dsh-invest-executor-context-heading">
              <h3>{t('executor.dynamics.drivers.title')}</h3>
              <span>{unit}</span>
            </div>
            {ranked.length === 0 || !unit ? <p className="dsh-invest-executor-context-empty">{t('executor.dynamics.drivers.empty')}</p> : (
              <>
                <div className="dsh-invest-executor-context-breadth">
                  <span>{t('executor.dynamics.drivers.gain', { count: gains.length })} <b>{formatSigned(gains.reduce((sum, row) => sum + row.pnl, 0), '', locale)}</b></span>
                  <span>{t('executor.dynamics.drivers.loss', { count: losses.length })} <b>{formatSigned(losses.reduce((sum, row) => sum + row.pnl, 0), '', locale)}</b></span>
                  {flat === 0 ? null : <span>{t('executor.dynamics.drivers.flat', { count: flat })}</span>}
                </div>
                {ranked.slice(0, 5).map((row) => (
                  <div key={row.id} className="dsh-invest-executor-context-driver" data-tone={tone(row.pnl)}
                    data-highlight={active !== undefined && byPosition.get(row.id) === active}>
                    <span>{row.symbol.name}{accounts.length > 1 ? <small>{row.accountLabel}</small> : null}</span>
                    <span aria-hidden="true"><i style={{ width: `${max === 0 ? 0 : Math.abs(row.pnl) / max * 50}%` }} /></span>
                    <b>{formatSigned(row.pnl, '', locale)}</b>
                  </div>
                ))}
                {ranked.length === scoped.length && ranked.length <= 5 ? null : (
                  <small>{t('executor.dynamics.drivers.coverage', { count: Math.min(5, ranked.length), total: scoped.length })}</small>
                )}
              </>
            )}
          </section>
        )}
      </div>
      <section className="dsh-invest-executor-context-holdings" data-holdings>
        <div className="dsh-invest-executor-context-heading">
          <h3>{t('executor.dynamics.positions.title')} <small>{rows.length}</small></h3>
          {selected === undefined ? null : <button type="button" data-clear-position-filter onClick={() => setPicked(null)}>{selected.label} · {t('executor.dynamics.positions.clear')}</button>}
          {positions.length < 2 ? null : (
            <div className="dsh-invest-executor-context-switch" role="group" aria-label={t('executor.dynamics.positions.sort')}>
              {(['value', 'pnl'] as const).map((key) => (
                <button type="button" key={key} data-sort-positions={key} aria-pressed={order === key} onClick={() => setOrder(key)}>
                  {t(key === 'value' ? 'executor.dynamics.positions.byValue' : 'executor.dynamics.positions.byPnl')}
                </button>
              ))}
            </div>
          )}
        </div>
        {rows.length === 0 ? <p className="dsh-invest-executor-context-empty">{t('executor.dynamics.positions.empty')}</p> : (
          <>
            <div className="dsh-invest-executor-context-position" data-position-head>
              <span>{t('executor.dynamics.positions.instrument')}</span>
              <span>{t('executor.dynamics.positions.qty')}</span>
              <span>{t('executor.dynamics.positions.mark')}</span>
              <span>{t('executor.dynamics.positions.value')}</span>
              <span>{t('executor.dynamics.positions.pnl')}</span>
            </div>
            <ul>
              {(showAll ? rows : rows.slice(0, VISIBLE_POSITIONS)).map((row) => <PositionLine key={row.id} {...props} row={row} color={byPosition.get(row.id)?.color} />)}
            </ul>
            {rows.length <= VISIBLE_POSITIONS ? null : (
              <button type="button" data-position-limit aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
                {showAll ? t('executor.dynamics.positions.less') : t('executor.dynamics.positions.all', { count: rows.length })}
              </button>
            )}
          </>
        )}
      </section>
    </>
  );
}
