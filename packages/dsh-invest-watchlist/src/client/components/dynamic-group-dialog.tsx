/**
 * 新建动态分组弹窗。
 *
 * 用户输入自然语言问句、选择数据源/宿主模型、是否自动更新与周期。候选池由
 * host 从标的目录 + 报价服务构建（`/dynamic/candidates`），浏览器只拿它展示
 * 计数；创建/刷新时 host 会用自己的那一份，不信任浏览器提交的标的。
 * 创建与「给已有分组重新选源」共用这一份表单：后者走 run，把新选源写回同一个分组。
 * 表单本身不知道自己在弹窗还是页面栈整页；壳由 `variant` 决定 —— 宽屏弹窗，
 * 窄屏页面栈（见 `../dynamic-page.tsx`）。
 *
 * @module dsh-invest-watchlist/client/components/dynamic-group-dialog
 */

import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import { PageHeader } from 'dsh-invest/client';
import type {
  DynamicApi,
  DynamicCandidateInput,
  DynamicCandidateSourceReport,
  DynamicModelInfo,
} from '../dynamic.ts';
import type { DynamicSourceInfo } from '../../shared/dynamic.ts';
import { flattenLabel } from '../dynamic.ts';
import { DEFAULT_LOCALE, type Translate } from '../i18n.ts';

export interface DynamicGroupDialogProps {
  readonly t: Translate;
  /** 当前语言:源的 label 是双语的,只在渲染时按它折平。 */
  readonly locale?: string;
  readonly dynamicApi: DynamicApi;
  /**
   * 已存在的动态分组。有它就编辑并重新运行这一组（run），没有就新建（create）。
   * 历史分组可能没有 `sources`；那正是用户需要在这里重新选源的场景。
   */
  readonly group?: DynamicGroupInitial;
  readonly onCreated: (groupId: string) => void;
  readonly onUpdated?: (groupId: string) => void;
  readonly onClose: () => void;
  /**
   * 壳：宽屏弹窗（缺省）或窄屏页面栈整页。表单状态与提交两条壳共用。
   */
  readonly variant?: 'dialog' | 'page';
}

