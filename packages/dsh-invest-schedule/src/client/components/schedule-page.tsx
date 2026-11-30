/**
 * 「我的 → 自动化任务」二级页。
 *
 * 列表 + 详情两页签 + 新建/编辑表单 + 宿主页展示开关。所有写操作都等一下服务端
 * 结论,失败时保留表单;刷新靠 store 的 `domain/changed` 重读,不做乐观回滚。
 *
 * @module dsh-invest-schedule/client/components/schedule-page
 */

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactElement } from 'react';
import { PageHeader } from 'dsh-invest/client';
import type { ScheduleFilter, ScheduleRun, ScheduleStatus, ScheduleTaskView, ScheduleTiming } from '../../shared/schedule.ts';
import type { DeclaredScheduleDetail, DeclaredScheduleSummary, DeclaredScheduleStatus } from '../../shared/declared.ts';
import type { PageRenderProps } from 'dsh-invest/client/service';
import type { ScheduleApi, TaskDetailPayload } from '../api.ts';
import {
  boundTranslate,
  handlerLabel,
  localeIdOf,
  type LocaleSource,
  type Translate,
} from '../i18n.ts';
import {
  declaredLastLabel,
  declaredNextLabel,
  declaredStatusLabel,
  disabledText,
  formatDateTime,
  formatRelative,
  lastLabel,
  localized,
  nextLabel,
  statusLabel,
  timingText,
} from '../format.ts';
import type { ScheduleStore } from '../store.ts';

/** 本机浏览器里的“宿主页展示”偏好。只影响展示。 */
const HOST_PAGE_KEY = 'dsh-invest-schedule:host-page:v1';

/** 表单草稿。 */
interface Draft {
  readonly mode: 'new' | 'edit';
  readonly id?: string;
  title: string;
  handler: string;
  kind: 'cron' | 'rrule';
  expression: string;
  timeZone: string;
  rrule: string;
  workspace: string;
  expectedUpdatedAt?: string;
}

/** 页面注入。 */
export interface SchedulePageInjected {
  readonly store: ScheduleStore;
  readonly localeSource: LocaleSource;
  readonly api: ScheduleApi;
}

/** 页面 props。 */
export type SchedulePageProps = PageRenderProps<unknown> & SchedulePageInjected;

/** 状态徽章的 tone。 */
function toneOf(status: ScheduleStatus): 'ok' | 'warn' | 'bad' | 'muted' {
  if (status === 'active') return 'ok';
  if (status === 'disabled') return 'bad';
  if (status === 'paused') return 'warn';
  return 'muted';
}

/** 内置任务状态徽章的 tone。 */
function declaredToneOf(status: DeclaredScheduleStatus): 'ok' | 'warn' | 'bad' | 'muted' {
  if (status === 'active') return 'ok';
  if (status === 'error' || status === 'disabled') return 'bad';
  if (status === 'paused') return 'warn';
  return 'muted';
}

