import type { ExecutorSessionView, FillView, InboxView, OrderView, StrategyLink, StrategyReportView } from 'dsh-invest-executor-api';
import { useEffect, useState, type ReactNode } from 'react';
import { formatChatClock } from './chat-clock.ts';
import { LOCAL_TRANSLATE, type Translate } from './i18n.ts';
import { modeLabel, orderStatusLabel } from './labels.ts';

interface StrategyViewProps {
  readonly view: ExecutorSessionView;
  readonly selectedAccountIds?: readonly string[];
  readonly strategyDocument?: ReactNode;
  readonly automationCard?: ReactNode;
  readonly t?: Translate;
}

const actionLabels = new Map([
  ['order.place', 'executor.strategy.place'],
  ['order.cancel', 'executor.strategy.cancel'],
  ['message.send', 'executor.strategy.message'],
  ['subscribe', 'executor.strategy.subscribe'],
  ['unsubscribe', 'executor.strategy.unsubscribe'],
]);

function actionName(item: InboxView, t: Translate) {
  const label = actionLabels.get(item.name);
  return label ? t(label) : item.name;
}

function InstanceIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <circle cx="5" cy="6" r="2.5" /><circle cx="5" cy="18" r="2.5" /><circle cx="19" cy="12" r="2.5" />
      <path d="M7.5 6C13 6 10 12 16.5 12M7.5 18C13 18 10 12 16.5 12" />
    </svg>
  );
}

function CopyValue({ label, value, t, compact }: { compact?: boolean; label: string; value: string; t: Translate }) {
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 2200);
    return () => clearTimeout(timer);
  }, [notice]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setNotice(t('executor.header.copied'));
    } catch {
      setNotice(t('executor.strategy.failed'));
    }
  }
  return (
    <div data-strategy-value="">
      <span>{label}</span><code title={value}>{compact && value.length > 22 ? value.slice(0, 12) + '…' + value.slice(-6) : value}</code>
      <button type="button" onClick={() => void copy()} aria-label={t('executor.strategy.copy') + ' ' + label}>
        <span aria-live="polite">{notice || t('executor.strategy.copy')}</span>
      </button>
    </div>
  );
}

function Guide({ view, t }: { view: ExecutorSessionView; t: Translate }) {
  const mode = view.accounts[0]?.mode;
  const available = (view.status === 'running' || view.status === 'created')
    && mode && mode !== 'backtest' && view.accounts.every(account => account.mode === mode);
  return (
    <div data-strategy-guide="">
      <CopyValue t={t} label={t('executor.strategy.session')} value={view.executorSessionId} />
      {available ? <>
        <p>{t('executor.strategy.access')}</p>
        <code>{`POST /dsh-invest/executor-sessions/${view.executorSessionId}/link\nAuthorization: Bearer <EXECUTOR_SESSION_API_KEY>\nX-Strategy-Session-Id: sample-01\nContent-Type: application/json`}</code>
        <code>{JSON.stringify({ strategy: {
          kind: 'strategy', strategySessionId: 'sample-01', strategyId: 'sample', version: '1', expectedMode: mode,
        } }, null, 2)}</code>
        <p>{t('executor.strategy.encryption')}</p>
        <p>{t('executor.strategy.reporting')}</p>
        <code>{'POST /dsh-invest/executor-sessions/' + view.executorSessionId + '/report\n' +
          JSON.stringify({ report: { kind: 'status', summary: t('executor.strategy.sample') } })}</code>
      </> : <p>{t('executor.strategy.stopped')}</p>}
    </div>
  );
}

function receiptState(item: InboxView, awaiting: ReadonlySet<string>) {
  if (item.status !== 'settled' && awaiting.has(item.actionId)) return 'approval';
  return item.status === 'settled' ? item.result ?? 'unknown' : item.status;
}

type Receipt = { item: InboxView; order?: OrderView; fills: FillView[]; state: ReturnType<typeof receiptState> };

function statusText({ state }: Receipt, t: Translate) {
  if (state === 'approval') return t('executor.strategy.approval');
  if (state === 'claimed') return t('executor.strategy.claimed');
  return t(`executor.chat.result.${state}`);
}

function metricText(value: number) {
  const rounded = Number(value.toPrecision(8));
  return Number.isFinite(rounded) ? rounded : value;
}

