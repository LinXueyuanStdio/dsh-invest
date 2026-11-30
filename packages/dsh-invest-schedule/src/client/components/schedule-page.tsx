/**
 * 「我的 → 自动化任务」二级页。
 *
 * 版式是一张发车板:左列是时刻,任务按下次触发时间排;右侧是选中项的检查器。
 * 窄容器里检查器替代列表(同一份 DOM,容器查询决定显隐),不在列表下面接一段
 * 需要滚动才能看到的详情。
 *
 * 所有写操作都等一下服务端结论,失败时保留表单;刷新靠 store 的 `domain/changed`
 * 重读,不做乐观回滚。
 *
 * @module dsh-invest-schedule/client/components/schedule-page
 */

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactElement } from 'react';
import { PageHeader } from 'dsh-invest/client';
import { ChevronLeft, Plus } from 'lucide-react';
import type {
  ScheduleFilter,
  ScheduleRuleInput,
  ScheduleRun,
  ScheduleStatus,
  ScheduleTaskView,
} from '../../shared/schedule.ts';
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
  clockOf,
  dayOf,
  declaredLastLabel,
  declaredStatusLabel,
  disabledText,
  formatDateTime,
  formatRelative,
  lastLabel,
  localized,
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
  kind: ScheduleRuleInput['kind'];
  expression: string;
  timeZone: string;
  rrule: string;
  /** datetime-local 值；提交时转成 UTC。 */
  once: string;
  /** 间隔分钟数，字符串便于输入框。 */
  everyMinutes: string;
  /** every 的相位锚点；编辑时沿用原值。 */
  anchor: string;
  /** HH:mm。 */
  time: string;
  weekdays: readonly number[];
  workspace: string;
  expectedUpdatedAt?: string;
}

