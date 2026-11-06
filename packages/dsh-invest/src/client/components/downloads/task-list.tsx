/**
 * 下载页的「按标的」任务卡列表。
 *
 * ### 一张卡 = 一个标的
 *
 * 卡片的形状由 `projectTasks` 决定（同 `(venue, marketType, symbol)` 的 Intent 聚合），
 * 组件只负责画与筛选，不重算状态与进度 —— 那样同一份事实会在两处得到两个答案。
 *
 * ### 排序与筛选
 *
 * 列表排序与 `projectTasks` 的聚合优先级**不是同一条规则**：聚合要回答「这些 Intent
 * 里哪个最该显示」，所以 paused 排最前；列表要回答「用户先该处理哪张卡」，所以
 * failed / blocked 在最前，done 垫底。两处混用会让「失败的卡」掉到列表末尾。
 *
 * 搜索与状态 chip 都只过滤**可见行**，不改数据；过滤后分页从头开始，否则用户改了
 * 条件会停在一个没有意义的「第 3 页」。
 *
 * ### 两段：进行中与已完成
 *
 * 只有 `state === 'done'` 进「已完成」段（**不**看 `finishedAt`：一张 done 卡也可能
 * 因为历史 Intent 没有结算而缺完成时间，但它确实已经不再需要用户处理）。
 *
 * 分页仍按合并后的顺序走：`done` 在 `STATE_ORDER` 里垫底，所以「先全部进行中、再
 * 全部已完成」本来就是同一个顺序，分页前缀不会把一段切成两截。
 *
 * ### 耗时
 *
 * 进行中的卡每秒重算一次（`useNow`）；已完成的卡用 `finishedAt` 定格，没有完成时间
 * 时才退回 `now`，那种卡只会在还有活的时候跟着走 —— 与页面轮询同一个取舍。
 *
 * ### 分页
 *
 * 一个 Intent 可能有 533 个标的，一次画 533 张卡会让面板卡住。每页 50，剩下的用
 * 「还有 N 个」按钮续；这是**渲染分页**，数据加载由页面按 cursor 翻页负责。
 *
 * @module dsh-invest/client/components/downloads/task-list
 */

import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { Search } from 'lucide-react';
import { Button, Input, Pill, Tag } from '@deepseek-ai/dsh-client-ui-primitives';
import type { IntentState, IntentView } from '../../downloads-api.ts';
import { displaySymbol, formatDuration, groupTasksByVenue, type TaskView, type VenueTaskView } from '../../downloads-workspace.ts';
import type { Translate } from '../../i18n.ts';

/** 每页渲染多少张卡。 */
const PAGE_SIZE = 50;

/**
 * 每秒推进一次的「此刻」。
 *
 * 只在还有进行中卡片时起节拍：已完成卡片的耗时是定格值，为一个全部完成、只剩阅读的
 * 列表每秒重渲染一次没有收益。`active` 从真变假时停表，`now` 停在最后一次 tick ——
 * 没有结算时间的旧 done 卡因此不会在闲时继续涨。
 *
 * @param active - 是否还有进行中的卡片。
 * @returns 当前毫秒时间戳。
 */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    // 先对齐一次：页面可能已挂起很久，第一条进行中的卡片不该拿一个旧时刻算耗时。
    setNow(Date.now());
    const timer = setInterval(() => { setNow(Date.now()); }, 1_000);
    return () => { clearInterval(timer); };
  }, [active]);
  return now;
}

/**
 * 列表的显示顺序（小的先）。
 *
 * failed / blocked 在前是因为它们需要用户动手；paused 跟在其后（用户自己停的，
 * 优先级低于需要处理的失败）；done 垫底。
 */
const STATE_ORDER: readonly IntentState[] = ['failed', 'blocked', 'paused', 'running', 'queued', 'live', 'done'];

/** 哪些状态给「暂停」。 */
const PAUSABLE: ReadonlySet<IntentState> = new Set(['running', 'queued', 'live']);
/** 哪些状态给「继续」。 */
const RESUMABLE: ReadonlySet<IntentState> = new Set(['paused']);
/** 哪些状态给「重试」：失败要能重试，受阻（数据源不可用/建索引）也要能重来一次。 */
const RETRYABLE: ReadonlySet<IntentState> = new Set(['failed', 'blocked']);

