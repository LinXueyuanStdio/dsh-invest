import { useEffect, useState, useSyncExternalStore, type ReactElement } from 'react';
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import { PageHeader } from 'dsh-invest/client';
import type { PageRenderProps } from 'dsh-invest/client/service';
import { METRICS, type InsightKind, type InsightReport, type InsightSettings, type InsightView } from '../../shared/insights.ts';
import { watchInsights } from '../api.ts';
import { formatDateTime } from '../format.ts';
import { boundTranslate, localeIdOf, type LocaleSource, type Translate } from '../i18n.ts';

type Props = PageRenderProps<unknown> & { kind: InsightKind; localeSource: LocaleSource };

function errorText(code: string, t: Translate): string {
  return t('insight.' + (['no-workspace', 'watchlist-unavailable', 'group-missing', 'busy', 'not-ready',
    'invalid-rule', 'invalid-input'].includes(code) ? code : 'fail'));
}

export function InsightPage(props: Props): ReactElement {
  const face = useSyncExternalStore(props.localeSource.subscribe, props.localeSource.getSnapshot);
  const locale = localeIdOf(face).startsWith('zh') ? 'zh' : 'en';
  const t = boundTranslate(face);
  const [global, setGlobal] = useState(!props.sessionId);
  return (
    <div className="dsh-invest-schedule-root" data-testid="insight-page">
      <PageHeader title={t('insight.' + props.kind)} back={props.back} t={props.t} />
      <div className="dsh-invest-schedule-body">
        <div className="dsh-invest-schedule-board">
          <div className="dsh-invest-schedule-filters">
            {props.sessionId && <button type="button" className="dsh-invest-schedule-chip"
              aria-pressed={!global} onClick={() => setGlobal(false)}>{t('insight.workspace')}</button>}
            <button type="button" className="dsh-invest-schedule-chip"
              aria-pressed={global} onClick={() => setGlobal(true)}>{t('insight.global')}</button>
          </div>
          <InsightPanel key={String(global)} kind={props.kind} sessionId={global ? undefined : props.sessionId} t={t} locale={locale} />
        </div>
      </div>
    </div>
  );
}

