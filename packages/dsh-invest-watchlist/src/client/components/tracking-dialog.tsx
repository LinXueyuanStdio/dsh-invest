import { useEffect, useState } from 'react';
import { Modal, Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import type { TrackingApi } from '../dynamic.ts';
import type { Translate } from '../i18n.ts';
import { DEFAULT_TRACKING, type TrackingSettings, type TrackingSnapshot } from '../../shared/tracking.ts';

interface Props {
  groupId: string;
  groupName: string;
  api: TrackingApi;
  t: Translate;
  locale: string;
  onClose(): void;
}

/** 一行对应一段连续入选。历史价格在移出时封存，不跟着当前报价变化。 */
export function TrackingDialog({ api, groupId, groupName, t, locale, onClose }: Props) {
  const [data, setData] = useState<TrackingSnapshot>();
  const [edits, setEdits] = useState<TrackingSettings>();
  const draft = edits ?? data?.settings ?? DEFAULT_TRACKING;
  const [history, setHistory] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [request, setRequest] = useState<{ offset: number; settings?: TrackingSettings }>({ offset: 0 });

  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    setError('');
    setSaved(false);
    void api.tracking(groupId, request.offset, request.settings).then((result) => {
      if (cancelled) return;
      setBusy(false);
      if (!result.ok) { setError(result.message); return; }
      setData((previous) => request.offset && previous
        ? { ...result.data, history: [...previous.history, ...result.data.history] }
        : result.data);
      if (request.settings) setEdits(undefined);
      setSaved(request.settings !== undefined);
    });
    return () => { cancelled = true; };
  }, [api, groupId, request]);

  const enabled = draft.frequency !== 'off';
  const patch = (values: Partial<TrackingSettings>) => {
    setEdits({ ...draft, ...values });
    setSaved(false);
  };
  const date = (at: number) => new Date(at).toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US', {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  const list = history ? data?.history : data?.current;
  const indicator = (key: string, checked: boolean, onChange: (value: boolean) => void) => (
    <div className="dsh-invest-watchlist-track-toggle">
      <span>{t(key)}</span>
      <Switch label={t(key)} checked={checked} disabled={busy} onChange={onChange} />
    </div>
  );
  return (
    <Modal open title={t('tracking.title', { name: groupName })} closeLabel={t('surface.close')}
      className="dsh-invest-watchlist-dynamic" contentClassName="dsh-invest-watchlist-dynamic-content" onClose={onClose}>
      <div className="dsh-invest-watchlist-dynamic-body" aria-busy={busy}>
        {data && <details data-track-settings>
          <summary>{t('tracking.schedule')} · {enabled ? draft.time : t('tracking.off')}</summary>
          <section className="dsh-invest-watchlist-track-controls">
          {indicator('tracking.schedule', enabled, (on) => patch({ frequency: on ? 'daily' : 'off' }))}
          {enabled && <>
            <label className="dsh-invest-watchlist-track-toggle">{t('tracking.time')}
              <input type="time" required disabled={busy} value={draft.time}
                onChange={(event) => patch({ time: event.currentTarget.value })} />
            </label>
            {indicator('tracking.weekdays', draft.frequency === 'weekdays',
              (on) => patch({ frequency: on ? 'weekdays' : 'daily' }))}
          </>}
          {indicator('tracking.notify', draft.notify, (notify) => patch({ notify }))}
          <small>{t('tracking.note')}</small>
          <div className="dsh-invest-watchlist-track-actions">
            <button type="button" className="dsh-invest-watchlist-button is-primary" disabled={busy || (enabled && !draft.time)}
              onClick={() => setRequest({ offset: 0, settings: { ...draft, time: draft.time || DEFAULT_TRACKING.time } })}>
              {t('tracking.save')}
            </button>
            {saved && <span role="status">{t('tracking.saved')}</span>}
            {data.nextAt !== undefined && <small>{t('tracking.next', { time: date(data.nextAt) })}</small>}
          </div>
          </section>
        </details>}
        {error && <span role="alert" className="dsh-invest-watchlist-dynamic-error">{error}</span>}
        <div className="dsh-invest-watchlist-track-actions">
          {data && <>
            <button type="button" aria-pressed={!history} className="dsh-invest-watchlist-button"
              onClick={() => setHistory(false)}>{t('tracking.current', { n: data.current.length })}</button>
            <button type="button" aria-pressed={history} className="dsh-invest-watchlist-button"
              onClick={() => setHistory(true)}>{t('tracking.history')}</button>
          </>}
          <button type="button" disabled={busy} className="dsh-invest-watchlist-button"
            onClick={() => setRequest({ offset: 0 })}>{t(busy ? 'tracking.loading' : 'tracking.reload')}</button>
        </div>
        {data && <small>{t('tracking.help')}</small>}
        {list?.length === 0 && <span>{t('tracking.empty')}</span>}
        {list?.map((row) => (
          <div key={row.id} className="dsh-invest-watchlist-track-row">
            <div>
              <strong>{row.name || row.ticker}</strong> · {t('tracking.days', { n: row.days })}
              <small>{[row.venue, row.market, row.ticker].filter(Boolean).join(' · ')}</small>
              <small>{t('tracking.entry')} {date(row.enteredAt)}</small>
              {row.exitedAt !== undefined && <small>{t('tracking.exit')} {date(row.exitedAt)}</small>}
            </div>
            <div>
              <small>{t('tracking.return')}</small>
              <strong>{row.changePct === undefined ? '—' : `${row.changePct > 0 ? '+' : ''}${row.changePct.toFixed(2)}%`}</strong>
              <small title={t('tracking.range')}>{row.entryPrice ?? '—'} → {row.price ?? '—'}</small>
            </div>
          </div>
        ))}
        {history && data?.more && <button type="button" className="dsh-invest-watchlist-button"
          disabled={busy} onClick={() => setRequest({ offset: data.history.length })}>{t('tracking.more')}</button>}
      </div>
    </Modal>
  );
}
