/**
 * 「动作」页签：Compose 动作、invest_action 目录、本会话调试。
 *
 * 三块数据来自两个来源：Compose 卡直接读 `view.actions`（spec 的 compose.actions
 * 的 UI action list，不建第二套注册表）；目录与痕迹读宿主的两条只读路由。页签
 * 只在激活时挂载，痕迹每 5s 轮询，卸下即停。
 *
 * @module dsh-invest-executor-context/client/components/actions-tab
 */
import type { ActionView, ExecutorSessionView } from 'dsh-invest-executor-api';
import type { ExecutorSessionTabProps } from 'dsh-invest-executor-ui';
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactElement } from 'react';
import {
  fetchActionCatalog,
  fetchActionTraces,
  type ActionCatalogData,
  type ActionCatalogEntry,
  type ActionTrace,
  type FetchLike,
} from '../action-catalog.ts';
import {
  catalogGroups,
  composeActionGroups,
  filterCatalog,
  filterTraces,
  type ComposeActionGroup,
} from '../actions-model.ts';
import type { LocaleHub } from '../i18n.ts';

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

function SchemaBlock({ value, label }: { readonly value: unknown; readonly label: string }): ReactElement {
  return (
    <div className="dsh-invest-executor-context-actions-schema">
      <div className="dsh-invest-executor-context-actions-label">{label}</div>
      <pre className="dsh-invest-executor-context-actions-pre">{JSON.stringify(value, null, 2)}</pre>
    </div>
  );
}

