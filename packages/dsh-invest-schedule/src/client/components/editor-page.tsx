/**
 * 新建/编辑任务页(页面栈里的一页)。
 *
 * 表单从列表页挪到这里:新建与编辑共用一份,保存后回栈。时间规则先让用户挑
 * 「每天 / 每周 / 间隔 / 一次性」,再填那一类需要的字段;cron 与 RRULE 仍保留
 * 原文输入,高级用法不丢。
 *
 * @module dsh-invest-schedule/client/components/editor-page
 */

import { useCallback, useEffect, useState, useSyncExternalStore, type ReactElement } from 'react';
import { PageHeader } from 'dsh-invest/client';
import type { ScheduleRuleInput, ScheduleTaskView } from '../../shared/schedule.ts';
import type { PageRenderProps } from 'dsh-invest/client/service';
import type { ScheduleApi } from '../api.ts';
import { boundTranslate, handlerLabel, type LocaleSource, type Translate } from '../i18n.ts';
import type { ScheduleStore } from '../store.ts';

/** 编辑器入口参数:带 taskId 是编辑,否则新建;seed 来自推荐项。 */
export interface ScheduleEditorPageParams {
  readonly taskId?: string;
  readonly seed?: {
    readonly title: string;
    readonly handler: string;
    readonly expression: string;
  };
}

/** 编辑器注入。 */
export interface ScheduleEditorPageInjected {
  readonly store: ScheduleStore;
  readonly api: ScheduleApi;
  readonly localeSource: LocaleSource;
}

/** 编辑器 props。 */
export type ScheduleEditorPageProps = PageRenderProps<ScheduleEditorPageParams> & ScheduleEditorPageInjected;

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

/** 浏览器时区。 */
function systemZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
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

/** 空白草稿。 */
function blankDraft(workspace: string, seed?: ScheduleEditorPageParams['seed']): Draft {
  return {
    mode: 'new',
    title: seed?.title ?? '',
    handler: seed?.handler ?? 'executor.tick',
    kind: 'cron',
    expression: seed?.expression ?? '',
    timeZone: systemZone(),
    rrule: '',
    once: '',
    everyMinutes: '15',
    anchor: new Date().toISOString(),
    time: '09:00',
    weekdays: [1, 2, 3, 4, 5],
    workspace,
  };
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
    workspace: task.workspace ?? '',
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

/**
 * 编辑器页本体。
 * @param props - 页面栈 props 与注入的 store/api/语言面。
 * @returns 页面元素。
 */
export function ScheduleEditorPage(props: ScheduleEditorPageProps): ReactElement {
  const { store, api, localeSource, params, back, workspace } = props;
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const localeFace = useSyncExternalStore(localeSource.subscribe, localeSource.getSnapshot);
  const t = boundTranslate(localeFace);

  const task = params.taskId === undefined
    ? undefined
    : snapshot.tasks.find((one) => one.id === params.taskId);

  const [draft, setDraft] = useState<Draft | undefined>(
    params.taskId === undefined ? blankDraft('', params.seed) : undefined,
  );
  const [error, setError] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  // 编辑:任务比对目录晚到时补一次草稿;用户已经改过就不再覆盖。
  useEffect(() => {
    if (params.taskId === undefined || task === undefined) return;
    setDraft((current) => current ?? draftOf(task));
  }, [params.taskId, task]);

  const patch = useCallback((part: Partial<Draft>): void => {
    setDraft((current) => (current === undefined ? current : { ...current, ...part }));
    setError(undefined);
  }, []);

  const save = useCallback((): void => {
    if (draft === undefined) return;
    const timing = timingOf(draft);
    const title = draft.title.trim();
    const handler = draft.handler.trim();
    const workspacePath = draft.workspace.trim();
    if (title === '' || handler === '' || timing === undefined) {
      setError(t('form.invalid'));
      return;
    }
    setError(undefined);
    setBusy(true);
    if (draft.mode === 'new') {
      void api.create({ title, handler, ...(workspacePath === '' ? {} : { workspace: workspacePath }), payload: {}, timing }).then((result) => {
        setBusy(false);
        if (!result.ok) {
          setError(t('notice.error', { message: result.message }));
          return;
        }
        void store.refresh();
        back();
      });
      return;
    }
    if (draft.id === undefined) {
      setBusy(false);
      setError(t('form.invalid'));
      return;
    }
    void api.update(draft.id, { title, handler, timing, workspace: workspacePath === '' ? null : workspacePath }, draft.expectedUpdatedAt).then((result) => {
      setBusy(false);
      if (!result.ok) {
        setError(result.code === 'schedule_conflict'
          ? t('notice.conflict')
          : t('notice.error', { message: result.message }));
        if (result.code === 'schedule_conflict') void store.refresh();
        return;
      }
      void store.refresh();
      back();
    });
  }, [api, back, draft, store, t]);

  const missing = params.taskId !== undefined && snapshot.status !== 'loading' && task === undefined;

  return (
    <div className="dsh-invest-schedule-root dsh-invest-schedule-editor" data-testid="schedule-editor-page">
      <PageHeader
        title={params.taskId === undefined ? t('form.new') : t('form.edit')}
        back={back}
        t={props.t}
      />
      <div className="dsh-invest-schedule-body">
        {missing ? (
          <p className="dsh-invest-schedule-muted">{t('detail.missing')}</p>
        ) : draft === undefined ? (
          <p className="dsh-invest-schedule-muted">{t('entry.loading')}</p>
        ) : (
          <DraftForm
            draft={draft}
            currentWorkspace={workspace}
            handlers={snapshot.handlers.map((handler) => handler.id)}
            busy={busy}
            error={error}
            t={t}
            onPatch={patch}
            onSave={save}
            onCancel={back}
          />
        )}
      </div>
    </div>
  );
}

/** 新建/编辑表单。 */
function DraftForm(props: {
  readonly draft: Draft;
  readonly currentWorkspace?: string;
  readonly handlers: readonly string[];
  readonly busy: boolean;
  readonly error?: string;
  readonly t: Translate;
  onPatch(patch: Partial<Draft>): void;
  onSave(): void;
  onCancel(): void;
}): ReactElement {
  const { draft, currentWorkspace, handlers, busy, error, t, onPatch, onSave, onCancel } = props;
  const choices = [...new Set([draft.handler, ...handlers])].filter((id) => id !== '');
  return (
    <div className="dsh-invest-schedule-form" data-testid="schedule-form">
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
        <span className="dsh-invest-schedule-form-label-row">
          <span className="dsh-invest-schedule-form-label">{t('form.workspace')}</span>
          {currentWorkspace !== undefined && currentWorkspace !== '' && (
            <button
              type="button"
              className="dsh-invest-schedule-link"
              onClick={() => { onPatch({ workspace: currentWorkspace }); }}
            >{t('form.workspace.current')}</button>
          )}
        </span>
        <input
          className="dsh-invest-schedule-input"
          data-field="workspace"
          value={draft.workspace}
          placeholder={t('form.workspace.placeholder')}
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