/** 编辑已有动态分组时预填的字段。 */
export interface DynamicGroupInitial {
  readonly id: string;
  readonly name: string;
  readonly prompt: string;
  readonly provider: string;
  readonly model: string;
  readonly autoRefresh: boolean;
  readonly intervalSec: number;
  readonly sources?: readonly string[];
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
  const locale = props.locale ?? DEFAULT_LOCALE;
  const [name, setName] = useState(props.group?.name ?? '');
  const [prompt, setPrompt] = useState(props.group?.prompt ?? '');
  const [autoRefresh, setAutoRefresh] = useState(props.group?.autoRefresh ?? false);
  const [intervalSec, setIntervalSec] = useState(props.group?.intervalSec ?? 3_600);
  const [availableSources, setAvailableSources] = useState<readonly DynamicSourceInfo[]>([]);
  const [sources, setSources] = useState<readonly string[]>([]);
  const [models, setModels] = useState<readonly DynamicModelInfo[]>([]);
  const [modelKey, setModelKey] = useState('');
  const [candidates, setCandidates] = useState<readonly DynamicCandidateInput[]>([]);
  const [sourceReports, setSourceReports] = useState<readonly DynamicCandidateSourceReport[]>([]);
  const [modelLoading, setModelLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'loading' | 'generating' | 'done'>('idle');
  const [error, setError] = useState<string | undefined>(undefined);

  /*
   * 只认分组的**身份**:文档在后台刷新会换一个新对象,按对象重跑会把用户刚勾的
   * 源又重置回存储里的那份。
   */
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
        // 只保留仍在注册表里的历史选择；没有就保持空，让用户自己选。
        const stored = props.group?.sources ?? [];
        setSources(stored.filter((id) => sourceResult.sources.some((source) => source.id === id)));
      } else {
        setError(sourceResult.message);
      }
      if (modelResult.ok) {
        setModels(modelResult.models);
        let saved = '';
        try { saved = globalThis.localStorage?.getItem(MODEL_STORAGE_KEY) ?? ''; } catch { saved = ''; }
        const preferred = (props.group === undefined
          ? modelResult.models.find((model) => `${model.provider}::${model.id}` === saved)
          : modelResult.models.find((model) =>
            model.provider === props.group!.provider && model.id === props.group!.model))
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
  }, [props.dynamicApi, props.group?.id]);

  const sourceType = (source: DynamicSourceInfo | undefined): string =>
    source?.marketType === undefined ? '' : source.marketType.toUpperCase();
  /** 源名按当前语言折平;形状不认识时退回 id(不显示空标签)。 */
  const labelOf = (source: DynamicSourceInfo | undefined): string =>
    source === undefined ? '' : flattenLabel(source.label, locale) || source.id;
  const selectedSet = useMemo(() => new Set(sources), [sources]);
  const sourceGroups = useMemo(() => {
    const byType = new Map<string, DynamicSourceInfo[]>();
    for (const source of availableSources) {
      const type = source.marketType?.toUpperCase() ?? '';
      const list = byType.get(type) ?? [];
      list.push(source);
      byType.set(type, list);
    }
    const rank = (type: string): number => (type === 'SPOT' ? 0 : type === 'PERP' ? 1 : 2);
    return [...byType.entries()]
      .sort(([left], [right]) => rank(left) - rank(right) || left.localeCompare(right))
      .map(([type, list]) => ({ type, sources: list }));
  }, [availableSources]);
  const candidateCountById = useMemo(() => {
    const counts = new Map<string, number>();
    for (const candidate of candidates) {
      const id = candidate.provider ?? '';
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return counts;
  }, [candidates]);
  const reportById = useMemo(
    () => new Map(sourceReports.map((report) => [report.id, report])),
    [sourceReports],
  );
  const sourceTotal = availableSources.length;
  const selectedCount = sources.length;
  const allSelected = sourceTotal > 0 && selectedCount === sourceTotal;
  const noneSelected = selectedCount === 0;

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
    setBusy(true);
    setPhase('loading');
    setError(undefined);
    try {
      const pool = await props.dynamicApi.candidates({ sources });
      if (!pool.ok) {
        setPhase('idle');
        setError(pool.message);
        return;
      }
      setCandidates(pool.pool.candidates);
      setSourceReports(pool.pool.sources);
      if (pool.pool.candidates.length === 0) {
        setPhase('idle');
        setError(t(pool.pool.warming ? 'dynamic.catalogWarming' : 'dynamic.candidatesFailed'));
        return;
      }
      setPhase('generating');
      const typedName = name.trim();
      const input = {
        ...(typedName === '' ? {} : { name: typedName }),
        prompt: text,
        provider,
        model,
        sources,
        autoRefresh,
        intervalSec,
      };
      const result = props.group === undefined
        ? await props.dynamicApi.create(input)
        : await props.dynamicApi.run({ ...input, groupId: props.group.id });
      if (!result.ok) { setPhase('idle'); setError(result.message); return; }
      try { globalThis.localStorage?.setItem(MODEL_STORAGE_KEY, modelKey); } catch { /* 隐私模式 */ }
      setPhase('done');
      await new Promise((resolve) => setTimeout(resolve, 450));
      if (props.group === undefined) props.onCreated(result.groupId);
      else (props.onUpdated ?? props.onCreated)(result.groupId);
    } finally {
      setBusy(false);
    }
  };

  const title = t(props.group === undefined ? 'dynamic.title' : 'dynamic.editTitle');
  const actions = (
        <>
          <button type="button" className="dsh-invest-watchlist-button" onClick={props.onClose}>
            {t('dynamic.cancel')}
          </button>
          <button type="button" className="dsh-invest-watchlist-button is-primary"
            data-testid="dynamic-create"
            disabled={busy || modelLoading || sources.length === 0
              || availableSources.length === 0 || models.length === 0}
            onClick={() => { void submit(); }}>
            {busy
              ? t('dynamic.creating')
              : t(props.group === undefined
                ? (props.variant === 'page' ? 'dynamic.createShort' : 'dynamic.create')
                : 'dynamic.update')}
          </button>
        </>
  );

  const body = (
      <div className="dsh-invest-watchlist-dynamic-body" data-testid="dynamic-dialog">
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

        <div className="dsh-invest-watchlist-dynamic-field dsh-invest-watchlist-dynamic-sources-field">
          <div className="dsh-invest-watchlist-dynamic-sources-head">
            <span>{t('dynamic.sources')}</span>
            {sourceTotal === 0 ? null : (
              <span className="dsh-invest-watchlist-dynamic-sources-summary" data-testid="dynamic-sources-summary">
                {t('dynamic.sourcesSelected', { n: selectedCount, total: sourceTotal })}
              </span>
            )}
            <span className="dsh-invest-watchlist-dynamic-sources-actions">
              <button type="button" className="dsh-invest-watchlist-dynamic-sources-action"
                data-testid="dynamic-sources-all" disabled={allSelected}
                onClick={() => {
                  setSources(availableSources.map((source) => source.id));
                  setError(undefined);
                }}>
                {t('dynamic.sourcesAll')}
              </button>
              <button type="button" className="dsh-invest-watchlist-dynamic-sources-action"
                data-testid="dynamic-sources-clear" disabled={noneSelected}
                onClick={() => {
                  setSources([]);
                  setError(undefined);
                }}>
                {t('dynamic.sourcesClear')}
              </button>
            </span>
          </div>
          <div className="dsh-invest-watchlist-dynamic-sources" data-testid="dynamic-sources">
            {sourceGroups.map((group) => (
              <div key={group.type || 'other'} className="dsh-invest-watchlist-dynamic-source-group">
                {sourceGroups.length > 1 ? (
                  <div className="dsh-invest-watchlist-dynamic-source-group-head">
                    <span>{group.type === 'SPOT'
                      ? t('filter.spot')
                      : group.type === 'PERP' ? t('filter.perp') : t('dynamic.sourceOther')}</span>
                    <span>
                      {group.sources.filter((source) => selectedSet.has(source.id)).length}/{group.sources.length}
                    </span>
                  </div>
                ) : null}
                <div className="dsh-invest-watchlist-dynamic-source-grid">
                  {group.sources.map((source) => {
                    const checked = selectedSet.has(source.id);
                    const report = reportById.get(source.id);
                    const count = candidateCountById.get(source.id);
                    return (
                      <label key={source.id}
                        className={`dsh-invest-watchlist-dynamic-source${checked ? ' is-selected' : ''}`}
                        data-testid={`dynamic-source-option-${source.id}`}>
                        <input
                          type="checkbox"
                          data-testid={`dynamic-source-${source.id}`}
                          checked={checked}
                          onChange={(event) => {
                            setSources((current) => event.target.checked
                              ? [...current, source.id]
                              : current.filter((one) => one !== source.id));
                            setError(undefined);
                          }}
                        />
                        <span className="dsh-invest-watchlist-dynamic-source-text">
                          <span className="dsh-invest-watchlist-dynamic-source-name" title={labelOf(source)}>
                            {labelOf(source)}
                          </span>
                          <span className="dsh-invest-watchlist-dynamic-source-meta">
                            {source.marketType === undefined ? null : (
                              <em className="dsh-invest-watchlist-dynamic-source-kind">{sourceType(source)}</em>
                            )}
                            {report === undefined ? null : (
                              <span className="dsh-invest-watchlist-dynamic-source-count"
                                title={t('dynamic.sourceCandidates', { n: count ?? 0 })}>
                                {count ?? 0}{report.truncated ? '+' : ''}
                              </span>
                            )}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
            {sourceTotal === 0 && !modelLoading
              ? <span className="dsh-invest-watchlist-dynamic-source-empty">{t('dynamic.noSources')}</span>
              : null}
            {sourceTotal > 0 && noneSelected && !modelLoading
              ? <p className="dsh-invest-watchlist-dynamic-sources-required" data-testid="dynamic-sources-required">
                {t('dynamic.sourcesRequiredShort')}
              </p>
              : null}
          </div>
        </div>

        {phase === 'idle' ? null : (
          <ol className="dsh-invest-watchlist-dynamic-steps" data-testid="dynamic-steps">
            {[
              [
                t('dynamic.stepData'),
                phase === 'loading' ? 'is-active' : 'is-done',
                phase === 'loading' ? '1' : '✓',
              ],
              [
                t('dynamic.stepGenerate'),
                phase === 'generating' ? 'is-active' : phase === 'done' ? 'is-done' : 'is-pending',
                phase === 'done' ? '✓' : '2',
              ],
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
            <select data-testid="dynamic-model" value={modelKey} disabled={modelLoading || models.length === 0}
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
          {phase === 'loading'
            ? t('dynamic.loading')
            : candidates.length === 0
              ? t('dynamic.poolPending')
              : t('dynamic.pool', { n: candidates.length })}
        </p>
        {error === undefined ? null : <p className="dsh-invest-watchlist-dynamic-error" role="alert">{error}</p>}
      </div>
  );

  /*
   * 窄屏下这一页由核心的页面栈承载（见 dynamic-page.tsx），自己不画 Modal；
   * 宽屏仍是弹窗。两份壳共用上面的 fields 与 actions。
   */
  if (props.variant === 'page') {
    return (
      <div className="dsh-invest-watchlist-dynamic-page" data-testid="dynamic-page">
        <PageHeader title={title} back={props.onClose} t={t} />
        <div className="dsh-invest-watchlist-dynamic-page-body">
          <p className="dsh-invest-watchlist-dynamic-hint">{t('dynamic.hint')}</p>
          {body}
          <div className="dsh-invest-watchlist-dynamic-page-actions">{actions}</div>
        </div>
      </div>
    );
  }

  return (
    <Modal
      open
      title={title}
      closeLabel={t('surface.close')}
      description={t('dynamic.hint')}
      onClose={props.onClose}
      className="dsh-invest-watchlist-dynamic"
      contentClassName="dsh-invest-watchlist-dynamic-content"
      footer={actions}
    >
      {body}
    </Modal>
  );
}
