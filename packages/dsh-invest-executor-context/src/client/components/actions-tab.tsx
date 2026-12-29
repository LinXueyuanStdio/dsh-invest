/**
 * 「上下文」页签按绑定的 Agent 展示调用监控和动作目录。
 *
 * 三块数据来自两个来源：Compose 卡直接读 `view.actions`（spec 的 compose.actions
 * 的 UI action list，不建第二套注册表）；目录与痕迹读宿主的两条只读路由。页签
 * 只在激活时挂载，痕迹每 5s 轮询；页面在后台时暂停，切回前台先补一拍。卸下即停。
 *
 * @module dsh-invest-executor-context/client/components/actions-tab
 */
import type { ActionView, ExecutorSessionView } from 'dsh-invest-executor-api';
import type { ExecutorSessionTabProps } from 'dsh-invest-executor-ui';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import {
  fetchActionCatalog,
  fetchActionTraces,
  fetchCallStatistics,
  type CallStatistics,
  type ActionCatalogData,
  type ActionCatalogEntry,
  type ActionTrace,
  type ActionTraceData,
  type TraceCursor,
  type TraceCounts,
  type TraceScope,
  type FetchLike,
} from '../action-catalog.ts';
import {
  actionStatsOf,
  mergeBuckets,
  composeActionGroups,
  filterCatalog,
  sortCatalog,
  sortedLatencySlices,
  schemaParamsOf,
  type CatalogSort,
  type LatencySort,
  type TraceFilter,
  type TraceRange,
  type ComposeActionGroup,
} from '../actions-model.ts';
import { formatDay, formatLatency } from '../format.ts';
import type { LocaleHub } from '../i18n.ts';
import { useActionsViewState } from '../actions-view-state.ts';
import { useSurfaceWindow } from '../use-row-window.ts';
import { PieBlock, SLICE_COLORS, sliceColorOf, sliceColorsOf, type DonutSegment, type SliceRow } from './donut.tsx';
import {
  IconActivity,
  IconChart,
  IconCheck,
  IconCopy,
  IconDownload,
  IconList,
  IconMinus,
  IconPlus,
  IconRefresh,
  IconTerminal,
} from '../icons.tsx';

/** 页签入参；`hub`/`fetchImpl` 由 apply 或测试注入。 */
export interface ActionsTabProps extends ExecutorSessionTabProps {
  readonly hub: LocaleHub;
  readonly fetchImpl?: FetchLike;
}

type Translate = LocaleHub['t'];
type LoadState<T> = {
  readonly status: 'loading' | 'ready' | 'error';
  readonly data?: T;
  readonly message?: string;
  readonly stale?: boolean;
};

const POLL_MS = 5_000;

function text(t: Translate, key: string, params?: Record<string, string | number>): string {
  return t(key, params);
}

function CardHead({
  icon,
  title,
  meta,
  children,
}: {
  readonly icon: ReactNode;
  readonly title: string;
  readonly meta?: string;
  readonly children?: ReactNode;
}): ReactElement {
  return (
    <header className="dsh-invest-executor-context-act-card-head">
      <span className="dsh-invest-executor-context-act-card-icon">{icon}</span>
      <h3 className="dsh-invest-executor-context-act-card-title">{title}</h3>
      {meta === undefined && children === undefined ? null : (
        <div className="dsh-invest-executor-context-act-card-tail">
          {meta === undefined || meta === '' ? null : <span className="dsh-invest-executor-context-act-card-meta">{meta}</span>}
          {children === undefined ? null : <div className="dsh-invest-executor-context-act-card-actions">{children}</div>}
        </div>
      )}
    </header>
  );
}

function Tag({ children, tone }: { readonly children: string; readonly tone?: string }): ReactElement {
  return <span className="dsh-invest-executor-context-act-tag" data-tone={tone}>{children}</span>;
}

function SkeletonRows({ rows = 3 }: { readonly rows?: number }): ReactElement {
  return (
    <div className="dsh-invest-executor-context-act-skeleton" role="status" aria-busy="true">
      {Array.from({ length: rows }, (_, index) => <i key={index} data-width={index % 3} />)}
    </div>
  );
}

function SkeletonPie(): ReactElement {
  return (
    <div className="dsh-invest-executor-context-act-skeleton-pie" role="status" aria-busy="true">
      <i className="dsh-invest-executor-context-act-skeleton-ring" />
      <span className="dsh-invest-executor-context-act-skeleton-lines">
        <i /><i /><i />
      </span>
    </div>
  );
}

function SkeletonPies(): ReactElement {
  return (
    <div className="dsh-invest-executor-context-act-skeleton-pies">
      <SkeletonPie /><SkeletonPie /><SkeletonPie />
    </div>
  );
}

function SkeletonKpi(): ReactElement {
  return (
    <div className="dsh-invest-executor-context-act-kpi-skeleton" data-kpi-skeleton role="status" aria-busy="true">
      {Array.from({ length: 4 }, (_, index) => <i key={index}><span /><b /></i>)}
    </div>
  );
}

function CardError({
  message,
  label,
  t,
  onRetry,
}: {
  readonly message: string;
  readonly label?: string;
  readonly t: Translate;
  onRetry(): void;
}): ReactElement {
  return (
    <div className="dsh-invest-executor-context-act-card-error" data-card-error role="alert">
      <span>{label ?? text(t, 'executor.actions.error', { message })}</span>
      {label === undefined ? null : <span className="dsh-invest-executor-context-act-card-error-detail">{message}</span>}
      <button type="button" className="dsh-invest-executor-context-act-text-button" data-card-retry onClick={onRetry}>
        {text(t, 'executor.actions.retry')}
      </button>
    </div>
  );
}

function riskLabel(t: Translate, value: ActionView['riskClass']): string {
  return text(t, `executor.actions.risk.${value}`);
}

function ownerLabel(t: Translate, value: ActionView['owner']): string {
  return text(t, `executor.actions.owner.${value}`);
}

function modeLabel(t: Translate, value: string): string | undefined {
  return value === 'paper' || value === 'live' || value === 'testnet' || value === 'backtest'
    ? text(t, `executor.actions.mode.${value}`)
    : undefined;
}

function sideLabel(t: Translate, value: 'host' | 'client'): string {
  return text(t, `executor.actions.side.${value}`);
}

function classLabel(t: Translate, value: string | undefined): string | undefined {
  return value === 'render' || value === 'display' || value === 'headless'
    ? text(t, `executor.actions.class.${value}`)
    : undefined;
}

function linkLabel(t: Translate, status: ExecutorSessionView['link']['status']): string {
  return text(t, `executor.actions.link.${status}`);
}

function outcomeLabel(t: Translate, outcome: ActionTrace['outcome']): string {
  return text(t, `executor.actions.outcome.${outcome}`);
}

