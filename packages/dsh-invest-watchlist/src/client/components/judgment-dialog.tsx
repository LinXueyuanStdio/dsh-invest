import { Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import { useEffect, useState } from 'react';
import type { WatchlistAiColumn } from 'dsh-invest/client/service';
import { AI_LIMITS, newAiColumnId, newAiMetricId } from '../../shared/ai.ts';
import { judgmentStats, SAMPLE_LIMIT, WINDOWS, type CheckedJudgment, type EvaluationWindow } from '../../shared/judgments.ts';
import type { JudgmentApi } from '../ai.ts';
import type { DynamicApi, DynamicModelInfo } from '../dynamic.ts';
import type { Translate } from '../i18n.ts';
import { ResearchChoice } from './screener-dialog.tsx';

export function JudgmentDialog({ api, dynamicApi, groupId, name, t, locale, onClose, save, full }: {
  full: boolean;
  api: JudgmentApi;
  dynamicApi: DynamicApi;
  groupId: string;
  name: string;
  t: Translate;
  locale: string;
  onClose(): void;
  save(column: WatchlistAiColumn, refresh: boolean): Promise<{ ok: boolean; message?: string }>;
}) {
  const [horizon, setHorizon] = useState<EvaluationWindow>(5);
  const [rows, setRows] = useState<CheckedJudgment[]>([]);
  const [version, setVersion] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [models, setModels] = useState<DynamicModelInfo[]>([]);
  const [model, setModel] = useState('');
  const [creating, setCreating] = useState(false);
  const [added, setAdded] = useState(false);

  useEffect(() => {
    let stopped = false;
    setBusy(true);
    setError('');
    void api.review(groupId, horizon).then((result) => {
      if (stopped) return;
      setBusy(false);
      if (!result.ok) setError(result.message);
      else setRows(result.rows);
    });
    return () => { stopped = true; };
  }, [api, groupId, horizon, reload]);

  useEffect(() => {
    let stopped = false;
    void dynamicApi.models().then((result) => {
      if (stopped || !result.ok) return;
      setModels(result.models);
      const selected = result.models.findIndex((item) => item.provider === result.default?.provider && item.id === result.default.id);
      setModel(String(Math.max(0, selected)));
    });
    return () => { stopped = true; };
  }, [dynamicApi]);

  const add = async () => {
    const selected = models[Number(model)];
    if (!selected) return;
    setCreating(true);
    try {
      const column = {
        id: newAiColumnId(), name: t('judge.column'),
        metrics: [{ id: newAiMetricId(), mode: 'group' as const, kind: 'text' as const,
          provider: selected.provider, model: selected.id, prompt: t('judge.prompt', { n: horizon }) }],
      };
      const saved = await save(column, true);
      if (saved.ok) setAdded(true);
      if (saved.message || !saved.ok) setError(saved.message ?? t('aiColumn.saveFailed'));
      else { setVersion(''); setReload((n) => n + 1); }
    } finally { setCreating(false); }
  };

  const versions = [...new Map(rows.map((row) => [row.version, row])).values()];
  const selected = rows.filter((row) => !version || row.version === version);
  const stats = judgmentStats(selected);
  const time = (n: number) => new Date(n).toLocaleString(locale === 'zh' ? 'zh-CN' : 'en-US');
  return (
    <Modal open title={t('judge.title') + ' · ' + name} closeLabel={t('surface.close')} onClose={onClose}
      className="dsh-invest-watchlist-dynamic" contentClassName="dsh-invest-watchlist-dynamic-content">
      <div className="dsh-invest-watchlist-dynamic-body">
        <div className="dsh-invest-watchlist-track-actions">
          {WINDOWS.map((n) => <button type="button" key={n}
            className="dsh-invest-watchlist-button" aria-pressed={n === horizon} disabled={busy || creating}
            onClick={() => setHorizon(n)}>{t('judge.horizon', { n })}</button>)}
          <button type="button" className="dsh-invest-watchlist-button" disabled={busy || creating}
            onClick={() => setReload(reload + 1)}>{t('judge.recheck')}</button>
        </div>
        <small>{t('judge.note', { limit: SAMPLE_LIMIT })}</small>
        {busy || creating ? <span role="status">{t('tracking.loading')}</span> : null}
        {error && <span role="alert" className="dsh-invest-watchlist-dynamic-error">{error}</span>}

        {!busy && !error && (rows.length === 0 ? <span>{t('judge.empty')}</span> : <>
          <ResearchChoice label={t('judge.all')} value={version}
            items={[{ id: '', label: t('judge.all') }, ...versions.map((item) => ({
              id: item.version, label: [item.column, item.provider, item.model, item.version].join(' · '),
            }))]} onChange={setVersion} />
          <strong>{t('judge.rate', { hits: stats.hits, total: stats.n, rate: stats.rate === undefined ? '—' : stats.rate.toFixed(1) + '%' })}</strong>
          <small>{t('judge.rest', { pending: stats.pending, missing: stats.unavailable, wait: stats.wait })}</small>
          {selected.map((row) => (
            <details key={row.id} className="dsh-invest-watchlist-judgment">
              <summary>
                <strong>{row.name} {row.ticker}</strong> · {t('judge.' + row.direction)} · {row.outcome
                  ? t(row.outcome.hit ? 'judge.hit' : 'judge.miss') + ' ' + row.outcome.changePct.toFixed(2) + '%'
                  : t('judge.' + row.status)}
                <small>{time(row.at)} · {row.column} · {row.model}</small>
              </summary>
              <small>{[row.venue, row.market, row.ticker].filter(Boolean).join(' / ')} · {row.provider} · {row.version}</small>
              <small>{row.instruction}</small>
              {row.inputPrice !== undefined && <small>{t('judge.input')} {row.inputPrice} {row.inputTime && time(row.inputTime)}</small>}
              {row.outcome && <small>{time(row.outcome.start)} · {row.outcome.open} → {time(row.outcome.end)} · {row.outcome.close}</small>}
            </details>
          ))}
        </>)}
        <section className="dsh-invest-watchlist-track-controls">
          <small>{t('judge.capture', { n: horizon, limit: AI_LIMITS.rows })}</small>
          {added ? <span role="status">{t('judge.added')}</span>
            : full ? <span>{t('aiColumn.limit', { n: AI_LIMITS.columns })}</span> : <>
            <ResearchChoice label={t('dynamic.model')} value={model} disabled={creating || busy}
              items={models.map((m, i) => ({ id: String(i), label: m.provider + ' · ' + (m.name || m.id) }))}
              onChange={setModel} />
            <button type="button" disabled={creating || busy || !models.length}
              className="dsh-invest-watchlist-button is-primary" onClick={() => void add()}>
              {t(models.length ? 'judge.create' : 'dynamic.noModels')}
            </button>
          </>}
        </section>
      </div>
    </Modal>
  );
}
