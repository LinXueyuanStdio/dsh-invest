/**
 * 新建动态分组弹窗。
 *
 * 用户输入自然语言问句、选择宿主模型、是否自动更新与周期。候选池是真实的
 * Binance USDT 现货（目录 + 核心 quotes）；不在候选池里的标的不会被写入。
 *
 * @module dsh-invest-watchlist/client/components/dynamic-group-dialog
 */

import { useEffect, useMemo, useState, type ReactElement } from 'react';
import type { WatchlistApi } from '../api.ts';
import type { DynamicApi, DynamicCandidateInput, DynamicModelInfo } from '../dynamic.ts';
import { loadDynamicCandidates } from '../candidates.ts';
import { DEFAULT_DYNAMIC_SOURCES, type DynamicSourceInfo } from '../../shared/dynamic.ts';
import type { Translate } from '../i18n.ts';

export interface DynamicGroupDialogProps {
  readonly t: Translate;
  readonly api: WatchlistApi;
  readonly dynamicApi: DynamicApi;
  readonly scope: 'workspace' | 'global';
  readonly onCreated: (groupId: string) => void;
  readonly onClose: () => void;
}

const MODEL_STORAGE_KEY = 'dsh-invest-watchlist:dynamic-model';

const INTERVALS: ReadonlyArray<readonly [number, string]> = [
  [900, '15m'],
  [3_600, '1h'],
  [21_600, '6h'],
  [86_400, '24h'],
];