function Observations({ reports, t }: { reports: readonly StrategyReportView[]; t: Translate }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <section data-strategy-reports="">
      <header>
        <b>{t('executor.strategy.reports')}</b>
        {reports.length > 1 && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? t('executor.strategy.collapse') : t('executor.strategy.previous', { count: reports.length - 1 })}
        </button>}
      </header>
      {!reports.length && <p>{t('executor.strategy.noReports')}</p>}
      {reports.slice(0, expanded ? reports.length : 1).map(report => (
        <article key={report.seq} data-report-level={report.level ?? 'info'}>
          <div>
            <strong>{t(`executor.strategy.report.${report.kind}`)}</strong>
            {report.level && report.level !== 'info' && <strong>{t(`executor.strategy.report.${report.level}`)}</strong>}
            {report.cycleId && <code>{report.cycleId}</code>}
            <time>{t('executor.strategy.received', { time: formatChatClock(report.receivedAt, t) })}</time>
          </div>
          <p>{report.summary}</p>
          {report.observedAt !== undefined && <small>{t('executor.strategy.observed', { time: formatChatClock(report.observedAt, t) })}</small>}
          {report.metrics && <dl>{report.metrics.map((metric, index) => (
            <div key={index}><dt>{metric.name}</dt><dd title={String(metric.value)}>{metricText(metric.value)}{metric.unit && ' ' + metric.unit}</dd></div>
          ))}</dl>}
        </article>
      ))}
    </section>
  );
}

function orderKey(executorId: string, accountId: string, clientOrderId: string) {
  return JSON.stringify([executorId, accountId, clientOrderId]);
}

function activityOf(view: ExecutorSessionView, selectedAccountIds: readonly string[]) {
  const awaiting = new Set(view.approvals.filter(row => row.outcome === undefined).map(row => row.actionId));
  const selected = new Set(selectedAccountIds);
  const groups = new Map<string, Receipt[]>();
  const orders = new Map(view.orders.map(order => [orderKey(order.executorId, order.accountId, order.clientOrderId), order]));
  const executions = new Map<string, FillView[]>();
  for (const fill of view.fills) {
    if (!fill.clientOrderId) continue;
    const key = orderKey(fill.executorId, fill.accountId, fill.clientOrderId);
    const rows = executions.get(key) ?? [];
    rows.push(fill);
    executions.set(key, rows);
  }
  // Membership is session-wide. Only executor actions have an account to filter.
  for (const item of view.inbox) {
    if (item.actor !== 'strategy' || !item.strategySessionId) continue;
    if (selected.size && item.accountId && !selected.has(item.accountId)) continue;
    let group = groups.get(item.strategySessionId);
    if (!group) {
      group = [];
      groups.set(item.strategySessionId, group);
    }
    // An action ID is not a client order ID. Never infer ownership from symbol or time.
    const key = item.name === 'order.place' && item.result === 'accepted' && item.clientOrderId && item.executorId && item.accountId
      ? orderKey(item.executorId, item.accountId, item.clientOrderId) : undefined;
    group.push({ item, state: receiptState(item, awaiting), order: key ? orders.get(key) : undefined,
      fills: key ? executions.get(key) ?? [] : [] });
  }
  return groups;
}

function Activity({ strategy, receipts, view, t }: {
  strategy: StrategyLink; receipts: Receipt[]; view: ExecutorSessionView; t: Translate;
}) {
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [limit, setLimit] = useState(6);
  const issues = receipts.filter(row => ['approval', 'rejected', 'unknown'].includes(row.state) || ['unknown', 'rejected'].includes(row.order?.status ?? ''));
  const visible = onlyIssues ? issues : receipts;
  const accounts = new Map(view.accounts.map(account => [account.accountId, account.label || account.accountId]));
  return (
    <section data-strategy-activity="">
      <details data-strategy-info="" data-strategy-instance={view.strategies?.length === 1 ? strategy.strategySessionId : undefined}>
        <summary>
          <InstanceIcon />
          <span><b>{strategy.strategyId}</b><code>{strategy.strategySessionId}</code></span>
          <em>{modeLabel(t, strategy.expectedMode)}</em>
          <span>{t('executor.strategy.detail')}</span>
        </summary>
        <CopyValue t={t} label={t('executor.strategy.instance')} value={strategy.strategySessionId} />
        <CopyValue t={t} label={t('executor.strategy.version')} value={strategy.version} compact />
      </details>
      <Observations reports={(view.strategyReports ?? []).filter(row => row.strategySessionId === strategy.strategySessionId)} t={t} />
      <div data-strategy-toolbar="">
        <b>{t('executor.strategy.recent')}</b>
        <div>
          {[false, true].map(filter => (
            <button key={String(filter)} type="button" aria-pressed={filter === onlyIssues}
              onClick={() => { setOnlyIssues(filter); setLimit(6); }}>
              {filter ? t('executor.strategy.attention') : t('executor.strategy.all')}
              <span>{filter ? issues.length : receipts.length}</span>
            </button>
          ))}
        </div>
      </div>
      {visible.length === 0 && <p data-strategy-quiet="">{t(onlyIssues ? 'executor.strategy.clear' : 'executor.strategy.none')}</p>}
      {visible.slice(0, limit).map(receipt => {
        const { item, state, order, fills } = receipt;
        const reason = item.message || item.reason;
        return (
          <details key={item.actionId} data-strategy-receipt={item.actionId} data-outcome={state}>
            <summary>
              <time>{formatChatClock(item.time, t)}</time>
              {order ? <>
                <span data-trade-symbol="">
                  <b>{order.instrument?.ticker ?? actionName(item, t)}</b>
                  <small>{item.accountId && (accounts.get(item.accountId) ?? item.accountId)}</small>
                </span>
                <span data-trade-side={order.side}>
                  <b>{order.side && t(`executor.records.side.${order.side}`)} {order.qty}</b>
                  <small>{fills.length === 1 ? '@ ' + fills[0]!.price : t('executor.records.filled', { qty: order.filledQty ?? '—' })}</small>
                </span>
                <strong data-trade-state={order.status}>{orderStatusLabel(t, order.status)}</strong>
              </> : <>
                <span><b>{actionName(item, t)}</b><small>{item.accountId ? accounts.get(item.accountId) ?? item.accountId : t('executor.strategy.shared')}</small></span>
                <strong>{statusText(receipt, t)}</strong>
              </>}
            </summary>
            <div data-strategy-facts="">
              {order && <p>{actionName(item, t)} · {statusText(receipt, t)} · {orderStatusLabel(t, order.status)}</p>}
              {fills.map(fill => <code key={fill.fillId}>{formatChatClock(fill.time ?? item.time, t)} · {fill.qty} @ {fill.price}</code>)}
              {item.clientOrderId && <CopyValue t={t} label={t('executor.strategy.clientOrder')} value={item.clientOrderId} />}
              {reason && <p>{reason}</p>}
              {item.rationale && <p>{item.rationale}</p>}
              <code>{[item.name, item.accountId].filter(Boolean).join(' · ')}</code>
              <CopyValue t={t} label={t('executor.strategy.receipt')} value={item.actionId} />
            </div>
          </details>
        );
      })}
      {visible.length > limit && <button type="button" data-strategy-more="" onClick={() => setLimit(limit + 12)}>{t('executor.strategy.more')}</button>}
    </section>
  );
}

