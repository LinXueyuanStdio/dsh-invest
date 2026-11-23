/**
 * 「交易动态」页签的展示面。
 *
 * 把一次交易会话读成一张仪表盘:顶部是状态条,中间是一条按天分组的交易流,
 * 右边是权益构成、持仓与待处理。所有数字来自 `view` 或宿主补的 `stats`;
 * 读不到的字段画 `—`,绝不用 0 冒充。
 *
 * 组件只订阅语言 hub,不订阅会话数据:数据由 session-ui 在每次轮询时作为 props
 * 传进来,这里不轮询、不请求、不写存储。
 * @module dsh-invest-executor-context/client/components/dynamics-tab
 */
import type { ExecutorSessionView } from 'dsh-invest-executor-api';
import type { ExecutorSessionTabProps } from 'dsh-invest-executor-ui';
import { useCallback, useMemo, useRef, useState, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import {
  formatClock,
  formatCountdown,
  formatDay,
  formatLatency,
  formatMoney,
  formatNumber,
  formatPct,
  formatSigned,
} from '../format.ts';
import type { LocaleHub, LocaleId } from '../i18n.ts';
import { useSurfaceWindow } from '../use-row-window.ts';
import {
  buildDynamics,
  flattenTape,
  groupByDay,
  matchesFilter,
  matchesTapeQuery,
  tapeFilterCounts,
  type DynamicsFilter,
  type DynamicsRow,
  type PendingApprovalRow,
  type PendingOrderRow,
  type PendingReconcileRow,
  type PositionRow,
  type TapeGroup,
  type Tone,
} from '../model.ts';

/** 页签渲染入参;`hub` 由 apply 闭包注入,不是契约的一部分。 */
export interface DynamicsTabProps extends ExecutorSessionTabProps {
  readonly hub: LocaleHub;
  /** 挂进内置「交易详情」时只画动态卡片,不重复页面头/KPI。 */
  readonly embedded?: boolean;
}

const FILTERS: readonly DynamicsFilter[] = ['all', 'orders', 'fills', 'actions'];

/** 交易流一次最多投影多少行;再多也没人读。 */
const TAPE_LIMIT = 240;
const TAPE_PAGE = 24;

function statusTone(status: ExecutorSessionView['status']): Tone {
  switch (status) {
    case 'running': return 'ok';
    case 'paused':
    case 'interrupted': return 'warn';
    case 'failed': return 'bad';
    default: return 'muted';
  }
}

function pnlTone(value: number | null): Tone {
  if (value === null || value === 0) return 'muted';
  return value > 0 ? 'ok' : 'bad';
}

const ORDER_STATUSES = new Set(['new', 'intent', 'submitted', 'ack', 'partial', 'filled', 'canceled', 'cancelled', 'rejected', 'expired', 'unknown']);

function orderStatusLabel(t: LocaleHub['t'], status: string | undefined): string | undefined {
  if (status === undefined || !ORDER_STATUSES.has(status)) return undefined;
  return t(`executor.dynamics.orderStatus.${status}`);
}

function sideKey(side: 'buy' | 'sell' | undefined): string {
  return side === 'buy' ? 'executor.dynamics.event.side.buy' : 'executor.dynamics.event.side.sell';
}

function modeLabel(t: LocaleHub['t'], mode: string | undefined): string | undefined {
  if (mode !== 'paper' && mode !== 'live') return undefined;
  return t(`executor.dynamics.account.${mode}`);
}

function Kpi({ label, value, sub, tone }: {
  readonly label: string;
  readonly value: string;
  readonly sub?: string;
  readonly tone?: Tone;
}): ReactElement {
  return (
    <div className="dsh-invest-executor-context-kpi" data-kpi data-tone={tone ?? 'muted'}>
      <span className="dsh-invest-executor-context-kpi-label">{label}</span>
      <strong className="dsh-invest-executor-context-kpi-value">{value}</strong>
      {sub === undefined ? null : <small className="dsh-invest-executor-context-kpi-sub">{sub}</small>}
    </div>
  );
}

function Empty({ title, hint, compact }: { readonly title: string; readonly hint?: string; readonly compact?: boolean }): ReactElement {
  return (
    <div className="dsh-invest-executor-context-empty" data-empty {...(compact === true ? { 'data-compact': true } : {})}>
      <span className="dsh-invest-executor-context-empty-title">{title}</span>
      {hint === undefined ? null : <span className="dsh-invest-executor-context-empty-hint">{hint}</span>}
    </div>
  );
}

function Amount({ row, t }: { readonly row: DynamicsRow; readonly t: LocaleHub['t'] }): ReactElement | null {
  if (row.instrument === undefined && row.qty === undefined && row.price === undefined) return null;
  return (
    <span className="dsh-invest-executor-context-amount" data-side={row.side ?? undefined}>
      {row.side === undefined ? null : <b>{t(sideKey(row.side))}</b>}{' '}
      {row.qty === undefined ? null : <>{row.qty} </>}
      {row.instrument ?? ''}
      {row.price === undefined ? null : <> @ {row.price}</>}
    </span>
  );
}

function Row({ row, rowKey, tabIndex, onFocus, rowRef, t, locale, accountLabels }: {
  readonly row: DynamicsRow;
  readonly rowKey: string;
  readonly tabIndex: number;
  onFocus(): void;
  readonly rowRef: (el: HTMLElement | null) => void;
  readonly t: LocaleHub['t'];
  readonly locale: LocaleId;
  readonly accountLabels: ReadonlyMap<string, string>;
}): ReactElement {
  const account = row.accountId === undefined ? undefined : accountLabels.get(row.accountId);
  const actor = row.actor === undefined ? undefined : t(`executor.dynamics.event.actor.${row.actor}`);
  const mode = modeLabel(t, row.mode);
  const source = row.source === undefined ? undefined : t(`executor.dynamics.event.source.${row.source}`);
  return (
    <li
      ref={rowRef}
      className="dsh-invest-executor-context-row"
      data-tape-row
      data-vrow-key={rowKey}
      data-kind={row.kind}
      data-tone={row.tone}
      tabIndex={tabIndex}
      onFocus={onFocus}
    >
      <time className="dsh-invest-executor-context-time">{row.time === null ? '—' : formatClock(row.time, locale)}</time>
      <span className="dsh-invest-executor-context-dot" aria-hidden="true" />
      <div className="dsh-invest-executor-context-row-main">
        <div className="dsh-invest-executor-context-row-title">
          <span>{t(row.titleKey)}</span>
          {row.label === undefined ? null : <code className="dsh-invest-executor-context-row-label">{row.label}</code>}
        </div>
        {row.detail === undefined ? null : <div className="dsh-invest-executor-context-row-detail">{row.detail}</div>}
        <div className="dsh-invest-executor-context-row-meta">
          {account === undefined ? null : <span className="dsh-invest-executor-context-chip">{account}</span>}
          {mode === undefined ? null : <span className="dsh-invest-executor-context-chip" data-kind="mode">{mode}</span>}
          {actor === undefined ? null : <span className="dsh-invest-executor-context-chip">{actor}</span>}
          {source === undefined ? null : <span className="dsh-invest-executor-context-chip">{source}</span>}
          {row.fee === undefined ? null : <span className="dsh-invest-executor-context-chip">fee {row.fee}</span>}
          {row.latencyMs === undefined ? null : <span className="dsh-invest-executor-context-chip">{formatLatency(row.latencyMs)}</span>}
        </div>
      </div>
      <Amount row={row} t={t} />
    </li>
  );
}

function PendingRow({ children, tone, overdue }: { readonly children: ReactNode; readonly tone: Tone; readonly overdue?: boolean }): ReactElement {
  return (
    <div className="dsh-invest-executor-context-pending-row" data-pending data-tone={tone} {...(overdue === true ? { 'data-overdue': true } : {})}>
      {children}
    </div>
  );
}

function ApprovalLine({ approval, t, locale }: { readonly approval: PendingApprovalRow; readonly t: LocaleHub['t']; readonly locale: LocaleId }): ReactElement {
  const overdue = approval.remainingMs <= 0;
  return (
    <PendingRow tone={overdue ? 'bad' : 'warn'} overdue={overdue}>
      <div className="dsh-invest-executor-context-pending-head">
        <span className="dsh-invest-executor-context-pending-kind">{t('executor.dynamics.pending.approval')}</span>
        <span className="dsh-invest-executor-context-pending-main">{approval.order === '' ? approval.actionId : approval.order}</span>
        <span className="dsh-invest-executor-context-pending-time">
          {overdue ? t('executor.dynamics.pending.overdue') : t('executor.dynamics.pending.remaining', { time: formatCountdown(approval.remainingMs) })}
        </span>
      </div>
      {approval.reason === undefined && approval.notional === undefined ? null : (
        <span className="dsh-invest-executor-context-pending-meta">
          {[approval.notional, approval.reason].filter((part): part is string => part !== undefined && part !== '').join(' · ')}
        </span>
      )}
    </PendingRow>
  );
}

function OrderLine({ order, t, accountLabels }: {
  readonly order: PendingOrderRow;
  readonly t: LocaleHub['t'];
  readonly accountLabels: ReadonlyMap<string, string>;
}): ReactElement {
  const account = accountLabels.get(order.accountId);
  return (
    <PendingRow tone="warn">
      <div className="dsh-invest-executor-context-pending-head">
        <span className="dsh-invest-executor-context-pending-kind">{t('executor.dynamics.pending.order')}</span>
        <span className="dsh-invest-executor-context-pending-main">
          {order.side === undefined ? '' : `${t(sideKey(order.side))} `}{order.qty}{order.instrument === undefined ? '' : ` ${order.instrument}`} @ {order.price}
        </span>
        <span className="dsh-invest-executor-context-pending-time">{order.clientOrderId}</span>
      </div>
      <span className="dsh-invest-executor-context-pending-meta">
        {[account, orderStatusLabel(t, order.status)].filter((part): part is string => part !== undefined && part !== '').join(' · ')}
      </span>
    </PendingRow>
  );
}

function ReconcileLine({ reconcile, t, accountLabels }: {
  readonly reconcile: PendingReconcileRow;
  readonly t: LocaleHub['t'];
  readonly accountLabels: ReadonlyMap<string, string>;
}): ReactElement {
  return (
    <PendingRow tone="bad">
      <div className="dsh-invest-executor-context-pending-head">
        <span className="dsh-invest-executor-context-pending-kind">{t('executor.dynamics.pending.reconcile')}</span>
        <span className="dsh-invest-executor-context-pending-main">{t(`executor.dynamics.event.reconcile.${reconcile.status}`)}</span>
        <span className="dsh-invest-executor-context-pending-time">{reconcile.fields}</span>
      </div>
      <span className="dsh-invest-executor-context-pending-meta">{accountLabels.get(reconcile.accountId) ?? reconcile.accountId}</span>
    </PendingRow>
  );
}

function PositionLine({ position, t, locale }: { readonly position: PositionRow; readonly t: LocaleHub['t']; readonly locale: LocaleId }): ReactElement {
  const tone = pnlTone(position.pnl);
  return (
    <div className="dsh-invest-executor-context-position" data-position>
      <div className="dsh-invest-executor-context-pos-main">
        <div className="dsh-invest-executor-context-pos-instrument">
          {position.instrument}
          {position.side === null ? null : (
            <span className="dsh-invest-executor-context-pos-side" data-side={position.side}>
              {t(`executor.dynamics.positions.${position.side}`)}
            </span>
          )}
        </div>
        <div className="dsh-invest-executor-context-pos-numbers">
          {t('executor.dynamics.positions.qty')} {position.qty} · {t('executor.dynamics.positions.avg')} {position.avg}
          {position.value === null ? '' : ` · ${t('executor.dynamics.positions.value')} ${formatNumber(position.value, locale)}`}
        </div>
      </div>
      <span className="dsh-invest-executor-context-pos-pnl" data-tone={tone} title={t('executor.dynamics.positions.pnl')}>
        {position.pnl === null ? '—' : formatSigned(position.pnl, '', locale)}
      </span>
    </div>
  );
}

/**
 * 页签本体。
 * @param props - 会话视图、账户筛选、宿主账户汇总与语言 hub。
 * @returns 仪表盘。
 */
export function DynamicsTab(props: DynamicsTabProps): ReactElement {
  const { view, selectedAccountIds, stats, hub } = props;
  // 语言面到达/切换时重画;只用到递增版本号,不把快照对象塞进 React。
  useSyncExternalStore(hub.subscribe, hub.getSnapshot, hub.getSnapshot);
  const t = hub.t;
  const locale = hub.locale();
  const selectedKey = selectedAccountIds.join('\u0000');
  const model = useMemo(
    () => buildDynamics(view, selectedAccountIds, stats, TAPE_LIMIT),
    // selectedAccountIds 的内容才是依赖;数组引用在轮询里可能稳定,但不必赌。
    [view, stats, selectedKey],
  );
  const accountLabels = useMemo(
    () => new Map(view.accounts.map((account) => [account.accountId, account.label])),
    [view.accounts],
  );
  const [filter, setFilter] = useState<DynamicsFilter>('all');
  const [query, setQuery] = useState('');
  const tapeRef = useRef<HTMLDivElement | null>(null);
  const searched = model.rows.filter((row) => matchesTapeQuery(row, query));
  const counts = tapeFilterCounts(searched);
  const filtered = searched.filter((row) => matchesFilter(row, filter));
  const groups = groupByDay(filtered);
  const tapeItems = useMemo(() => flattenTape(groups), [groups]);
  const tapeKey = useCallback((index: number): string => tapeItems[index]?.key ?? String(index), [tapeItems]);
  const rowHeight = useCallback((): number => 40, []);
  const window = useSurfaceWindow(tapeRef, {
    count: tapeItems.length,
    getKey: tapeKey,
    estimateSize: rowHeight,
    overscan: 8,
    seed: 20,
    minCount: 0,
  });
  const tone = statusTone(view.status);
  const clock = view.clock;
  const clockStatus = t(`executor.dynamics.clock.${clock.status}`);
  const schedule = clock.scheduleKind === null ? '' : t(`executor.dynamics.clock.${clock.scheduleKind}`);
  const next = clock.status === 'running' && clock.nextAt !== null
    ? t('executor.dynamics.clock.next', { time: formatClock(clock.nextAt, locale) })
    : t('executor.dynamics.clock.noNext');
  const lastCause = clock.lastCause === null ? undefined : t(`executor.dynamics.clock.last.${clock.lastCause}`);
  const linkTone: Tone = view.link.status === 'broken' ? 'bad' : view.link.status === 'unlinked' ? 'warn' : 'muted';
  const pendingCount = model.totals.openOrders + model.totals.pendingApprovals;
  const composition = model.composition;
  const metricLabel = t(composition.metric === 'positionsValue' ? 'executor.dynamics.kpi.positions' : 'executor.dynamics.kpi.equity');
  return (
    <section
      className={`dsh-invest-executor-context${props.embedded === true ? ' dsh-invest-executor-context-embedded' : ''}`}
      data-executor-dynamics
      data-embedded={props.embedded === true ? true : undefined}
      data-status={view.status}
    >
      {props.embedded === true ? null : (
      <>
      <header className="dsh-invest-executor-context-head">
        <div className="dsh-invest-executor-context-headline">
          <span className="dsh-invest-executor-context-live" data-tone={tone} aria-hidden="true" />
          <h2 className="dsh-invest-executor-context-title">{t('executor.dynamics.tab')}</h2>
          <span className="dsh-invest-executor-context-status" data-tone={tone}>{t(`executor.dynamics.status.${view.status}`)}</span>
        </div>
        <div className="dsh-invest-executor-context-meta">
          <span className="dsh-invest-executor-context-meta-item" data-clock>
            {[clockStatus, schedule, next].filter((part) => part !== '').join(' · ')}
          </span>
          {lastCause === undefined ? null : <span className="dsh-invest-executor-context-meta-item">{lastCause}</span>}
          <span className="dsh-invest-executor-context-meta-item" data-seq>
            {t('executor.dynamics.meta.seq', { seq: view.asOfSeq })}
          </span>
          <span className="dsh-invest-executor-context-meta-item" data-executors>
            <span className="dsh-invest-executor-context-executors" aria-hidden="true">
              {view.executors.map((executor) => (
                <span
                  key={executor.executorId}
                  className="dsh-invest-executor-context-executor"
                  data-health={executor.health}
                  title={`${executor.venue}/${executor.kind} · ${t(`executor.dynamics.health.${executor.health}`)}`}
                />
              ))}
            </span>
            {t('executor.dynamics.account.executors', { count: view.executors.length })}
          </span>
          <span className="dsh-invest-executor-context-meta-item">{t('executor.dynamics.account.list', { count: model.totals.accounts })}</span>
          <span className="dsh-invest-executor-context-meta-item" data-tone={linkTone} data-link={view.link.status}>
            {t(`executor.dynamics.link.${view.link.status}`)}
          </span>
        </div>
      </header>

      <div className="dsh-invest-executor-context-kpis">
        <Kpi
          label={t('executor.dynamics.kpi.equity')}
          value={model.totals.currency === null ? t('executor.dynamics.kpi.mixed') : formatMoney(model.totals.equity, model.totals.currency, locale)}
          sub={t('executor.dynamics.kpi.accounts', { count: model.totals.accounts })}
        />
        <Kpi
          label={t('executor.dynamics.kpi.pnl')}
          value={model.totals.currency === null ? t('executor.dynamics.kpi.mixed') : formatSigned(model.totals.pnl, model.totals.currency, locale)}
          {...(model.totals.dayPnl === null ? {} : { sub: t('executor.dynamics.kpi.day', { value: formatSigned(model.totals.dayPnl, model.totals.currency ?? '', locale) }) })}
          tone={pnlTone(model.totals.pnl)}
        />
        <Kpi
          label={t('executor.dynamics.kpi.positions')}
          value={model.totals.currency === null ? t('executor.dynamics.kpi.mixed') : formatMoney(model.totals.positionsValue, model.totals.currency, locale)}
          sub={t('executor.dynamics.positions.count', { count: model.positions.length })}
        />
        <Kpi
          label={t('executor.dynamics.kpi.pending')}
          value={String(pendingCount)}
          sub={t('executor.dynamics.kpi.pendingHint', { orders: model.totals.openOrders, approvals: model.totals.pendingApprovals })}
          tone={pendingCount > 0 ? 'warn' : 'muted'}
        />
      </div>

      </>
      )}
      {props.embedded === true ? (
        <div className="dsh-invest-executor-context-embedded-summary" data-embedded-summary>
          <div className="dsh-invest-executor-context-embedded-status" data-embedded-status>
            {[clockStatus, schedule, next, lastCause].filter((part): part is string => part !== undefined && part !== '').join(' · ')}
            {' · '}{t('executor.dynamics.meta.seq', { seq: view.asOfSeq })}
            {' · '}{t(`executor.dynamics.link.${view.link.status}`)}
          </div>
          <div className="dsh-invest-executor-context-embedded-pending" data-embedded-pending>
            <b>{pendingCount}</b>{' '}
            {t('executor.dynamics.kpi.pendingHint', { orders: model.totals.openOrders, approvals: model.totals.pendingApprovals })}
          </div>
        </div>
      ) : null}
      <div className="dsh-invest-executor-context-grid">
        <section className="dsh-invest-executor-context-card" aria-label={t('executor.dynamics.tape.title')}>
          <header className="dsh-invest-executor-context-card-head">
            <span className="dsh-invest-executor-context-card-title">{t('executor.dynamics.tape.title')}</span>
            <span className="dsh-invest-executor-context-card-sub">
              {t('executor.dynamics.tape.countAll', { count: filtered.length })}
            </span>
            <div className="dsh-invest-executor-context-filters" role="group" aria-label={t('executor.dynamics.tape.title')}>
              {FILTERS.map((entry) => (
                <button
                  key={entry}
                  className="dsh-invest-executor-context-filter"
                  type="button"
                  data-filter={entry}
                  aria-pressed={filter === entry}
                  onClick={() => { setFilter(entry); window.setActiveKey(null); }}
                >
                  {t(`executor.dynamics.tape.filter.${entry}`)}
                  <span className="dsh-invest-executor-context-filter-count" data-tape-filter-count={entry}>{counts[entry]}</span>
                </button>
              ))}
            </div>
          </header>
          <div className="dsh-invest-executor-context-tape-search">
            <input
              className="dsh-invest-executor-context-tape-search-input"
              data-tape-search
              value={query}
              placeholder={t('executor.dynamics.tape.search')}
              aria-label={t('executor.dynamics.tape.search')}
              onChange={(event) => { setQuery(event.target.value); window.setActiveKey(null); }}
              onKeyDown={(event) => {
                if (event.key !== 'Escape' || query === '') return;
                event.preventDefault();
                setQuery('');
                window.setActiveKey(null);
              }}
            />
            {query === '' ? null : (
              <button type="button" className="dsh-invest-executor-context-tape-search-clear" data-tape-search-clear onClick={() => { setQuery(''); window.setActiveKey(null); }}>
                {t('executor.dynamics.tape.clearSearch')}
              </button>
            )}
          </div>
          {groups.length === 0 ? (
            <Empty title={t('executor.dynamics.tape.empty')} hint={t('executor.dynamics.tape.emptyHint')} />
          ) : (
            <>
              <div
                ref={tapeRef}
                className="dsh-invest-executor-context-tape-scroll"
                data-tape-scroll
                onKeyDown={window.onKeyDown}
              >
                <div className="dsh-invest-executor-context-tape" data-tape>
                  {window.topPad > 0 ? <div style={{ height: window.topPad }} aria-hidden="true" /> : null}
                  {tapeItems.slice(window.from, window.to + 1).map((item) => item.kind === 'day' ? (
                    <div key={item.key} ref={window.measure(item.key)} className="dsh-invest-executor-context-day" data-tape-day={item.key} data-vrow-key={item.key}>
                      {item.time === null ? t('executor.dynamics.event.unknownTime') : formatDay(item.time, locale)}
                    </div>
                  ) : (
                    <Row
                      key={item.key}
                      row={item.row}
                      rowKey={item.key}
                      tabIndex={window.tabIndexFor(item.key)}
                      onFocus={() => window.setActiveKey(item.key)}
                      rowRef={window.measure(item.key)}
                      t={t}
                      locale={locale}
                      accountLabels={accountLabels}
                    />
                  ))}
                  {window.bottomPad > 0 ? <div style={{ height: window.bottomPad }} aria-hidden="true" /> : null}
                </div>
              </div>
            </>
          )}
        </section>

        <div className="dsh-invest-executor-context-side">
          <section className="dsh-invest-executor-context-card" aria-label={t('executor.dynamics.composition.title')}>
            <header className="dsh-invest-executor-context-card-head">
              <span className="dsh-invest-executor-context-card-title">{t('executor.dynamics.composition.title')}</span>
              <span className="dsh-invest-executor-context-card-sub">{composition.mixed ? '' : metricLabel}</span>
            </header>
            {composition.mixed ? (
              <div className="dsh-invest-executor-context-mixed" data-composition-mixed>
                <p className="dsh-invest-executor-context-mixed-note">{t('executor.dynamics.composition.mixed')}</p>
                <div className="dsh-invest-executor-context-currency">
                  {model.totals.perCurrency.map((entry) => (
                    <div key={entry.currency} className="dsh-invest-executor-context-currency-row" data-currency={entry.currency}>
                      <span className="dsh-invest-executor-context-currency-code">{entry.currency === '' ? t('executor.dynamics.account.unknown') : entry.currency}</span>
                      <span className="dsh-invest-executor-context-currency-value">
                        {t('executor.dynamics.composition.equity', { value: formatMoney(entry.equity, entry.currency, locale) })}
                      </span>
                      <span className="dsh-invest-executor-context-currency-pnl" data-tone={pnlTone(entry.pnl)}>
                        {entry.pnl === null ? '' : t('executor.dynamics.composition.pnl', { value: formatSigned(entry.pnl, entry.currency, locale) })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : composition.segments.length === 0 ? (
              <Empty title={t('executor.dynamics.kpi.none')} />
            ) : (
              <div className="dsh-invest-executor-context-composition">
                <div className="dsh-invest-executor-context-bar" role="img" aria-label={t('executor.dynamics.composition.title')}>
                  {composition.segments.map((segment, index) => (
                    <span
                      key={segment.accountId}
                      className="dsh-invest-executor-context-seg"
                      data-index={index}
                      data-segment
                      style={{ width: `${Math.max(0, segment.share * 100)}%` }}
                      title={`${segment.label} · ${formatMoney(segment.value, segment.currency, locale)}`}
                    />
                  ))}
                </div>
                <div className="dsh-invest-executor-context-legend">
                  {composition.segments.map((segment, index) => (
                    <div key={segment.accountId} className="dsh-invest-executor-context-legend-row" data-index={index}>
                      <span className="dsh-invest-executor-context-legend-dot" aria-hidden="true" />
                      <span className="dsh-invest-executor-context-legend-label">{segment.label}</span>
                      <span className="dsh-invest-executor-context-legend-value">{formatMoney(segment.value, segment.currency, locale)}</span>
                      <span className="dsh-invest-executor-context-legend-share">{formatPct(segment.share, locale)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          <section className="dsh-invest-executor-context-card" aria-label={t('executor.dynamics.positions.title')}>
            <header className="dsh-invest-executor-context-card-head">
              <span className="dsh-invest-executor-context-card-title">{t('executor.dynamics.positions.title')}</span>
              <span className="dsh-invest-executor-context-card-sub">{t('executor.dynamics.positions.count', { count: model.positions.length })}</span>
            </header>
            {model.positions.length === 0 ? (
              <Empty title={t('executor.dynamics.positions.empty')} hint={t('executor.dynamics.positions.emptyHint')} compact />
            ) : (
              <div className="dsh-invest-executor-context-positions">
                {model.positions.map((position) => <PositionLine key={position.id} position={position} t={t} locale={locale} />)}
              </div>
            )}
          </section>

          <section className="dsh-invest-executor-context-card" aria-label={t('executor.dynamics.pending.title')}>
            <header className="dsh-invest-executor-context-card-head">
              <span className="dsh-invest-executor-context-card-title">{t('executor.dynamics.pending.title')}</span>
              <span className="dsh-invest-executor-context-card-sub">
                {pendingCount === 0 ? '' : t('executor.dynamics.pending.ordersCount', { count: model.totals.openOrders })}
              </span>
            </header>
            {model.pending.approvals.length === 0 && model.pending.orders.length === 0 && model.pending.reconciles.length === 0 ? (
              <Empty title={model.totals.accounts === 0 ? t('executor.dynamics.pending.noExecutor') : t('executor.dynamics.pending.empty')} compact />
            ) : (
              <div className="dsh-invest-executor-context-pending">
                {model.pending.approvals.map((approval) => <ApprovalLine key={approval.actionId} approval={approval} t={t} locale={locale} />)}
                {model.pending.orders.slice(0, 4).map((order) => <OrderLine key={order.clientOrderId} order={order} t={t} accountLabels={accountLabels} />)}
                {model.pending.reconciles.map((reconcile) => <ReconcileLine key={reconcile.id} reconcile={reconcile} t={t} accountLabels={accountLabels} />)}
              </div>
            )}
          </section>
        </div>
      </div>
    </section>
  );
}
