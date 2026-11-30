/**
 * 「我的 → 自动化任务」列表页(发车板)。
 *
 * 左列是下次触发的钟点与相对日,任务按它排序;点一行进详情页,新建/编辑也走
 * 页面栈(见 `task-page` / `editor-page`)。这一页只读目录与展示偏好,不发写请求。
 *
 * @module dsh-invest-schedule/client/components/schedule-page
 */

import { useEffect, useMemo, useState, useSyncExternalStore, type ReactElement } from 'react';
import { PageHeader } from 'dsh-invest/client';
import { Plus } from 'lucide-react';
import type { ScheduleFilter, ScheduleStatus, ScheduleTaskView } from '../../shared/schedule.ts';
import type { DeclaredScheduleStatus, DeclaredScheduleSummary } from '../../shared/declared.ts';
import type { PageRenderProps } from 'dsh-invest/client/service';
import {
  boundTranslate,
  handlerLabel,
  localeIdOf,
  type LocaleSource,
  type Translate,
} from '../i18n.ts';
import {
  clockOf,
  dayOf,
  declaredLastLabel,
  declaredStatusLabel,
  disabledText,
  formatRelative,
  localized,
  statusLabel,
} from '../format.ts';
import type { ScheduleStore } from '../store.ts';

/** 本机浏览器里的“宿主页展示”偏好。只影响展示。 */
const HOST_PAGE_KEY = 'dsh-invest-schedule:host-page:v1';

/** 推荐项带进编辑器的初始值。 */
export interface SchedulePageSeed {
  readonly title: string;
  readonly handler: string;
  readonly expression: string;
}