function InsightPanel({ kind, sessionId, t, locale }: {
  kind: InsightKind; sessionId?: string; t: Translate; locale: 'zh' | 'en';
}): ReactElement {
  const [data, setData] = useState<InsightView>();
  const [draft, setDraft] = useState<InsightSettings>();
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');
  const [saved, setSaved] = useState(false);
  const brief = kind === 'brief';
  const settings = draft ?? data?.settings;
  useEffect(() => {
    let disposed = false;
    void watchInsights(kind, sessionId, 'read', locale).then((result) => {
      if (disposed) return;
      if (result.ok) setData(result.value);
      else setMessage(result.code);
      setBusy(false);
    });
    return () => { disposed = true; };
  }, [kind, sessionId, locale]);

  const submit = async (action: 'read' | 'save' | 'run') => {
    setBusy(true);
    setSaved(false);
    setMessage('');
    const result = await watchInsights(kind, sessionId, action, locale, action === 'save' && settings
      ? { ...settings, locale } : undefined);
    if (result.ok) {
      setData(result.value);
      if (action === 'save') {
        setDraft(undefined);
        setSaved(true);
      }
    } else setMessage(result.code);
    setBusy(false);
  };
  const patch = (change: Partial<InsightSettings>) => {
    if (settings) setDraft({ ...settings, ...change });
    setSaved(false);
    setMessage('');
  };
  const chip = (key: string, pressed: boolean, click: () => void) => (
    <button type="button" className="dsh-invest-schedule-chip" aria-pressed={pressed}
      key={key} onClick={click}>{t('insight.' + key)}</button>
  );
  const toggle = (key: string, checked: boolean, change: () => void) => (
    <div data-insight-switch>
      <Switch label={t('insight.' + key)} checked={checked} disabled={busy} onChange={change} />
      <span>{t('insight.' + key)}</span>
    </div>
  );
  const stamp = (at: number) => formatDateTime(new Date(at).toISOString(), locale);
  const report = (one: InsightReport) => (
    <div className="dsh-invest-schedule-insight-report">
      <strong>{one.title}</strong>
      <div className="dsh-invest-schedule-muted">
        {stamp(one.at)} · {one.model && `${one.model} · `}
        {t(one.delivered ? 'insight.delivery' : !brief && one.matched === 0 ? 'insight.local' : 'insight.undelivered')}
      </div>
      {one.aiUnavailable && <p className="dsh-invest-schedule-notice">{t('insight.fallback')}</p>}
      <div className="dsh-invest-schedule-insight-text">{one.body}</div>
    </div>
  );
  const missing = settings?.groupId && !data?.groups.some((group) => group.id === settings.groupId);
  return (
    <>
      {brief && settings?.ai && <div className="dsh-invest-schedule-muted">{t('insight.aiHelp')}</div>}
      <div className="dsh-invest-schedule-actions">
        <button type="button" className="dsh-invest-schedule-button" data-testid="insight-run" data-variant="primary"
          disabled={busy || !data || !!draft || !!missing} onClick={() => { void submit('run'); }}>
          {t(message && !draft ? 'insight.retry' : brief ? 'insight.preview' : 'insight.scan')}
        </button>
        <button type="button" className="dsh-invest-schedule-button"
          disabled={busy} onClick={() => { void submit('read'); }}>{t('insight.reload')}</button>
      </div>
      {busy && <p role="status">{t('insight.pending')}</p>}
      {message && <p className="dsh-invest-schedule-notice" data-tone="bad" role="alert">{errorText(message, t)}</p>}
      {data && settings && <>
        {draft && <p className="dsh-invest-schedule-muted">{t('insight.dirty')}</p>}
        {!data.scheduler && <p className="dsh-invest-schedule-notice">{t('insight.noScheduler')}</p>}
        {data.next && data.scheduler && <p>{t('insight.next', { time: stamp(data.next) })}</p>}
        <h2 className="dsh-invest-schedule-section-title">{t('insight.today')}</h2>
        {data.last ? report(data.last) : <p className="dsh-invest-schedule-muted">{t('insight.initial')}</p>}
        <form onSubmit={(event) => { event.preventDefault(); void submit('save'); }}>
          <fieldset disabled={busy} className="dsh-invest-schedule-insight-form">
            <legend>{t('insight.group')}</legend>
            <div className="dsh-invest-schedule-chips">
              {chip('all', !settings.groupId, () => patch({ groupId: '' }))}
              {data.groups.map((group) => <button type="button" className="dsh-invest-schedule-chip"
                key={group.id} aria-pressed={settings.groupId === group.id}
                onClick={() => patch({ groupId: group.id })}>{group.name}</button>)}
            </div>
            {missing && <p className="dsh-invest-schedule-notice">{t('insight.group-missing')}</p>}
            {!data.groups.length && <span className="dsh-invest-schedule-muted">{t('insight.empty')}</span>}
            {brief ? <>
              <div className="dsh-invest-schedule-chips">
                {toggle('ai', settings.ai, () => patch({ ai: !settings.ai }))}
                {toggle('schedule', settings.enabled, () => patch({ enabled: !settings.enabled }))}
              </div>
              {settings.ai && <span className="dsh-invest-schedule-muted">
                {data.model ? data.model : t('insight.noModel')}
              </span>}
              {settings.enabled && <div className="dsh-invest-schedule-chips">
                <label>{t('insight.time')} <input className="dsh-invest-schedule-input" required type="time"
                  value={settings.time} onChange={(e) => patch({ time: e.currentTarget.value })} /></label>
                {toggle('weekdays', settings.weekdays, () => patch({ weekdays: !settings.weekdays }))}
              </div>}
            </> : <>
              <span className="dsh-invest-schedule-muted">{t('insight.rules')}</span>
              <div className="dsh-invest-schedule-chips">
                {chip('any', settings.combine === 'any', () => patch({ combine: 'any' }))}
                {chip('everyRule', settings.combine === 'all', () => patch({ combine: 'all' }))}
              </div>
              {METRICS.map((metric) => {
                const threshold = settings.limits[metric];
                const set = (value?: number) => {
                  const limits = { ...settings.limits };
                  if (value === undefined) delete limits[metric];
                  else limits[metric] = value;
                  patch({ limits });
                };
                return <div className="dsh-invest-schedule-insight-row" key={metric}>
                  {toggle(metric, threshold !== undefined, () => set(threshold === undefined ? (metric === 'volume' ? 2 : 5) : undefined))}
                  {threshold === undefined ? <small>{t('insight.off')}</small> : <input type="number" className="dsh-invest-schedule-input"
                    required min="0.01" max="100000" step="any" aria-label={t('insight.' + metric)}
                    value={Number.isFinite(threshold) ? threshold : ''} onChange={(e) => set(e.currentTarget.valueAsNumber)} />}
                </div>;
              })}
              <div className="dsh-invest-schedule-chips">
                {toggle('watch', settings.enabled, () => patch({ enabled: !settings.enabled }))}
              </div>
              {(['every', 'cooldown'] as const).map((key) => (
                <label className="dsh-invest-schedule-insight-row" key={key}>
                  {t('insight.' + key)}
                  <input type="number" className="dsh-invest-schedule-input" min={key === 'every' ? 1 : 0}
                    max={key === 'every' ? 60 : 1440} required value={Number.isFinite(settings[key]) ? settings[key] : ''}
                    onChange={(e) => patch({ [key]: e.currentTarget.valueAsNumber })} />
                </label>
              ))}
              <span className="dsh-invest-schedule-muted">{t('insight.notify')}</span>
            </>}
            <div className="dsh-invest-schedule-chips">
              <button type="submit" className="dsh-invest-schedule-button" data-testid="insight-save"
                disabled={!draft || !!missing}>{t('insight.save')}</button>
              {saved && <span role="status">{t('insight.saved')}</span>}
            </div>
          </fieldset>
        </form>
        {data.history.some((one) => one.at !== data.last?.at) && <>
          <h2 className="dsh-invest-schedule-section-title">{t('insight.history')}</h2>
          {data.history.filter((one) => one.at !== data.last?.at).map((one) => (
            <details key={one.at} className="dsh-invest-schedule-insight-history">
              <summary>{stamp(one.at)} · {one.title}</summary>
              {report(one)}
            </details>
          ))}
        </>}
      </>}
    </>
  );
}