export function StrategyView({ view, selectedAccountIds = [], strategyDocument, automationCard, t = LOCAL_TRANSLATE }: StrategyViewProps) {
  const [selected, setSelected] = useState<string>();
  const [guide, setGuide] = useState(false);
  const strategies = view.strategies ?? [];
  const current = strategies.find(strategy => strategy.strategySessionId === selected) ?? strategies[0];
  const groups = current ? activityOf(view, selectedAccountIds) : new Map<string, Receipt[]>();
  const filtered = selectedAccountIds.length > 0 && selectedAccountIds.length < view.accounts.length;
  return (
    <section className="dsh-invest-executor-session-pane dsh-invest-executor-session-strategies" data-strategies="">
      {strategyDocument}
      <header>
        <h3>{t('executor.strategy.linked')}{view.strategies && <span>{strategies.length}</span>}</h3>
        <button type="button" aria-expanded={guide} onClick={() => setGuide(!guide)}>
          {t('executor.strategy.guide')}
        </button>
      </header>
      {guide && <Guide key={view.executorSessionId} view={view} t={t} />}
      {!current ? (
        <div data-strategy-empty="">
          <InstanceIcon />
          <b>{t(view.strategies ? 'executor.strategy.empty' : 'executor.strategy.unavailable')}</b>
          <p>{t('executor.strategy.connect')}</p>
          {!guide && <CopyValue t={t} label={t('executor.strategy.session')} value={view.executorSessionId} />}
        </div>
      ) : <>
        {filtered && <p>{t('executor.strategy.scope')}</p>}
        <div data-strategy-layout="">
          {strategies.length > 1 && <div data-strategy-list="" role="group" aria-label={t('executor.strategy.instance')}>
            {strategies.map(strategy => {
              const instance = strategy.strategySessionId;
              const recent = (groups.get(instance) ?? []).slice(0, 12).reverse();
              const latest = recent.at(-1);
              const reported = view.strategyReports?.find(row => row.strategySessionId === instance);
              const lastActivity = Math.max(reported?.receivedAt ?? 0, latest?.item.time ?? 0);
              return (
                <button type="button" key={instance} data-strategy-instance={instance} aria-pressed={current === strategy}
                  onClick={() => setSelected(instance)}>
                  <InstanceIcon />
                  <span><b>{strategy.strategyId}</b><code>{instance}</code></span>
                  <span data-strategy-trend="">
                    {latest && <span data-strategy-strip="" title={t('executor.strategy.strip', { count: recent.length })}>
                      {recent.map(receipt => <i key={receipt.item.actionId} data-outcome={receipt.state}
                        title={[formatChatClock(receipt.item.time, t), actionName(receipt.item, t), statusText(receipt, t)].join(' · ')} />)}
                    </span>}
                    <small>{lastActivity ? formatChatClock(lastActivity, t) : t('executor.strategy.emptyActivity')}</small>
                  </span>
                </button>
              );
            })}
          </div>}
          <Activity key={current.strategySessionId} t={t} strategy={current}
            receipts={groups.get(current.strategySessionId) ?? []} view={view} />
        </div>
      </>}
      {automationCard}
    </section>
  );
}