/** 页面注入。 */
export interface SchedulePageInjected {
  readonly store: ScheduleStore;
  readonly localeSource: LocaleSource;
  onOpenTask(task: ScheduleTaskView): void;
  onOpenDeclared(summary: DeclaredScheduleSummary): void;
  onNewTask(seed?: SchedulePageSeed): void;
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

/** 时刻圆点的状态;比 status 多出「下一个」和「退避重试」。 */
function markStateOf(task: ScheduleTaskView, soonest: boolean): string {
  if (task.status !== 'active') return task.status;
  if (task.nextAttemptAt !== undefined) return 'retrying';
  return soonest ? 'next' : 'active';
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

/** 推荐任务定义。 */
interface Recommendation {
  readonly id: string;
  readonly titleKey: string;
  readonly descKey: string;
  readonly handler: string;
  readonly expression: string;
  /** 时刻列的写法:能写成钟点的写钟点,cron 的通配写法原样展示。 */
  readonly clock: string;
}

const RECOMMENDATIONS: readonly Recommendation[] = [
  { id: 'open', titleKey: 'recommend.open', descKey: 'recommend.open.desc', handler: 'executor.tick', expression: '20 9 * * 1-5', clock: '09:20' },
  { id: 'review', titleKey: 'recommend.review', descKey: 'recommend.review.desc', handler: 'review.judge', expression: '10 15 * * 1-5', clock: '15:10' },
  { id: 'alert', titleKey: 'recommend.alert', descKey: 'recommend.alert.desc', handler: 'market.alert', expression: '*/15 * * * 1-5', clock: '*/15' },
];

/** 排序权重:先已开启,再暂停,最后结束/停用。 */
function statusRank(status: ScheduleStatus): number {
  if (status === 'active') return 0;
  if (status === 'paused') return 1;
  return 2;
}

/** 下次触发的毫秒值;没有排期时排最后。 */
function nextValue(nextAt: string | undefined): number {
  if (nextAt === undefined) return Number.POSITIVE_INFINITY;
  const at = Date.parse(nextAt);
  return Number.isFinite(at) ? at : Number.POSITIVE_INFINITY;
}

/** 一分钟一格的时间;没有 nextAt 时留空。 */
function railOf(iso: string | undefined, now: number, locale: string | undefined, t: Translate): { clock: string; day: string } {
  if (iso === undefined) return { clock: '—', day: '' };
  return { clock: clockOf(iso, locale), day: dayOf(iso, now, locale, t) };
}

/**
 * 列表页本体。
 * @param props - 页面栈 props 与注入的 store/语言面/跳转回调。
 * @returns 页面元素。
 */
export function SchedulePage(props: SchedulePageProps): ReactElement {
  const { store, localeSource, onOpenTask, onOpenDeclared, onNewTask } = props;
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const localeFace = useSyncExternalStore(localeSource.subscribe, localeSource.getSnapshot);
  const t = boundTranslate(localeFace);
  const locale = localeIdOf(localeFace);

  const [filter, setFilter] = useState<ScheduleFilter>('active');
  const [search, setSearch] = useState('');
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

  const visibleDeclared = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const matched = needle === ''
      ? snapshot.declared
      : snapshot.declared.filter((one) => [
        one.title.zh, one.title.en, one.cadence.zh, one.cadence.en, one.owner,
      ].join(' ').toLowerCase().includes(needle));
    const rank = (status: DeclaredScheduleStatus): number =>
      status === 'active' ? 0 : status === 'paused' ? 1 : 2;
    return [...matched].sort((a, b) => rank(a.status) - rank(b.status) || nextValue(a.nextAt) - nextValue(b.nextAt));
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

  /** 按下次触发时间排;没有排期的排在本组末尾。 */
  const ordered = useMemo(
    () => [...visible].sort((a, b) =>
      statusRank(a.status) - statusRank(b.status) || nextValue(a.nextAt) - nextValue(b.nextAt)),
    [visible],
  );

  /** 全页只标一个「下一个」:自定义任务与内置任务一起比。 */
  const soonestAt = useMemo(() => {
    let best: number | undefined;
    for (const task of snapshot.tasks) {
      if (task.status !== 'active') continue;
      const at = nextValue(task.nextAt);
      if (at !== Number.POSITIVE_INFINITY && (best === undefined || at < best)) best = at;
    }
    for (const one of snapshot.declared) {
      if (one.status !== 'active') continue;
      const at = nextValue(one.nextAt);
      if (at !== Number.POSITIVE_INFINITY && (best === undefined || at < best)) best = at;
    }
    return best;
  }, [snapshot.tasks, snapshot.declared]);

  const isSoonest = (nextAt: string | undefined): boolean =>
    soonestAt !== undefined && nextAt !== undefined && Date.parse(nextAt) === soonestAt;

  const counts = useMemo(() => {
    const active = snapshot.tasks.filter((task) => task.status === 'active').length;
    const paused = snapshot.tasks.filter((task) => task.status === 'paused').length;
    const ended = snapshot.tasks.filter((task) => task.status === 'ended' || task.status === 'disabled').length;
    return { active, paused, ended, all: snapshot.tasks.length };
  }, [snapshot.tasks]);

  /** 「全部」筛选下按状态分组,各给一条说明;单一筛选不重复标签。 */
  const groups = useMemo(() => {
    if (filter !== 'all') return [{ key: 'all', status: undefined, tasks: ordered }] as const;
    return (['active', 'paused', 'ended'] as const)
      .map((status) => ({
        key: status,
        status,
        tasks: ordered.filter((task) => (status === 'ended'
          ? task.status === 'ended' || task.status === 'disabled'
          : task.status === status)),
      }))
      .filter((group) => group.tasks.length > 0);
  }, [ordered, filter]);

  const toggleHostPage = (): void => {
    const next = !hostPage;
    setHostPage(next);
    writeHostPage(next);
  };

  const searchActive = search.trim() !== '';
  const noOwnTasks = snapshot.tasks.length === 0;
  const storageReady = snapshot.storage !== false;
  // 「还没有任务」只在用户自己一条都没建时出现;内置任务照样在下面成组。
  const showFirstRun = snapshot.status === 'ready' && storageReady && noOwnTasks && !searchActive
    && (filter === 'active' || filter === 'all');
  const showMiss = snapshot.status === 'ready' && storageReady && visible.length === 0 && !showFirstRun
    && !(searchActive && visibleDeclared.length > 0);

  return (
    <div className="dsh-invest-schedule-root" data-testid="schedule-page">
      <PageHeader
        title={t('title')}
        back={props.back}
        t={props.t}
        actions={(
          <button
            type="button"
            className="dsh-invest-schedule-header-action"
            data-testid="schedule-new"
            onClick={() => { onNewTask(); }}
          >
            <Plus size={14} strokeWidth={2.2} aria-hidden="true" />
            {t('new')}
          </button>
        )}
      />
      <div className="dsh-invest-schedule-body">
        {snapshot.status === 'error' && (
          <p className="dsh-invest-schedule-notice" data-tone="bad" role="status">
            {t('error.load', { message: snapshot.error ?? '' })}
            <button type="button" className="dsh-invest-schedule-link" onClick={() => { void store.refresh(); }}>
              {t('action.retry')}
            </button>
          </p>
        )}
        {snapshot.status === 'ready' && !storageReady && (
          <p className="dsh-invest-schedule-notice" data-tone="warn" role="status">
            {t('storage.unavailable')}
          </p>
        )}

        <div className="dsh-invest-schedule-board">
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
                <span className="dsh-invest-schedule-filter-count">{counts[value]}</span>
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

        {snapshot.status === 'loading' && snapshot.tasks.length === 0 && (
          <p className="dsh-invest-schedule-muted">{t('entry.loading')}</p>
        )}
        {showFirstRun && (
          <div className="dsh-invest-schedule-empty" data-testid="schedule-empty">
            <h2 className="dsh-invest-schedule-empty-title">
              {snapshot.declared.length === 0 ? t('empty.title') : t('empty.own.title')}
            </h2>
            <p className="dsh-invest-schedule-empty-body">{t('empty.body')}</p>
            <div className="dsh-invest-schedule-recs">
              {RECOMMENDATIONS.map((recommendation) => (
                <article
                  key={recommendation.id}
                  className="dsh-invest-schedule-rec"
                  data-testid={`schedule-recommendation-${recommendation.id}`}
                >
                  <span className="dsh-invest-schedule-rail" aria-hidden="true">
                    <span className="dsh-invest-schedule-clock">{recommendation.clock}</span>
                  </span>
                  <span className="dsh-invest-schedule-mark" aria-hidden="true" />
                  <span className="dsh-invest-schedule-rec-main">
                    <span className="dsh-invest-schedule-rec-title">{t(recommendation.titleKey)}</span>
                    <span className="dsh-invest-schedule-rec-desc">{t(recommendation.descKey)}</span>
                  </span>
                  <button
                    type="button"
                    className="dsh-invest-schedule-button"
                    onClick={() => {
                      onNewTask({
                        title: t(recommendation.titleKey),
                        handler: recommendation.handler,
                        expression: recommendation.expression,
                      });
                    }}
                  >{t('recommend.use')}</button>
                </article>
              ))}
            </div>
          </div>
        )}
        {showMiss && (
          <p className="dsh-invest-schedule-muted">
            {searchActive ? t('empty.search') : t('empty.filter')}
          </p>
        )}
        {groups.map((group) => (
          group.tasks.length === 0 ? null : (
            <div key={group.key} className="dsh-invest-schedule-group">
              {group.status !== undefined && (
                <p className="dsh-invest-schedule-group-title">
                  {t(`filter.${group.status}`)}
                  <span className="dsh-invest-schedule-group-count">{group.tasks.length}</span>
                </p>
              )}
              <div className="dsh-invest-schedule-rows">
                {group.tasks.map((task) => (
                  <TaskRow
                    key={task.id}
                    task={task}
                    now={now}
                    locale={locale}
                    t={t}
                    soonest={isSoonest(task.nextAt)}
                    onOpen={() => { onOpenTask(task); }}
                  />
                ))}
              </div>
            </div>
          )
        ))}
        {visibleDeclared.length > 0 && (
          <div className="dsh-invest-schedule-group dsh-invest-schedule-declared">
            <p className="dsh-invest-schedule-group-title">
              {t('declared.title')}
              <span className="dsh-invest-schedule-group-count">{visibleDeclared.length}</span>
            </p>
            <div className="dsh-invest-schedule-rows">
              {visibleDeclared.map((one) => (
                <DeclaredRow
                  key={one.id}
                  summary={one}
                  now={now}
                  locale={locale}
                  t={t}
                  soonest={isSoonest(one.nextAt)}
                  onOpen={() => { onOpenDeclared(one); }}
                />
              ))}
            </div>
          </div>
        )}

        </div>

        <div className="dsh-invest-schedule-settings" data-testid="schedule-settings">
          <span className="dsh-invest-schedule-settings-label">{t('settings.hostPage')}</span>
          <span className="dsh-invest-schedule-tag">{t('settings.experimental')}</span>
          <button
            type="button"
            role="switch"
            aria-checked={hostPage}
            aria-label={t('settings.hostPage')}
            className="dsh-invest-schedule-switch"
            onClick={toggleHostPage}
          />
        </div>
      </div>
    </div>
  );
}

/** 用户任务的一行:时刻、圆点、标题与处理器、状态与上次结果。 */
function TaskRow(props: {
  readonly task: ScheduleTaskView;
  readonly now: number;
  readonly locale: string | undefined;
  readonly t: Translate;
  readonly soonest: boolean;
  onOpen(): void;
}): ReactElement {
  const { task, now, locale, t, soonest, onOpen } = props;
  const rail = railOf(task.nextAt, now, locale, t);
  const disabled = disabledText(task, t);
  const retrying = task.status === 'active' && task.nextAttemptAt !== undefined;
  const showBadge = task.status !== 'active' || retrying;
  return (
    <button
      type="button"
      className="dsh-invest-schedule-row"
      data-own="true"
      data-state={markStateOf(task, soonest)}
      data-testid={`schedule-row-${task.id}`}
      onClick={onOpen}
    >
      <span className="dsh-invest-schedule-rail">
        <span className="dsh-invest-schedule-clock">{rail.clock}</span>
        <span className="dsh-invest-schedule-day">{rail.day}</span>
      </span>
      <span className="dsh-invest-schedule-mark" aria-hidden="true" />
      <span className="dsh-invest-schedule-row-main">
        <span className="dsh-invest-schedule-row-title">{task.title}</span>
        <span className="dsh-invest-schedule-row-meta">
          <span>{handlerLabel(t, task.handler)}</span>
          {task.sessionId !== undefined && (
            <span className="dsh-invest-schedule-note">{t('row.session', { id: task.sessionId })}</span>
          )}
          {task.failures > 0 && (
            <span className="dsh-invest-schedule-note" data-tone="warn">{t('row.failures', { count: task.failures })}</span>
          )}
          {disabled !== undefined && (
            <span className="dsh-invest-schedule-note" data-tone="bad">{disabled}</span>
          )}
        </span>
      </span>
      <span className="dsh-invest-schedule-row-tail">
        {showBadge ? (
          <span className="dsh-invest-schedule-badge" data-tone={retrying ? 'warn' : toneOf(task.status)}>
            {retrying ? t('status.retrying') : statusLabel(task.status, t)}
          </span>
        ) : (
          <span className="dsh-invest-schedule-sr-only">{statusLabel(task.status, t)}</span>
        )}
        <span className="dsh-invest-schedule-row-last" data-tone={task.lastResult?.ok === false ? 'bad' : undefined}>
          {task.lastResult === undefined
            ? t('row.never')
            : `${t('row.last', { result: task.lastResult.ok ? t('result.ok') : t('result.failed') })} ${formatRelative(task.lastResult.at, now, t)}`}
        </span>
      </span>
    </button>
  );
}

/** 内置任务的一行;状态与结果由声明方给,这里只读。 */
function DeclaredRow(props: {
  readonly summary: DeclaredScheduleSummary;
  readonly now: number;
  readonly locale: string | undefined;
  readonly t: Translate;
  readonly soonest: boolean;
  onOpen(): void;
}): ReactElement {
  const { summary, now, locale, t, soonest, onOpen } = props;
  const rail = railOf(summary.nextAt, now, locale, t);
  return (
    <button
      type="button"
      className="dsh-invest-schedule-row"
      data-state={summary.status === 'active' ? (soonest ? 'next' : 'active') : summary.status}
      data-testid={`schedule-row-${summary.id}`}
      onClick={onOpen}
    >
      <span className="dsh-invest-schedule-rail">
        <span className="dsh-invest-schedule-clock">{rail.clock}</span>
        <span className="dsh-invest-schedule-day">{rail.day}</span>
      </span>
      <span className="dsh-invest-schedule-mark" aria-hidden="true" />
      <span className="dsh-invest-schedule-row-main">
        <span className="dsh-invest-schedule-row-title">{localized(summary.title, locale)}</span>
        <span className="dsh-invest-schedule-row-meta">
          <span>{localized(summary.cadence, locale)}</span>
          {summary.childrenCount !== undefined && (
            <span>{t('declared.children', { count: summary.childrenCount })}</span>
          )}
        </span>
      </span>
      <span className="dsh-invest-schedule-row-tail">
        {summary.status !== 'active' ? (
          <span className="dsh-invest-schedule-badge" data-tone={declaredToneOf(summary.status)}>
            {declaredStatusLabel(summary.status, t)}
          </span>
        ) : (
          <span className="dsh-invest-schedule-sr-only">{declaredStatusLabel(summary.status, t)}</span>
        )}
        <span className="dsh-invest-schedule-row-last" data-tone={summary.lastRun?.ok === false ? 'bad' : undefined}>
          {declaredLastLabel(summary.lastRun, locale, t)}
        </span>
      </span>
    </button>
  );
}