/** 浏览器时区。 */
function systemZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** 从存储里读展示开关;读不到按关闭。 */
function readHostPage(): boolean {
  try {
    return window.localStorage.getItem(HOST_PAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** 写展示开关;写不进去不抛。 */
function writeHostPage(value: boolean): void {
  try {
    window.localStorage.setItem(HOST_PAGE_KEY, value ? '1' : '0');
  } catch {
    /* 隐私模式/无 storage:偏好只在本次渲染里有效 */
  }
}

/** 任务 → 草稿。 */
function draftOf(task: ScheduleTaskView): Draft {
  return {
    mode: 'edit',
    id: task.id,
    title: task.title,
    handler: task.handler,
    kind: task.timing.kind,
    expression: task.timing.kind === 'cron' ? task.timing.expression : '',
    timeZone: task.timing.kind === 'cron' ? task.timing.timeZone : systemZone(),
    rrule: task.timing.kind === 'rrule' ? task.timing.rrule : '',
    workspace: task.workspace,
    expectedUpdatedAt: task.updatedAt,
  };
}

/** 草稿 → timing;缺字段时 undefined。 */
function timingOf(draft: Draft): ScheduleTiming | undefined {
  if (draft.kind === 'cron') {
    const expression = draft.expression.trim();
    const timeZone = draft.timeZone.trim();
    return expression === '' || timeZone === '' ? undefined : { kind: 'cron', expression, timeZone };
  }
  const rrule = draft.rrule.trim();
  return rrule === '' ? undefined : { kind: 'rrule', rrule };
}

/** 推荐任务定义。 */
interface Recommendation {
  readonly id: string;
  readonly titleKey: string;
  readonly descKey: string;
  readonly handler: string;
  readonly expression: string;
}

const RECOMMENDATIONS: readonly Recommendation[] = [
  { id: 'open', titleKey: 'recommend.open', descKey: 'recommend.open.desc', handler: 'executor.tick', expression: '20 9 * * 1-5' },
  { id: 'review', titleKey: 'recommend.review', descKey: 'recommend.review.desc', handler: 'review.judge', expression: '10 15 * * 1-5' },
  { id: 'alert', titleKey: 'recommend.alert', descKey: 'recommend.alert.desc', handler: 'market.alert', expression: '*/15 * * * 1-5' },
];

/**
 * 页面本体。
 * @param props - 页面栈 props 与注入的 store/api/语言面。
 * @returns 页面元素。
 */
export function SchedulePage(props: SchedulePageProps): ReactElement {
  const { store, localeSource, api, workspace } = props;
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const localeFace = useSyncExternalStore(localeSource.subscribe, localeSource.getSnapshot);
  const t = boundTranslate(localeFace);
  const locale = localeIdOf(localeFace);

  const [filter, setFilter] = useState<ScheduleFilter>('active');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDeclaredId, setSelectedDeclaredId] = useState<string | null>(null);
  const [declaredDetail, setDeclaredDetail] = useState<DeclaredScheduleDetail | undefined>(undefined);
  const [declaredError, setDeclaredError] = useState<string | undefined>(undefined);
  const [declaredRetry, setDeclaredRetry] = useState(0);
  const [tab, setTab] = useState<'rule' | 'runs'>('rule');
  const [detail, setDetail] = useState<TaskDetailPayload | undefined>(undefined);
  const [detailError, setDetailError] = useState<string | undefined>(undefined);
  const [detailRetry, setDetailRetry] = useState(0);
  const [draft, setDraft] = useState<Draft | undefined>(undefined);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'bad'; text: string } | undefined>(undefined);
  const [busy, setBusy] = useState<string | undefined>(undefined);
  const [deleteArmed, setDeleteArmed] = useState(false);
  const [hostPage, setHostPage] = useState(readHostPage);
  const [now, setNow] = useState(() => Date.now());

  // 打开页面时补一次目录读取：初始请求可能早于宿主路由就绪。
  useEffect(() => {
    void store.refresh();
  }, [store]);

  // 相对时间每分钟走一次;同时重读内置任务（它们的 nextAt/lastRun 由 owner 计算，
  // 不经过本包的 domain/changed）。
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
      void store.refresh();
    }, 60_000);
    return () => { clearInterval(timer); };
  }, [store]);

  // 目录变化后重取选中任务的 runs;任务被删时清空选中。
  useEffect(() => {
    if (selectedId === null) {
      setDetail(undefined);
      setDetailError(undefined);
      return undefined;
    }
    let live = true;
    void api.detail(selectedId).then((result) => {
      if (!live) return;
      if (result.ok) {
        setDetail(result.value);
        setDetailError(undefined);
      } else {
        setDetail(undefined);
        setDetailError(result.message);
      }
    });
    return () => { live = false; };
  }, [api, selectedId, snapshot.revision, detailRetry]);

  // 内置任务详情只在选中时取；列表行不带 children。
  useEffect(() => {
    if (selectedDeclaredId === null) {
      setDeclaredDetail(undefined);
      setDeclaredError(undefined);
      return undefined;
    }
    let live = true;
    void api.declaredDetail(selectedDeclaredId).then((result) => {
      if (!live) return;
      if (result.ok) {
        setDeclaredDetail(result.value);
        setDeclaredError(undefined);
      } else {
        setDeclaredDetail(undefined);
        setDeclaredError(result.message);
      }
    });
    return () => { live = false; };
  }, [api, selectedDeclaredId, snapshot.revision, declaredRetry]);

  const selected = useMemo(
    () => snapshot.tasks.find((task) => task.id === selectedId),
    [snapshot.tasks, selectedId],
  );
  const selectedDeclared = useMemo(
    () => snapshot.declared.find((one) => one.id === selectedDeclaredId),
    [snapshot.declared, selectedDeclaredId],
  );
  const visibleDeclared = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (needle === '') return snapshot.declared;
    return snapshot.declared.filter((one) => [
      one.title.zh, one.title.en, one.cadence.zh, one.cadence.en, one.owner,
    ].join(' ').toLowerCase().includes(needle));
  }, [snapshot.declared, search]);
  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return snapshot.tasks.filter((task) => {
      if (filter === 'active' && task.status !== 'active') return false;
      if (filter === 'paused' && task.status !== 'paused') return false;
      if (filter === 'ended' && task.status !== 'ended' && task.status !== 'disabled') return false;
      if (needle === '') return true;
      return task.title.toLowerCase().includes(needle) || task.handler.toLowerCase().includes(needle);
    });
  }, [snapshot.tasks, filter, search]);

  const counts = useMemo(() => {
    const active = snapshot.tasks.filter((task) => task.status === 'active').length;
    const paused = snapshot.tasks.filter((task) => task.status === 'paused').length;
    const ended = snapshot.tasks.filter((task) => task.status === 'ended' || task.status === 'disabled').length;
    return { active, paused, ended, all: snapshot.tasks.length };
  }, [snapshot.tasks]);

  const onSaved = useCallback((message: string): void => {
    setNotice({ tone: 'ok', text: message });
    void store.refresh();
  }, [store]);

  const reportFailure = useCallback((message: string): void => {
    setNotice({ tone: 'bad', text: t('notice.error', { message }) });
  }, [t]);

  const run = useCallback((task: ScheduleTaskView): void => {
    setBusy(`run:${task.id}`);
    void api.run(task.id).then((result) => {
      setBusy(undefined);
      if (!result.ok) {
        reportFailure(result.message);
        return;
      }
      const run = result.value;
      setNotice({
        tone: run.ok ? 'ok' : 'bad',
        text: run.ok
          ? `${t('notice.ran')} · ${String(run.durationMs)}ms`
          : t('notice.error', { message: run.error ?? 'handler failed' }),
      });
      void store.refresh();
    });
  }, [api, reportFailure, store, t]);

  const toggle = useCallback((task: ScheduleTaskView): void => {
    const action = task.status === 'active' ? 'pause' : 'resume';
    setBusy(`${action}:${task.id}`);
    const call = action === 'pause' ? api.pause(task.id, task.updatedAt) : api.resume(task.id, task.updatedAt);
    void call.then((result) => {
      setBusy(undefined);
      if (!result.ok) {
        reportFailure(result.message);
        return;
      }
      onSaved(action === 'pause' ? t('status.paused') : t('status.active'));
    });
  }, [api, onSaved, reportFailure, t]);

  const remove = useCallback((task: ScheduleTaskView): void => {
    if (!deleteArmed) {
      setDeleteArmed(true);
      return;
    }
    setBusy(`delete:${task.id}`);
    void api.remove(task.id).then((result) => {
      setBusy(undefined);
      setDeleteArmed(false);
      if (!result.ok) {
        reportFailure(result.message);
        return;
      }
      setSelectedId(null);
      setDraft(undefined);
      onSaved(t('notice.deleted'));
    });
  }, [api, deleteArmed, onSaved, reportFailure, t]);

  const save = useCallback((): void => {
    if (draft === undefined) return;
    const timing = timingOf(draft);
    const title = draft.title.trim();
    if (title === '' || draft.handler.trim() === '' || draft.workspace.trim() === '' || timing === undefined) {
      setNotice({ tone: 'bad', text: t('form.invalid') });
      return;
    }
    setBusy('save');
    if (draft.mode === 'new') {
      void api.create({
        title,
        handler: draft.handler.trim(),
        workspace: draft.workspace.trim(),
        payload: {},
        timing,
      }).then((result) => {
        setBusy(undefined);
        if (!result.ok) {
          reportFailure(result.message);
          return;
        }
        setDraft(undefined);
        setSelectedId(result.value.id);
        setTab('rule');
        onSaved(t('notice.created'));
      });
      return;
    }
    const id = draft.id;
    if (id === undefined) {
      setBusy(undefined);
      setNotice({ tone: 'bad', text: t('form.invalid') });
      return;
    }
    void api.update(id, { title, handler: draft.handler.trim(), timing }, draft.expectedUpdatedAt).then((result) => {
      setBusy(undefined);
      if (!result.ok) {
        if (result.code === 'schedule_conflict') {
          // 草稿保留:用户能在表单里看到自己写的内容,复核后再保存。
          // 同时重读目录,让用户看到别人改成什么样。
          setNotice({ tone: 'bad', text: t('notice.conflict') });
          void store.refresh();
          return;
        }
        reportFailure(result.message);
        return;
      }
      setDraft(undefined);
      onSaved(t('notice.saved'));
    });
  }, [api, draft, onSaved, reportFailure, store, t]);

  const openNew = useCallback((seed?: Recommendation): void => {
    setSelectedDeclaredId(null);
    setDeclaredDetail(undefined);
    setDeclaredError(undefined);
    setDraft({
      mode: 'new',
      title: seed === undefined ? '' : t(seed.titleKey),
      handler: seed?.handler ?? (snapshot.handlers[0]?.id ?? 'executor.tick'),
      kind: 'cron',
      expression: seed?.expression ?? '',
      timeZone: systemZone(),
      rrule: '',
      workspace: workspace ?? '',
    });
    setSelectedId(null);
    setDeleteArmed(false);
    setTab('rule');
  }, [snapshot.handlers, t, workspace]);

  const openEdit = useCallback((task: ScheduleTaskView): void => {
    setSelectedDeclaredId(null);
    setDeclaredDetail(undefined);
    setDeclaredError(undefined);
    setDraft(draftOf(task));
    setTab('rule');
    setDeleteArmed(false);
  }, []);

  const patchDraft = (patch: Partial<Draft>): void => {
    setDraft((current) => (current === undefined ? current : { ...current, ...patch }));
  };

  const toggleHostPage = (): void => {
    const next = !hostPage;
    setHostPage(next);
    writeHostPage(next);
  };

  const showEmpty = snapshot.status === 'ready' && visible.length === 0;

  return (
    <div className="dsh-invest-schedule-root">
      <PageHeader
        title={t('title')}
        back={props.back}
        t={props.t}
        actions={(
          <button
            type="button"
            className="dsh-invest-schedule-button dsh-invest-schedule-button-primary"
            onClick={() => { openNew(); }}
          >
            {t('new')}
          </button>
        )}
      />
      <div className="dsh-invest-schedule-body">
        {notice !== undefined && (
          <p
            className={`dsh-invest-schedule-notice${notice.tone === 'bad' ? ' dsh-invest-schedule-notice-bad' : ''}`}
            role="status"
          >{notice.text}</p>
        )}
        {snapshot.status === 'error' && (
          <p className="dsh-invest-schedule-notice dsh-invest-schedule-notice-bad" role="status">
            {t('error.load', { message: snapshot.error ?? '' })}
            {' '}
            <button type="button" className="dsh-invest-schedule-button" onClick={() => { void store.refresh(); }}>
              {t('action.retry')}
            </button>
          </p>
        )}

        <div className="dsh-invest-schedule-toolbar">
          <div className="dsh-invest-schedule-filters" role="group" aria-label={t('title')}>
            {(['active', 'paused', 'ended', 'all'] as const).map((value) => (
              <button
                key={value}
                type="button"
                className="dsh-invest-schedule-filter"
                aria-pressed={filter === value}
                onClick={() => { setFilter(value); }}
              >
                {t(`filter.${value}`)}
                {' '}
                {counts[value]}
              </button>
            ))}
          </div>
          <input
            className="dsh-invest-schedule-search"
            type="search"
            value={search}
            aria-label={t('search')}
            placeholder={t('search')}
            onChange={(event) => { setSearch(event.target.value); }}
          />
        </div>

        <div className="dsh-invest-schedule-layout">
          <section className="dsh-invest-schedule-panel" aria-label={t('title')}>
            {snapshot.status === 'loading' && snapshot.tasks.length === 0 && (
              <p className="dsh-invest-schedule-empty-body" style={{ padding: '18px' }}>{t('entry.loading')}</p>
            )}
            {snapshot.status === 'error' && snapshot.tasks.length === 0 && (
              <p className="dsh-invest-schedule-empty-body" style={{ padding: '18px' }}>{t('entry.error')}</p>
            )}
            {showEmpty ? (
              <div className="dsh-invest-schedule-empty">
                <p className="dsh-invest-schedule-empty-title">
                  {search.trim() !== ''
                    ? t('empty.search')
                    : snapshot.tasks.length === 0 && snapshot.declared.length === 0
                        && (filter === 'active' || filter === 'all')
                      ? t('empty.title')
                      : t('empty.filter')}
                </p>
                {search.trim() === '' && snapshot.tasks.length === 0 && snapshot.declared.length === 0
                  && (filter === 'active' || filter === 'all') && (
                  <>
                    <p className="dsh-invest-schedule-empty-body">{t('empty.body')}</p>
                    <div className="dsh-invest-schedule-recommendations">
                      {RECOMMENDATIONS.map((recommendation) => (
                        <article key={recommendation.id} className="dsh-invest-schedule-recommendation">
                          <h2 className="dsh-invest-schedule-recommendation-title">{t(recommendation.titleKey)}</h2>
                          <p className="dsh-invest-schedule-recommendation-desc">{t(recommendation.descKey)}</p>
                          <button type="button" className="dsh-invest-schedule-button" onClick={() => { openNew(recommendation); }}>
                            {t('recommend.use')}
                          </button>
                        </article>
                      ))}
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="dsh-invest-schedule-rows">
                {visible.map((task) => {
                  const disabled = disabledText(task, t);
                  return (
                    <button
                      key={task.id}
                      type="button"
                      className="dsh-invest-schedule-row"
                      aria-current={selectedId === task.id}
                      onClick={() => {
                        setSelectedId(task.id);
                        setSelectedDeclaredId(null);
                        setDeclaredDetail(undefined);
                        setDeclaredError(undefined);
                        setDraft(undefined);
                        setDeleteArmed(false);
                        setTab('rule');
                        setNotice(undefined);
                      }}
                    >
                      <span className="dsh-invest-schedule-row-title">{task.title}</span>
                      <span className={`dsh-invest-schedule-row-badge dsh-invest-schedule-tone-${task.status === 'active' && task.nextAttemptAt !== undefined ? 'warn' : toneOf(task.status)}`}>
                        {task.status === 'active' && task.nextAttemptAt !== undefined ? t('status.retrying') : statusLabel(task.status, t)}
                      </span>
                      <span className="dsh-invest-schedule-row-meta">{nextLabel(task, locale, t)}</span>
                      <span className="dsh-invest-schedule-row-meta">{handlerLabel(t, task.handler)}</span>
                      <span className="dsh-invest-schedule-row-meta">
                        {task.lastResult === undefined
                          ? t('row.never')
                          : `${t('row.last', { result: task.lastResult.ok ? t('result.ok') : t('result.failed') })} · ${formatRelative(task.lastResult.at, now, t)}`}
                      </span>
                      {task.failures > 0 && <span className="dsh-invest-schedule-row-meta">{t('row.failures', { count: task.failures })}</span>}
                      {disabled !== undefined && <span className="dsh-invest-schedule-row-meta">{disabled}</span>}
                    </button>
                  );
                })}
              </div>
            )}
            {visibleDeclared.length > 0 && (
              <div className="dsh-invest-schedule-declared">
                <div className="dsh-invest-schedule-declared-head">
                  <span>{t('declared.title')}</span>
                  <span className="dsh-invest-schedule-declared-count">{visibleDeclared.length}</span>
                </div>
                {visibleDeclared.map((one) => (
                  <button
                    key={one.id}
                    type="button"
                    className="dsh-invest-schedule-row dsh-invest-schedule-declared-row"
                    aria-current={selectedDeclaredId === one.id}
                    onClick={() => {
                      setSelectedDeclaredId(one.id);
                      setSelectedId(null);
                      setDraft(undefined);
                      setDeleteArmed(false);
                      setNotice(undefined);
                    }}
                  >
                    <span className="dsh-invest-schedule-row-title">{localized(one.title, locale)}</span>
                    <span className={`dsh-invest-schedule-row-badge dsh-invest-schedule-tone-${declaredToneOf(one.status)}`}>
                      {declaredStatusLabel(one.status, t)}
                    </span>
                    <span className="dsh-invest-schedule-row-meta">{localized(one.cadence, locale)}</span>
                    <span className="dsh-invest-schedule-row-meta">{declaredNextLabel(one.nextAt, locale, t)}</span>
                    <span className="dsh-invest-schedule-row-meta">{declaredLastLabel(one.lastRun, locale, t)}</span>
                    {one.childrenCount !== undefined && (
                      <span className="dsh-invest-schedule-row-meta">{t('declared.children', { count: one.childrenCount })}</span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="dsh-invest-schedule-panel" aria-label={t('detail.rule')}>
            {draft !== undefined ? (
              <DraftForm
                draft={draft}
                handlers={snapshot.handlers.map((handler) => handler.id)}
                busy={busy === 'save'}
                t={t}
                onPatch={patchDraft}
                onSave={save}
                onCancel={() => { setDraft(undefined); setNotice(undefined); }}
              />
            ) : selectedDeclaredId !== null ? (
              selectedDeclared === undefined ? (
                <div className="dsh-invest-schedule-empty">
                  <p className="dsh-invest-schedule-empty-title">{t('declared.missing')}</p>
                </div>
              ) : (
                <DeclaredDetailPanel
                  summary={selectedDeclared}
                  detail={declaredDetail}
                  error={declaredError}
                  locale={locale}
                  t={t}
                  onRetry={() => { setDeclaredRetry((value) => value + 1); }}
                />
              )
            ) : selected === undefined ? (
              <div className="dsh-invest-schedule-empty">
                <p className="dsh-invest-schedule-empty-title">{selectedId === null ? t('title') : t('detail.missing')}</p>
              </div>
            ) : (
              <>
                <div className="dsh-invest-schedule-detail-head">
                  <h2 className="dsh-invest-schedule-detail-title">{selected.title}</h2>
                  <span className={`dsh-invest-schedule-row-badge dsh-invest-schedule-tone-${toneOf(selected.status)}`}>
                    {statusLabel(selected.status, t)}
                  </span>
                </div>
                <div className="dsh-invest-schedule-tabs" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    className="dsh-invest-schedule-tab"
                    aria-selected={tab === 'rule'}
                    onClick={() => { setTab('rule'); }}
                  >{t('detail.rule')}</button>
                  <button
                    type="button"
                    role="tab"
                    className="dsh-invest-schedule-tab"
                    aria-selected={tab === 'runs'}
                    onClick={() => { setTab('runs'); }}
                  >{t('detail.runs')}</button>
                </div>
                {tab === 'rule' ? (
                  <>
                    <div className="dsh-invest-schedule-fields">
                      <Field label={t('detail.handler')} value={handlerLabel(t, selected.handler)} />
                      <Field label={t('detail.workspace')} value={selected.workspace} />
                      <Field label={t('detail.next')} value={selected.nextAt === undefined ? t('row.noNext') : formatDateTime(selected.nextAt, locale)} />
                      <Field label={t('detail.last')} value={lastLabel(selected, locale, t)} />
                      {selected.lastResult?.error !== undefined && (
                        <Field label={t('detail.error')} value={selected.lastResult.error} />
                      )}
                      <Field label={t('detail.created')} value={formatDateTime(selected.createdAt, locale)} />
                      <Field label={t('detail.updated')} value={formatDateTime(selected.updatedAt, locale)} />
                      {disabledText(selected, t) !== undefined && (
                        <Field label={t('status.disabled')} value={disabledText(selected, t) ?? ''} />
                      )}
                    </div>
                    <pre className="dsh-invest-schedule-code">{timingText(selected.timing)}</pre>
                    <div className="dsh-invest-schedule-actions">
                      <button
                        type="button"
                        className="dsh-invest-schedule-button dsh-invest-schedule-button-primary"
                        disabled={busy === `run:${selected.id}`}
                        onClick={() => { run(selected); }}
                      >{busy === `run:${selected.id}` ? t('action.running') : t('action.run')}</button>
                      <button
                        type="button"
                        className="dsh-invest-schedule-button"
                        disabled={busy === `pause:${selected.id}` || busy === `resume:${selected.id}`}
                        onClick={() => { toggle(selected); }}
                      >{selected.status === 'active' ? t('action.pause') : t('action.resume')}</button>
                      <button type="button" className="dsh-invest-schedule-button" onClick={() => { openEdit(selected); }}>
                        {t('action.edit')}
                      </button>
                      <button
                        type="button"
                        className="dsh-invest-schedule-button dsh-invest-schedule-button-danger"
                        disabled={busy === `delete:${selected.id}`}
                        onClick={() => { remove(selected); }}
                        onBlur={() => { setDeleteArmed(false); }}
                      >{deleteArmed ? t('action.confirmDelete') : t('action.delete')}</button>
                    </div>
                  </>
                ) : (
                  <RunsPanel
                    runs={detail?.runs ?? []}
                    error={detailError}
                    locale={locale}
                    t={t}
                    onRetry={() => { setDetailRetry((value) => value + 1); }}
                  />
                )}
              </>
            )}
          </section>
        </div>

        <section className="dsh-invest-schedule-settings" aria-label={t('settings.title')}>
          <div className="dsh-invest-schedule-settings-head">{t('settings.title')}</div>
          <div className="dsh-invest-schedule-settings-row">
            <div className="dsh-invest-schedule-settings-copy">
              <span className="dsh-invest-schedule-settings-label">
                {t('settings.hostPage')}
                <span className="dsh-invest-schedule-badge-experimental">{t('settings.experimental')}</span>
              </span>
              <span className="dsh-invest-schedule-settings-note">{t('settings.hostPage.note')}</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={hostPage}
              aria-label={t('settings.hostPage')}
              className="dsh-invest-schedule-switch"
              onClick={toggleHostPage}
            />
          </div>
        </section>
      </div>
    </div>
  );
}

/** 一行字段。 */
function Field(props: { readonly label: string; readonly value: string }): ReactElement {
  return (
    <div className="dsh-invest-schedule-field">
      <span className="dsh-invest-schedule-field-label">{props.label}</span>
      <span className="dsh-invest-schedule-field-value">{props.value}</span>
    </div>
  );
}

/** 新建/编辑表单。 */
function DraftForm(props: {
  readonly draft: Draft;
  readonly handlers: readonly string[];
  readonly busy: boolean;
  readonly t: Translate;
  onPatch(patch: Partial<Draft>): void;
  onSave(): void;
  onCancel(): void;
}): ReactElement {
  const { draft, handlers, busy, t, onPatch, onSave, onCancel } = props;
  return (
    <div className="dsh-invest-schedule-form">
      <h2 className="dsh-invest-schedule-detail-title">
        {draft.mode === 'new' ? t('form.new') : t('form.edit')}
      </h2>
      <label className="dsh-invest-schedule-form-row">
        <span className="dsh-invest-schedule-form-label">{t('form.title')}</span>
        <input
          className="dsh-invest-schedule-input"
          value={draft.title}
          maxLength={120}
          onChange={(event) => { onPatch({ title: event.target.value }); }}
        />
      </label>
      <label className="dsh-invest-schedule-form-row">
        <span className="dsh-invest-schedule-form-label">{t('form.handler')}</span>
        <select
          className="dsh-invest-schedule-select"
          value={draft.handler}
          onChange={(event) => { onPatch({ handler: event.target.value }); }}
        >
          {[...new Set([draft.handler, ...handlers])].filter((id) => id !== '').map((id) => (
            <option key={id} value={id}>{handlerLabel(t, id)}</option>
          ))}
        </select>
      </label>
      <label className="dsh-invest-schedule-form-row">
        <span className="dsh-invest-schedule-form-label">{t('form.workspace')}</span>
        <input
          className="dsh-invest-schedule-input"
          value={draft.workspace}
          placeholder={t('form.workspace.placeholder')}
          disabled={draft.mode === 'edit'}
          onChange={(event) => { onPatch({ workspace: event.target.value }); }}
        />
      </label>
      <label className="dsh-invest-schedule-form-row">
        <span className="dsh-invest-schedule-form-label">{t('form.timing')}</span>
        <select
          className="dsh-invest-schedule-select"
          value={draft.kind}
          onChange={(event) => { onPatch({ kind: event.target.value === 'rrule' ? 'rrule' : 'cron' }); }}
        >
          <option value="cron">{t('form.kind.cron')}</option>
          <option value="rrule">{t('form.kind.rrule')}</option>
        </select>
      </label>
      {draft.kind === 'cron' ? (
        <>
          <label className="dsh-invest-schedule-form-row">
            <span className="dsh-invest-schedule-form-label">{t('form.cron')}</span>
            <input
              className="dsh-invest-schedule-input"
              value={draft.expression}
              placeholder="20 9 * * 1-5"
              onChange={(event) => { onPatch({ expression: event.target.value }); }}
            />
          </label>
          <label className="dsh-invest-schedule-form-row">
            <span className="dsh-invest-schedule-form-label">{t('form.zone')}</span>
            <input
              className="dsh-invest-schedule-input"
              value={draft.timeZone}
              placeholder="Asia/Shanghai"
              onChange={(event) => { onPatch({ timeZone: event.target.value }); }}
            />
          </label>
        </>
      ) : (
        <label className="dsh-invest-schedule-form-row">
          <span className="dsh-invest-schedule-form-label">{t('form.rrule')}</span>
          <textarea
            className="dsh-invest-schedule-textarea"
            value={draft.rrule}
            placeholder={'DTSTART:20260101T090000Z\nRRULE:FREQ=DAILY'}
            onChange={(event) => { onPatch({ rrule: event.target.value }); }}
          />
        </label>
      )}
      <div className="dsh-invest-schedule-actions">
        <button
          type="button"
          className="dsh-invest-schedule-button dsh-invest-schedule-button-primary"
          disabled={busy}
          onClick={onSave}
        >{busy ? t('action.saving') : t('action.save')}</button>
        <button type="button" className="dsh-invest-schedule-button" onClick={onCancel}>
          {t('action.cancel')}
        </button>
      </div>
    </div>
  );
}


/** 内置任务详情：只读；子项由声明方展开。 */
function DeclaredDetailPanel(props: {
  readonly summary: DeclaredScheduleSummary;
  readonly detail?: DeclaredScheduleDetail;
  readonly error?: string;
  readonly locale: string | undefined;
  readonly t: Translate;
  onRetry(): void;
}): ReactElement {
  const { summary, detail, error, locale, t, onRetry } = props;
  return (
    <>
      <div className="dsh-invest-schedule-detail-head">
        <h2 className="dsh-invest-schedule-detail-title">{localized(summary.title, locale)}</h2>
        <span className={`dsh-invest-schedule-row-badge dsh-invest-schedule-tone-${declaredToneOf(summary.status)}`}>
          {declaredStatusLabel(summary.status, t)}
        </span>
      </div>
      <p className="dsh-invest-schedule-declared-note">
        {t('declared.owner', { owner: summary.owner })}
        {' · '}
        {t('declared.readonly')}
      </p>
      <div className="dsh-invest-schedule-fields">
        <Field label={t('declared.cadence')} value={localized(summary.cadence, locale)} />
        <Field label={t('declared.next')} value={declaredNextLabel(summary.nextAt, locale, t)} />
        <Field label={t('declared.last')} value={declaredLastLabel(summary.lastRun, locale, t)} />
        {summary.childrenCount !== undefined && (
          <Field label={t('declared.title')} value={t('declared.children', { count: summary.childrenCount })} />
        )}
      </div>
      {error !== undefined && (
        <p className="dsh-invest-schedule-empty-body" style={{ padding: '18px' }}>
          {t('declared.error', { message: error })}
          {' '}
          <button type="button" className="dsh-invest-schedule-button" onClick={onRetry}>{t('action.retry')}</button>
        </p>
      )}
      {detail === undefined && error === undefined && (
        <p className="dsh-invest-schedule-empty-body" style={{ padding: '18px' }}>{t('entry.loading')}</p>
      )}
      {detail !== undefined && detail.children.length === 0 && (
        <p className="dsh-invest-schedule-empty-body" style={{ padding: '18px' }}>{t('declared.empty')}</p>
      )}
      {detail !== undefined && detail.children.length > 0 && (
        <div className="dsh-invest-schedule-declared-children">
          <div className="dsh-invest-schedule-declared-children-head">
            {t('declared.children', { count: detail.children.length })}
          </div>
          {detail.children.map((child) => (
            <div key={child.id} className="dsh-invest-schedule-declared-child">
              <span className="dsh-invest-schedule-declared-child-title">{localized(child.title, locale)}</span>
              <span className={`dsh-invest-schedule-row-badge dsh-invest-schedule-tone-${declaredToneOf(child.status)}`}>
                {declaredStatusLabel(child.status, t)}
              </span>
              <span className="dsh-invest-schedule-row-meta">{declaredNextLabel(child.nextAt, locale, t)}</span>
              <span className="dsh-invest-schedule-row-meta">{declaredLastLabel(child.lastRun, locale, t)}</span>
              {child.detail !== undefined && (
                <span className="dsh-invest-schedule-row-meta">{localized(child.detail, locale)}</span>
              )}
              {child.cadence !== undefined && (
                <span className="dsh-invest-schedule-row-meta">{localized(child.cadence, locale)}</span>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/** 运行记录页签。 */
function RunsPanel(props: {
  readonly runs: readonly ScheduleRun[];
  readonly error?: string;
  readonly locale: string | undefined;
  readonly t: Translate;
  onRetry(): void;
}): ReactElement {
  const { runs, error, locale, t, onRetry } = props;
  if (error !== undefined) {
    return (
      <p className="dsh-invest-schedule-empty-body" style={{ padding: '18px' }}>
        {error}
        {' '}
        <button type="button" className="dsh-invest-schedule-button" onClick={onRetry}>{t('action.retry')}</button>
      </p>
    );
  }
  if (runs.length === 0) {
    return <p className="dsh-invest-schedule-empty-body" style={{ padding: '18px' }}>{t('detail.none')}</p>;
  }
  return (
    <div>
      {runs.map((run) => (
        <div key={run.id} className="dsh-invest-schedule-run">
          <span className="dsh-invest-schedule-run-title">
            {t(`trigger.${run.trigger}`)} · {formatDateTime(run.startedAt, locale)}
          </span>
          <span className={`dsh-invest-schedule-row-badge dsh-invest-schedule-tone-${run.ok ? 'ok' : 'bad'}`}>
            {run.ok ? t('result.ok') : t('result.failed')}
          </span>
          <span className="dsh-invest-schedule-run-meta">
            {t('detail.duration')} {String(run.durationMs)}ms
          </span>
          <span className="dsh-invest-schedule-run-meta">{formatDateTime(run.occurrenceAt, locale)}</span>
          {run.error !== undefined && <span className="dsh-invest-schedule-run-error">{run.error}</span>}
        </div>
      ))}
    </div>
  );
}