function Chip({ children, tone }: { readonly children: string; readonly tone?: string }): ReactElement {
  return <span className="dsh-invest-executor-context-actions-chip" data-tone={tone}>{children}</span>;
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

function formatTime(at: number, locale: string): string {
  try {
    return new Date(at).toLocaleTimeString(locale === 'zh' ? 'zh-CN' : 'en-US', { hour12: false });
  } catch {
    return new Date(at).toISOString().slice(11, 19);
  }
}

function outcomeLabel(t: Translate, outcome: ActionTrace['outcome']): string {
  return text(t, `executor.actions.outcome.${outcome}`);
}

function ComposeCard({
  groups,
  t,
}: {
  readonly groups: readonly ComposeActionGroup[];
  readonly t: Translate;
}): ReactElement {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const toggle = (key: string): void => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  return (
    <section className="dsh-invest-executor-context-card" data-section="compose" aria-label={text(t, 'executor.actions.compose.title')}>
      <header className="dsh-invest-executor-context-card-head">
        <span className="dsh-invest-executor-context-card-title">{text(t, 'executor.actions.compose.title')}</span>
        <span className="dsh-invest-executor-context-card-sub">
          {text(t, 'executor.actions.compose.sub', { count: groups.reduce((sum, group) => sum + group.total, 0) })}
        </span>
      </header>
      {groups.length === 0 ? (
        <div className="dsh-invest-executor-context-empty" data-empty="compose">
          <span className="dsh-invest-executor-context-empty-title">{text(t, 'executor.actions.compose.empty')}</span>
        </div>
      ) : (
        <div className="dsh-invest-executor-context-actions-compose">
          {groups.map((group) => (
            <div key={group.id} className="dsh-invest-executor-context-actions-group" data-compose-group={group.id}>
              <div className="dsh-invest-executor-context-actions-group-head">
                <span className="dsh-invest-executor-context-actions-group-title">
                  {group.id === 'compose' ? text(t, 'executor.actions.compose.compose') : group.label}
                </span>
                {modeLabel(t, group.mode) === undefined ? null : <Chip tone="muted">{modeLabel(t, group.mode)!}</Chip>}
                <span className="dsh-invest-executor-context-actions-count">
                  {text(t, 'executor.actions.compose.available', { available: group.available, total: group.total })}
                </span>
              </div>
              {group.rows.map((row) => {
                const key = `${group.id}:${row.actionId}`;
                const open = expanded.has(key);
                return (
                  <div key={key} className="dsh-invest-executor-context-actions-row-wrap">
                    <button
                      type="button"
                      className="dsh-invest-executor-context-actions-row"
                      data-compose-action={row.name}
                      aria-expanded={open}
                      onClick={() => toggle(key)}
                    >
                      <span className="dsh-invest-executor-context-actions-name">{row.name}</span>
                      <Chip tone="muted">{ownerLabel(t, row.owner)}</Chip>
                      <Chip tone={row.riskClass}>{riskLabel(t, row.riskClass)}</Chip>
                      <span className="dsh-invest-executor-context-actions-flag" data-available={row.available !== false}>
                        {row.available === false ? text(t, 'executor.actions.unavailable') : text(t, 'executor.actions.available')}
                      </span>
                    </button>
                    {!open ? null : (
                      <div className="dsh-invest-executor-context-actions-detail" data-compose-detail>
                        <SchemaBlock value={row.inputSchema} label="inputSchema" />
                        {row.capabilities === undefined ? null : (
                          <SchemaBlock value={row.capabilities} label={text(t, 'executor.actions.capabilities')} />
                        )}
                        <div className="dsh-invest-executor-context-actions-kv">
                          <span>{text(t, 'executor.actions.target')}</span>
                          <code>{JSON.stringify(row.target)}</code>
                        </div>
                        {row.admission === undefined ? null : (
                          <div className="dsh-invest-executor-context-actions-kv">
                            <span>{text(t, 'executor.actions.admission')}</span>
                            <code>{row.admission}</code>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function CatalogCard({
  actions,
  loading,
  t,
  query,
  side,
  selected,
  onQuery,
  onSide,
  onSelect,
}: {
  readonly actions: readonly ActionCatalogEntry[];
  readonly loading: boolean;
  readonly t: Translate;
  readonly query: string;
  readonly side: 'all' | 'host' | 'client';
  readonly selected: string | null;
  onQuery(value: string): void;
  onSide(value: 'all' | 'host' | 'client'): void;
  onSelect(name: string | null): void;
}): ReactElement {
  const filtered = useMemo(() => filterCatalog(actions, query, side), [actions, query, side]);
  const groups = useMemo(() => catalogGroups(filtered), [filtered]);
  const detail = filtered.find((entry) => entry.name === selected);
  const [copied, setCopied] = useState(false);
  const copy = (): void => {
    if (detail === undefined) return;
    const payload = detail.example ?? { name: detail.name, args: {} };
    void navigator.clipboard?.writeText(JSON.stringify(payload, null, 2)).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1_500);
    }).catch(() => undefined);
  };
  return (
    <section className="dsh-invest-executor-context-card" data-section="catalog" aria-label={text(t, 'executor.actions.catalog.title')}>
      <header className="dsh-invest-executor-context-card-head">
        <span className="dsh-invest-executor-context-card-title">{text(t, 'executor.actions.catalog.title')}</span>
        <span className="dsh-invest-executor-context-card-sub">{text(t, 'executor.actions.catalog.sub', { count: actions.length })}</span>
      </header>
      <div className="dsh-invest-executor-context-actions-tools">
        <input
          className="dsh-invest-executor-context-actions-search"
          data-catalog-search
          value={query}
          placeholder={text(t, 'executor.actions.catalog.search')}
          aria-label={text(t, 'executor.actions.catalog.search')}
          onChange={(event) => onQuery(event.target.value)}
        />
        <div className="dsh-invest-executor-context-actions-sides" role="group">
          {(['all', 'host', 'client'] as const).map((value) => (
            <button
              key={value}
              type="button"
              className="dsh-invest-executor-context-actions-side"
              data-side={value}
              aria-pressed={side === value}
              onClick={() => onSide(value)}
            >
              {text(t, `executor.actions.catalog.${value}`)}
            </button>
          ))}
        </div>
      </div>
      {loading ? (
        <div className="dsh-invest-executor-context-actions-hint" data-catalog-loading>{text(t, 'executor.actions.loading')}</div>
      ) : actions.length === 0 ? (
        <div className="dsh-invest-executor-context-empty" data-empty="catalog">
          <span className="dsh-invest-executor-context-empty-title">{text(t, 'executor.actions.catalog.empty')}</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="dsh-invest-executor-context-empty" data-empty="catalog-filter">
          <span className="dsh-invest-executor-context-empty-title">{text(t, 'executor.actions.catalog.noMatch')}</span>
        </div>
      ) : (
        <div className="dsh-invest-executor-context-actions-catalog">
          <div className="dsh-invest-executor-context-actions-list">
            {groups.map((group) => (
              <div key={group.id} className="dsh-invest-executor-context-actions-group" data-catalog-group={group.id}>
                <div className="dsh-invest-executor-context-actions-group-head">
                  <span className="dsh-invest-executor-context-actions-group-title">
                    {group.id === '' ? text(t, 'executor.actions.catalog.other') : group.id}
                  </span>
                  <span className="dsh-invest-executor-context-actions-count">{group.actions.length}</span>
                </div>
                {group.actions.map((entry) => (
                  <button
                    key={entry.name}
                    type="button"
                    className="dsh-invest-executor-context-actions-row"
                    data-catalog-row={entry.name}
                    aria-pressed={selected === entry.name}
                    onClick={() => onSelect(selected === entry.name ? null : entry.name)}
                  >
                    <span className="dsh-invest-executor-context-actions-name">{entry.name}</span>
                    <span className="dsh-invest-executor-context-actions-row-title">{entry.title}</span>
                    <Chip tone={entry.side}>{sideLabel(t, entry.side)}</Chip>
                    {classLabel(t, entry.class) === undefined ? null : <Chip tone="muted">{classLabel(t, entry.class)!}</Chip>}
                    <Chip tone="muted">{text(t, `executor.actions.${entry.idempotency}`)}</Chip>
                    {entry.side === 'client' ? <Chip tone="ok">{text(t, 'executor.actions.catalog.ready')}</Chip> : null}
                  </button>
                ))}
              </div>
            ))}
          </div>
          {detail === undefined ? null : (
            <aside className="dsh-invest-executor-context-actions-detail" data-catalog-detail>
              <div className="dsh-invest-executor-context-actions-detail-head">
                <strong>{detail.title}</strong>
                <code>{detail.name}</code>
              </div>
              <div className="dsh-invest-executor-context-actions-chips">
                <Chip tone={detail.side}>{sideLabel(t, detail.side)}</Chip>
                {classLabel(t, detail.class) === undefined ? null : <Chip tone="muted">{classLabel(t, detail.class)!}</Chip>}
                <Chip tone="muted">{text(t, `executor.actions.${detail.idempotency}`)}</Chip>
                {detail.timeoutMs === undefined ? null : <Chip tone="muted">{text(t, 'executor.actions.detail.timeout', { ms: detail.timeoutMs })}</Chip>}
              </div>
              {detail.autoOpen === undefined ? null : (
                <div className="dsh-invest-executor-context-actions-kv">
                  <span>{text(t, 'executor.actions.detail.autoOpen')}</span>
                  <code>{detail.autoOpen}</code>
                </div>
              )}
              {detail.displayAt === undefined ? null : (
                <div className="dsh-invest-executor-context-actions-kv">
                  <span>{text(t, 'executor.actions.detail.displayAt')}</span>
                  <code>{detail.displayAt}</code>
                </div>
              )}
              <SchemaBlock value={detail.args} label={text(t, 'executor.actions.schema')} />
              {detail.example === undefined ? null : (
                <>
                  <div className="dsh-invest-executor-context-actions-label">{text(t, 'executor.actions.detail.example')}</div>
                  <pre className="dsh-invest-executor-context-actions-pre" data-catalog-example>{JSON.stringify(detail.example, null, 2)}</pre>
                  <div className="dsh-invest-executor-context-actions-actions">
                    <button type="button" className="dsh-invest-executor-context-actions-button" data-copy onClick={copy}>
                      {copied ? text(t, 'executor.actions.detail.copied') : text(t, 'executor.actions.detail.copy')}
                    </button>
                  </div>
                </>
              )}
            </aside>
          )}
        </div>
      )}
    </section>
  );
}

function DebugCard({
  link,
  client,
  clientActions,
  traces,
  since,
  loading,
  catalogStatus,
  catalogReady,
  filter,
  locale,
  t,
  onFilter,
}: {
  readonly link: ExecutorSessionView['link'];
  readonly client: ActionCatalogData['client'] | undefined;
  readonly clientActions: readonly ActionCatalogEntry[];
  readonly traces: readonly ActionTrace[];
  readonly since: number | undefined;
  readonly loading: boolean;
  readonly catalogStatus: 'loading' | 'ready' | 'error';
  readonly catalogReady: boolean;
  readonly filter: 'all' | 'issues';
  readonly locale: string;
  readonly t: Translate;
  onFilter(value: 'all' | 'issues'): void;
}): ReactElement {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const filtered = filterTraces(traces, filter);
  const toggle = (key: string): void => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  if (link.sessionId === undefined) {
    return (
      <section className="dsh-invest-executor-context-card" data-section="debug" aria-label={text(t, 'executor.actions.debug.title')}>
        <header className="dsh-invest-executor-context-card-head">
          <span className="dsh-invest-executor-context-card-title">{text(t, 'executor.actions.debug.title')}</span>
        </header>
        <div className="dsh-invest-executor-context-actions-hint" data-debug-unlinked>
          {text(t, 'executor.actions.debug.unlinked')}
        </div>
      </section>
    );
  }
  return (
    <section className="dsh-invest-executor-context-card" data-section="debug" data-debug-linked aria-label={text(t, 'executor.actions.debug.title')}>
      <header className="dsh-invest-executor-context-card-head">
        <span className="dsh-invest-executor-context-card-title">{text(t, 'executor.actions.debug.title')}</span>
        <span className="dsh-invest-executor-context-card-sub">{linkLabel(t, link.status)}</span>
      </header>
      <div className="dsh-invest-executor-context-actions-debug">
        {!catalogReady ? (
          <div className="dsh-invest-executor-context-actions-hint" data-debug-catalog={catalogStatus}>
            {text(t, catalogStatus === 'loading' ? 'executor.actions.debug.reading' : 'executor.actions.debug.unavailable')}
          </div>
        ) : (
          <>
            <div className="dsh-invest-executor-context-actions-kv">
              <span>{text(t, 'executor.actions.debug.readyPath')}</span>
              <code data-ready-path>{client?.path ?? text(t, 'executor.actions.debug.none')}</code>
            </div>
            <div className="dsh-invest-executor-context-actions-kv">
              <span>{text(t, 'executor.actions.debug.paths', { count: client?.paths.length ?? 0 })}</span>
              <code>{(client?.paths ?? []).join(', ') || text(t, 'executor.actions.debug.none')}</code>
            </div>
            <div className="dsh-invest-executor-context-actions-client">
              <div className="dsh-invest-executor-context-actions-label">{text(t, 'executor.actions.debug.clientActions')}</div>
              {clientActions.length === 0 ? (
                <div className="dsh-invest-executor-context-actions-hint">{text(t, 'executor.actions.debug.noClientActions')}</div>
              ) : (
                clientActions.map((entry) => (
                  <span key={entry.name} className="dsh-invest-executor-context-actions-chip" data-client-action={entry.name}>
                    {entry.name}
                  </span>
                ))
              )}
            </div>
          </>
        )}
        <div className="dsh-invest-executor-context-actions-traces">
          <div className="dsh-invest-executor-context-actions-tools">
            <span className="dsh-invest-executor-context-actions-label">{text(t, 'executor.actions.debug.traces')}</span>
            <div className="dsh-invest-executor-context-actions-sides" role="group">
              {(['all', 'issues'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  className="dsh-invest-executor-context-actions-side"
                  data-trace-filter={value}
                  aria-pressed={filter === value}
                  onClick={() => onFilter(value)}
                >
                  {text(t, `executor.actions.debug.${value}`)}
                </button>
              ))}
            </div>
          </div>
          {loading ? (
            <div className="dsh-invest-executor-context-actions-hint">{text(t, 'executor.actions.loading')}</div>
          ) : filtered.length === 0 ? (
            <div className="dsh-invest-executor-context-empty" data-empty="traces">
              <span className="dsh-invest-executor-context-empty-title">
                {traces.length > 0
                  ? text(t, 'executor.actions.debug.noIssues')
                  : since === undefined
                    ? text(t, 'executor.actions.debug.tracesUnavailable')
                    : text(t, 'executor.actions.debug.empty')}
              </span>
            </div>
          ) : (
            filtered.map((entry, index) => {
              const key = `${entry.at}:${entry.action}:${index}`;
              const open = expanded.has(key);
              return (
                <div key={key} className="dsh-invest-executor-context-actions-trace" data-trace={entry.action} data-outcome={entry.outcome}>
                  <button type="button" className="dsh-invest-executor-context-actions-trace-row" aria-expanded={open} onClick={() => toggle(key)}>
                    <span className="dsh-invest-executor-context-actions-time">{formatTime(entry.at, locale)}</span>
                    <span className="dsh-invest-executor-context-actions-name">{entry.action}</span>
                    <span className="dsh-invest-executor-context-actions-outcome" data-outcome={entry.outcome}>{outcomeLabel(t, entry.outcome)}</span>
                    {entry.code === undefined ? null : <code>{entry.code}</code>}
                    <span className="dsh-invest-executor-context-actions-ms">{entry.ms} ms</span>
                    {entry.meta ? <Chip tone="muted">{text(t, 'executor.actions.meta')}</Chip> : null}
                  </button>
                  {!open ? null : (
                    <div className="dsh-invest-executor-context-actions-detail" data-trace-args>
                      <span>{text(t, 'executor.actions.debug.args')}</span>{' '}
                      <code>{entry.argKeys.length === 0 ? '—' : entry.argKeys.join(', ')}</code>
                    </div>
                  )}
                </div>
              );
            })
          )}
          <div className="dsh-invest-executor-context-actions-footnote">{text(t, 'executor.actions.debug.footnote')}</div>
        </div>
      </div>
    </section>
  );
}

/**
 * 页签正文。
 * @param props - 会话视图、语言 hub、可注入的 fetch。
 * @returns 三块卡片。
 */
export function ActionsTab({ view, hub, fetchImpl }: ActionsTabProps): ReactElement {
  useSyncExternalStore(hub.subscribe, hub.getSnapshot, hub.getSnapshot);
  const locale = hub.locale();
  const t: Translate = (key, params) => hub.t(key, params);
  const sessionId = view.link.sessionId;
  const [catalog, setCatalog] = useState<LoadState<ActionCatalogData>>({ status: 'loading' });
  const [traces, setTraces] = useState<LoadState<{ readonly since: number; readonly traces: readonly ActionTrace[] }>>({ status: 'loading' });
  const [reload, setReload] = useState(0);
  const [tick, setTick] = useState(0);
  const [query, setQuery] = useState('');
  const [side, setSide] = useState<'all' | 'host' | 'client'>('all');
  const [selected, setSelected] = useState<string | null>(null);
  const [traceFilter, setTraceFilter] = useState<'all' | 'issues'>('all');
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
    if (read === undefined || sessionId === undefined) {
      setTraces({ status: 'ready' });
      return undefined;
    }
    const controller = new AbortController();
    setTraces((prev) => (prev.data === undefined ? { status: 'loading' } : { status: 'ready', data: prev.data }));
    void fetchActionTraces(read, sessionId, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      if (result.ok) setTraces({ status: 'ready', data: result.data });
      else {
        setTraces((prev) => (prev.data === undefined
          ? { status: 'error', message: result.message }
          : { status: 'ready', data: prev.data, stale: true, message: result.message }));
      }
    });
    return () => controller.abort();
  }, [read, sessionId, reload, tick]);

  useEffect(() => {
    if (sessionId === undefined) return undefined;
    const timer = setInterval(() => setTick((value) => value + 1), POLL_MS);
    return () => clearInterval(timer);
  }, [sessionId, reload]);

  const compose = useMemo(() => composeActionGroups(view), [view]);
  const actions = catalog.data?.actions ?? [];
  const clientActions = useMemo(() => actions.filter((entry) => entry.side === 'client'), [actions]);
  const client = catalog.data?.client;
  const error = catalog.status === 'error' ? catalog.message : traces.status === 'error' ? traces.message : undefined;
  const stale = catalog.stale === true || traces.stale === true;

  return (
    <section className="dsh-invest-executor-context dsh-invest-executor-context-actions" data-actions-tab={view.executorSessionId}>
      <header className="dsh-invest-executor-context-actions-head">
        <div>
          <h2 className="dsh-invest-executor-context-actions-title">{text(t, 'executor.actions.tab')}</h2>
          <div className="dsh-invest-executor-context-actions-sub">
            {sessionId === undefined
              ? linkLabel(t, view.link.status)
              : `${text(t, 'executor.actions.debug.linked')} · ${linkLabel(t, view.link.status)}`}
          </div>
        </div>
        <button type="button" className="dsh-invest-executor-context-actions-button" data-actions-refresh onClick={() => setReload((value) => value + 1)}>
          {text(t, 'executor.actions.refresh')}
        </button>
      </header>
      {error === undefined ? null : (
        <div className="dsh-invest-executor-context-actions-error" data-actions-error role="alert">
          <span>{text(t, 'executor.actions.error', { message: error })}</span>
          <button type="button" className="dsh-invest-executor-context-actions-button" data-actions-retry onClick={() => setReload((value) => value + 1)}>
            {text(t, 'executor.actions.retry')}
          </button>
        </div>
      )}
      {stale ? <div className="dsh-invest-executor-context-actions-hint" data-stale>{text(t, 'executor.actions.stale')}</div> : null}
      <ComposeCard groups={compose} t={t} />
      <CatalogCard
        actions={actions}
        loading={catalog.status === 'loading'}
        t={t}
        query={query}
        side={side}
        selected={selected}
        onQuery={setQuery}
        onSide={setSide}
        onSelect={setSelected}
      />
      <DebugCard
        link={view.link}
        client={client}
        clientActions={clientActions}
        traces={traces.data?.traces ?? []}
        since={traces.data?.since}
        loading={traces.status === 'loading'}
        catalogStatus={catalog.status}
        catalogReady={catalog.data !== undefined}
        filter={traceFilter}
        locale={locale}
        t={t}
        onFilter={setTraceFilter}
      />
    </section>
  );
}