/** 任务列表入参。 */
export interface TaskListProps {
  readonly t: Translate;
  readonly tasks: readonly TaskView[];
  /** 只读实例：写按钮一律禁用（详情仍可点）。 */
  readonly readOnly: boolean;
  /** 卡片动作一次作用于这张卡的全部成员 Intent(页面顺序发写、只重读一次)。 */
  readonly onPause: (intentIds: readonly string[]) => void;
  readonly onResume: (intentIds: readonly string[]) => void;
  readonly onRetry: (intentIds: readonly string[]) => void;
  readonly onDetail: (taskId: string) => void;
  /** 空列表时的模板:打开新建表单并预填近 90 天(不是直接建任务)。 */
  readonly onNew: () => void;
  /**
   * 此刻能不能新建(非只读、市场表已读到)。
   *
   * 它和 `readOnly` 分开:卡片上的暂停/重试只受只读影响,而「新建」还取决于市场表
   * —— 拿一个空市场表开表单会把一次读失败说成「没有可用市场」。
   */
  readonly canCreate: boolean;
  /** 服务端还有下一页序列（首屏只拉了第一页 200 个标的）。 */
  readonly hasMore?: boolean;
  readonly loadingMore?: boolean;
  readonly onLoadMore?: () => void;
  /** 页面轮询测出的序列完成速率（序列/分钟），按 Intent id。 */
  readonly rates?: ReadonlyMap<string, number>;
  /** Intent 投影；大组用它的全量 seriesDone/Total，而不是首屏 200 行。 */
  readonly intents?: readonly IntentView[];
}

/** 一张卡的入参。 */
interface CardProps {
  readonly t: Translate;
  readonly task: TaskView;
  /** 进行中卡片的耗时跟着它走；已完成卡片只在缺 `finishedAt` 时才用它。 */
  readonly now: number;
  readonly readOnly: boolean;
  /** 卡片动作一次作用于这张卡的全部成员 Intent(页面顺序发写、只重读一次)。 */
  readonly onPause: (intentIds: readonly string[]) => void;
  readonly onResume: (intentIds: readonly string[]) => void;
  readonly onRetry: (intentIds: readonly string[]) => void;
  readonly onDetail: (taskId: string) => void;
}

/** 卡片的操作按钮里可见的那几个。 */
function actionsOf(state: IntentState): { readonly pause: boolean; readonly resume: boolean; readonly retry: boolean } {
  return {
    pause: PAUSABLE.has(state),
    resume: RESUMABLE.has(state),
    retry: RETRYABLE.has(state),
  };
}

/**
 * 任务列表。
 * @param props - 见 {@link TaskListProps}。
 * @returns 工具条 + 卡片 + 分页。
 */
