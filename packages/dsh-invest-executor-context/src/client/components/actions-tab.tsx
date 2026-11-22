/**
 * 「动作」页签：一张能力台账，而不是一叠卡片。
 *
 * 三块数据来自两个来源：Compose 卡直接读 `view.actions`（spec 的 compose.actions
 * 的 UI action list，不建第二套注册表）；目录与痕迹读宿主的两条只读路由。页签
 * 只在激活时挂载，痕迹每 5s 轮询，卸下即停。
 *
 * 视觉上刻意保持「台账」：双线分节、左侧索引、状态印章；唯一的高光是执行器
 * readiness 信号灯。卡片式圆角容器在这里一律不用。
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
  schemaParamsOf,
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

function SectionHead({
  title,
  meta,
}: {
  readonly title: string;
  readonly meta: string;
}): ReactElement {
  return (
    <header className="dsh-invest-executor-context-act-band-head">
      <h3 className="dsh-invest-executor-context-act-band-title">{title}</h3>
      <span className="dsh-invest-executor-context-act-band-meta">{meta}</span>
    </header>
  );
}

function Tag({ children, tone }: { readonly children: string; readonly tone?: string }): ReactElement {
  return <span className="dsh-invest-executor-context-act-tag" data-tone={tone}>{children}</span>;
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

function formatTime(at: number, locale: string): string {
  try {
    return new Date(at).toLocaleTimeString(locale === 'zh' ? 'zh-CN' : 'en-US', { hour12: false });
  } catch {
    return new Date(at).toISOString().slice(11, 19);
  }
}

function toneOf(group: ComposeActionGroup): string {
  if (group.total === 0) return 'idle';
  if (group.available === 0) return 'bad';
  return group.available === group.total ? 'good' : 'warn';
}

function Mast({
  groups,
  clientActions,
  clientKnown,
  view,
  t,
  onRefresh,
}: {
  readonly groups: readonly ComposeActionGroup[];
  readonly clientActions: readonly ActionCatalogEntry[];
  readonly clientKnown: boolean;
  readonly view: ExecutorSessionView;
  readonly t: Translate;
  onRefresh(): void;
}): ReactElement {
  return (
    <header className="dsh-invest-executor-context-act-mast">
      <div className="dsh-invest-executor-context-act-mast-lead">
        <h2 className="dsh-invest-executor-context-act-title">{text(t, 'executor.actions.tab')}</h2>
        <p className="dsh-invest-executor-context-act-kicker">
          {view.link.sessionId === undefined
            ? linkLabel(t, view.link.status)
            : `${text(t, 'executor.actions.debug.linked')} · ${linkLabel(t, view.link.status)}`}
        </p>
      </div>
      <div className="dsh-invest-executor-context-act-signal" role="group" aria-label={text(t, 'executor.actions.compose.title')}>
        {groups.map((group) => (
          <div
            key={group.id}
            className="dsh-invest-executor-context-act-lamp"
            data-lamp={group.id}
            data-tone={toneOf(group)}
          >
            <span className="dsh-invest-executor-context-act-lamp-label">
              {group.id === 'compose' ? text(t, 'executor.actions.compose.compose') : group.label}
            </span>
            <span className="dsh-invest-executor-context-act-lamp-track" aria-hidden="true">
              <i style={{ width: `${group.total === 0 ? 0 : Math.round((group.available / group.total) * 100)}%` }} />
            </span>
            <span className="dsh-invest-executor-context-act-lamp-count">
              {group.available}/{group.total}
            </span>
          </div>
        ))}
        <div
          className="dsh-invest-executor-context-act-lamp"
          data-lamp="client"
          data-tone={clientActions.length === 0 || !clientKnown ? 'idle' : 'good'}
        >
          <span className="dsh-invest-executor-context-act-lamp-label">{text(t, 'executor.actions.catalog.client')}</span>
          <span className="dsh-invest-executor-context-act-lamp-track" aria-hidden="true">
            <i style={{ width: clientActions.length === 0 || !clientKnown ? 0 : 100 }} />
          </span>
          <span className="dsh-invest-executor-context-act-lamp-count">{clientKnown ? clientActions.length : '—'}</span>
        </div>
      </div>
      <button type="button" className="dsh-invest-executor-context-act-button" data-actions-refresh onClick={onRefresh}>
        {text(t, 'executor.actions.refresh')}
      </button>
    </header>
  );
}

function ComposeLedger({ groups, t }: { readonly groups: readonly ComposeActionGroup[]; readonly t: Translate }): ReactElement {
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
    <section className="dsh-invest-executor-context-act-band" data-section="compose">
      <SectionHead
        title={text(t, 'executor.actions.compose.title')}
        meta={`${text(t, 'executor.actions.compose.sub', { count: total })} · ${available}/${total} ${text(t, 'executor.actions.available')}`}
      />
      {groups.length === 0 ? (
        <p className="dsh-invest-executor-context-act-empty" data-empty="compose">
          {text(t, 'executor.actions.compose.empty')}
        </p>
      ) : (
        <div className="dsh-invest-executor-context-act-groups">
          {groups.map((group) => (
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
    </section>
  );
}

function CatalogDetail({ entry, t }: { readonly entry: ActionCatalogEntry; readonly t: Translate }): ReactElement {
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
  readonly status: 'loading' | 'ready' | 'error';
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
  return (
    <section className="dsh-invest-executor-context-act-band" data-section="catalog">
      <SectionHead
        title={text(t, 'executor.actions.catalog.title')}
        meta={status === 'error' && actions.length === 0 ? '—' : text(t, 'executor.actions.catalog.sub', { count: actions.length })}
      />
      <div className="dsh-invest-executor-context-act-tools">
        <input
          className="dsh-invest-executor-context-act-search"
          data-catalog-search
          value={query}
          placeholder={text(t, 'executor.actions.catalog.search')}
          aria-label={text(t, 'executor.actions.catalog.search')}
          onChange={(event) => onQuery(event.target.value)}
        />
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
            </button>
          ))}
        </div>
      </div>
      {loading ? (
        <div className="dsh-invest-executor-context-act-loading" data-catalog-loading>
          <span className="dsh-invest-executor-context-act-sr">{text(t, 'executor.actions.loading')}</span>
          <i /><i /><i />
        </div>
      ) : actions.length === 0 && status === 'error' ? (
        <p className="dsh-invest-executor-context-act-note" data-empty="catalog-unavailable">{text(t, 'executor.actions.catalog.unavailable')}</p>
      ) : actions.length === 0 ? (
        <p className="dsh-invest-executor-context-act-empty" data-empty="catalog">{text(t, 'executor.actions.catalog.empty')}</p>
      ) : filtered.length === 0 ? (
        <p className="dsh-invest-executor-context-act-empty" data-empty="catalog-filter">{text(t, 'executor.actions.catalog.noMatch')}</p>
      ) : (
        <div className="dsh-invest-executor-context-act-index-list">
          {groups.map((group) => (
            <div key={group.id} className="dsh-invest-executor-context-act-index-group" data-catalog-group={group.id}>
              <h4 className="dsh-invest-executor-context-act-index-title">
                {group.id === '' ? text(t, 'executor.actions.catalog.other') : group.id}
                <span>{group.actions.length}</span>
              </h4>
              {group.actions.map((entry) => {
                const open = selected === entry.name;
                return (
                  <div key={entry.name} className="dsh-invest-executor-context-act-catalog-item">
                    <button
                      type="button"
                      className="dsh-invest-executor-context-act-catalog-row"
                      data-catalog-row={entry.name}
                      aria-expanded={open}
                      onClick={() => onSelect(open ? null : entry.name)}
                    >
                      <span className="dsh-invest-executor-context-act-catalog-mark" aria-hidden="true">{open ? '−' : '+'}</span>
                      <span className="dsh-invest-executor-context-act-catalog-name">{entry.name}</span>
                      <span className="dsh-invest-executor-context-act-catalog-side">{sideLabel(t, entry.side)}</span>
                    </button>
                    {open ? <CatalogDetail entry={entry} t={t} /> : null}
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

function DebugLog({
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
      <section className="dsh-invest-executor-context-act-band" data-section="debug">
        <SectionHead title={text(t, 'executor.actions.debug.title')} meta={linkLabel(t, link.status)} />
        <p className="dsh-invest-executor-context-act-empty" data-debug-unlinked>
          {text(t, 'executor.actions.debug.unlinked')}
        </p>
      </section>
    );
  }
  return (
    <section className="dsh-invest-executor-context-act-band" data-section="debug" data-debug-linked>
      <SectionHead title={text(t, 'executor.actions.debug.title')} meta={linkLabel(t, link.status)} />
      <div className="dsh-invest-executor-context-act-log-meta">
        {!catalogReady ? (
          <p className="dsh-invest-executor-context-act-note" data-debug-catalog={catalogStatus}>
            {text(t, catalogStatus === 'loading' ? 'executor.actions.debug.reading' : 'executor.actions.debug.unavailable')}
          </p>
        ) : (
          <>
            <div className="dsh-invest-executor-context-act-fact">
              <span className="dsh-invest-executor-context-act-field-label">{text(t, 'executor.actions.debug.readyPath')}</span>
              <strong data-ready-path>{client?.path ?? text(t, 'executor.actions.debug.none')}</strong>
            </div>
            <div className="dsh-invest-executor-context-act-fact">
              <span className="dsh-invest-executor-context-act-field-label">
                {text(t, 'executor.actions.debug.paths', { count: client?.paths.length ?? 0 })}
              </span>
              <span>{(client?.paths ?? []).join(', ') || text(t, 'executor.actions.debug.none')}</span>
            </div>
            <div className="dsh-invest-executor-context-act-fact dsh-invest-executor-context-act-fact-wide">
              <span className="dsh-invest-executor-context-act-field-label">{text(t, 'executor.actions.debug.clientActions')}</span>
              <span className="dsh-invest-executor-context-act-client-list">
                {clientActions.length === 0
                  ? text(t, 'executor.actions.debug.noClientActions')
                  : clientActions.map((entry) => (
                    <span key={entry.name} className="dsh-invest-executor-context-act-client" data-client-action={entry.name}>
                      {entry.name}
                    </span>
                  ))}
              </span>
            </div>
          </>
        )}
      </div>
      <div className="dsh-invest-executor-context-act-log">
        <div className="dsh-invest-executor-context-act-log-head">
          <span className="dsh-invest-executor-context-act-field-label">{text(t, 'executor.actions.debug.traces')}</span>
          <div className="dsh-invest-executor-context-act-filters" role="group">
            {(['all', 'issues'] as const).map((value) => (
              <button
                key={value}
                type="button"
                className="dsh-invest-executor-context-act-filter"
                data-trace-filter={value}
                aria-pressed={filter === value}
                onClick={() => onFilter(value)}
              >
                {text(t, `executor.actions.debug.${value}`)}
              </button>
            ))}
          </div>
          <span className="dsh-invest-executor-context-act-log-rule" aria-hidden="true" />
        </div>
        {loading ? (
          <div className="dsh-invest-executor-context-act-loading">
            <span className="dsh-invest-executor-context-act-sr">{text(t, 'executor.actions.loading')}</span>
            <i /><i /><i />
          </div>
        ) : filtered.length === 0 ? (
          <p className="dsh-invest-executor-context-act-empty" data-empty="traces">
            {traces.length > 0
              ? text(t, 'executor.actions.debug.noIssues')
              : since === undefined
                ? text(t, 'executor.actions.debug.tracesUnavailable')
                : text(t, 'executor.actions.debug.empty')}
          </p>
        ) : (
          <ol className="dsh-invest-executor-context-act-entries">
            {filtered.map((entry, index) => {
              const key = `${entry.at}:${entry.action}:${index}`;
              const open = expanded.has(key);
              return (
                <li key={key} className="dsh-invest-executor-context-act-entry" data-trace={entry.action} data-outcome={entry.outcome}>
                  <button type="button" className="dsh-invest-executor-context-act-entry-row" aria-expanded={open} onClick={() => toggle(key)}>
                    <time className="dsh-invest-executor-context-act-time">{formatTime(entry.at, locale)}</time>
                    <span className="dsh-invest-executor-context-act-stamp" data-outcome={entry.outcome}>
                      {outcomeLabel(t, entry.outcome)}
                    </span>
                    <span className="dsh-invest-executor-context-act-entry-name">{entry.action}</span>
                    {entry.code === undefined ? null : <code className="dsh-invest-executor-context-act-code">{entry.code}</code>}
                    <span className="dsh-invest-executor-context-act-ms">{entry.ms} ms</span>
                    {entry.meta ? <Tag>{text(t, 'executor.actions.meta')}</Tag> : null}
                  </button>
                  {!open ? null : (
                    <div className="dsh-invest-executor-context-act-entry-args" data-trace-args>
                      <span className="dsh-invest-executor-context-act-field-label">{text(t, 'executor.actions.debug.args')}</span>{' '}
                      <code>{entry.argKeys.length === 0 ? '—' : entry.argKeys.join(', ')}</code>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        <p className="dsh-invest-executor-context-act-footnote">{text(t, 'executor.actions.debug.footnote')}</p>
      </div>
    </section>
  );
}

/**
 * 页签正文。
 * @param props - 会话视图、语言 hub、可注入的 fetch。
 * @returns 一张能力台账。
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
      <div className="dsh-invest-executor-context-act-sheet">
        <Mast
          groups={compose}
          clientActions={clientActions}
          clientKnown={catalog.data !== undefined}
          view={view}
          t={t}
          onRefresh={() => setReload((value) => value + 1)}
        />
        {error === undefined ? null : (
          <div className="dsh-invest-executor-context-act-notice" data-actions-error role="alert">
            <span>{text(t, 'executor.actions.error', { message: error })}</span>
            <button type="button" className="dsh-invest-executor-context-act-text-button" data-actions-retry onClick={() => setReload((value) => value + 1)}>
              {text(t, 'executor.actions.retry')}
            </button>
          </div>
        )}
        {stale ? <p className="dsh-invest-executor-context-act-notice" data-stale>{text(t, 'executor.actions.stale')}</p> : null}
        <ComposeLedger groups={compose} t={t} />
        <CatalogBook
          actions={actions}
          loading={catalog.status === 'loading'}
          status={catalog.status}
          t={t}
          query={query}
          side={side}
          selected={selected}
          onQuery={setQuery}
          onSide={setSide}
          onSelect={setSelected}
        />
        <DebugLog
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
      </div>
    </section>
  );
}
