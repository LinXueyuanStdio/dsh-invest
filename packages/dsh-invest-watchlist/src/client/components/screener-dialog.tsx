import { Menu, Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import { ChevronDown, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  SCREEN_ENGINE, SCREEN_FIELDS, SCREEN_MAX_ITEMS, SCREEN_MAX_RULES, SCREEN_OPERATORS, parseScreen, screenDefinition,
  type ScreenDefinition, type ScreenField, type ScreenMatch, type ScreenRule, type ScreenSlot,
} from '../../shared/screener.ts';
import type { Translate } from '../i18n.ts';
import type { DynamicApi, ScreenApi } from '../dynamic.ts';
import type { DynamicGroupInitial } from './dynamic-group-dialog.tsx';

export function ResearchChoice(props: {
  label: string;
  value: string;
  items: readonly { id: string; label: string }[];
  disabled?: boolean;
  onChange(id: string): void;
}) {
  const [open, setOpen] = useState(false);
  const selected = props.items.find((item) => item.id === props.value)?.label ?? props.label;
  return (
    <Menu open={open} onClose={() => setOpen(false)} portal minWidthFromAnchor
      className="dsh-invest-watchlist-dynamic-select-anchor" selectedId={props.value}
      items={props.items}
      onSelect={(id) => { setOpen(false); props.onChange(id); }}
      anchor={(
        <button type="button" className="dsh-invest-watchlist-dynamic-select" disabled={props.disabled || !props.items.length}
          aria-haspopup="menu" aria-expanded={open} aria-label={props.label + ' · ' + selected}
          onClick={() => setOpen(!open)}>
          <span className="dsh-invest-watchlist-dynamic-select-value">{selected}</span>
          <ChevronDown size={14} aria-hidden="true" />
        </button>
      )} />
  );
}

const initial: ScreenDefinition = {
  slot: '', rules: [{ field: 'change_pct', operator: '>=', value: 0 }], sort: 'change_pct', order: 'desc', limit: 20,
};

const keys = {
  change_pct: 'changePct', price: 'price', market_cap: 'marketCap', float_market_cap: 'floatMarketCap',
  turnover: 'turnover', volume: 'volume',
} as const;

export function ScreenerDialog({ api, group, t, locale, onSaved, onClose }: {
  api: ScreenApi & DynamicApi;
  group?: DynamicGroupInitial;
  t: Translate;
  locale: 'zh' | 'en';
  onSaved(id: string): void;
  onClose(): void;
}) {
  const [screen, setScreen] = useState<ScreenDefinition>(() => parseScreen(group?.prompt ?? '') ?? initial);
  const [name, setName] = useState(group?.name ?? '');
  const [slots, setSlots] = useState<ScreenSlot[]>([]);
  const [matches, setMatches] = useState<ScreenMatch[]>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let disposed = false;
    setLoading(true);
    setError('');
    void api.markets().then((result) => {
      if (disposed) return;
      setLoading(false);
      if (!result.ok) { setError(result.message); return; }
      const sources = result.slots.filter((s) => s.rows > 0 && !s.stale);
      setSlots(sources);
      setScreen((old) => old.slot ? old : { ...old, slot: sources[0]?.id ?? '' });
    });
    return () => { disposed = true; };
  }, [api, reload]);

  const available = slots.some((s) => s.id === screen.slot);
  const valid = available && !!screenDefinition(screen);
  const fields = SCREEN_FIELDS.map((id) => ({ id, label: t('screen.' + id) }));
  const shown = [...new Set([...screen.rules.map((rule) => rule.field), ...(screen.sort === 'ticker' ? [] : [screen.sort])])];
  const patch = (updates: Partial<ScreenDefinition>) => {
    setScreen({ ...screen, ...updates });
    setError('');
    setMatches(undefined);
  };
  const changeRule = (i: number, updates: Partial<ScreenRule>) =>
    patch({ rules: screen.rules.map((rule, index) => index === i ? { ...rule, ...updates } : rule) });
  const submit = async (save: boolean) => {
    if (!valid || busy) return;
    setError('');
    setBusy(true);
    try {
      if (!save) {
        const result = await api.preview(screen);
        if (result.ok) setMatches(result.matches);
        else setError(result.message);
        return;
      }
      const input = { ...SCREEN_ENGINE, name: name.trim() || t('screen.title'), prompt: JSON.stringify(screen) };
      const result = group ? await api.run({ ...input, groupId: group.id }) : await api.create(input);
      if (result.ok) onSaved(result.groupId);
      else setError(result.message);
    } finally { setBusy(false); }
  };
  return (
    <Modal open title={t('screen.title')} closeLabel={t('surface.close')} onClose={onClose}
      className="dsh-invest-watchlist-dynamic" contentClassName="dsh-invest-watchlist-dynamic-content"
      footer={<div className="dsh-invest-watchlist-track-actions">
        <button type="button" disabled={!valid || busy} className="dsh-invest-watchlist-button"
          onClick={() => void submit(false)}>{t('screen.preview')}</button>
        <button type="button" disabled={!valid || busy} className="dsh-invest-watchlist-button is-primary"
          onClick={() => void submit(true)}>{t(group ? 'dynamic.update' : 'screen.save')}</button>
      </div>}>
      <div className="dsh-invest-watchlist-dynamic-body" aria-busy={loading || busy}>
        <label className="dsh-invest-watchlist-dynamic-field">
          <span>{t('dynamic.name')}</span>
          <input value={name} placeholder={t('screen.title')} onChange={(e) => setName(e.target.value)} disabled={busy} />
        </label>
        <ResearchChoice label={t('screen.market')} value={screen.slot} disabled={busy}
          items={slots.map((s) => ({ id: s.id, label: s.title[locale] + ' · ' + s.venue + ' / ' + s.market }))}
          onChange={(slot) => patch({ slot })} />
        {loading ? <small>{t('tracking.loading')}</small> : !available && (
          <div className="dsh-invest-watchlist-track-actions">
            <span>{t('screen.unavailable')}</span>
            <button type="button" className="dsh-invest-watchlist-button" onClick={() => setReload(reload + 1)}>{t('surface.retry')}</button>
          </div>
        )}
        <small>{t('screen.note')}</small>
        <small>{t('screen.units')}</small>
        {screen.rules.map((rule, i) => (
          <div key={i} className="dsh-invest-watchlist-condition" data-testid="screen-condition">
            <ResearchChoice label={t('screen.field')} value={rule.field} items={fields}
              disabled={busy} onChange={(field) => changeRule(i, { field: field as ScreenField })} />
            <ResearchChoice label={t('screen.operator')} value={rule.operator} disabled={busy}
              items={SCREEN_OPERATORS.map((id) => ({ id, label: id }))}
              onChange={(op) => changeRule(i, { operator: op as ScreenRule['operator'] })} />
            <div data-screen-number><input type="number" aria-label={t('screen.value')} step="any" disabled={busy}
              value={Number.isFinite(rule.value) ? rule.value : ''}
              onChange={(e) => changeRule(i, { value: e.target.valueAsNumber })} />
              <small>{Number.isFinite(rule.value) && rule.value.toLocaleString(undefined, { maximumFractionDigits: 12 })}</small>
            </div>
            <button type="button" className="dsh-invest-watchlist-icon-button" disabled={busy || screen.rules.length === 1}
              aria-label={t('screen.remove')} onClick={() => patch({ rules: screen.rules.filter((_, j) => j !== i) })}>
              <X size={15} />
            </button>
          </div>
        ))}
        <div className="dsh-invest-watchlist-track-actions">
          <button type="button" className="dsh-invest-watchlist-button" disabled={busy || screen.rules.length >= SCREEN_MAX_RULES}
            onClick={() => patch({ rules: [...screen.rules, { field: 'price', operator: '>', value: 0 }] })}>
            {t('screen.add')}
          </button>
        </div>
        <div className="dsh-invest-watchlist-condition is-sort">
          <ResearchChoice label={t('screen.sort')} disabled={busy} value={screen.sort}
            items={[{ id: 'ticker', label: t('screen.ticker') }, ...fields]}
            onChange={(sort) => patch({ sort: sort as ScreenDefinition['sort'] })} />
          <ResearchChoice label={t('screen.sort')} disabled={busy} value={screen.order}
            items={['desc', 'asc'].map((id) => ({ id, label: t('screen.' + id) }))}
            onChange={(order) => patch({ order: order as ScreenDefinition['order'] })} />
          <label>{t('screen.top')} <input type="number" min="1" max={SCREEN_MAX_ITEMS} disabled={busy}
            value={Number.isFinite(screen.limit) ? screen.limit : ''}
            onChange={(e) => patch({ limit: e.target.valueAsNumber })} /></label>
        </div>
        {error && <span role="alert" className="dsh-invest-watchlist-dynamic-error">{error}</span>}
        {busy && <small role="status">{t('tracking.loading')}</small>}
        {matches && <strong>{t('screen.result', { n: matches.length, limit: screen.limit })}</strong>}
        {matches?.map((item) => (
          <div className="dsh-invest-watchlist-track-row" key={item.ticker}>
            <strong>{item.name} {item.ticker}</strong>
            <div>{shown.map((field) => <small key={field}>{t('screen.' + field)} {item[keys[field]]?.toLocaleString() ?? '—'}</small>)}</div>
          </div>
        ))}
      </div>
    </Modal>
  );
}