export function TaskList({
  t, tasks, readOnly, onPause, onResume, onRetry, onDetail, onNew, canCreate,
  hasMore = false, loadingMore = false, onLoadMore, rates, intents = [],
}: TaskListProps): ReactElement {
  const [query, setQuery] = useState('');
  const [stateFilter, setStateFilter] = useState<'all' | IntentState>('all');
  const [shown, setShown] = useState(PAGE_SIZE);
  const needle = query.trim().toLowerCase();

  const activeTasks = useMemo(() => tasks.filter((task) => task.state !== 'done'), [tasks]);
  /*
   * chip 数按 Intent 投影数，而不是首屏任务卡数：一个 5224 标的的 Intent 首屏
   * 200 张卡可能都已 done，但整条任务仍 running，用任务卡数会出现 “All 0” 却有
   * 4 张进行中 venue 卡。没有 intents（纯组件调用）时才退回任务卡。
   */
  const counts = useMemo(() => {
    const map = new Map<IntentState, number>();
    const source = intents.length > 0 ? intents : tasks;
    for (const item of source) {
      if (item.state === 'done') continue;
      map.set(item.state, (map.get(item.state) ?? 0) + 1);
    }
    return map;
  }, [intents, tasks]);
  const activeCount = useMemo(
    () => (intents.length > 0 ? intents.filter((intent) => intent.state !== 'done').length : activeTasks.length),
    [intents, activeTasks.length],
  );

  const visible = useMemo(() => {
    const filtered = activeTasks.filter((task) =>
      (stateFilter === 'all' || task.state === stateFilter)
      && (needle === '' || displaySymbol(task.symbol).toLowerCase().includes(needle)
        || task.venue.toLowerCase().includes(needle)
        || task.marketType.toLowerCase().includes(needle)));
    return [...filtered].sort((left, right) =>
      STATE_ORDER.indexOf(left.state) - STATE_ORDER.indexOf(right.state)
      || (left.venue < right.venue ? -1 : left.venue > right.venue ? 1 : 0)
      || (left.marketType < right.marketType ? -1 : left.marketType > right.marketType ? 1 : 0)
      || (left.symbol < right.symbol ? -1 : left.symbol > right.symbol ? 1 : 0));
  }, [activeTasks, needle, stateFilter]);

  const memberTasks = useMemo(() => tasks.filter((task) =>
    (stateFilter === 'all' || task.state === stateFilter)
    && (needle === '' || displaySymbol(task.symbol).toLowerCase().includes(needle)
      || task.venue.toLowerCase().includes(needle)
      || task.marketType.toLowerCase().includes(needle))), [needle, stateFilter, tasks]);

  const visibleIntents = useMemo(() => intents.filter((intent) =>
    intent.state !== 'done'
    && (stateFilter === 'all' || intent.state === stateFilter)
    && (needle === '' || intent.venue.toLowerCase().includes(needle)
      || intent.marketType.toLowerCase().includes(needle)
      || intent.selector.symbols.some((symbol) => displaySymbol(symbol).toLowerCase().includes(needle)))),
  [intents, needle, stateFilter]);
  /*
   * 成员用**全部已加载任务**，不只 active：大组首屏 200 个标的可能都已 done，
   * 只传 active 会让「展开标的」永远空。组状态仍由 Intent 投影决定。
   */
  const groups = useMemo(
    () => groupTasksByVenue(memberTasks, visibleIntents).filter((group) => group.state !== 'done'),
    [memberTasks, visibleIntents],
  );
  /*
   * 进行中 venue 的成员 already 在展开区里；同一张 done 卡不能再出现在
   * 「已完成」折叠区（DOM 里会重复，用户展开也会看到两份）。
   */
  const completedTasks = useMemo(() => {
    const rendered = new Set(groups.flatMap((group) => group.tasks.map((task) => task.taskId)));
    return tasks.filter((task) => task.state === 'done' && !rendered.has(task.taskId));
  }, [groups, tasks]);
  const now = useNow(groups.length > 0);

  if (tasks.length === 0) {
    return (
      <section className="dsh-invest-downloads-tasks" data-testid="downloads-task-list">
        <div className="dsh-invest-downloads-empty" data-testid="downloads-task-empty">
          <p className="dsh-invest-downloads-empty-title">{t('downloads.empty.title')}</p>
          <p className="dsh-invest-downloads-empty-body">{t('downloads.empty.body')}</p>
          <Button
            variant="primary"
            size="sm"
            data-action="template-90d"
            disabled={readOnly || !canCreate}
            onClick={onNew}
          >
            {t('downloads.empty.cta')}
          </Button>
        </div>
      </section>
    );
  }

  /** 改筛选条件时分页回到第一页（否则会停在一个没有意义的页码上）。 */
  const restart = (): void => { setShown(PAGE_SIZE); };

  const page = groups.slice(0, shown);
  const remaining = groups.length - page.length;
  const cardsOf = (slice: readonly TaskView[]): ReactElement => (
    <ul className="dsh-invest-downloads-cards">
      {slice.map((task) => (
        <TaskCard
          key={task.taskId}
          t={t}
          task={task}
          now={now}
          readOnly={readOnly}
          onPause={onPause}
          onResume={onResume}
          onRetry={onRetry}
          onDetail={onDetail}
        />
      ))}
    </ul>
  );

  return (
    <section className="dsh-invest-downloads-tasks" data-testid="downloads-task-list">
      <div className="dsh-invest-downloads-toolbar">
        <Input
          type="search"
          className="dsh-invest-downloads-search"
          icon={<Search size={12} aria-hidden="true" />}
          data-testid="downloads-task-search"
          aria-label={t('downloads.search')}
          placeholder={t('downloads.search')}
          value={query}
          onChange={(event) => { setQuery(event.target.value); restart(); }}
        />
        <div className="dsh-invest-downloads-chips" role="group" aria-label={t('downloads.filter')}>
          <Pill
            active={stateFilter === 'all'}
            data-action="chip-all"
            aria-pressed={stateFilter === 'all'}
            onClick={() => { setStateFilter('all'); restart(); }}
          >
            {t('downloads.filter.all')} {activeCount}
          </Pill>
          {STATE_ORDER.filter((state) => state !== 'done').map((state) => {
            const count = counts.get(state) ?? 0;
            if (count === 0) return null;
            return (
              <Pill
                key={state}
                active={stateFilter === state}
                data-action={`chip-${state}`}
                data-state={state}
                aria-pressed={stateFilter === state}
                onClick={() => { setStateFilter(state); restart(); }}
              >
                {t(`downloads.state.${state}`)} {count}
              </Pill>
            );
          })}
        </div>
      </div>
      {groups.length === 0 ? (
        completedTasks.length > 0 && activeTasks.length === 0
          ? <p className="dsh-invest-downloads-empty-body" data-testid="downloads-all-done">{t('downloads.allDone')}</p>
          : <p className="dsh-invest-downloads-empty-body" data-testid="downloads-task-nomatch">{t('downloads.noMatch')}</p>
      ) : (
        <ul className="dsh-invest-downloads-venues" data-testid="downloads-venue-list">
          {page.map((group) => (
            <VenueCard
              key={group.groupId}
              t={t}
              group={group}
              now={now}
              readOnly={readOnly}
              onPause={onPause}
              onResume={onResume}
              onRetry={onRetry}
              onDetail={onDetail}
              rates={rates}
            />
          ))}
        </ul>
      )}
      {remaining > 0 ? (
        <Button
          variant="outline"
          size="sm"
          data-action="more"
          onClick={() => { setShown((current) => current + PAGE_SIZE); }}
        >
          {t('downloads.more', { count: remaining })}
        </Button>
      ) : hasMore && onLoadMore !== undefined ? (
        <Button
          variant="outline"
          size="sm"
          data-action="more-server"
          disabled={loadingMore}
          onClick={onLoadMore}
        >
          {loadingMore ? t('downloads.loading') : t('downloads.moreServer')}
        </Button>
      ) : null}
      {completedTasks.length === 0 ? null : (
        <details className="dsh-invest-downloads-completed" data-testid="downloads-task-settled">
          <summary>{t('downloads.task.settled', { count: completedTasks.length })}</summary>
          {cardsOf(completedTasks.slice(0, PAGE_SIZE))}
        </details>
      )}
    </section>
  );

}