function downloadJson(name: string, body: string): void {
  if (typeof URL.createObjectURL !== 'function') return;
  const url = URL.createObjectURL(new Blob([body], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

function formatTime(at: number, locale: string): string {
  try {
    return new Date(at).toLocaleTimeString(locale === 'zh' ? 'zh-CN' : 'en-US', { hour12: false });
  } catch {
    return new Date(at).toISOString().slice(11, 19);
  }
}

const ALL_CALLERS: TraceScope = { kind: 'all' };

type ContextPanel = 'monitor' | 'directory';

function shortSession(sessionId: string): string {
  return sessionId.length > 18 ? sessionId.slice(0, 6) + '…' + sessionId.slice(-6) : sessionId;
}

function callerLabel(t: Translate, entry: ActionTrace): string {
  if (entry.strategySessionId) return text(t, 'executor.actions.scope.strategy') + ' · ' + entry.strategySessionId;
  return entry.sessionId ? 'Agent · ' + entry.sessionId : '';
}

function DashboardHead({
  view, traceScope, panel, range, dirty, t, onScope, onPanel, onRange, onReset, onRefresh,
}: {
  readonly view: ExecutorSessionView;
  readonly traceScope: TraceScope | undefined;
  readonly panel: ContextPanel;
  readonly range: TraceRange;
  readonly dirty: boolean;
  readonly t: Translate;
  onScope(scope: TraceScope): void;
  onPanel(panel: ContextPanel): void;
  onRange(value: TraceRange): void;
  onReset(): void;
  onRefresh(): void;
}): ReactElement {
  const agents = view.link.sessionIds ?? [];
  const strategies = view.strategies ?? [];
  const [showStrategies, setShowStrategies] = useState(false);
  const selectedCaller = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const button = selectedCaller.current;
    const list = button?.parentElement;
    if (button && list && list.scrollHeight > list.clientHeight) {
      list.scrollTop += button.getBoundingClientRect().top - list.getBoundingClientRect().top;
    }
  }, [traceScope, agents.length, strategies.length]);
  return (
    <header className="dsh-invest-executor-context-act-mast">
      <div className="dsh-invest-executor-context-act-toolbar">
        <div className="dsh-invest-executor-context-act-switch" role="group" aria-label={text(t, 'executor.actions.contextTab')}>
          {(['monitor', 'directory'] as const).map(value => (
            <button type="button" key={value} aria-pressed={panel === value} data-panel={value}
              onClick={() => onPanel(value)}>
              {value === 'monitor' ? <IconActivity size={15} /> : <IconList size={15} />}
              {text(t, `executor.actions.panel.${value}`)}
            </button>
          ))}
        </div>
        <div className="dsh-invest-executor-context-act-mast-actions">
          {dirty ? (
            <button type="button" className="dsh-invest-executor-context-act-text-button" data-actions-reset onClick={onReset}>
              {text(t, 'executor.actions.reset')}
            </button>
          ) : null}
          {traceScope === undefined && panel !== 'monitor' ? null : (
            <div className="dsh-invest-executor-context-act-filters" role="group" aria-label={text(t, 'executor.actions.range.label')}>
              {(['all', '30m', '5m'] as const).map(value => (
                <button key={value} type="button" className="dsh-invest-executor-context-act-filter"
                  data-range={value} aria-pressed={range === value} onClick={() => onRange(value)}>
                  {text(t, `executor.actions.range.${value}`)}
                </button>
              ))}
            </div>
          )}
          <button type="button" className="dsh-invest-executor-context-act-button" data-actions-refresh
            aria-label={text(t, 'executor.actions.refresh')} title={text(t, 'executor.actions.refresh')} onClick={onRefresh}>
            <IconRefresh size={14} />
          </button>
        </div>
      </div>
      <div className="dsh-invest-executor-context-act-scope">
        {agents.length > 0 && (
          <span className="dsh-invest-executor-context-act-link" data-status={view.link.status}>
            {linkLabel(t, view.link.status)}
          </span>
        )}
        {traceScope ? (
          <div className="dsh-invest-executor-context-act-callers" role="group" aria-label={text(t, 'executor.actions.scope')}>
            {agents.length + strategies.length > 0 && (
              <button type="button" data-all-callers aria-pressed={traceScope.kind === 'all'}
                ref={traceScope.kind === 'all' ? selectedCaller : null} onClick={() => onScope({ kind: 'all' })}>
                {text(t, 'executor.actions.scope.all')}
              </button>
            )}
            {agents.map(agentSessionId => {
              const selected = traceScope.kind === 'agent' && traceScope.agentSessionId === agentSessionId;
              return (
                <button key={agentSessionId} type="button" title={agentSessionId} aria-label={'Agent · ' + agentSessionId}
                  aria-pressed={selected} ref={selected ? selectedCaller : null} data-agent={agentSessionId}
                  onClick={() => onScope({ kind: 'agent', agentSessionId })}>
                  Agent · {shortSession(agentSessionId)}
                </button>
              );
            })}
            {strategies.map(({ strategySessionId, strategyId }) => {
              const selected = traceScope.kind === 'strategy' && traceScope.strategySessionId === strategySessionId;
              const label = text(t, 'executor.actions.scope.strategy');
              return (
                <button key={strategySessionId} type="button" title={strategyId + ' · ' + strategySessionId}
                  aria-label={label + ' · ' + strategySessionId} aria-pressed={selected}
                  ref={selected ? selectedCaller : null} data-strategy={strategySessionId}
                  onClick={() => onScope({ kind: 'strategy', strategySessionId })}>
                  {label} · {shortSession(strategySessionId)}
                </button>
              );
            })}
          </div>
        ) : <span data-debug-unlinked>{text(t, 'executor.actions.debug.unlinked')}</span>}
        {strategies.length > 0 ? (
          <button type="button" className="dsh-invest-executor-context-act-strategy-toggle"
            aria-expanded={showStrategies} onClick={() => setShowStrategies(open => !open)}>
            {text(t, 'executor.actions.strategies', { count: strategies.length })}
            {showStrategies ? <IconMinus size={13} /> : <IconPlus size={13} />}
          </button>
        ) : null}
      </div>
      {showStrategies && strategies.length > 0 ? (
        <ul className="dsh-invest-executor-context-act-strategies">
          {strategies.map(strategy => (
            <li key={strategy.strategySessionId}>
              <strong>{strategy.strategyId}</strong>
              <code>{strategy.strategySessionId}</code>
              <span>{strategy.version}</span>
              <Tag>{modeLabel(t, strategy.expectedMode) ?? strategy.expectedMode}</Tag>
            </li>
          ))}
        </ul>
      ) : null}
    </header>
  );
}

function ActionSearch({ scope, query, onQuery, t }: {
  readonly scope: 'compose' | 'catalog' | 'trace';
  readonly query: string;
  onQuery(value: string): void;
  readonly t: Translate;
}): ReactElement {
  const label = text(t, `executor.actions.${scope === 'trace' ? 'events' : scope}.search`);
  return (
    <div className="dsh-invest-executor-context-act-search-row">
      <input
        className="dsh-invest-executor-context-act-search"
        data-catalog-search={scope === 'catalog' || undefined}
        maxLength={scope === 'trace' ? 512 : undefined}
        data-trace-search={scope === 'trace' || undefined}
        data-compose-search={scope === 'compose' || undefined}
        value={query}
        placeholder={label}
        aria-label={label}
        onChange={event => onQuery(event.target.value)}
        onKeyDown={event => {
          if (event.key !== 'Escape' || query === '') return;
          event.preventDefault();
          event.stopPropagation();
          onQuery('');
        }}
      />
      {query !== '' && (
        <button type="button" className="dsh-invest-executor-context-act-text-button"
          data-catalog-clear={scope === 'catalog' || undefined}
          data-trace-search-clear={scope === 'trace' || undefined}
          onClick={() => onQuery('')}>
          {text(t, 'executor.actions.catalog.clear')}
        </button>
      )}
    </div>
  );
}

function ComposeCard({ groups, query, onQuery, highlight, t }: {
  readonly groups: readonly ComposeActionGroup[];
  readonly query: string;
  onQuery(value: string): void;
  readonly highlight: string | null;
  readonly t: Translate;
}): ReactElement {
  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return groups;
    return groups.map(group => {
      const rows = group.rows.filter(row =>
        [group.label, group.id, row.name, row.pluginId].some(value => value.toLowerCase().includes(keyword)));
      return { ...group, rows, available: rows.filter(row => row.available).length, total: rows.length };
    }).filter(group => group.total > 0);
  }, [query, groups]);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const toggle = (key: string): void => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const total = groups.reduce((sum, group) => sum + group.total, 0);
  const available = groups.reduce((sum, group) => sum + group.available, 0);
  return (
    <section className="dsh-invest-executor-context-act-card dsh-invest-executor-context-act-card-compose" data-section="compose">
      <CardHead
        icon={<IconTerminal size={14} />}
        title={text(t, 'executor.actions.compose.title')}
        meta={`${text(t, 'executor.actions.compose.sub', { count: total })} · ${available}/${total} ${text(t, 'executor.actions.available')}`}
      />
      <div className="dsh-invest-executor-context-act-card-body">
      {groups.length > 0 && <ActionSearch scope="compose" query={query} onQuery={onQuery} t={t} />}
      {filtered.length === 0 ? (
        <p className="dsh-invest-executor-context-act-empty" data-empty="compose">
          {text(t, groups.length ? 'executor.actions.catalog.noMatch' : 'executor.actions.compose.empty')}
        </p>
      ) : (
        <div className="dsh-invest-executor-context-act-groups">
          {filtered.map((group) => (
            <article key={group.id} className="dsh-invest-executor-context-act-group" data-compose-group={group.id}>
              <header className="dsh-invest-executor-context-act-group-head">
                <span className="dsh-invest-executor-context-act-group-index">
                  {group.id === 'compose' ? text(t, 'executor.actions.compose.compose') : group.label}
                </span>
                {modeLabel(t, group.mode) === undefined ? null : (
                  <span className="dsh-invest-executor-context-act-group-mode">{modeLabel(t, group.mode)}</span>
                )}
                <span className="dsh-invest-executor-context-act-group-count">
                  {group.available}/{group.total}
                </span>
              </header>
              <div className="dsh-invest-executor-context-act-rows">
                {group.rows.map((row) => {
                  const key = `${group.id}:${row.actionId}`;
                  const open = expanded.has(key);
                  return (
                    <div key={key} className="dsh-invest-executor-context-act-row-wrap">
                      <button
                        type="button"
                        className="dsh-invest-executor-context-act-row"
                        data-compose-action={row.name}
                        data-highlight={highlight === row.name}
                        aria-expanded={open}
                        onClick={() => toggle(key)}
                      >
                        <span className="dsh-invest-executor-context-act-name">{row.name}</span>
                        <span className="dsh-invest-executor-context-act-row-tags">
                          <Tag>{ownerLabel(t, row.owner)}</Tag>
                          <Tag tone={row.riskClass}>{riskLabel(t, row.riskClass)}</Tag>
                        </span>
                        <span className="dsh-invest-executor-context-act-row-state" data-available={row.available !== false}>
                          {row.available === false ? text(t, 'executor.actions.unavailable') : text(t, 'executor.actions.available')}
                        </span>
                      </button>
                      {!open ? null : (
                        <div className="dsh-invest-executor-context-act-detail" data-compose-detail>
                          <div className="dsh-invest-executor-context-act-field">
                            <span className="dsh-invest-executor-context-act-field-label">inputSchema</span>
                            <pre className="dsh-invest-executor-context-act-pre">{JSON.stringify(row.inputSchema, null, 2)}</pre>
                          </div>
                          {row.capabilities === undefined ? null : (
                            <div className="dsh-invest-executor-context-act-field">
                              <span className="dsh-invest-executor-context-act-field-label">{text(t, 'executor.actions.capabilities')}</span>
                              <pre className="dsh-invest-executor-context-act-pre">{JSON.stringify(row.capabilities, null, 2)}</pre>
                            </div>
                          )}
                          <div className="dsh-invest-executor-context-act-facts">
                            <div>
                              <span className="dsh-invest-executor-context-act-field-label">{text(t, 'executor.actions.target')}</span>
                              <code>{JSON.stringify(row.target)}</code>
                            </div>
                            {row.admission === undefined ? null : (
                              <div>
                                <span className="dsh-invest-executor-context-act-field-label">{text(t, 'executor.actions.admission')}</span>
                                <code>{row.admission}</code>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </article>
          ))}
        </div>
      )}
      </div>
    </section>
  );
}

function CatalogDetail({
  entry,
  t,
  onFilter,
}: {
  readonly entry: ActionCatalogEntry;
  readonly t: Translate;
  readonly onFilter: ((name: string) => void) | undefined;
}): ReactElement {
  const params = useMemo(() => schemaParamsOf(entry.args), [entry.args]);
  const [jsonOpen, setJsonOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const copy = (): void => {
    if (entry.example === undefined) return;
    void navigator.clipboard?.writeText(JSON.stringify(entry.example, null, 2)).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1_500);
    }).catch(() => undefined);
  };
  return (
    <div className="dsh-invest-executor-context-act-catalog-detail" data-catalog-detail>
      <header className="dsh-invest-executor-context-act-catalog-head">
        <strong>{entry.title}</strong>
        <code>{entry.name}</code>
        {onFilter && (
          <button type="button" className="dsh-invest-executor-context-act-text-button" data-catalog-filter onClick={() => onFilter(entry.name)}>
            {text(t, 'executor.actions.catalog.filterAction')}
          </button>
        )}
      </header>
      <dl className="dsh-invest-executor-context-act-facts dsh-invest-executor-context-act-definition">
        <div>
          <dt>{text(t, 'executor.actions.detail.side')}</dt>
          <dd>{sideLabel(t, entry.side)}</dd>
        </div>
        {classLabel(t, entry.class) === undefined ? null : (
          <div>
            <dt>{text(t, 'executor.actions.detail.class')}</dt>
            <dd>{classLabel(t, entry.class)}</dd>
          </div>
        )}
        <div>
          <dt>{text(t, 'executor.actions.detail.idempotency')}</dt>
          <dd>{text(t, `executor.actions.${entry.idempotency}`)}</dd>
        </div>
        {entry.timeoutMs === undefined ? null : (
          <div>
            <dt>{text(t, 'executor.actions.detail.timeout')}</dt>
            <dd>{entry.timeoutMs} ms</dd>
          </div>
        )}
        {entry.autoOpen === undefined ? null : (
          <div>
            <dt>{text(t, 'executor.actions.detail.autoOpen')}</dt>
            <dd>{entry.autoOpen}</dd>
          </div>
        )}
        {entry.displayAt === undefined ? null : (
          <div>
            <dt>{text(t, 'executor.actions.detail.displayAt')}</dt>
            <dd>{entry.displayAt}</dd>
          </div>
        )}
      </dl>
      <div className="dsh-invest-executor-context-act-params">
        <div className="dsh-invest-executor-context-act-param-head">
          <span className="dsh-invest-executor-context-act-field-label">{text(t, 'executor.actions.catalog.params')}</span>
          <button
            type="button"
            className="dsh-invest-executor-context-act-text-button"
            data-schema-toggle
            aria-expanded={jsonOpen}
            onClick={() => setJsonOpen((value) => !value)}
          >
            {text(t, jsonOpen ? 'executor.actions.catalog.hideJson' : 'executor.actions.catalog.showJson')}
          </button>
        </div>
        {params.length === 0 ? (
          <p className="dsh-invest-executor-context-act-note">{text(t, 'executor.actions.catalog.noParams')}</p>
        ) : (
          <div className="dsh-invest-executor-context-act-param-list">
            {params.map((param) => (
              <div key={param.name} className="dsh-invest-executor-context-act-param-row" data-catalog-param={param.name}>
                <span className="dsh-invest-executor-context-act-param-name">{param.name}</span>
                <span className="dsh-invest-executor-context-act-param-type">{param.type}</span>
                <span
                  className="dsh-invest-executor-context-act-param-req"
                  data-required={param.required}
                  title={param.required ? text(t, 'executor.actions.catalog.required') : undefined}
                >
                  {param.required ? '✓' : '·'}
                </span>
                <span className="dsh-invest-executor-context-act-param-desc">{param.description ?? ''}</span>
              </div>
            ))}
          </div>
        )}
        {jsonOpen ? <pre className="dsh-invest-executor-context-act-pre" data-catalog-schema>{JSON.stringify(entry.args, null, 2)}</pre> : null}
      </div>
      {entry.example === undefined ? null : (
        <div className="dsh-invest-executor-context-act-field">
          <div className="dsh-invest-executor-context-act-field-head">
            <span className="dsh-invest-executor-context-act-field-label">{text(t, 'executor.actions.detail.example')}</span>
            <button type="button" className="dsh-invest-executor-context-act-text-button" data-copy onClick={copy}>
              {copied ? text(t, 'executor.actions.detail.copied') : text(t, 'executor.actions.detail.copy')}
            </button>
          </div>
          <pre className="dsh-invest-executor-context-act-pre" data-catalog-example>{JSON.stringify(entry.example, null, 2)}</pre>
        </div>
      )}
    </div>
  );
}

function CatalogBook({
  actions,
  loading,
  status,
  error,
  t,
  query,
  side,
  selected,
  highlight,
  calls,
  sort,
  onQuery,
  onSide,
  onSelect,
  onRetry,
  onHover,
  onFilterAction,
  onSort,
}: {
  readonly actions: readonly ActionCatalogEntry[];
  readonly loading: boolean;
  readonly status: 'loading' | 'ready' | 'error';
  readonly error?: string;
  readonly t: Translate;
  readonly query: string;
  readonly side: 'all' | 'host' | 'client';
  readonly selected: string | null;
  readonly highlight: string | null;
  readonly calls: ReadonlyMap<string, number>;
  readonly sort: CatalogSort;
  onQuery(value: string): void;
  onSide(value: 'all' | 'host' | 'client'): void;
  onSelect(name: string | null): void;
  onRetry(): void;
  onHover(name: string | null): void;
  readonly onFilterAction: ((name: string) => void) | undefined;
  onSort(value: CatalogSort): void;
}): ReactElement {
  const filtered = useMemo(() => filterCatalog(actions, query, side), [actions, query, side]);
  const sorted = useMemo(() => sortCatalog(filtered, sort, calls), [filtered, sort, calls]);
  const listRef = useRef<HTMLDivElement | null>(null);
  const catalogKey = useCallback((index: number): string => sorted[index]?.name ?? String(index), [sorted]);
  const rowHeight = useCallback((): number => 50, []);
  const rowWindow = useSurfaceWindow(listRef, {
    count: sorted.length,
    getKey: catalogKey,
    estimateSize: rowHeight,
    overscan: 8,
    seed: 20,
    minCount: 0,
  });
  const activeFilter = query.trim() !== '' || side !== 'all';
  useEffect(() => { rowWindow.setActiveKey(null); }, [query, side, sort, actions]);
  return (
    <section className="dsh-invest-executor-context-act-card dsh-invest-executor-context-act-card-catalog" data-section="catalog" aria-busy={loading || undefined}>
      <CardHead
        icon={<IconList size={14} />}
        title={text(t, 'executor.actions.catalog.title')}
        meta={status === 'error' && actions.length === 0
          ? '—'
          : activeFilter
            ? `${filtered.length}/${actions.length}`
            : text(t, 'executor.actions.catalog.sub', { count: actions.length })}
      />
      <div className="dsh-invest-executor-context-act-card-body">
        <div className="dsh-invest-executor-context-act-tools">
          <ActionSearch scope="catalog" query={query} onQuery={onQuery} t={t} />
          <div className="dsh-invest-executor-context-act-filters" role="group">
            {(['all', 'host', 'client'] as const).map((value) => (
              <button
                key={value}
                type="button"
                className="dsh-invest-executor-context-act-filter"
                data-side={value}
                aria-pressed={side === value}
                onClick={() => onSide(value)}
              >
                {text(t, `executor.actions.catalog.${value}`)}
                <span className="dsh-invest-executor-context-act-filter-count">
                  {value === 'all' ? actions.length : actions.filter((entry) => entry.side === value).length}
                </span>
              </button>
            ))}
          </div>
          <div className="dsh-invest-executor-context-act-filters" role="group">
            {(['name', 'calls', 'side'] as const).map((value) => (
              <button
                key={value}
                type="button"
                className="dsh-invest-executor-context-act-filter"
                data-catalog-sort={value}
                aria-pressed={sort === value}
                onClick={() => onSort(value)}
              >
                {text(t, `executor.actions.catalog.sort.${value}`)}
              </button>
            ))}
          </div>
        </div>
        <div ref={listRef} className="dsh-invest-executor-context-act-index-scroll" data-catalog-scroll onKeyDown={rowWindow.onKeyDown}>
        {loading ? (
          <div data-catalog-loading>
            <span className="dsh-invest-executor-context-act-sr">{text(t, 'executor.actions.loading')}</span>
            <SkeletonRows rows={5} />
          </div>
        ) : error !== undefined && actions.length === 0 ? (
          <CardError message={error} label={text(t, 'executor.actions.catalog.unavailable')} t={t} onRetry={onRetry} />
        ) : actions.length === 0 ? (
          <p className="dsh-invest-executor-context-act-empty" data-empty="catalog">{text(t, 'executor.actions.catalog.empty')}</p>
        ) : filtered.length === 0 ? (
          <p className="dsh-invest-executor-context-act-empty" data-empty="catalog-filter">{text(t, 'executor.actions.catalog.noMatch')}</p>
        ) : (
          <>
            {rowWindow.topPad > 0 ? <div style={{ height: rowWindow.topPad }} aria-hidden="true" /> : null}
            <div className="dsh-invest-executor-context-act-index-list">
            {sorted.slice(rowWindow.from, rowWindow.to + 1).map((entry) => {
              const open = selected === entry.name;
              return (
                <div key={entry.name} ref={rowWindow.measure(entry.name)} className="dsh-invest-executor-context-act-catalog-item" data-vrow-key={entry.name}>
                  <button
                    type="button"
                    className="dsh-invest-executor-context-act-catalog-row"
                    data-catalog-row={entry.name}
                    data-highlight={highlight === entry.name}
                    aria-expanded={open}
                    tabIndex={rowWindow.tabIndexFor(entry.name)}
                    onFocus={() => rowWindow.setActiveKey(entry.name)}
                    onClick={() => onSelect(open ? null : entry.name)}
                    onMouseEnter={() => onHover(entry.name)}
                    onMouseLeave={() => onHover(null)}
                  >
                    <span className="dsh-invest-executor-context-act-catalog-mark" aria-hidden="true">{open ? <IconMinus size={12} /> : <IconPlus size={12} />}</span>
                    <span className="dsh-invest-executor-context-act-catalog-label">
                      <span className="dsh-invest-executor-context-act-catalog-name">{entry.name}</span>
                      {entry.title && entry.title !== entry.name && <small title={entry.title}>{entry.title}</small>}
                    </span>
                    <span className="dsh-invest-executor-context-act-catalog-side">
                      {sideLabel(t, entry.side)}
                      {(calls.get(entry.name) ?? 0) > 0 ? ` ×${calls.get(entry.name)}` : ''}
                    </span>
                  </button>
                  {open ? <CatalogDetail entry={entry} t={t} onFilter={onFilterAction} /> : null}
                </div>
              );
            })}
            </div>
            {rowWindow.bottomPad > 0 ? <div style={{ height: rowWindow.bottomPad }} aria-hidden="true" /> : null}
          </>
        )}
        </div>
      </div>
    </section>
  );
}

const NO_CALLS = { total: 0, ok: 0, rejected: 0, failed: 0, averageMs: 0, p95Ms: 0 };

function KpiCard({
  statistics,
  loading,
  error,
  t,
  onRetry,
  onPick,
}: {
  readonly statistics: CallStatistics | undefined;
  readonly loading: boolean;
  readonly error?: string;
  readonly t: Translate;
  onRetry(): void;
  onPick(filter: TraceFilter): void;
}): ReactElement {
  const { total, ok, averageMs, p95Ms } = statistics?.current ?? NO_CALLS;
  const { total: prevTotal, ok: prevOk, averageMs: prevAverage, p95Ms: prevPercentile } = statistics?.previous ?? NO_CALLS;
  const avg = total ? averageMs : null;
  const p95 = total ? p95Ms : null;
  const prevAvg = prevTotal ? prevAverage : null;
  const prevP95 = prevTotal ? prevPercentile : null;
  const deltaOf = (current: number | null, before: number | null, unit: '%' | 'pt'): string | undefined => {
    if (current === null || before === null || before === 0) return undefined;
    const delta = unit === 'pt' ? current - before : (current - before) / before * 100;
    if (!Number.isFinite(delta) || Math.abs(delta) < 0.5) return undefined;
    return `${delta > 0 ? '+' : ''}${Math.round(delta)}${unit}`;
  };
  const okPct = total === 0 ? null : Math.round(ok / total * 100);
  const prevOkPct = prevTotal === 0 ? null : Math.round(prevOk / prevTotal * 100);
  const cells: readonly {
    key: string;
    label: string;
    value: string;
    tip: string;
    delta?: string | undefined;
    filter?: TraceFilter;
  }[] = [
    {
      key: 'calls', label: text(t, 'executor.actions.kpi.calls'), value: String(total),
      tip: text(t, 'executor.actions.kpi.callsTip'),
      delta: deltaOf(total, prevTotal, '%'), filter: 'all',
    },
    {
      key: 'okRate', label: text(t, 'executor.actions.kpi.okRate'), value: okPct === null ? '—' : `${okPct}%`,
      tip: text(t, 'executor.actions.kpi.okRateTip'),
      delta: deltaOf(okPct, prevOkPct, 'pt'), filter: 'ok',
    },
    {
      key: 'avg', label: text(t, 'executor.actions.kpi.avg'), value: avg === null ? '—' : formatLatency(avg),
      tip: text(t, 'executor.actions.kpi.avgTip'), delta: deltaOf(avg, prevAvg, '%'),
    },
    {
      key: 'p95', label: text(t, 'executor.actions.kpi.p95'), value: p95 === null ? '—' : formatLatency(p95),
      tip: text(t, 'executor.actions.kpi.p95Tip'), delta: deltaOf(p95, prevP95, '%'),
    },
  ];
  return (
    <section className="dsh-invest-executor-context-act-card dsh-invest-executor-context-act-card-kpi" data-section="kpi">
      <CardHead icon={<IconChart size={14} />} title={text(t, 'executor.actions.kpi.title')} meta={prevTotal === 0 ? undefined : text(t, 'executor.actions.kpi.delta')} />
      <div className="dsh-invest-executor-context-act-card-body">
        {loading ? <SkeletonKpi /> : error !== undefined ? (
          <CardError message={error} label={text(t, 'executor.actions.debug.statsUnavailable')} t={t} onRetry={onRetry} />
        ) : (
        <div className="dsh-invest-executor-context-act-kpi-grid" aria-live="polite">
          {cells.map((cell) => {
            const content = (
              <>
                <span>{cell.label}</span>
                <b>{cell.value}</b>
                {cell.delta === undefined ? null : <small data-tone={cell.delta.startsWith('-') ? 'down' : 'up'}>{cell.delta}</small>}
              </>
            );
            return cell.filter === undefined ? (
              <div key={cell.key} className="dsh-invest-executor-context-act-kpi" data-kpi={cell.key} title={cell.tip}>
                {content}
              </div>
            ) : (
              <button
                key={cell.key}
                type="button"
                className="dsh-invest-executor-context-act-kpi dsh-invest-executor-context-act-kpi-pick"
                data-kpi={cell.key}
                title={cell.tip}
                onClick={() => onPick(cell.filter!)}
              >
                {content}
              </button>
            );
          })}
        </div>
        )}
      </div>
    </section>
  );
}

function StatsCard({
  groups,
  actions,
  statistics,
  loading,
  catalogError,
  t,
  onRetry,
}: {
  readonly groups: readonly ComposeActionGroup[];
  readonly actions: readonly ActionCatalogEntry[];
  readonly statistics: CallStatistics | undefined;
  readonly loading: boolean;
  readonly catalogError?: string;
  readonly t: Translate;
  onRetry(): void;
}): ReactElement {
  const catalog = useMemo(() => actionStatsOf(actions), [actions]);
  const calls = statistics?.current ?? NO_CALLS;
  const totalCompose = groups.reduce((sum, group) => sum + group.total, 0);
  const availableCompose = groups.reduce((sum, group) => sum + group.available, 0);
  const groupLabelOf = (group: ComposeActionGroup): string => group.id === 'compose'
    ? text(t, 'executor.actions.compose.compose')
    : group.label;
  const groupColors = useMemo(() => sliceColorsOf(groups.map((group) => group.id)), [groups]);
  const groupColorOf = (id: string): string => groupColors.get(id) ?? sliceColorOf(id);
  const readinessSegments: DonutSegment[] = groups.map((group) => ({
    key: group.id,
    label: groupLabelOf(group),
    value: group.total,
    color: groupColorOf(group.id),
  })).filter((segment) => segment.value > 0);
  const readinessRows: SliceRow[] = groups.map((group) => ({
    key: group.id,
    label: groupLabelOf(group),
    color: groupColorOf(group.id),
    pct: totalCompose === 0 ? 0 : Math.round(group.total / totalCompose * 100),
    value: `${group.available}/${group.total}`,
    sub: `${group.total === 0 ? 0 : Math.round(group.available / group.total * 100)}% ${text(t, 'executor.actions.stats.available')}`,
  }));
  const outcomeSegments: DonutSegment[] = [
    { key: 'ok', label: text(t, 'executor.actions.outcome.ok'), value: calls.ok, color: SLICE_COLORS[0]! },
    { key: 'rejected', label: text(t, 'executor.actions.outcome.rejected'), value: calls.rejected, color: SLICE_COLORS[1]! },
    { key: 'failed', label: text(t, 'executor.actions.outcome.failed'), value: calls.failed, color: SLICE_COLORS[4]! },
  ].filter((segment) => segment.value > 0);
  const outcomeRows: SliceRow[] = [
    { key: 'ok', label: text(t, 'executor.actions.outcome.ok'), color: SLICE_COLORS[0]!, value: calls.ok },
    { key: 'rejected', label: text(t, 'executor.actions.outcome.rejected'), color: SLICE_COLORS[1]!, value: calls.rejected },
    { key: 'failed', label: text(t, 'executor.actions.outcome.failed'), color: SLICE_COLORS[4]!, value: calls.failed },
  ].map((row) => ({ ...row, value: String(row.value), pct: calls.total === 0 ? 0 : Math.round(row.value / calls.total * 100), dim: row.value === 0 }));
  const compositionSegments: DonutSegment[] = [
    { key: 'host', label: text(t, 'executor.actions.side.host'), value: catalog.host, color: SLICE_COLORS[2]! },
    { key: 'client', label: text(t, 'executor.actions.side.client'), value: catalog.client, color: SLICE_COLORS[5]! },
  ].filter((segment) => segment.value > 0);
  const compositionRows: SliceRow[] = [
    { key: 'host', label: text(t, 'executor.actions.side.host'), color: SLICE_COLORS[2]!, value: catalog.host },
    { key: 'client', label: text(t, 'executor.actions.side.client'), color: SLICE_COLORS[5]!, value: catalog.client },
  ].map((row) => ({ ...row, value: String(row.value), pct: catalog.total === 0 ? 0 : Math.round(row.value / catalog.total * 100), dim: row.value === 0 }));
  return (
    <section className="dsh-invest-executor-context-act-card dsh-invest-executor-context-act-card-stats" data-section="stats" aria-busy={loading || undefined}>
      <CardHead
        icon={<IconChart size={14} />}
        title={text(t, 'executor.actions.stats.title')}
        meta={loading ? '—' : [
          !catalogError && text(t, 'executor.actions.catalog.sub', { count: catalog.total }),
          statistics && text(t, 'executor.actions.stats.calls', { count: calls.total }),
        ].filter(Boolean).join(' · ')}
      />
      <div className="dsh-invest-executor-context-act-card-body">
        {loading ? <SkeletonPies /> : (
        <div className="dsh-invest-executor-context-act-pie-stack">
          <PieBlock
            title={text(t, 'executor.actions.stats.readiness')}
            label={text(t, 'executor.actions.stats.readiness')}
            segments={readinessSegments}
            rows={readinessRows}
            centerTop={`${availableCompose}/${totalCompose}`}
            centerSub={text(t, 'executor.actions.stats.available')}
            size={82}
            footer={groups.length === 0 ? <p className="dsh-invest-executor-context-act-note">{text(t, 'executor.actions.stats.noActions')}</p> : undefined}
          />
          {statistics && (
            <PieBlock
              title={text(t, 'executor.actions.stats.outcomes')}
              label={text(t, 'executor.actions.stats.outcomes')}
              segments={outcomeSegments}
              rows={outcomeRows}
              centerTop={String(calls.total)}
              centerSub={text(t, 'executor.actions.stats.callsShort')}
              size={82}
              footer={calls.total === 0 ? <p className="dsh-invest-executor-context-act-note">{text(t, 'executor.actions.stats.noCalls')}</p> : undefined}
            />
          )}
          {catalogError ? (
            <CardError message={catalogError} label={text(t, 'executor.actions.catalog.unavailable')} t={t} onRetry={onRetry} />
          ) : (
            <PieBlock
              title={text(t, 'executor.actions.stats.composition')}
              label={text(t, 'executor.actions.stats.composition')}
              segments={compositionSegments}
              rows={compositionRows}
              centerTop={String(catalog.total)}
              centerSub={text(t, 'executor.actions.stats.entries')}
              size={82}
              footer={catalog.classes.length === 0 ? undefined : (
                <div className="dsh-invest-executor-context-act-class-list">
                  {catalog.classes.map((entry) => (
                    <span key={entry.key}>{text(t, `executor.actions.class.${entry.key}`)} {entry.count}</span>
                  ))}
                </div>
              )}
            />
          )}
        </div>
        )}
      </div>
    </section>
  );
}

function LatencyCard({
  statistics,
  sort,
  selected,
  loading,
  error,
  locale,
  t,
  onSort,
  onHoverAction,
  onPickAction,
  onRetry,
}: {
  readonly statistics: CallStatistics;
  readonly sort: LatencySort;
  readonly selected: string | null;
  readonly loading: boolean;
  readonly error?: string;
  readonly locale: string;
  readonly t: Translate;
  onSort(value: LatencySort): void;
  onRetry(): void;
  onHoverAction(action: string | null): void;
  onPickAction(action: string | null): void;
}): ReactElement {
  const stats = statistics.current;
  const [expanded, setExpanded] = useState(false);
  const slices = useMemo(() => sortedLatencySlices(statistics.actions, expanded ? 24 : 6, sort), [statistics, sort, expanded]);
  const buckets = useMemo(() => mergeBuckets(statistics.buckets, 16), [statistics]);
  const maxCalls = buckets.reduce((max, bucket) => Math.max(max, bucket.calls), 1);
  const actionColors = useMemo(() => sliceColorsOf([...statistics.actions.map(row => row.action), 'other']), [statistics]);
  const colorOf = (action: string): string => actionColors.get(action === '' ? 'other' : action) ?? sliceColorOf(action === '' ? 'other' : action);
  const totalMs = slices.reduce((sum, slice) => sum + slice.totalMs, 0);
  const segments: DonutSegment[] = slices.map((slice) => ({
    key: slice.action === '' ? 'other' : slice.action,
    label: slice.action === '' ? text(t, 'executor.actions.latency.other') : slice.action,
    value: slice.totalMs,
    color: colorOf(slice.action),
  }));
  const rows: SliceRow[] = slices.map((slice) => ({
    key: slice.action === '' ? 'other' : slice.action,
    label: slice.action === '' ? text(t, 'executor.actions.latency.other') : slice.action,
    color: colorOf(slice.action),
    pct: totalMs === 0 ? 0 : Math.round(slice.totalMs / totalMs * 100),
    value: formatLatency(slice.totalMs),
    sub: `${text(t, 'executor.actions.stats.calls', { count: slice.calls })} · ${text(t, 'executor.actions.stats.avg', { ms: slice.avgMs })}`,
  }));
  const sorts: readonly LatencySort[] = ['total', 'avg', 'count', 'name'];
  return (
    <section className="dsh-invest-executor-context-act-card dsh-invest-executor-context-act-card-latency" data-section="latency" data-expanded={expanded ? true : undefined} aria-busy={loading || undefined}>
      <CardHead
        icon={<IconChart size={14} />}
        title={text(t, 'executor.actions.stats.latency')}
        meta={text(t, 'executor.actions.stats.calls', { count: stats.total })}
      >
        <div className="dsh-invest-executor-context-act-filters" role="group">
          <button
            type="button"
            className="dsh-invest-executor-context-act-filter"
            data-latency-expand
            aria-pressed={expanded}
            onClick={() => setExpanded((value) => !value)}
          >
            {text(t, expanded ? 'executor.actions.latency.collapse' : 'executor.actions.latency.expand')}
          </button>
          {sorts.map((value) => (
            <button
              key={value}
              type="button"
              className="dsh-invest-executor-context-act-filter"
              data-latency-sort={value}
              aria-pressed={sort === value}
              onClick={() => onSort(value)}
            >
              {text(t, `executor.actions.latency.sort.${value}`)}
            </button>
          ))}
        </div>
      </CardHead>
      <div className="dsh-invest-executor-context-act-card-body">
        {loading ? (
          <SkeletonPie />
        ) : error !== undefined ? (
          <CardError message={error} label={text(t, 'executor.actions.debug.statsUnavailable')} t={t} onRetry={onRetry} />
        ) : stats.total === 0 ? (
          <p className="dsh-invest-executor-context-act-empty">{text(t, 'executor.actions.stats.noCalls')}</p>
        ) : (
          <PieBlock
            title={text(t, 'executor.actions.stats.latency')}
            label={text(t, 'executor.actions.stats.latency')}
            segments={segments}
            rows={rows}
            centerTop={formatLatency(totalMs)}
            centerSub={text(t, 'executor.actions.latency.total')}
            size={108}
            selectedKey={selected === null ? null : selected === '' ? 'other' : selected}
            footer={buckets.length === 0 ? undefined : (
              <>
                <div className="dsh-invest-executor-context-act-latency-buckets" data-latency-buckets aria-hidden="true">
                  {buckets.map((bucket, index) => (
                    <i
                      key={index}
                      data-empty={bucket.calls === 0}
                      style={{ height: `${Math.max(6, Math.round(bucket.calls / maxCalls * 100))}%` }}
                      title={`${formatTime(bucket.start, locale)} · ${text(t, 'executor.actions.stats.calls', { count: bucket.calls })} · ${text(t, 'executor.actions.trend.issues', { count: bucket.issues })}`}
                    />
                  ))}
                </div>
                <div className="dsh-invest-executor-context-act-latency-span">
                  {formatTime(buckets[0]!.start, locale)} – {formatTime(buckets.at(-1)!.end, locale)}
                </div>
              </>
            )}
            onHoverKey={(key) => onHoverAction(key === null || key === 'other' ? null : key)}
            onPickKey={(key) => onPickAction(key === 'other' ? null : key)}
          />
        )}
      </div>
    </section>
  );
}

function TrendCard({
  statistics,
  locale,
  t,
}: {
  readonly statistics: CallStatistics;
  readonly locale: string;
  readonly t: Translate;
}): ReactElement {
  const [count, setCount] = useState(16);
  const [hover, setHover] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const buckets = useMemo(() => mergeBuckets(statistics.buckets, count), [statistics, count]);
  const maxCalls = buckets.reduce((max, bucket) => Math.max(max, bucket.calls), 1);
  const issues = buckets.reduce((sum, bucket) => sum + bucket.issues, 0);
  const active = picked ?? hover;
  const selected = active === null ? undefined : buckets[active];
  return (
    <section className="dsh-invest-executor-context-act-card dsh-invest-executor-context-act-card-trend" data-section="trend">
      <CardHead
        icon={<IconChart size={14} />}
        title={text(t, 'executor.actions.trend.title')}
        meta={text(t, 'executor.actions.stats.calls', { count: statistics.current.total })}
      >
        <div className="dsh-invest-executor-context-act-filters" role="group" aria-label={text(t, 'executor.actions.trend.buckets')}>
          {[12, 16, 24, 48].map((value) => (
            <button
              key={value}
              type="button"
              className="dsh-invest-executor-context-act-filter"
              data-trend-buckets={value}
              aria-pressed={count === value}
              onClick={() => { setCount(value); setPicked(null); setHover(null); }}
            >
              {value}
            </button>
          ))}
        </div>
      </CardHead>
      <div className="dsh-invest-executor-context-act-card-body">
        {buckets.length === 0 ? (
          <p className="dsh-invest-executor-context-act-empty">{text(t, 'executor.actions.stats.noCalls')}</p>
        ) : (
          <>
            <div className="dsh-invest-executor-context-act-trend-chart" data-trend-chart>
              {buckets.map((bucket, index) => (
                <button
                  key={index}
                  type="button"
                  className="dsh-invest-executor-context-act-trend-bar"
                  data-empty={bucket.calls === 0}
                  data-active={active === index}
                  aria-label={`${formatTime(bucket.start, locale)} · ${bucket.calls}`}
                  aria-pressed={picked === index}
                  style={{ height: `${Math.max(4, Math.round(bucket.calls / maxCalls * 100))}%` }}
                  onMouseEnter={() => setHover(index)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(index)}
                  onBlur={() => setHover(null)}
                  onClick={() => setPicked((value) => value === index ? null : index)}
                >
                  {bucket.issues > 0 ? <i style={{ height: `${bucket.issues / bucket.calls * 100}%` }} /> : null}
                </button>
              ))}
            </div>
            <div className="dsh-invest-executor-context-act-trend-axis">
              <span>{formatTime(buckets[0]!.start, locale)}</span>
              <span>{formatTime(buckets[Math.floor(buckets.length / 2)]!.start, locale)}</span>
              <span>{formatTime(buckets[buckets.length - 1]!.end, locale)}</span>
            </div>
            <div className="dsh-invest-executor-context-act-trend-detail" data-trend-detail>
              {selected === undefined ? (
                <>
                  <span data-series="ok">{outcomeLabel(t, 'ok')} {statistics.current.total - issues}</span>
                  <span data-series="issues">{text(t, 'executor.actions.trend.issues', { count: issues })}</span>
                </>
              ) : (
                <>
                  <time>{formatTime(selected.start, locale)} – {formatTime(selected.end, locale)}</time>
                  <span>{text(t, 'executor.actions.stats.calls', { count: selected.calls })}</span>
                  <span>{text(t, 'executor.actions.trend.issues', { count: selected.issues })}</span>
                  <span>{formatLatency(selected.totalMs)}</span>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function ActionEventsCard({
  pager,
  counts,
  pageKey,
  showCaller,
  traces,
  loading,
  filter,
  actionFilter,
  range,
  highlight,
  query,
  locale,
  error,
  t,
  onFilter,
  onQuery,
  onClearAction,
  onRetry,
  onHoverAction,
}: {
  readonly traces: readonly ActionTrace[];
  readonly pager: ReactNode;
  readonly counts: TraceCounts | undefined;
  readonly pageKey: number;
  readonly showCaller: boolean;
  readonly loading: boolean;
  readonly filter: TraceFilter;
  readonly actionFilter: string | null;
  readonly range: TraceRange;
  readonly highlight: string | null;
  readonly query: string;
  readonly locale: string;
  readonly error?: string;
  readonly t: Translate;
  onFilter(value: TraceFilter): void;
  onQuery(value: string): void;
  onClearAction(): void;
  onRetry(): void;
  onHoverAction(action: string | null): void;
}): ReactElement {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [copied, setCopied] = useState(false);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const matchedCount = counts?.[filter === 'all' ? 'total' : filter];
  const traceKey = useCallback((index: number): string => {
    const entry = traces[index];
    // A call's sequence stays stable as the head advances.
    return entry?.seq !== undefined ? String(entry.seq) : String(index);
  }, [traces]);
  const rowHeight = useCallback((): number => 26, []);
  const rowWindow = useSurfaceWindow(bodyRef, {
    count: traces.length,
    getKey: traceKey,
    estimateSize: rowHeight,
    overscan: 8,
    seed: 20,
    minCount: 0,
  });
  useEffect(() => { rowWindow.setActiveKey(null); }, [filter, actionFilter, traces]);
  useEffect(() => {
    setExpanded(new Set());
    // While a new page is loading the virtual list has no first row to seek.
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [actionFilter, filter, query, range, pageKey]);
  const toggle = (key: string): void => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const copyVisible = (): void => {
    const body = JSON.stringify(traces, null, 2);
    void navigator.clipboard?.writeText(body).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1_500);
    }).catch(() => undefined);
  };
  const exportVisible = (): void => {
    downloadJson('action-events.json', JSON.stringify(traces, null, 2));
  };
  const filters = (
    <div className="dsh-invest-executor-context-act-filters" role="group" aria-label={text(t, 'executor.actions.stats.outcomes')}>
      {(['all', 'ok', 'rejected', 'failed'] as const).map((value) => (
        <button
          key={value}
          type="button"
          className="dsh-invest-executor-context-act-filter"
          data-trace-filter={value}
          aria-pressed={filter === value}
          onClick={() => onFilter(value)}
        >
          {value === 'all' ? text(t, 'executor.actions.debug.all') : text(t, `executor.actions.outcome.${value}`)}
          <span className="dsh-invest-executor-context-act-filter-count">{counts?.[value === 'all' ? 'total' : value] ?? '—'}</span>
        </button>
      ))}
      <button type="button" className="dsh-invest-executor-context-act-text-button" data-events-copy data-copied={copied || undefined} title={text(t, copied ? 'executor.actions.events.copied' : 'executor.actions.events.copy')} onClick={copyVisible}>
        {copied ? <IconCheck size={12} /> : <IconCopy size={12} />}
      </button>
      <button type="button" className="dsh-invest-executor-context-act-text-button" data-events-export title={text(t, 'executor.actions.events.export')} onClick={exportVisible}>
        <IconDownload size={12} />
      </button>
    </div>
  );
  return (
    <section className="dsh-invest-executor-context-act-card dsh-invest-executor-context-act-card-events" data-section="actions-events" data-debug-linked aria-busy={loading || undefined}>
      <CardHead
        icon={<IconActivity size={14} />}
        title={text(t, 'executor.actions.events.actionTitle')}
        meta={matchedCount === undefined ? undefined : text(t, 'executor.actions.events.count', { count: matchedCount })}
      >
        {actionFilter === null ? null : (
          <button type="button" className="dsh-invest-executor-context-act-chip" data-action-filter-clear title={text(t, 'executor.actions.events.clear')} onClick={onClearAction}>
            {actionFilter} ×
          </button>
        )}
        {filters}
      </CardHead>
      {pager}
      <div ref={bodyRef} className="dsh-invest-executor-context-act-card-body">
        <ActionSearch scope="trace" query={query} onQuery={onQuery} t={t} />
        {loading ? (
          <SkeletonRows rows={4} />
        ) : error !== undefined ? (
          <CardError message={error} label={text(t, 'executor.actions.debug.tracesUnavailable')} t={t} onRetry={onRetry} />
        ) : traces.length === 0 ? (
          <p className="dsh-invest-executor-context-act-empty" data-empty="traces">
            {filter !== 'all' && counts?.total
              ? text(t, 'executor.actions.debug.noMatch')
              : query.trim()
                ? text(t, 'executor.actions.events.noMatch')
                : actionFilter !== null
                  ? text(t, 'executor.actions.events.actionEmpty', { action: actionFilter })
                  : text(t, range !== 'all' ? 'executor.actions.events.rangeEmpty' : 'executor.actions.debug.empty')}
          </p>
        ) : (
          <>
            <ol
              lang={locale} className="dsh-invest-executor-context-act-entries"
              onKeyDown={rowWindow.onKeyDown}
            >
              {rowWindow.topPad > 0 ? <li className="dsh-invest-executor-context-act-vpad" style={{ height: rowWindow.topPad }} aria-hidden="true" /> : null}
              {traces.slice(rowWindow.from, rowWindow.to + 1).map((entry, offset) => {
                const index = rowWindow.from + offset;
                const key = traceKey(index);
                const caller = callerLabel(t, entry);
                const callerSessionId = entry.strategySessionId ?? entry.sessionId ?? '';
                const open = expanded.has(key);
                const day = formatDay(entry.at, locale === 'zh' ? 'zh' : 'en');
                const previous = index === 0 ? undefined : traces[index - 1];
                const showDay = previous === undefined || formatDay(previous.at, locale === 'zh' ? 'zh' : 'en') !== day;
                return (
                  <li
                    key={key}
                    className="dsh-invest-executor-context-act-entry"
                    data-trace={entry.action}
                    data-caller={caller || undefined}
                    data-outcome={entry.outcome}
                    data-highlight={highlight === entry.action}
                    ref={rowWindow.measure(key)}
                    data-vrow-key={key}
                    onMouseEnter={() => onHoverAction(entry.action)}
                    onMouseLeave={() => onHoverAction(null)}
                  >
                    {showDay ? <div className="dsh-invest-executor-context-act-day" data-day>{day}</div> : null}
                    <button
                      type="button"
                      className="dsh-invest-executor-context-act-entry-row"
                      data-trace-row
                      tabIndex={rowWindow.tabIndexFor(key)}
                      aria-expanded={open}
                      onFocus={() => rowWindow.setActiveKey(key)}
                      onClick={() => toggle(key)}
                    >
                      <time className="dsh-invest-executor-context-act-time">{formatTime(entry.at, locale)}</time>
                      <span className="dsh-invest-executor-context-act-stamp" data-outcome={entry.outcome}>
                        {outcomeLabel(t, entry.outcome)}
                      </span>
                      <span className="dsh-invest-executor-context-act-entry-action">
                        {showCaller && caller && (
                          <span className="dsh-invest-executor-context-act-caller" title={caller} data-strategy={!!entry.strategySessionId}>
                            <span>{caller}</span>
                            <span aria-label={caller}>
                              {entry.strategySessionId ? 'S' : 'A'}·{callerSessionId.length > 6
                                ? callerSessionId.slice(0, 2) + '…' + callerSessionId.slice(-3)
                                : callerSessionId}
                            </span>
                          </span>
                        )}
                        <span className="dsh-invest-executor-context-act-entry-name" title={entry.action}>{entry.action}</span>
                        {entry.meta ? <Tag>{text(t, 'executor.actions.meta')}</Tag> : null}
                        {entry.payload === undefined ? null : (
                          <span className="dsh-invest-executor-context-act-entry-payload">{entry.payload}</span>
                        )}
                      </span>
                      {entry.code === undefined ? null : <code className="dsh-invest-executor-context-act-code">{entry.code}</code>}
                      <span className="dsh-invest-executor-context-act-ms">{entry.ms} ms</span>
                    </button>
                    {!open ? null : (
                      <div className="dsh-invest-executor-context-act-entry-args" data-trace-args>
                        <strong>{caller && caller + ' · '}{entry.action}</strong>
                        {entry.code && <code>{entry.code}</code>}
                        <span className="dsh-invest-executor-context-act-field-label">{text(t, 'executor.actions.debug.args')}</span>{' '}
                        <code>{entry.argKeys.length === 0 ? '—' : entry.argKeys.join(', ')}</code>
                        {entry.payload === undefined ? null : (
                          <pre className="dsh-invest-executor-context-act-pre" data-trace-payload>{entry.payload}</pre>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
              {rowWindow.bottomPad > 0 ? <li className="dsh-invest-executor-context-act-vpad" style={{ height: rowWindow.bottomPad }} aria-hidden="true" /> : null}
            </ol>
          </>
        )}
      </div>
    </section>
  );
}

/**
 * 页签正文。
 * @param props - 会话视图、语言 hub、可注入的 fetch。
 * @returns 当前执行会话的上下文。
 */
export function ActionsTab(props: ActionsTabProps): ReactElement {
  const { view } = props;
  const [scope, setScope] = useActionsViewState(JSON.stringify([view.executorSessionId]));
  const agents = view.link.sessionIds ?? [];
  const strategies = view.strategies ?? [];
  const choice = scope.traceScope;
  const count = agents.length + strategies.length;
  const agentSessionId = count === 1 ? agents[0]
    : choice?.kind === 'agent' && agents.includes(choice.agentSessionId) ? choice.agentSessionId : undefined;
  const strategySessionId = count === 1 ? strategies[0]?.strategySessionId
    : choice?.kind === 'strategy' && strategies.some(link => link.strategySessionId === choice.strategySessionId)
      ? choice.strategySessionId : undefined;
  const traceScope = useMemo<TraceScope | undefined>(() => {
    if (choice?.kind === 'all' && count > 0) return ALL_CALLERS;
    if (agentSessionId) return { kind: 'agent', agentSessionId };
    if (strategySessionId) return { kind: 'strategy', strategySessionId };
    return count ? { kind: 'all' } : undefined;
  }, [agentSessionId, strategySessionId, choice?.kind, count]);
  // A failed refresh may keep stale data only within the same executor and caller.
  const scopeKey = JSON.stringify([view.executorSessionId, traceScope]);
  return (
    <SessionContext {...props} key={scopeKey} scopeKey={scopeKey} traceScope={traceScope}
      panel={scope.panel ?? (traceScope ? 'monitor' : 'directory')}
      onPanel={panel => setScope({ panel })}
      onScope={value => setScope({ traceScope: value })} />
  );
}

function SessionContext({ view, hub, fetchImpl, scopeKey, traceScope, panel, onPanel, onScope }: ActionsTabProps & {
  readonly scopeKey: string;
  readonly traceScope: TraceScope | undefined;
  readonly panel: ContextPanel;
  onPanel(panel: ContextPanel): void;
  onScope(scope: TraceScope): void;
}): ReactElement {
  useSyncExternalStore(hub.subscribe, hub.getSnapshot, hub.getSnapshot);
  const locale = hub.locale();
  const t: Translate = (key, params) => hub.t(key, params);
  const sessionId = traceScope?.kind === 'agent' ? traceScope.agentSessionId : undefined;
  const executorSessionId = view.executorSessionId;
  const eventPanel = useRef<HTMLDivElement>(null);
  const [catalog, setCatalog] = useState<LoadState<ActionCatalogData>>({ status: 'loading' });
  const [cursor, setCursor] = useState<TraceCursor>();
  const [summary, setSummary] = useState<LoadState<CallStatistics>>({ status: 'loading' });
  const [traces, setTraces] = useState<LoadState<ActionTraceData>>({ status: 'loading' });
  const readScope = traceScope ?? (panel === 'monitor' ? ALL_CALLERS : undefined);
  const movePage = (next?: TraceCursor): void => {
    setTraces({ status: 'loading' });
    setCursor(next);
  };
  const [reload, setReload] = useState(0);
  const [tick, setTick] = useState(0);
  const eventTick = cursor ? 0 : tick;
  const [viewState, updateViewState] = useActionsViewState(scopeKey);
  const { query, composeQuery, side, catalogSort, selected, traceFilter, traceQuery, range, latencySort, actionFilter } = viewState;
  const setQuery = (value: string): void => updateViewState({ query: value });
  const setSide = (value: 'all' | 'host' | 'client'): void => updateViewState({ side: value });
  const setSelected = (value: string | null): void => updateViewState({ selected: value });
  const search = traceQuery.trim();
  const requestedSearch = useRef(search);
  function changeEvents(outcome: TraceFilter, action: string | null, input: string): void {
    if (cursor || outcome !== traceFilter || action !== actionFilter || input.trim() !== search) movePage();
    updateViewState({ traceFilter: outcome, actionFilter: action, traceQuery: input });
  }
  const showEvents = (outcome: TraceFilter, action: string | null = null, input = ''): void => {
    changeEvents(outcome, action, input);
    onPanel('monitor');
    requestAnimationFrame(() => eventPanel.current?.scrollIntoView?.({ block: 'nearest' }));
  };
  const setTraceFilter = (value: TraceFilter): void => changeEvents(value, actionFilter, traceQuery);
  const setTraceQuery = (value: string): void => changeEvents(traceFilter, actionFilter, value);
  const setRange = (value: TraceRange): void => {
    if (range === value) return;
    setSummary({ status: 'loading' });
    movePage();
    updateViewState({ range: value });
  };
  const setLatencySort = (value: LatencySort): void => updateViewState({ latencySort: value });
  const [hoveredAction, setHoveredAction] = useState<string | null>(null);
  const read = fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);

  useEffect(() => {
    if (read === undefined) return undefined;
    const controller = new AbortController();
    setCatalog((prev) => (prev.data === undefined ? { status: 'loading' } : { status: 'ready', data: prev.data }));
    void fetchActionCatalog(read, sessionId, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.ok) setCatalog({ status: 'ready', data: result.data });
      else {
        setCatalog((prev) => (prev.data === undefined
          ? { status: 'error', message: result.message }
          : { status: 'ready', data: prev.data, stale: true, message: result.message }));
      }
    });
    return () => controller.abort();
  }, [read, sessionId, reload]);

  useEffect(() => {
    if (read === undefined || readScope === undefined) {
      setTraces({ status: 'ready' });
      return undefined;
    }
    const controller = new AbortController();
    setTraces((prev) => (prev.data === undefined ? { status: 'loading' } : { status: 'ready', data: prev.data }));
    const load = async () => {
      requestedSearch.current = search;
      const result = await fetchActionTraces(read, executorSessionId, readScope, controller.signal, 100, cursor, range, {
        search, action: actionFilter, outcome: traceFilter,
      });
      if (controller.signal.aborted) return;
      if (result.ok) setTraces({ status: 'ready', data: result.data });
      else {
        setTraces((prev) => (prev.data === undefined
          ? { status: 'error', message: result.message }
          : { status: 'ready', data: prev.data, stale: true, message: result.message }));
      }
    };
    // Delay typing only. Paging, clearing and exact filters are immediate.
    const delay = search && search !== requestedSearch.current;
    const timer = delay ? setTimeout(() => void load(), 200) : undefined;
    if (!delay) void load();
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [read, executorSessionId, readScope, reload, eventTick, cursor, range, search, actionFilter, traceFilter]);

  useEffect(() => {
    if (!read || !readScope) {
      setSummary({ status: 'ready' });
      return undefined;
    }
    const controller = new AbortController();
    void fetchCallStatistics(read, executorSessionId, readScope, range, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      if (result.ok) setSummary({ status: 'ready', data: result.data });
      else setSummary(prev => prev.data
        ? { status: 'ready', data: prev.data, stale: true, message: result.message }
        : { status: 'error', message: result.message });
    });
    return () => controller.abort();
  }, [read, executorSessionId, readScope, reload, tick, range]);

  useEffect(() => {
    if (!readScope) return undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    const stop = (): void => {
      if (timer === undefined) return;
      clearInterval(timer);
      timer = undefined;
    };
    const start = (): void => {
      if (timer !== undefined) return;
      timer = setInterval(() => setTick((value) => value + 1), POLL_MS);
    };
    /* 页面在后台时不发这一拍;切回前台先补一次,不等下一个 5s。 */
    const sync = (wake: boolean): void => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        stop();
        return;
      }
      if (wake) setTick((value) => value + 1);
      start();
    };
    sync(false);
    const onChange = (): void => { sync(true); };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onChange);
    return () => {
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onChange);
      stop();
    };
  }, [readScope, reload]);

  const compose = useMemo(() => composeActionGroups(view), [view]);
  const actions = catalog.data?.actions ?? [];
  const statistics = summary.data;
  const statsError = summary.status === 'error' ? summary.message : undefined;
  const older = traces.data?.nextBeforeSeq;
  const newer = traces.data?.nextAfterSeq;
  const callCounts = useMemo(() => new Map(statistics?.actions.map(row => [row.action, row.calls])), [statistics]);
  const catalogError = catalog.status === 'error' ? catalog.message : undefined;
  const traceError = traces.status === 'error' ? traces.message : undefined;
  const stale = summary.stale === true || catalog.stale === true || traces.stale === true;
  const retry = (): void => setReload((value) => value + 1);
  const dirty = composeQuery !== '' || catalogSort !== 'name' || query !== '' || side !== 'all' || selected !== null || traceFilter !== 'all'
    || traceQuery !== '' || range !== 'all' || latencySort !== 'total' || actionFilter !== null;
  const reset = (): void => updateViewState({
    query: '', composeQuery: '', side: 'all', catalogSort: 'name', selected: null, traceFilter: 'all', traceQuery: '',
    range: 'all', latencySort: 'total', actionFilter: null,
  });

  return (
    <section className="dsh-invest-executor-context dsh-invest-executor-context-actions" data-actions-tab={view.executorSessionId}>
      <div className="dsh-invest-executor-context-act-dashboard">
        <DashboardHead
          view={view}
          traceScope={traceScope}
          panel={panel}
          onPanel={value => { setHoveredAction(null); onPanel(value); }}
          onScope={onScope}
          range={range}
          dirty={dirty}
          t={t}
          onRange={setRange}
          onReset={() => { setRange('all'); changeEvents('all', null, ''); reset(); }}
          onRefresh={() => setReload((value) => value + 1)}
        />
        {stale ? <p className="dsh-invest-executor-context-act-notice" data-stale>{text(t, 'executor.actions.stale')}</p> : null}
        <div className="dsh-invest-executor-context-act-monitor" hidden={panel !== 'monitor'}>
          {!readScope ? null : (
            <div className="dsh-invest-executor-context-act-primary">
              <KpiCard
                statistics={statistics}
                loading={summary.status === 'loading'}
                error={statsError}
                t={t}
                onRetry={retry}
                onPick={showEvents}
              />
              {statistics?.current.total ? <TrendCard statistics={statistics} locale={locale} t={t} /> : null}
              <div className="dsh-invest-executor-context-act-log" ref={eventPanel}>
                <ActionEventsCard
                  showCaller={readScope.kind === 'all'}
                  traces={traces.data?.traces ?? []}
                  pager={readScope && (older !== undefined || cursor) && (
                    <nav className="dsh-invest-executor-context-act-pages" aria-label={text(t, 'executor.actions.page.label')}>
                      <span>{text(t, 'executor.actions.page.caption', { count: traces.data?.traces.length ?? 0 })}</span>
                      <div>
                        {cursor && (
                          <button type="button" data-page-latest onClick={() => movePage()}>
                            {text(t, 'executor.actions.page.latest')}
                          </button>
                        )}
                        {newer !== undefined && (
                          <button type="button" data-page-newer onClick={() => movePage({ afterSeq: newer })}>
                            {text(t, 'executor.actions.page.newer')}
                          </button>
                        )}
                        {older !== undefined && (
                          <button type="button" data-page-older onClick={() => movePage({ beforeSeq: older })}>
                            {text(t, 'executor.actions.page.older')}
                          </button>
                        )}
                      </div>
                    </nav>
                  )}
                  counts={actionFilter || traceQuery.trim() || traceFilter !== 'all' ? traces.data?.counts : statistics?.current}
                  pageKey={cursor?.beforeSeq ?? -(cursor?.afterSeq ?? 0)}
                  loading={traces.status === 'loading'}
                  filter={traceFilter}
                  actionFilter={actionFilter}
                  range={range}
                  highlight={hoveredAction}
                  query={traceQuery}
                  locale={locale}
                  error={traceError}
                  t={t}
                  onFilter={setTraceFilter}
                  onQuery={setTraceQuery}
                  onClearAction={() => changeEvents(traceFilter, null, traceQuery)}
                  onRetry={retry}
                  onHoverAction={setHoveredAction}
                />
              </div>
            </div>
          )}
          <div className="dsh-invest-executor-context-act-insights">
            {statistics?.current.total ? (
              <LatencyCard
                statistics={statistics}
                sort={latencySort}
                selected={actionFilter}
                loading={summary.status === 'loading'}
                error={statsError}
                locale={locale}
                t={t}
                onSort={setLatencySort}
                onHoverAction={setHoveredAction}
                onPickAction={action => showEvents(traceFilter, actionFilter === action ? null : action, traceQuery)}
                onRetry={retry}
              />
            ) : null}
            <StatsCard
              groups={compose}
              actions={actions}
              statistics={statistics}
              loading={catalog.status === 'loading' || summary.status === 'loading'}
              catalogError={catalogError}
              t={t}
              onRetry={retry}
            />
          </div>
        </div>
        <div className="dsh-invest-executor-context-act-directory" hidden={panel !== 'directory'}>
          <CatalogBook
            actions={actions}
            loading={catalog.status === 'loading'}
            status={catalog.status}
            error={catalogError}
            t={t}
            query={query}
            side={side}
            selected={selected}
            highlight={hoveredAction}
            calls={callCounts}
            sort={catalogSort}
            onQuery={setQuery}
            onSide={setSide}
            onSelect={setSelected}
            onRetry={retry}
            onHover={setHoveredAction}
            onSort={(value) => updateViewState({ catalogSort: value })}
            onFilterAction={traceScope ? name => showEvents('all', name) : undefined}
          />
          <ComposeCard groups={compose} highlight={hoveredAction} t={t}
            query={composeQuery} onQuery={value => updateViewState({ composeQuery: value })} />
        </div>
      </div>
    </section>
  );
}
