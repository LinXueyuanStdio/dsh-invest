import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import type { Translate } from './i18n.ts';
import type { OrderFormTicketProps } from './OrderFormTicket.tsx';
import { resolveSymbolIdentity, symbolIdentityOptionLabel } from './symbol-identity.ts';

type SymbolSource = Pick<OrderFormTicketProps, 'instruments' | 'executor' | 'symbolIdentity' | 'pendingInstrument' | 'onPickSymbol' | 'onOpenInstrument'> & Partial<Pick<OrderFormTicketProps, 'form'>>;

// 宿主可能使用 React 18（布尔 inert 会被丢弃）或 React 19（空字符串会被移除）。
export function ticketLayoutProps(pendingInstrument?: string): object {
  return pendingInstrument === undefined ? {} : { inert: 'inert' };
}

export function selectedTicketSymbol(source: SymbolSource, ticker: string) {
  const name = source.instruments.find(row => row.symbol === ticker && row.label?.trim() && row.label.trim() !== ticker)?.label
    ?? (source.pendingInstrument === ticker ? undefined : source.form?.instrumentName);
  return resolveSymbolIdentity(source.symbolIdentity, {
    executor: source.executor, ticker, ...(name === undefined ? {} : { name }),
  });
}

function OpenInstrumentButton({ t, instrument, onOpen }: { readonly t: Translate; readonly instrument: string; readonly onOpen?: (instrument: string) => void }): ReactElement | null {
  if (onOpen === undefined) return null;
  const label = t('executor.ticket.openDetail');
  return (
    <button
      className="dsh-invest-ticket-symbol-open"
      type="button"
      data-ticket-open-instrument
      disabled={instrument === ''}
      aria-label={label}
      title={label}
      onClick={() => { onOpen(instrument); }}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M14 4h6v6M20 4l-9 9" />
        <path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" />
      </svg>
    </button>
  );
}

/** 表单加载、通用票据和自定义票据共用同一处标的入口，右侧由品种提供行情和交易规则。 */
export function TicketHeader({ t, source, instrument: current, onInstrument, children }: {
  readonly t: Translate;
  readonly source: SymbolSource;
  readonly instrument: string;
  onInstrument(value: string): void;
  readonly children?: ReactNode;
}): ReactElement {
  const [picking, setPicking] = useState(false);
  const selected = source.pendingInstrument ?? current;
  const switching = source.pendingInstrument !== undefined;
  // 快速返回时不闪现加载态。慢请求仍允许在选择器里改选其他标的。
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!switching) { setWaiting(false); return; }
    const timer = setTimeout(() => setWaiting(true), 110);
    return () => clearTimeout(timer);
  }, [switching]);
  const instrument = waiting ? selected : current;
  const symbol = selectedTicketSymbol(source, instrument);
  const { instruments, onOpenInstrument } = source;
  async function pickSymbol(): Promise<void> {
    if (source.onPickSymbol === undefined || picking) return;
    setPicking(true);
    try {
      const next = await source.onPickSymbol(selected);
      if (next !== undefined && next !== '') onInstrument(next);
    } finally {
      setPicking(false);
    }
  }

  const split = symbol.name.indexOf(':');
  const displayName = split > 0 && source.form?.leverage
    ? <>{symbol.name.slice(0, split + 1)}<wbr />{symbol.name.slice(split + 1)}</>
    : symbol.name;
  const identity = (
    <>
      <span className="dsh-invest-ticket-symbol-picked" title={symbol.title}>
        <b className="dsh-invest-ticket-symbol-name">{instrument === '' ? t('executor.ticket.pickSymbol') : displayName}</b>
        {instrument !== '' && symbol.code ? <span className="dsh-invest-ticket-symbol-code">{symbol.code}</span> : null}
      </span>
      <svg className="dsh-invest-ticket-symbol-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
    </>
  );
  return (
    <div className="dsh-invest-ticket-header" data-ticket-header aria-busy={switching} data-waiting={switching && waiting ? true : undefined}>
      <div className="dsh-invest-ticket-symbol">
        {source.onPickSymbol !== undefined ? (
          <button
            className="dsh-invest-ticket-symbol-trigger"
            type="button"
            data-ticket-instrument-picker
            data-ticket-form-pick
            aria-haspopup="dialog"
            aria-busy={picking}
            aria-label={t('executor.ticket.pickSymbolLabel', { symbol: instrument === '' ? t('executor.ticket.notPicked') : symbol.title })}
            disabled={picking}
            onClick={() => { void pickSymbol(); }}
          >
            {identity}
          </button>
        ) : (
          <label className="dsh-invest-ticket-symbol-trigger">
            {instruments.length === 0 ? (
              <input
                className="dsh-invest-ticket-symbol-input"
                data-ticket-instrument
                aria-label={t('executor.ticket.symbol')}
                value={selected}
                placeholder={t('executor.ticket.symbolPlaceholder')}
                onChange={event => onInstrument(event.target.value)}
              />
            ) : (
              <>
                {identity}
                <select
                  data-ticket-instrument
                  aria-label={t('executor.ticket.symbol')}
                  value={selected}
                  onChange={event => onInstrument(event.target.value)}
                >
                  {instruments.some(row => row.symbol === selected) ? null : (
                    <option value={selected}>{instrument ? symbolIdentityOptionLabel(symbol) : t('executor.ticket.pickSymbol')}</option>
                  )}
                  {instruments.map(row => (
                    <option key={row.symbol} value={row.symbol}>
                      {symbolIdentityOptionLabel(resolveSymbolIdentity(source.symbolIdentity, {
                        ticker: row.symbol, executor: source.executor, ...(row.label ? { name: row.label } : {}),
                      }))}
                    </option>
                  ))}
                </select>
              </>
            )}
          </label>
        )}
        {onOpenInstrument === undefined ? null : <OpenInstrumentButton t={t} instrument={selected} onOpen={onOpenInstrument} />}
      </div>
      {children}
      {switching && waiting ? (
        <span className="dsh-invest-ticket-switching" role="status">{t('executor.ticket.switching')}</span>
      ) : null}
    </div>
  );
}