/** 新建动态分组。 */
export function DynamicGroupDialog(props: DynamicGroupDialogProps): ReactElement {
  const { t } = props;
  const [name, setName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<'model' | 'rules'>('model');
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [intervalSec, setIntervalSec] = useState(3_600);
  const [availableSources, setAvailableSources] = useState<readonly DynamicSourceInfo[]>([]);
  const [sources, setSources] = useState<readonly string[]>([]);
  const [models, setModels] = useState<readonly DynamicModelInfo[]>([]);
  const [modelKey, setModelKey] = useState('');
  const [candidates, setCandidates] = useState<readonly DynamicCandidateInput[]>([]);
  const [loading, setLoading] = useState(true);
  const [modelLoading, setModelLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'generating' | 'done'>('idle');
  const [error, setError] = useState<string | undefined>(undefined);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') props.onClose();
    };
    globalThis.addEventListener?.('keydown', onKey);
    return () => { globalThis.removeEventListener?.('keydown', onKey); };
  }, [props.onClose]);

  useEffect(() => {
    let cancelled = false;
    setModelLoading(true);
    void (async () => {
      const [modelResult, sourceResult] = await Promise.all([
        props.dynamicApi.models(),
        props.dynamicApi.sources(),
      ]);
      if (cancelled) return;
      if (sourceResult.ok) {
        setAvailableSources(sourceResult.sources);
        const fallback = sourceResult.sources.find((source) => source.id === DEFAULT_DYNAMIC_SOURCES[0])
          ?? sourceResult.sources[0];
        setSources(fallback === undefined ? [] : [fallback.id]);
      } else {
        setError(sourceResult.message);
      }
      if (modelResult.ok) {
        setModels(modelResult.models);
        let saved = '';
        try { saved = globalThis.localStorage?.getItem(MODEL_STORAGE_KEY) ?? ''; } catch { saved = ''; }
        const preferred = modelResult.models.find((model) =>
          `${model.provider}::${model.id}` === saved)
          ?? modelResult.models.find((model) =>
            model.provider === modelResult.default?.provider && model.id === modelResult.default.id)
          ?? modelResult.models[0];
        if (preferred !== undefined) setModelKey(`${preferred.provider}::${preferred.id}`);
      } else {
        setError(modelResult.message);
      }
      setModelLoading(false);
    })();
    return () => { cancelled = true; };
  }, [props.dynamicApi]);

  // 数据源变化时重载候选池；旧请求用 cancelled 丢弃，避免 A 源结果覆盖 B 源。
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setCandidates([]);
    if (sources.length === 0) { setLoading(false); return undefined; }
    void (async () => {
      const list = await loadDynamicCandidates(props.api, props.scope, sources);
      if (cancelled) return;
      setCandidates(list);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [props.api, props.scope, sources]);

  const sourceType = (source: DynamicSourceInfo | undefined): string =>
    source?.marketType === undefined ? '' : source.marketType.toUpperCase();
  const sourceCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const candidate of candidates) {
      const venue = candidate.instrumentId.split(':')[0] ?? '';
      counts.set(venue, (counts.get(venue) ?? 0) + 1);
    }
    return sources.map((id) => ({
      id,
      label: availableSources.find((source) => source.id === id)?.label ?? id,
      type: sourceType(availableSources.find((source) => source.id === id)),
      count: counts.get(id) ?? 0,
    }));
  }, [availableSources, candidates, sources]);

  const grouped = useMemo(() => {
    const map = new Map<string, DynamicModelInfo[]>();
    for (const model of models) {
      const list = map.get(model.provider) ?? [];
      list.push(model);
      map.set(model.provider, list);
    }
    return [...map.entries()];
  }, [models]);

  const submit = async (): Promise<void> => {
    const text = prompt.trim();
    const [provider = '', model = ''] = modelKey.split('::');
    if (text === '') { setError(t('dynamic.promptRequired')); return; }
    if (provider === '' || model === '') { setError(t('dynamic.modelRequired')); return; }
    if (sources.length === 0) { setError(t('dynamic.sourcesRequired')); return; }
    if (candidates.length === 0) { setError(t('dynamic.candidatesFailed')); return; }
    setBusy(true);
    setPhase('generating');
    setError(undefined);
    try {
      const typedName = name.trim();
      const result = await props.dynamicApi.create({
        ...(typedName === '' ? {} : { name: typedName }),
        prompt: text,
        provider,
        model,
        sources,
        mode,
        autoRefresh,
        intervalSec,
        candidates,
      });
      if (!result.ok) { setPhase('idle'); setError(result.message); return; }
      try { globalThis.localStorage?.setItem(MODEL_STORAGE_KEY, modelKey); } catch { /* 隐私模式 */ }
      setPhase('done');
      await new Promise((resolve) => setTimeout(resolve, 450));
      props.onCreated(result.groupId);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="dsh-invest-watchlist-menu dsh-invest-watchlist-dynamic-backdrop"
      onMouseDown={(event) => { if (event.target === event.currentTarget) props.onClose(); }}>
      <div className="dsh-invest-watchlist-dynamic" role="dialog" aria-modal="true"
        aria-label={t('dynamic.title')} data-testid="dynamic-dialog">
        <header className="dsh-invest-watchlist-dynamic-head">
          <h3>{t('dynamic.title')}</h3>
          <button type="button" className="dsh-invest-watchlist-settings-close"
            aria-label={t('tableSettings.close')} onClick={props.onClose}>×</button>
        </header>
        <p className="dsh-invest-watchlist-dynamic-hint">{t('dynamic.hint')}</p>

        <label className="dsh-invest-watchlist-dynamic-field">
          <span>{t('dynamic.name')}</span>
          <input data-testid="dynamic-name" value={name} placeholder={t('dynamic.namePlaceholder')}
            onChange={(event) => setName(event.target.value)} />
        </label>

        <label className="dsh-invest-watchlist-dynamic-field">
          <span>{t('dynamic.prompt')}</span>
          <textarea data-testid="dynamic-prompt" value={prompt} rows={4}
            placeholder={t('dynamic.promptPlaceholder')}
            onChange={(event) => setPrompt(event.target.value)} />
        </label>
        <div className="dsh-invest-watchlist-dynamic-chips">
          {[
            t('dynamic.example1'),
            t('dynamic.example2'),
            t('dynamic.example3'),
          ].map((example) => (
            <button key={example} type="button" onClick={() => setPrompt(example)}>{example}</button>
          ))}
        </div>

        <div className="dsh-invest-watchlist-dynamic-field">
          <span>{t('dynamic.sources')}</span>
          <div className="dsh-invest-watchlist-dynamic-sources" data-testid="dynamic-sources">
            {availableSources.map((source) => (
              <label key={source.id} className="dsh-invest-watchlist-dynamic-source">
                <input
                  type="checkbox"
                  data-testid={`dynamic-source-${source.id}`}
                  checked={sources.includes(source.id)}
                  onChange={(event) => {
                    setSources((current) => event.target.checked
                      ? [...current, source.id]
                      : current.filter((one) => one !== source.id));
                    setError(undefined);
                  }}
                />
                <span>{source.label}</span>
                {source.marketType === undefined ? null : (
                  <em className="dsh-invest-watchlist-dynamic-source-kind">{sourceType(source)}</em>
                )}
              </label>
            ))}
            {availableSources.length === 0 && !modelLoading
              ? <span className="dsh-invest-watchlist-dynamic-source-empty">{t('dynamic.noSources')}</span>
              : null}
          </div>
        </div>

        <div className="dsh-invest-watchlist-dynamic-field">
          <span>{t('dynamic.mode')}</span>
          <div className="dsh-invest-watchlist-dynamic-mode" data-testid="dynamic-mode">
            <button type="button" data-mode="model" aria-pressed={mode === 'model'}
              className={mode === 'model' ? 'is-active' : ''}
              onClick={() => setMode('model')}>{t('dynamic.modeModel')}</button>
            <button type="button" data-mode="rules" aria-pressed={mode === 'rules'}
              className={mode === 'rules' ? 'is-active' : ''}
              onClick={() => setMode('rules')}>{t('dynamic.modeRules')}</button>
          </div>
          <span className="dsh-invest-watchlist-dynamic-mode-hint">
            {mode === 'model' ? t('dynamic.modeModelHint') : t('dynamic.modeRulesHint')}
          </span>
        </div>

        {phase === 'idle' ? null : (
          <ol className="dsh-invest-watchlist-dynamic-steps" data-testid="dynamic-steps">
            {[
              [t('dynamic.stepData'), 'is-done', '✓'],
              [t('dynamic.stepGenerate'), phase === 'done' ? 'is-done' : 'is-active', phase === 'done' ? '✓' : '2'],
              [t('dynamic.stepDone'), phase === 'done' ? 'is-done' : 'is-pending', phase === 'done' ? '✓' : '3'],
            ].map(([label, state, mark]) => (
              <li key={String(label)} className={String(state)}>
                <span>{String(mark)}</span>{String(label)}
              </li>
            ))}
          </ol>
        )}

        <div className="dsh-invest-watchlist-dynamic-row">
          <label className="dsh-invest-watchlist-dynamic-field">
            <span>{t('dynamic.model')}</span>
            <select data-testid="dynamic-model" value={modelKey} disabled={loading || models.length === 0}
              onChange={(event) => setModelKey(event.target.value)}>
              {models.length === 0 ? <option value="">{t('dynamic.noModels')}</option> : null}
              {grouped.map(([provider, list]) => (
                <optgroup key={provider} label={provider}>
                  {list.map((model) => (
                    <option key={`${model.provider}::${model.id}`} value={`${model.provider}::${model.id}`}>
                      {model.name} · {model.provider} ({model.id})
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <div className="dsh-invest-watchlist-dynamic-field">
            <span>{t('dynamic.autoRefresh')}</span>
            <label className="dsh-invest-watchlist-dynamic-toggle">
              <input type="checkbox" data-testid="dynamic-auto" checked={autoRefresh}
                onChange={(event) => setAutoRefresh(event.target.checked)} />
              <span>{autoRefresh ? t('dynamic.on') : t('dynamic.off')}</span>
            </label>
          </div>
          <label className="dsh-invest-watchlist-dynamic-field">
            <span>{t('dynamic.interval')}</span>
            <select value={intervalSec} disabled={!autoRefresh} data-testid="dynamic-interval"
              onChange={(event) => setIntervalSec(Number(event.target.value))}>
              {INTERVALS.map(([seconds, label]) => (
                <option key={seconds} value={seconds}>{label}</option>
              ))}
            </select>
          </label>
        </div>

        <p className="dsh-invest-watchlist-dynamic-auto-hint">{t('dynamic.autoHint')}</p>
        <p className="dsh-invest-watchlist-dynamic-pool">
          {loading ? t('dynamic.loading') : t('dynamic.pool', { n: candidates.length })}
        </p>
        {loading ? null : (
          <p className="dsh-invest-watchlist-dynamic-source-counts" data-testid="dynamic-source-counts">
            {sourceCounts.map((one) => `${one.label} ${one.type} ${one.count}`.replace(/\s+/g, ' ').trim()).join(' · ')}
          </p>
        )}
        {error === undefined ? null : <p className="dsh-invest-watchlist-dynamic-error" role="alert">{error}</p>}

        <footer className="dsh-invest-watchlist-dynamic-actions">
          <button type="button" className="dsh-invest-watchlist-button" onClick={props.onClose}>
            {t('dynamic.cancel')}
          </button>
          <button type="button" className="dsh-invest-watchlist-button is-primary"
            data-testid="dynamic-create"
            disabled={busy || loading || modelLoading || sources.length === 0
              || availableSources.length === 0 || candidates.length === 0 || models.length === 0}
            onClick={() => { void submit(); }}>
            {busy ? t('dynamic.creating') : t('dynamic.create')}
          </button>
        </footer>
      </div>
    </div>
  );
}
