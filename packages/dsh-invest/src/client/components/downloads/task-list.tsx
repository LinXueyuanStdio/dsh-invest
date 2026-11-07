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
import { createPortal } from 'react-dom';
import { Search } from 'lucide-react';
import { Button, Input, Pill, Tag } from '@deepseek-ai/dsh-client-ui-primitives';
import type { IntentState, IntentView } from '../../downloads-api.ts';
import { displaySymbol, formatDuration, groupTasksByVenue, type TaskView, type VenueTaskView } from '../../downloads-workspace.ts';
import type { Translate } from '../../i18n.ts';

/** 每页渲染多少张卡。 */
const PAGE_SIZE = 50;
/** 主列表的市场卡分页大小；与标的抽屉的 50 分开。 */
const MARKET_PAGE_SIZE = 10;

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
  /** 从市场详情跳到覆盖明细（按 venue/market 聚焦）。 */
  readonly onOpenCoverage?: (market: { readonly venue: string; readonly marketType: string }) => void;
  /** 从市场详情跳到存储/文件路径（按 venue/market 聚焦）。 */
  readonly onOpenStorage?: (market: { readonly venue: string; readonly marketType: string }) => void;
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
  onOpenCoverage, onOpenStorage,
}: TaskListProps): ReactElement {
  const [query, setQuery] = useState('');
  const [stateFilter, setStateFilter] = useState<'all' | IntentState>('all');
  const [pageIndex, setPageIndex] = useState(0);
  const [membersGroupId, setMembersGroupId] = useState<string | undefined>(undefined);
  const needle = query.trim().toLowerCase();

  /*
   * 统计单位是市场任务（group），不是标的卡，也不是当前加载的任务页。
   * allGroups 用全部 Intent（含 done）；筛选只影响下面画哪些卡，不影响 chip 数。
   */
  const memberTasksAll = useMemo(() => tasks.filter((task) =>
    needle === '' || displaySymbol(task.symbol).toLowerCase().includes(needle)
    || task.venue.toLowerCase().includes(needle)
    || task.marketType.toLowerCase().includes(needle)), [needle, tasks]);
  const allGroups = useMemo(() => groupTasksByVenue(memberTasksAll, intents), [memberTasksAll, intents]);
  const counts = useMemo(() => {
    const map = new Map<IntentState, number>();
    for (const group of allGroups) map.set(group.state, (map.get(group.state) ?? 0) + 1);
    return map;
  }, [allGroups]);
  const allCount = allGroups.length;
  const doneCount = allGroups.filter((group) => group.state === 'done').length;

  const visibleIntents = useMemo(() => intents.filter((intent) =>
    (stateFilter === 'all' || intent.state === stateFilter)
    && (needle === '' || intent.venue.toLowerCase().includes(needle)
      || intent.marketType.toLowerCase().includes(needle)
      || intent.selector.symbols.some((symbol) => displaySymbol(symbol).toLowerCase().includes(needle)))),
  [intents, needle, stateFilter]);
  const memberTasks = useMemo(() => tasks.filter((task) =>
    (stateFilter === 'all' || task.state === stateFilter)
    && (needle === '' || displaySymbol(task.symbol).toLowerCase().includes(needle)
      || task.venue.toLowerCase().includes(needle)
      || task.marketType.toLowerCase().includes(needle))), [needle, stateFilter, tasks]);
  const groups = useMemo(
    () => groupTasksByVenue(memberTasks, visibleIntents).filter((group) => group.state !== 'done'),
    [memberTasks, visibleIntents],
  );
  const doneGroups = useMemo(
    () => allGroups.filter((group) => group.state === 'done' && (stateFilter === 'all' || stateFilter === 'done')),
    [allGroups, stateFilter],
  );
  // 抽屉只存 groupId；读到新事实后按 id 重新取当前组，不能冻结打开时的快照。
  const membersGroup = membersGroupId === undefined
    ? undefined
    : allGroups.find((group) => group.groupId === membersGroupId);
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
  const restart = (): void => { setPageIndex(0); };

  const pageCount = Math.max(1, Math.ceil(groups.length / MARKET_PAGE_SIZE));
  const currentPage = Math.min(pageIndex, pageCount - 1);
  const page = groups.slice(currentPage * MARKET_PAGE_SIZE, (currentPage + 1) * MARKET_PAGE_SIZE);
  const totalSymbols = allGroups.reduce((sum, group) => sum + group.symbolCount, 0);
  const totalSeries = allGroups.reduce((sum, group) => sum + group.seriesTotal, 0);
  const totalDone = allGroups.reduce((sum, group) => sum + group.seriesDone, 0);
  const overallPct = totalSeries === 0 ? 0 : Math.floor((totalDone / totalSeries) * 100);
  const runningCount = allGroups.filter((group) => group.state !== 'done').length;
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
      <div className="dsh-invest-downloads-summary" data-testid="downloads-task-summary">
        <div className="dsh-invest-downloads-summary-head">
          <div>
            <p className="dsh-invest-downloads-summary-eyebrow">{t('downloads.title')}</p>
            <h2>{t('downloads.summary.title')}</h2>
            <p className="dsh-invest-downloads-summary-line">{t('downloads.summary.line', {
              running: String(runningCount),
              done: String(doneCount),
              symbols: totalSymbols.toLocaleString(),
            })}</p>
          </div>
          <div className="dsh-invest-downloads-summary-pct">
            <strong>{overallPct}%</strong>
            <span>{t('downloads.summary.coverage')}</span>
          </div>
        </div>
        <div className="dsh-invest-downloads-summary-bar" aria-hidden="true">
          <span style={{ width: `${overallPct}%` }} />
        </div>
        <div className="dsh-invest-downloads-summary-stats">
          <div><span>{t('downloads.summary.running')}</span><strong>{runningCount} <small>{t('downloads.summary.markets')}</small></strong></div>
          <div><span>{t('downloads.summary.done')}</span><strong>{doneCount} <small>{t('downloads.summary.markets')}</small></strong></div>
          <div><span>{t('downloads.summary.symbols')}</span><strong>{totalSymbols.toLocaleString()}</strong></div>
          <div><span>{t('downloads.summary.markets')}</span><strong>{allGroups.length}</strong></div>
        </div>
      </div>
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
            {t('downloads.filter.all')} {allCount}
          </Pill>
          {STATE_ORDER.map((state) => {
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
        doneCount > 0 && stateFilter !== 'done'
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
              onOpenMembers={(group) => { setMembersGroupId(group.groupId); }}
              rates={rates}
            />
          ))}
        </ul>
      )}
      {groups.length === 0 || pageCount <= 1 ? null : (
        <nav className="dsh-invest-downloads-pagination" aria-label={t('downloads.pagination.page', { page: String(currentPage + 1), total: String(pageCount) })} data-testid="downloads-task-pagination">
          <Button variant="outline" size="sm" data-action="page-prev" disabled={currentPage === 0} onClick={() => { setPageIndex((value) => Math.max(0, value - 1)); }}>
            {t('downloads.pagination.prev')}
          </Button>
          <span className="dsh-invest-downloads-pagination-text">{t('downloads.pagination.page', { page: String(currentPage + 1), total: String(pageCount) })}</span>
          {Array.from({ length: pageCount }, (_, index) => index).map((index) => (
            <button
              key={index}
              type="button"
              className="dsh-invest-downloads-page-number"
              data-action={`page-${index + 1}`}
              aria-current={index === currentPage ? 'page' : undefined}
              onClick={() => { setPageIndex(index); }}
            >
              {index + 1}
            </button>
          ))}
          <Button variant="outline" size="sm" data-action="page-next" disabled={currentPage >= pageCount - 1} onClick={() => { setPageIndex((value) => Math.min(pageCount - 1, value + 1)); }}>
            {t('downloads.pagination.next')}
          </Button>
        </nav>
      )}
      {doneGroups.length === 0 ? null : (
        <details className="dsh-invest-downloads-completed" data-testid="downloads-task-settled">
          <summary>{t('downloads.task.settled', { count: doneGroups.length })}</summary>
          <ul className="dsh-invest-downloads-venues">
            {doneGroups.map((group) => (
              <DoneVenueRow key={group.groupId} t={t} group={group} onOpenMembers={(item) => { setMembersGroupId(item.groupId); }} onDetail={onDetail} />
            ))}
          </ul>
        </details>
      )}
      {membersGroup === undefined ? null : (
        <VenueMembersDrawer
          t={t}
          group={membersGroup}
          now={now}
          readOnly={readOnly}
          onClose={() => { setMembersGroupId(undefined); }}
          onPause={onPause}
          onResume={onResume}
          onRetry={onRetry}
          onDetail={onDetail}
          onLoadMore={onLoadMore}
          hasMore={hasMore}
          loadingMore={loadingMore}
          {...(onOpenCoverage === undefined ? {} : { onOpenCoverage })}
          {...(onOpenStorage === undefined ? {} : { onOpenStorage })}
        />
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
  readonly onOpenMembers: (group: VenueTaskView) => void;
}

function VenueCard({
  t, group, now, readOnly, onPause, onResume, onRetry, onOpenMembers,
}: VenueCardProps): ReactElement {
  const actions = actionsOf(group.state);
  const speed = group.attemptsPerMinute;
  const lastAge = group.lastAttempt === undefined ? undefined : Math.max(0, now - group.lastAttempt.at);
  const remaining = Math.max(0, group.seriesTotal - group.seriesDone);
  const etaMs = speed > 0 && remaining > 0 ? (remaining / speed) * 60_000 : undefined;
  return (
    <li className="dsh-invest-downloads-venue" data-venue={group.venue} data-state={group.state}>
      <div className="dsh-invest-downloads-venue-head">
        <span className="dsh-invest-downloads-venue-mark" aria-hidden="true">{group.venue.slice(0, 1).toUpperCase()}</span>
        <div className="dsh-invest-downloads-venue-identity">
          <div className="dsh-invest-downloads-venue-title">
            <span className="dsh-invest-downloads-venue-name">{group.venue}</span>
            <span className="dsh-invest-downloads-venue-sub">{group.marketTypes.join(' / ')}</span>
          </div>
          <p className="dsh-invest-downloads-venue-counts">
            {t('downloads.group.counts', { symbols: group.symbolCount, active: group.intentIds.length })}
          </p>
        </div>
        <Tag tone={tagToneOf(group.state)} className="dsh-invest-downloads-state">
          {t(`downloads.state.${group.state}`)}
        </Tag>
      </div>
      {group.state === 'blocked' && group.reason !== undefined ? (
        <p className="dsh-invest-downloads-reason" data-reason={group.reason}>{t(`downloads.reason.${group.reason}`)}</p>
      ) : null}
      <div className="dsh-invest-downloads-venue-progress">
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
        <span className="dsh-invest-downloads-pct">{group.coveragePct}%</span>
      </div>
      <div className="dsh-invest-downloads-venue-metrics">
        <span><b>{group.seriesDone.toLocaleString()}</b> / {group.seriesTotal.toLocaleString()} {t('downloads.group.seriesUnit')}</span>
        {speed > 0 ? <span><b>{Math.round(speed)}</b> {t('downloads.group.speedUnit')}</span> : null}
        {etaMs === undefined ? null : <span>{t('downloads.group.eta', { duration: formatDuration(etaMs) })}</span>}
        {lastAge === undefined ? null : <span>{t('downloads.group.recent', { duration: formatDuration(lastAge) })}</span>}
      </div>
      <div className="dsh-invest-downloads-card-foot">
        <span className="dsh-invest-downloads-venue-hint">{group.detail ?? t('downloads.group.aggregate')}</span>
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
          <Button variant="outline" size="sm" data-action="venue-members" onClick={() => { onOpenMembers(group); }}>
            {t('downloads.group.expand')}
          </Button>
        </span>
      </div>
    </li>
  );
}

/** 已完成市场：只画市场行，不把成员标的铺进主列表。 */
function DoneVenueRow({ t, group, onOpenMembers, onDetail }: {
  readonly t: Translate;
  readonly group: VenueTaskView;
  readonly onOpenMembers: (group: VenueTaskView) => void;
  readonly onDetail: (taskId: string) => void;
}): ReactElement {
  return (
    <li className="dsh-invest-downloads-done-venue" data-venue={group.venue} data-state="done">
      <div className="dsh-invest-downloads-done-name">
        <strong>{group.venue}</strong>
        <span>{group.marketTypes.join(' / ')} · {group.symbolCount.toLocaleString()} 个标的</span>
      </div>
      <div className="dsh-invest-downloads-progress">
        <span className="dsh-invest-downloads-progress-fill" style={{ width: `${group.coveragePct}%` }} />
      </div>
      <span className="dsh-invest-downloads-pct">{group.coveragePct}%</span>
      <Tag tone="success" className="dsh-invest-downloads-state">{t('downloads.state.done')}</Tag>
      <Button size="sm" variant="outline" data-action="done-detail" disabled={group.tasks.length === 0} onClick={() => {
        const task = group.tasks[0];
        if (task !== undefined) onDetail(task.taskId);
      }}>
        {t('downloads.detail.open')}
      </Button>
      <Button size="sm" variant="outline" data-action="venue-members" onClick={() => { onOpenMembers(group); }}>
        {t('downloads.group.expand')}
      </Button>
    </li>
  );
}

interface VenueMembersDrawerProps {
  readonly t: Translate;
  readonly group: VenueTaskView;
  readonly now: number;
  readonly readOnly: boolean;
  readonly onClose: () => void;
  readonly onPause: (intentIds: readonly string[]) => void;
  readonly onResume: (intentIds: readonly string[]) => void;
  readonly onRetry: (intentIds: readonly string[]) => void;
  readonly onDetail: (taskId: string) => void;
  readonly onLoadMore?: () => void;
  readonly hasMore: boolean;
  readonly loadingMore: boolean;
  readonly onOpenCoverage?: (market: { readonly venue: string; readonly marketType: string }) => void;
  readonly onOpenStorage?: (market: { readonly venue: string; readonly marketType: string }) => void;
}

function VenueMembersDrawer({
  t, group, now, readOnly, onClose, onPause, onResume, onRetry, onDetail,
  onLoadMore, hasMore, loadingMore, onOpenCoverage, onOpenStorage,
}: VenueMembersDrawerProps): ReactElement {
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE_SIZE);
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); };
  }, [onClose]);
  const needle = query.trim().toLowerCase();
  const rows = group.tasks.filter((task) => needle === ''
    || displaySymbol(task.symbol).toLowerCase().includes(needle));
  const page = rows.slice(0, shown);
  const more = rows.length - page.length;
  return createPortal(
    <div className="dsh-invest-downloads-drawer-backdrop" onClick={onClose}>
      <aside className="dsh-invest-downloads-drawer" role="dialog" aria-modal="true"
        data-testid="downloads-venue-members" onClick={(event) => { event.stopPropagation(); }}>
        <div className="dsh-invest-downloads-drawer-head">
          <div>
            <h3>{group.venue} · {group.marketTypes.join(' / ')}</h3>
            <p>{t('downloads.group.memberSummary', { symbols: group.symbolCount, loaded: group.tasks.length })}</p>
          </div>
          <Button size="sm" variant="outline" data-action="venue-members-close" onClick={onClose}>
            {t('downloads.close')}
          </Button>
        </div>
        <div className="dsh-invest-downloads-drawer-stats">
          <div><span>{t('downloads.series', { done: group.seriesDone.toLocaleString(), total: group.seriesTotal.toLocaleString() })}</span><strong>{group.coveragePct}%</strong></div>
          <div><span>{t('downloads.summary.symbols')}</span><strong>{group.symbolCount.toLocaleString()}</strong></div>
          <div className="dsh-invest-downloads-drawer-links">
            {onOpenCoverage === undefined ? null : (
              <Button size="sm" variant="outline" data-action="venue-open-coverage" onClick={() => {
                onOpenCoverage({ venue: group.venue, marketType: group.marketTypes[0] ?? '' });
                onClose();
              }}>
                {t('downloads.tabs.coverage')}
              </Button>
            )}
            {onOpenStorage === undefined ? null : (
              <Button size="sm" variant="outline" data-action="venue-open-storage" onClick={() => {
                onOpenStorage({ venue: group.venue, marketType: group.marketTypes[0] ?? '' });
                onClose();
              }}>
                {t('downloads.tabs.storage')}
              </Button>
            )}
          </div>
        </div>
        <div className="dsh-invest-downloads-drawer-tools">
          <Input type="search" icon={<Search size={12} aria-hidden="true" />}
            aria-label={t('downloads.search')} placeholder={t('downloads.search')}
            value={query} onChange={(event) => { setQuery(event.target.value); setShown(PAGE_SIZE); }} />
        </div>
        <div className="dsh-invest-downloads-drawer-body">
          {page.length === 0 ? <p className="dsh-invest-downloads-empty-body">{t('downloads.noMatch')}</p> : (
            <ul className="dsh-invest-downloads-cards">
              {page.map((task) => (
                <TaskCard key={task.taskId} t={t} task={task} now={now} readOnly={readOnly}
                  onPause={onPause} onResume={onResume} onRetry={onRetry} onDetail={onDetail} />
              ))}
            </ul>
          )}
          {more > 0 ? (
            <Button variant="outline" size="sm" data-action="venue-members-more" onClick={() => { setShown((n) => n + PAGE_SIZE); }}>
              {t('downloads.group.more', { count: more })}
            </Button>
          ) : hasMore && onLoadMore !== undefined ? (
            <Button variant="outline" size="sm" data-action="venue-members-server" disabled={loadingMore} onClick={onLoadMore}>
              {loadingMore ? t('downloads.loading') : t('downloads.moreServer')}
            </Button>
          ) : null}
        </div>
      </aside>
    </div>, document.body);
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