/** 一个 venue 的聚合卡：默认收起，展开才画成员标的。 */
interface VenueCardProps {
  readonly t: Translate;
  readonly group: VenueTaskView;
  readonly now: number;
  readonly readOnly: boolean;
  readonly onPause: (intentIds: readonly string[]) => void;
  readonly onResume: (intentIds: readonly string[]) => void;
  readonly onRetry: (intentIds: readonly string[]) => void;
  readonly onDetail: (taskId: string) => void;
  readonly rates?: ReadonlyMap<string, number>;
}

function VenueCard({
  t, group, now, readOnly, onPause, onResume, onRetry, onDetail, rates,
}: VenueCardProps): ReactElement {
  // 小组默认展开；全市场那种 5000 标的的组默认收起，只留一张 venue 卡。
  const [open, setOpen] = useState(group.tasks.length <= PAGE_SIZE);
  const [shown, setShown] = useState(PAGE_SIZE);
  useEffect(() => {
    // 搜索/筛选把组缩到一屏时自动展开；大组仍保持收起。
    if (group.tasks.length <= PAGE_SIZE) setOpen(true);
  }, [group.tasks.length]);
  const actions = actionsOf(group.state);
  const speed = group.intentIds.reduce((sum, id) => sum + (rates?.get(id) ?? 0), 0);
  const lastAge = group.lastAttempt === undefined ? undefined : Math.max(0, now - group.lastAttempt.at);
  const children = group.tasks.slice(0, shown);
  const hiddenChildren = group.tasks.length - children.length;
  return (
    <li className="dsh-invest-downloads-venue" data-venue={group.venue} data-state={group.state}>
      <div className="dsh-invest-downloads-venue-head">
        <button
          type="button"
          className="dsh-invest-downloads-venue-title"
          data-action="venue-toggle"
          aria-expanded={open}
          onClick={() => { setOpen((value) => !value); }}
        >
          <span className="dsh-invest-downloads-venue-name">{group.venue}</span>
          <span className="dsh-invest-downloads-venue-sub">{group.marketTypes.join(' / ')}</span>
        </button>
        <Tag tone={tagToneOf(group.state)} className="dsh-invest-downloads-state">
          {t(`downloads.state.${group.state}`)}
        </Tag>
      </div>
      <p className="dsh-invest-downloads-venue-counts">
        {t('downloads.group.counts', { symbols: group.symbolCount, active: group.activeTasks.length > 0 ? group.activeTasks.length : group.intentIds.length })}
        {' · '}
        {speed > 0
          ? t('downloads.group.speed', { rate: String(Math.max(1, Math.round(speed))) })
          : t('downloads.group.measuring')}
        {lastAge === undefined ? '' : ` · ${t('downloads.group.recent', { duration: formatDuration(lastAge) })}`}
      </p>
      {group.state === 'blocked' && group.reason !== undefined ? (
        <p className="dsh-invest-downloads-reason" data-reason={group.reason}>{t(`downloads.reason.${group.reason}`)}</p>
      ) : null}
      <div
        className="dsh-invest-downloads-progress"
        role="progressbar"
        aria-valuenow={group.coveragePct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={t('downloads.series', { done: group.seriesDone, total: group.seriesTotal })}
      >
        <span className="dsh-invest-downloads-progress-fill" style={{ width: `${Math.max(0, Math.min(100, group.coveragePct))}%` }} />
      </div>
      <div className="dsh-invest-downloads-card-foot">
        <span className="dsh-invest-downloads-pct">{group.coveragePct}%</span>
        <span className="dsh-invest-downloads-series">
          {t('downloads.series', { done: group.seriesDone, total: group.seriesTotal })}
        </span>
        <span className="dsh-invest-downloads-actions">
          {actions.pause ? (
            <Button variant="outline" size="sm" disabled={readOnly} data-action="venue-pause" onClick={() => { onPause(group.intentIds); }}>
              {t('downloads.pause')}
            </Button>
          ) : null}
          {actions.resume ? (
            <Button variant="outline" size="sm" disabled={readOnly} data-action="venue-resume" onClick={() => { onResume(group.intentIds); }}>
              {t('downloads.resume')}
            </Button>
          ) : null}
          {actions.retry ? (
            <Button variant="outline" size="sm" disabled={readOnly} data-action="venue-retry" onClick={() => { onRetry(group.intentIds); }}>
              {t('downloads.retry')}
            </Button>
          ) : null}
          <Button variant="outline" size="sm" data-action="venue-members" onClick={() => { setOpen((value) => !value); }}>
            {open ? t('downloads.group.collapse') : t('downloads.group.expand')}
          </Button>
        </span>
      </div>
      {open ? (
        <div className="dsh-invest-downloads-venue-members" data-testid="downloads-venue-members">
          <ul className="dsh-invest-downloads-cards">
            {children.map((task) => (
              <TaskCard
                key={task.taskId}
                t={t}
                task={task}
                now={now}
                readOnly={readOnly}
                onPause={onPause}
                onResume={onResume}
                onRetry={onRetry}
                onDetail={onDetail}
              />
            ))}
          </ul>
          {hiddenChildren <= 0 ? null : (
            <Button
              variant="outline"
              size="sm"
              data-action="venue-more"
              onClick={() => { setShown((current) => current + PAGE_SIZE); }}
            >
              {t('downloads.group.more', { count: hiddenChildren })}
            </Button>
          )}
        </div>
      ) : null}
    </li>
  );
}

function tagToneOf(state: IntentState): 'danger' | 'warning' | 'info' | 'success' | 'neutral' {
  if (state === 'failed') return 'danger';
  if (state === 'blocked' || state === 'paused') return 'warning';
  if (state === 'running' || state === 'queued') return 'info';
  if (state === 'live') return 'success';
  return 'neutral';
}

/**
 * 一张标的任务卡。
 * @param props - 见 {@link CardProps}。
 * @returns 卡片。
 */
function TaskCard({ t, task, now, readOnly, onPause, onResume, onRetry, onDetail }: CardProps): ReactElement {
  const actions = actionsOf(task.state);
  /*
   * done 卡必须有 finishedAt 才画耗时：没有结算事实的历史卡不能拿 now 冒充「总耗时」，
   * 否则只要还有别的活卡在走，这个数字就会一直涨。进行中的卡本来就该每秒涨。
   */
  const elapsed = task.state === 'done' && task.finishedAt === undefined
    ? '—'
    : formatDuration((task.finishedAt ?? now) - task.startedAt);
  return (
    <li className="dsh-invest-downloads-card" data-task-id={task.taskId} data-state={task.state}>
      <div className="dsh-invest-downloads-card-head">
        <button
          type="button"
          className="dsh-invest-downloads-symbol"
          data-action="card-detail"
          title={t('downloads.detail')}
          onClick={() => { onDetail(task.taskId); }}
        >
          {displaySymbol(task.symbol)}
        </button>
        <Tag tone={tagToneOf(task.state)} className="dsh-invest-downloads-state">
          {t(`downloads.state.${task.state}`)}
        </Tag>
      </div>
      <div className="dsh-invest-downloads-card-sub">
        <span>{task.venue} · {task.marketType}</span>
        {task.tfs.length === 0 ? null : <span>{task.tfs.join(' ')}</span>}
      </div>
      {/* blocked 必须说原因:画成「排队中」会让用户一直等一个不会动的任务。 */}
      {task.state === 'blocked' && task.reason !== undefined ? (
        <p className="dsh-invest-downloads-reason" data-reason={task.reason}>{t(`downloads.reason.${task.reason}`)}</p>
      ) : null}
      <div
        className="dsh-invest-downloads-progress"
        role="progressbar"
        aria-valuenow={task.coveragePct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={t('downloads.series', { done: task.seriesDone, total: task.seriesTotal })}
      >
        <span className="dsh-invest-downloads-progress-fill" style={{ width: `${Math.max(0, Math.min(100, task.coveragePct))}%` }} />
      </div>
      {/* 终止原因/最近一次尝试原样透传：它是数据源说的话，改写成一句「同步失败」会丢诊断信息。 */}
      {task.detail === undefined ? null : (
        <p className="dsh-invest-downloads-card-detail" data-testid="downloads-card-detail">{task.detail}</p>
      )}
      <div className="dsh-invest-downloads-card-foot">
        <span className="dsh-invest-downloads-pct">{task.coveragePct}%</span>
        <span className="dsh-invest-downloads-series">
          {t('downloads.series', { done: task.seriesDone, total: task.seriesTotal })}
        </span>
        <span className="dsh-invest-downloads-elapsed" data-testid="downloads-card-duration">
          {t('downloads.task.elapsed', { duration: elapsed })}
        </span>
        <span className="dsh-invest-downloads-actions">
          {/* 写入口一次作用于这张卡的全部成员 Intent:卡是标的口径,单点一条会留下半张卡在动。 */}
          {actions.pause ? (
            <Button
              variant="outline"
              size="sm"
              data-action="pause"
              disabled={readOnly}
              onClick={() => { onPause(task.intentIds); }}
            >
              {t('downloads.pause')}
            </Button>
          ) : null}
          {actions.resume ? (
            <Button
              variant="outline"
              size="sm"
              data-action="resume"
              disabled={readOnly}
              onClick={() => { onResume(task.intentIds); }}
            >
              {t('downloads.resume')}
            </Button>
          ) : null}
          {actions.retry ? (
            <Button
              variant="outline"
              size="sm"
              data-action="retry"
              disabled={readOnly}
              onClick={() => { onRetry(task.intentIds); }}
            >
              {t('downloads.retry')}
            </Button>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            data-action="detail"
            onClick={() => { onDetail(task.taskId); }}
          >
            {t('downloads.detail')}
          </Button>
        </span>
      </div>
    </li>
  );
}