/** 浏览器本地时间 → datetime-local 的 `YYYY-MM-DDTHH:mm`。 */
function localInputOf(iso: string | undefined): string {
  if (iso === undefined) return '';
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return '';
  const date = new Date(at);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
    + `T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** datetime-local 值 → 规范 UTC；空值或坏值返回 undefined。 */
function instantOfLocalInput(value: string): string | undefined {
  const at = Date.parse(value);
  return Number.isFinite(at) ? new Date(at).toISOString() : undefined;
}

/** 毫秒间隔 → 分钟输入值。 */
function minutesOf(ms: number): string {
  return String(Math.max(1, Math.round(ms / 60_000)));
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

/** 时刻圆点的状态;比 status 多出「下一个」和「退避重试」。 */
function markStateOf(task: ScheduleTaskView, soonest: boolean): string {
  if (task.status !== 'active') return task.status;
  if (task.nextAttemptAt !== undefined) return 'retrying';
  return soonest ? 'next' : 'active';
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

/** 任务 → 草稿。优先用原始输入，老记录回退到规范化后的 cron/rrule。 */
function draftOf(task: ScheduleTaskView): Draft {
  const rule = task.rule;
  const kind = rule?.kind ?? task.timing.kind;
  const base: Draft = {
    mode: 'edit',
    id: task.id,
    title: task.title,
    handler: task.handler,
    kind,
    expression: '',
    timeZone: systemZone(),
    rrule: '',
    once: '',
    everyMinutes: '15',
    anchor: new Date().toISOString(),
    time: '09:00',
    weekdays: [1, 2, 3, 4, 5],
    workspace: task.workspace,
    expectedUpdatedAt: task.updatedAt,
  };
  if (rule?.kind === 'cron') return { ...base, expression: rule.expression, timeZone: rule.timeZone };
  if (rule?.kind === 'rrule') return { ...base, rrule: rule.rrule };
  if (rule?.kind === 'once') return { ...base, once: localInputOf(rule.at) };
  if (rule?.kind === 'every') return { ...base, everyMinutes: minutesOf(rule.everyMs), anchor: rule.anchor };
  if (rule?.kind === 'daily') return { ...base, time: rule.time, timeZone: rule.timeZone };
  if (rule?.kind === 'weekly') return { ...base, time: rule.time, weekdays: rule.weekdays, timeZone: rule.timeZone };
  return task.timing.kind === 'cron'
    ? { ...base, kind: 'cron', expression: task.timing.expression, timeZone: task.timing.timeZone }
    : { ...base, kind: 'rrule', rrule: task.timing.rrule };
}

/** 草稿 → 规则输入;缺字段时 undefined。 */
function timingOf(draft: Draft): ScheduleRuleInput | undefined {
  if (draft.kind === 'cron') {
    const expression = draft.expression.trim();
    const timeZone = draft.timeZone.trim();
    return expression === '' || timeZone === '' ? undefined : { kind: 'cron', expression, timeZone };
  }
  if (draft.kind === 'rrule') {
    const rrule = draft.rrule.trim();
    return rrule === '' ? undefined : { kind: 'rrule', rrule };
  }
  if (draft.kind === 'once') {
    const at = instantOfLocalInput(draft.once);
    return at === undefined ? undefined : { kind: 'once', at };
  }
  if (draft.kind === 'every') {
    const minutes = Number(draft.everyMinutes);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1_440) return undefined;
    return { kind: 'every', everyMs: minutes * 60_000, anchor: draft.anchor };
  }
  const timeZone = draft.timeZone.trim();
  const time = draft.time.trim();
  if (time === '' || timeZone === '') return undefined;
  if (draft.kind === 'daily') return { kind: 'daily', time, timeZone };
  if (draft.weekdays.length === 0) return undefined;
  return { kind: 'weekly', time, weekdays: [...draft.weekdays], timeZone };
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
  const [detail, setDetail] = useState<TaskDetailPayload | undefined>(undefined);
  const [detailError, setDetailError] = useState<string | undefined>(undefined);
  const [detailRetry, setDetailRetry] = useState(0);
  const [draft, setDraft] = useState<Draft | undefined>(undefined);
  const [formError, setFormError] = useState<string | undefined>(undefined);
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
      setFormError(t('form.invalid'));
      return;
    }
    setFormError(undefined);
    setBusy('save');
    if (draft.mode === 'new') {
      void api.create({
        title,
        handler: draft.handler.trim(),
        workspace: draft.workspace.trim(),
        payload: {},
        timing,
      }).then((result) => {
        if (!result.ok) {
          setBusy(undefined);
          setFormError(t('notice.error', { message: result.message }));
          return;
        }
        // 等目录读到新记录再切到详情:否则检查器会闪一下「任务不存在」。
        void store.refresh().then(() => {
          setBusy(undefined);
          setDraft(undefined);
          setDeleteArmed(false);
          setNotice({ tone: 'ok', text: t('notice.created') });
          setSelectedId(result.value.id);
        });
      });
      return;
    }
    const id = draft.id;
    if (id === undefined) {
      setBusy(undefined);
      setFormError(t('form.invalid'));
      return;
    }
    void api.update(id, { title, handler: draft.handler.trim(), timing }, draft.expectedUpdatedAt).then((result) => {
      setBusy(undefined);
      if (!result.ok) {
        if (result.code === 'schedule_conflict') {
          // 草稿保留:用户能在表单里看到自己写的内容,复核后再保存。
          // 同时重读目录,让用户看到别人改成什么样。
          setFormError(t('notice.conflict'));
          void store.refresh();
          return;
        }
        setFormError(t('notice.error', { message: result.message }));
        return;
      }
      setDraft(undefined);
      onSaved(t('notice.saved'));
    });
  }, [api, draft, onSaved, store, t]);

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
      once: '',
      everyMinutes: '15',
      anchor: new Date().toISOString(),
      time: '09:00',
      weekdays: [1, 2, 3, 4, 5],
      workspace: workspace ?? '',
    });
    setSelectedId(null);
    setDeleteArmed(false);
    setFormError(undefined);
    setNotice(undefined);
  }, [snapshot.handlers, t, workspace]);

  const openEdit = useCallback((task: ScheduleTaskView): void => {
    setSelectedDeclaredId(null);
    setDeclaredDetail(undefined);
    setDeclaredError(undefined);
    setDraft(draftOf(task));
    setDeleteArmed(false);
    setFormError(undefined);
  }, []);

  const clearSelection = useCallback((): void => {
    setSelectedId(null);
    setSelectedDeclaredId(null);
    setDeclaredDetail(undefined);
    setDeclaredError(undefined);
    setDraft(undefined);
    setDeleteArmed(false);
    setFormError(undefined);
  }, []);

  const select = useCallback((task: ScheduleTaskView): void => {
    setSelectedId(task.id);
    setSelectedDeclaredId(null);
    setDeclaredDetail(undefined);
    setDeclaredError(undefined);
    setDraft(undefined);
    setDeleteArmed(false);
    setFormError(undefined);
    setNotice(undefined);
  }, []);

  const selectDeclared = useCallback((id: string): void => {
    setSelectedDeclaredId(id);
    setSelectedId(null);
    setDraft(undefined);
    setDeleteArmed(false);
    setFormError(undefined);
    setNotice(undefined);
  }, []);

  const patchDraft = (patch: Partial<Draft>): void => {
    setDraft((current) => (current === undefined ? current : { ...current, ...patch }));
    setFormError(undefined);
  };

  const toggleHostPage = (): void => {
    const next = !hostPage;
    setHostPage(next);
    writeHostPage(next);
  };

  const hasDetail = draft !== undefined || selectedId !== null || selectedDeclaredId !== null;
  const searchActive = search.trim() !== '';
  const noOwnTasks = snapshot.tasks.length === 0;
  // 「还没有任务」只在用户自己一条都没建时出现;内置任务照样在下面成组。
  const showFirstRun = snapshot.status === 'ready' && noOwnTasks && !searchActive
    && (filter === 'active' || filter === 'all');
  const showMiss = snapshot.status === 'ready' && visible.length === 0 && !showFirstRun
    && !(searchActive && visibleDeclared.length > 0);

  return (
    <div className="dsh-invest-schedule-root">
      <PageHeader
        title={t('title')}
        back={props.back}
        t={props.t}
        actions={(
          <button
            type="button"
            className="dsh-invest-schedule-new"
            data-testid="schedule-new"
            onClick={() => { openNew(); }}
          >
            <Plus size={14} strokeWidth={2.2} aria-hidden="true" />
            {t('new')}
          </button>
        )}
      />
      <div className="dsh-invest-schedule-body">
        {notice !== undefined && (
          <p
            className="dsh-invest-schedule-notice"
            data-tone={notice.tone}
            role="status"
          >{notice.text}</p>
        )}
        {snapshot.status === 'error' && (
          <p className="dsh-invest-schedule-notice" data-tone="bad" role="status">
            {t('error.load', { message: snapshot.error ?? '' })}
            <button type="button" className="dsh-invest-schedule-link" onClick={() => { void store.refresh(); }}>
              {t('action.retry')}
            </button>
          </p>
        )}

        <div className="dsh-invest-schedule-layout" data-detail={hasDetail ? 'on' : 'off'}>
          <section className="dsh-invest-schedule-board" data-testid="schedule-board" aria-label={t('title')}>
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
                        onClick={() => { openNew(recommendation); }}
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
                        selected={selectedId === task.id}
                        soonest={isSoonest(task.nextAt)}
                        onOpen={() => { select(task); }}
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
                      selected={selectedDeclaredId === one.id}
                      soonest={isSoonest(one.nextAt)}
                      onOpen={() => { selectDeclared(one.id); }}
                    />
                  ))}
                </div>
              </div>
            )}
          </section>

          <aside className="dsh-invest-schedule-inspector" data-testid="schedule-inspector">
            <button type="button" className="dsh-invest-schedule-back" onClick={clearSelection}>
              <ChevronLeft size={14} strokeWidth={2} aria-hidden="true" />
              {t('detail.back')}
            </button>
            {draft !== undefined ? (
              <DraftForm
                draft={draft}
                handlers={snapshot.handlers.map((handler) => handler.id)}
                busy={busy === 'save'}
                error={formError}
                t={t}
                onPatch={patchDraft}
                onSave={save}
                onCancel={clearSelection}
              />
            ) : selectedDeclaredId !== null ? (
              selectedDeclared === undefined ? (
                <p className="dsh-invest-schedule-muted">{t('declared.missing')}</p>
              ) : (
                <DeclaredDetailPanel
                  summary={selectedDeclared}
                  detail={declaredDetail}
                  error={declaredError}
                  now={now}
                  locale={locale}
                  t={t}
                  onRetry={() => { setDeclaredRetry((value) => value + 1); }}
                />
              )
            ) : selected === undefined ? (
              <p className="dsh-invest-schedule-pick">
                {selectedId === null ? t('detail.pick') : t('detail.missing')}
              </p>
            ) : (
              <TaskDetail
                task={selected}
                runs={detail?.runs ?? []}
                error={detailError}
                now={now}
                locale={locale}
                t={t}
                busy={busy}
                deleteArmed={deleteArmed}
                onRun={() => { run(selected); }}
                onToggle={() => { toggle(selected); }}
                onEdit={() => { openEdit(selected); }}
                onDelete={() => { remove(selected); }}
                onDisarm={() => { setDeleteArmed(false); }}
                onRetry={() => { setDetailRetry((value) => value + 1); }}
              />
            )}
          </aside>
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
  readonly selected: boolean;
  readonly soonest: boolean;
  onOpen(): void;
}): ReactElement {
  const { task, now, locale, t, selected, soonest, onOpen } = props;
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
      aria-current={selected}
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
  readonly selected: boolean;
  readonly soonest: boolean;
  onOpen(): void;
}): ReactElement {
  const { summary, now, locale, t, selected, soonest, onOpen } = props;
  const rail = railOf(summary.nextAt, now, locale, t);
  return (
    <button
      type="button"
      className="dsh-invest-schedule-row"
      data-state={summary.status === 'active' ? (soonest ? 'next' : 'active') : summary.status}
      data-testid={`schedule-row-${summary.id}`}
      aria-current={selected}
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

/** 一页字段。 */
function Field(props: { readonly label: string; readonly value: string; readonly mono?: boolean }): ReactElement {
  return (
    <div className="dsh-invest-schedule-field">
      <span className="dsh-invest-schedule-field-label">{props.label}</span>
      <span className="dsh-invest-schedule-field-value" data-mono={props.mono === true ? 'true' : undefined}>{props.value}</span>
    </div>
  );
}

/** 选中任务的检查器。 */
function TaskDetail(props: {
  readonly task: ScheduleTaskView;
  readonly runs: readonly ScheduleRun[];
  readonly error?: string;
  readonly now: number;
  readonly locale: string | undefined;
  readonly t: Translate;
  readonly busy: string | undefined;
  readonly deleteArmed: boolean;
  onRun(): void;
  onToggle(): void;
  onEdit(): void;
  onDelete(): void;
  onDisarm(): void;
  onRetry(): void;
}): ReactElement {
  const { task, runs, error, now, locale, t, busy, deleteArmed, onRun, onToggle, onEdit, onDelete, onDisarm, onRetry } = props;
  const retrying = task.status === 'active' && task.nextAttemptAt !== undefined;
  return (
    <div className="dsh-invest-schedule-detail" data-testid="schedule-detail">
      <header className="dsh-invest-schedule-detail-head">
        <h2 className="dsh-invest-schedule-detail-title">{task.title}</h2>
        <span className="dsh-invest-schedule-badge" data-tone={retrying ? 'warn' : toneOf(task.status)}>
          {retrying ? t('status.retrying') : statusLabel(task.status, t)}
        </span>
      </header>

      <section className="dsh-invest-schedule-next" data-testid="schedule-next">
        <span className="dsh-invest-schedule-next-label">{t('detail.next')}</span>
        {task.nextAt === undefined ? (
          <span className="dsh-invest-schedule-next-off">{t('row.noNext')}</span>
        ) : (
          <>
            <span className="dsh-invest-schedule-next-clock">{clockOf(task.nextAt, locale)}</span>
            <span className="dsh-invest-schedule-next-day">{dayOf(task.nextAt, now, locale, t)}</span>
          </>
        )}
      </section>

      {task.rule !== undefined && task.rule.kind !== 'cron' && task.rule.kind !== 'rrule' ? (
        <p className="dsh-invest-schedule-rule" data-testid="schedule-rule">
          {timingText(task.timing, task.rule, locale, t)}
        </p>
      ) : task.timing.kind === 'cron' ? (
        <p className="dsh-invest-schedule-rule" data-testid="schedule-rule">
          <code>{task.timing.expression}</code>
          <span>{task.timing.timeZone}</span>
        </p>
      ) : (
        <pre className="dsh-invest-schedule-rule" data-testid="schedule-rule">{timingText(task.timing, task.rule, locale, t)}</pre>
      )}

      <div className="dsh-invest-schedule-fields">
        <Field label={t('detail.handler')} value={handlerLabel(t, task.handler)} />
        <Field label={t('detail.workspace')} value={task.workspace} mono />
        <Field label={t('detail.last')} value={lastLabel(task, locale, t)} />
        {task.lastResult?.error !== undefined && (
          <Field label={t('detail.error')} value={task.lastResult.error} />
        )}
        <Field label={t('detail.created')} value={formatDateTime(task.createdAt, locale)} />
        <Field label={t('detail.updated')} value={formatDateTime(task.updatedAt, locale)} />
        {disabledText(task, t) !== undefined && (
          <Field label={t('status.disabled')} value={disabledText(task, t) ?? ''} />
        )}
      </div>

      <div className="dsh-invest-schedule-actions">
        <button
          type="button"
          className="dsh-invest-schedule-button"
          data-variant="primary"
          disabled={busy === `run:${task.id}`}
          onClick={onRun}
        >{busy === `run:${task.id}` ? t('action.running') : t('action.run')}</button>
        <button
          type="button"
          className="dsh-invest-schedule-button"
          disabled={busy === `pause:${task.id}` || busy === `resume:${task.id}`}
          onClick={onToggle}
        >{task.status === 'active' ? t('action.pause') : t('action.resume')}</button>
        <button type="button" className="dsh-invest-schedule-button" onClick={onEdit}>
          {t('action.edit')}
        </button>
        <button
          type="button"
          className="dsh-invest-schedule-button"
          data-variant="danger"
          disabled={busy === `delete:${task.id}`}
          onClick={onDelete}
          onBlur={onDisarm}
        >{deleteArmed ? t('action.confirmDelete') : t('action.delete')}</button>
      </div>

      <section className="dsh-invest-schedule-runs">
        <h3 className="dsh-invest-schedule-section-title">{t('detail.runs')}</h3>
        {error !== undefined ? (
          <p className="dsh-invest-schedule-muted">
            {error}
            <button type="button" className="dsh-invest-schedule-link" onClick={onRetry}>{t('action.retry')}</button>
          </p>
        ) : runs.length === 0 ? (
          <p className="dsh-invest-schedule-muted">{t('detail.none')}</p>
        ) : (
          <ol className="dsh-invest-schedule-run-list">
            {runs.map((run) => (
              <li key={run.id} className="dsh-invest-schedule-run" data-ok={run.ok}>
                <span className="dsh-invest-schedule-run-mark" aria-hidden="true" />
                <span className="dsh-invest-schedule-run-when">{formatDateTime(run.startedAt, locale)}</span>
                <span className="dsh-invest-schedule-run-trigger">{t(`trigger.${run.trigger}`)}</span>
                <span className="dsh-invest-schedule-run-duration">{String(run.durationMs)}ms</span>
                <span className="dsh-invest-schedule-run-result">
                  {run.ok ? t('result.ok') : t('result.failed')}
                </span>
                {run.error !== undefined && <span className="dsh-invest-schedule-run-error">{run.error}</span>}
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

/** 新建/编辑表单。 */
function DraftForm(props: {
  readonly draft: Draft;
  readonly handlers: readonly string[];
  readonly busy: boolean;
  readonly error?: string;
  readonly t: Translate;
  onPatch(patch: Partial<Draft>): void;
  onSave(): void;
  onCancel(): void;
}): ReactElement {
  const { draft, handlers, busy, error, t, onPatch, onSave, onCancel } = props;
  const choices = [...new Set([draft.handler, ...handlers])].filter((id) => id !== '');
  return (
    <div className="dsh-invest-schedule-form" data-testid="schedule-form">
      <h2 className="dsh-invest-schedule-detail-title">
        {draft.mode === 'new' ? t('form.new') : t('form.edit')}
      </h2>
      <label className="dsh-invest-schedule-form-row">
        <span className="dsh-invest-schedule-form-label">{t('form.title')}</span>
        <input
          className="dsh-invest-schedule-input"
          data-field="title"
          value={draft.title}
          maxLength={120}
          onChange={(event) => { onPatch({ title: event.target.value }); }}
        />
      </label>
      <div className="dsh-invest-schedule-form-row">
        <span className="dsh-invest-schedule-form-label">{t('form.handler')}</span>
        <div className="dsh-invest-schedule-chips" role="group" aria-label={t('form.handler')}>
          {choices.map((id) => (
            <button
              key={id}
              type="button"
              className="dsh-invest-schedule-chip"
              data-handler={id}
              aria-pressed={draft.handler === id}
              onClick={() => { onPatch({ handler: id }); }}
            >{handlerLabel(t, id)}</button>
          ))}
        </div>
      </div>
      <label className="dsh-invest-schedule-form-row">
        <span className="dsh-invest-schedule-form-label">{t('form.workspace')}</span>
        <input
          className="dsh-invest-schedule-input"
          data-field="workspace"
          value={draft.workspace}
          placeholder={t('form.workspace.placeholder')}
          disabled={draft.mode === 'edit'}
          onChange={(event) => { onPatch({ workspace: event.target.value }); }}
        />
      </label>
      <div className="dsh-invest-schedule-form-row">
        <span className="dsh-invest-schedule-form-label">{t('form.timing')}</span>
        <div className="dsh-invest-schedule-chips" role="group" aria-label={t('form.timing')}>
          {(['daily', 'weekly', 'every', 'once', 'cron', 'rrule'] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              className="dsh-invest-schedule-chip"
              data-kind={kind}
              aria-pressed={draft.kind === kind}
              onClick={() => { onPatch({ kind }); }}
            >{t(`form.kind.${kind}`)}</button>
          ))}
        </div>
      </div>
      {(draft.kind === 'cron' || draft.kind === 'daily' || draft.kind === 'weekly') && (
        <label className="dsh-invest-schedule-form-row">
          <span className="dsh-invest-schedule-form-label">
            {draft.kind === 'cron' ? t('form.cron') : t('form.time')}
          </span>
          {draft.kind === 'cron' ? (
            <input
              className="dsh-invest-schedule-input dsh-invest-schedule-mono"
              data-field="expression"
              value={draft.expression}
              placeholder="20 9 * * 1-5"
              onChange={(event) => { onPatch({ expression: event.target.value }); }}
            />
          ) : (
            <input
              className="dsh-invest-schedule-input dsh-invest-schedule-mono"
              type="time"
              data-field="time"
              value={draft.time}
              onChange={(event) => { onPatch({ time: event.target.value }); }}
            />
          )}
        </label>
      )}
      {draft.kind === 'weekly' && (
        <div className="dsh-invest-schedule-form-row">
          <span className="dsh-invest-schedule-form-label">{t('form.weekdays')}</span>
          <div className="dsh-invest-schedule-chips" role="group" aria-label={t('form.weekdays')}>
            {[0, 1, 2, 3, 4, 5, 6].map((day) => {
              const pressed = draft.weekdays.includes(day);
              return (
                <button
                  key={day}
                  type="button"
                  className="dsh-invest-schedule-chip"
                  data-weekday={day}
                  aria-pressed={pressed}
                  onClick={() => {
                    onPatch({
                      weekdays: pressed
                        ? draft.weekdays.filter((one) => one !== day)
                        : [...draft.weekdays, day].sort((left, right) => left - right),
                    });
                  }}
                >{t(`weekday.${day}`)}</button>
              );
            })}
          </div>
        </div>
      )}
      {(draft.kind === 'cron' || draft.kind === 'daily' || draft.kind === 'weekly') && (
        <label className="dsh-invest-schedule-form-row">
          <span className="dsh-invest-schedule-form-label-row">
            <span className="dsh-invest-schedule-form-label">{t('form.zone')}</span>
            <button
              type="button"
              className="dsh-invest-schedule-link"
              onClick={() => { onPatch({ timeZone: systemZone() }); }}
            >{t('form.zone.system')}</button>
          </span>
          <input
            className="dsh-invest-schedule-input dsh-invest-schedule-mono"
            data-field="zone"
            value={draft.timeZone}
            placeholder="Asia/Shanghai"
            onChange={(event) => { onPatch({ timeZone: event.target.value }); }}
          />
        </label>
      )}
      {draft.kind === 'rrule' && (
        <label className="dsh-invest-schedule-form-row">
          <span className="dsh-invest-schedule-form-label">{t('form.rrule')}</span>
          <textarea
            className="dsh-invest-schedule-textarea"
            data-field="rrule"
            value={draft.rrule}
            placeholder={'DTSTART:20260101T090000Z\nRRULE:FREQ=DAILY'}
            onChange={(event) => { onPatch({ rrule: event.target.value }); }}
          />
        </label>
      )}
      {draft.kind === 'every' && (
        <label className="dsh-invest-schedule-form-row">
          <span className="dsh-invest-schedule-form-label">{t('form.every')}</span>
          <span className="dsh-invest-schedule-form-inline">
            <input
              className="dsh-invest-schedule-input dsh-invest-schedule-mono"
              type="number"
              min={1}
              max={1440}
              step={1}
              data-field="every"
              value={draft.everyMinutes}
              onChange={(event) => { onPatch({ everyMinutes: event.target.value }); }}
            />
            <span className="dsh-invest-schedule-unit">{t('form.minutes')}</span>
          </span>
        </label>
      )}
      {draft.kind === 'once' && (
        <label className="dsh-invest-schedule-form-row">
          <span className="dsh-invest-schedule-form-label">{t('form.once')}</span>
          <input
            className="dsh-invest-schedule-input dsh-invest-schedule-mono"
            type="datetime-local"
            data-field="once"
            value={draft.once}
            onChange={(event) => { onPatch({ once: event.target.value }); }}
          />
        </label>
      )}
      {error !== undefined && <p className="dsh-invest-schedule-form-error" role="alert">{error}</p>}
      <div className="dsh-invest-schedule-actions">
        <button
          type="button"
          className="dsh-invest-schedule-button"
          data-variant="primary"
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

/** 内置任务详情:只读;子项由声明方展开。 */
function DeclaredDetailPanel(props: {
  readonly summary: DeclaredScheduleSummary;
  readonly detail?: DeclaredScheduleDetail;
  readonly error?: string;
  readonly now: number;
  readonly locale: string | undefined;
  readonly t: Translate;
  onRetry(): void;
}): ReactElement {
  const { summary, detail, error, now, locale, t, onRetry } = props;
  return (
    <div className="dsh-invest-schedule-detail">
      <header className="dsh-invest-schedule-detail-head">
        <h2 className="dsh-invest-schedule-detail-title">{localized(summary.title, locale)}</h2>
        <span className="dsh-invest-schedule-badge" data-tone={declaredToneOf(summary.status)}>
          {declaredStatusLabel(summary.status, t)}
        </span>
      </header>
      <p className="dsh-invest-schedule-owner">
        {t('declared.owner', { owner: summary.owner })}
        <span>{t('declared.readonly')}</span>
      </p>

      <section className="dsh-invest-schedule-next">
        <span className="dsh-invest-schedule-next-label">{t('detail.next')}</span>
        {summary.nextAt === undefined ? (
          <span className="dsh-invest-schedule-next-off">{t('declared.noNext')}</span>
        ) : (
          <>
            <span className="dsh-invest-schedule-next-clock">{clockOf(summary.nextAt, locale)}</span>
            <span className="dsh-invest-schedule-next-day">{dayOf(summary.nextAt, now, locale, t)}</span>
          </>
        )}
      </section>

      <div className="dsh-invest-schedule-fields">
        <Field label={t('declared.cadence')} value={localized(summary.cadence, locale)} />
        <Field label={t('detail.last')} value={declaredLastLabel(summary.lastRun, locale, t)} />
        {summary.childrenCount !== undefined && (
          <Field label={t('declared.title')} value={t('declared.children', { count: summary.childrenCount })} />
        )}
      </div>

      <section className="dsh-invest-schedule-children">
        <h3 className="dsh-invest-schedule-section-title">
          {t('declared.children', { count: detail?.children.length ?? summary.childrenCount ?? 0 })}
        </h3>
        {error !== undefined ? (
          <p className="dsh-invest-schedule-muted">
            {t('declared.error', { message: error })}
            <button type="button" className="dsh-invest-schedule-link" onClick={onRetry}>{t('action.retry')}</button>
          </p>
        ) : detail === undefined ? (
          <p className="dsh-invest-schedule-muted">{t('entry.loading')}</p>
        ) : detail.children.length === 0 ? (
          <p className="dsh-invest-schedule-muted">{t('declared.empty')}</p>
        ) : (
          <ul className="dsh-invest-schedule-child-list">
            {detail.children.map((child) => (
              <li key={child.id} className="dsh-invest-schedule-child">
                <span className="dsh-invest-schedule-child-mark" data-tone={declaredToneOf(child.status)} aria-hidden="true" />
                <span className="dsh-invest-schedule-child-main">
                  <span className="dsh-invest-schedule-child-title">{localized(child.title, locale)}</span>
                  {(child.detail !== undefined || child.cadence !== undefined) && (
                    <span className="dsh-invest-schedule-child-meta">
                      {localized(child.detail ?? child.cadence, locale)}
                    </span>
                  )}
                </span>
                <span className="dsh-invest-schedule-child-when">
                  {child.nextAt === undefined
                    ? t('declared.noNext')
                    : `${clockOf(child.nextAt, locale)} ${dayOf(child.nextAt, now, locale, t)}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
