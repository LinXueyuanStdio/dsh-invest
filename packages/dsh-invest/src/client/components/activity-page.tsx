/**
 * Activity：工作区审计与 Run 状态的只读面。
 *
 * 它不重新计算任何交易逻辑；只把 `audit.jsonl` 与当前 Run 列表按时间/状态摆出来。
 * 读失败给可重试说明，绝不显示“假装成功”的空表。
 *
 * @module dsh-invest/client/components/activity-page
 */

import { useCallback, useEffect, useSyncExternalStore, useState, type ReactElement } from 'react';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import type { Portfolio, TradingRun } from '../../shared/trading/index.ts';
import { getSessionId, subscribeSessionId } from '../shell.ts';
import type { Translate } from '../i18n.ts';
import { getShell } from '../shell.ts';
import type { PendingApproval, TradingApi } from '../trading-api.ts';
import type { TriggerSpec, TriggerState } from '../../shared/trading/index.ts';

/** 页面入参。 */
export interface ActivityPageProps {
  readonly t: Translate;
  /** 测试注入；缺省读页面壳里的客户端。 */
  readonly api?: TradingApi;
}

/** 错误句。 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 活动页。
 * @param props - 见 {@link ActivityPageProps}。
 * @returns 右侧栏正文。
 */
export function ActivityPage({ t, api }: ActivityPageProps): ReactElement {
  const client = api ?? getShell()?.trading;
  const [audit, setAudit] = useState<Array<Record<string, unknown>>>([]);
  const [runs, setRuns] = useState<readonly TradingRun[]>([]);
  const [portfolios, setPortfolios] = useState<readonly Portfolio[]>([]);
  const [clock, setClock] = useState(Date.now());
  const sessionId = useSyncExternalStore(subscribeSessionId, getSessionId, getSessionId);
  const [selectedRun, setSelectedRun] = useState('');
  const [events, setEvents] = useState<Array<Record<string, unknown>>>([]);
  const [runAudit, setRunAudit] = useState<Array<Record<string, unknown>>>([]);
  const [triggers, setTriggers] = useState<readonly TriggerSpec[]>([]);
  const [triggerStates, setTriggerStates] = useState<readonly TriggerState[]>([]);
  const [focusSeq, setFocusSeq] = useState<number | undefined>(undefined);
  const [filter, setFilter] = useState('');
  const [approvals, setApprovals] = useState<readonly PendingApproval[]>([]);
  const [error, setError] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [auditLimit, setAuditLimit] = useState(100);
  const [eventLimit, setEventLimit] = useState(20);
  const [runAuditLimit, setRunAuditLimit] = useState(20);

  const load = useCallback(async () => {
    if (client === undefined) {
      setError(t('trading.unavailable'));
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [entries, state, pending] = await Promise.all([client.readAudit(auditLimit), client.readState(), client.listApprovals()]);
      setAudit(entries);
      setApprovals(pending.filter((entry) => entry.status === 'pending'));
      setRuns(state.runs);
      setPortfolios(state.portfolios.items);
      setSelectedRun((current) => current === '' ? (state.runs[0]?.id ?? '') : current);
      setError(undefined);
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setLoading(false);
    }
  }, [client, t, auditLimit]);

  useEffect(() => { void load(); }, [load]);

  function decide(approval: PendingApproval, outcome: 'allowed-once' | 'rejected'): void {
    if (client === undefined) return;
    void (async () => {
      try {
        await client.decideApproval(approval.id, outcome);
        if (outcome === 'allowed-once') {
          const base = { ...approval.order, approvalId: approval.id };
          const order = approval.order.type === 'market'
            ? { ...base, type: 'market' as const, referencePrice: approval.order.referencePrice ?? 0 }
            : { ...base, type: 'limit' as const, limitPrice: approval.order.limitPrice ?? 0 };
          await client.placeOrder(order);
        }
        await load();
      } catch (caught) {
        setError(messageOf(caught));
      }
    })();
  }

  useEffect(() => {
    if (approvals.length === 0) return undefined;
    const timer = setInterval(() => { setClock(Date.now()); }, 1000);
    return () => { clearInterval(timer); };
  }, [approvals.length]);

  const operatorOfRun = (runId: string): boolean => {
    const run = runs.find((item) => item.id === runId);
    if (run === undefined) return true;
    const portfolio = portfolios.find((item) => item.id === run.portfolioId);
    return portfolio?.attachedSessionId === undefined || portfolio.attachedSessionId === sessionId;
  };

  const selectedIsOperator = selectedRun === '' || operatorOfRun(selectedRun);

  function cancel(approval: PendingApproval): void {
    if (client === undefined) return;
    void (async () => {
      try {
        await client.cancelApproval(approval.id);
        await load();
      } catch (caught) {
        setError(messageOf(caught));
      }
    })();
  }

  useEffect(() => {
    if (client === undefined || selectedRun === '') return;
    let cancelled = false;
    void (async () => {
      try {
        const [result, auditResult, nextTriggers, nextStates] = await Promise.all([
          focusSeq === undefined
            ? client.readRunJournal(selectedRun, 'events', eventLimit)
            : client.readRunJournal(selectedRun, 'events', eventLimit, Math.max(1, focusSeq - 2)),
          client.readRunJournal(selectedRun, 'audit', runAuditLimit),
          client.listTriggers(selectedRun),
          client.listTriggerStates(selectedRun),
        ]);
        if (!cancelled) {
          setEvents(result.records);
          setRunAudit(auditResult.records);
          setTriggers(nextTriggers);
          setTriggerStates(nextStates);
        }
      } catch (caught) {
        if (!cancelled) setError(messageOf(caught));
      }
    })();
    return () => { cancelled = true; };
  }, [client, selectedRun, focusSeq, eventLimit, runAuditLimit]);

  const timeline = [
    ...audit.map((entry) => ({ at: typeof entry['at'] === 'number' ? entry['at'] : 0, label: String(entry['type'] ?? 'audit') })),
    ...events.map((entry) => ({
      at: typeof entry['at'] === 'number' ? entry['at'] : 0,
      label: `${String(entry['type'] ?? 'event')}${typeof entry['seq'] === 'number' ? ` #${entry['seq']}` : ''}`,
      ...(typeof entry['seq'] === 'number' ? { seq: entry['seq'] } : {}),
    })),
  ].filter((entry) => filter.trim() === '' || entry.label.toLowerCase().includes(filter.trim().toLowerCase()))
    .sort((a, b) => b.at - a.at)
    .slice(0, 20);

  return (
    <div className="dsh-invest-root dsh-invest-activity-root">
      {selectedIsOperator ? null : <p className="dsh-invest-trade-notice">{t('trading.readOnly')}</p>}
      <header className="dsh-invest-header">
        <h2 className="dsh-invest-title">{t('activity.title')}</h2>
        <button type="button" className="dsh-invest-trade-link" onClick={() => getShell()?.navigate('portfolio')}>
          <ArrowLeft size={13} aria-hidden="true" /> {t('activity.back')}
        </button>
        <button type="button" className="dsh-invest-trade-link" onClick={() => { void load(); }}>
          <RefreshCw size={13} aria-hidden="true" /> {t('activity.refresh')}
        </button>
      </header>
      {error === undefined ? null : <p className="dsh-invest-trade-error" role="alert">{error}</p>}
      {loading ? <p className="dsh-invest-trade-muted">{t('trading.loading')}</p> : null}
      <section className="dsh-invest-trade-section">
        <h3>{t('activity.timeline')}</h3>
        <input className="dsh-invest-activity-filter" aria-label={t('activity.filter')} placeholder={t('activity.filter')} value={filter} onChange={(event) => { setFilter(event.target.value); }} />
        <ul className="dsh-invest-trade-list">
          {timeline.map((entry, index) => (
            <li key={index} className="dsh-invest-trade-muted">
              {entry.at === 0 ? '' : `${new Date(entry.at).toISOString().slice(11, 19)} `}
              {'seq' in entry && entry.seq !== undefined
                ? <button type="button" className="dsh-invest-activity-focus" onClick={() => { setFocusSeq(Number(entry.seq)); }}>{entry.label}</button>
                : entry.label}
            </li>
          ))}
          {timeline.length === 0 ? <li className="dsh-invest-trade-muted">{t('activity.empty')}</li> : null}
        </ul>
      </section>

      <section className="dsh-invest-trade-section">
        <h3>{t('activity.approvals')}</h3>
        <ul className="dsh-invest-trade-list">
          {approvals.map((approval) => (
            <li key={approval.id} className="dsh-invest-trade-muted">
              {approval.summary}{approval.expiresAt <= clock ? ` · ${t('activity.expired')}` : ''}
              <span className="dsh-invest-trade-actions">
                <button type="button" disabled={!operatorOfRun(approval.runId) || approval.expiresAt <= clock} onClick={() => { decide(approval, 'allowed-once'); }}>{t('trading.order.approve')}</button>
                <button type="button" disabled={!operatorOfRun(approval.runId) || approval.expiresAt <= clock} onClick={() => { decide(approval, 'rejected'); }}>{t('trading.order.reject')}</button>
                <button type="button" disabled={!operatorOfRun(approval.runId) || approval.expiresAt <= clock} onClick={() => { cancel(approval); }}>{t('trading.order.dismiss')}</button>
              </span>
            </li>
          ))}
          {approvals.length === 0 ? <li className="dsh-invest-trade-muted">{t('activity.noApprovals')}</li> : null}
        </ul>
      </section>

      <section className="dsh-invest-trade-section">
        <h3>{t('activity.audit')}</h3>
        <ul className="dsh-invest-trade-list">
          {audit.map((entry, index) => (
            <li key={index} className="dsh-invest-trade-muted">
              {String(entry['type'] ?? 'event')}
              {' '}
              {String(entry['accountId'] ?? entry['state'] ?? entry['latched'] ?? '')}
            </li>
          ))}
          {audit.length === 0 ? <li className="dsh-invest-trade-muted">{t('activity.empty')}</li> : null}
        </ul>
        <button type="button" className="dsh-invest-trade-link" onClick={() => { setAuditLimit((value) => value + 100); }}>{t('activity.loadMore')}</button>
      </section>
      {focusSeq === undefined ? null : (
        <p className="dsh-invest-trade-muted">
          {t('activity.focus', { seq: focusSeq })}
          <button type="button" className="dsh-invest-activity-focus" onClick={() => { setFocusSeq(undefined); }}>{t('activity.clearFocus')}</button>
        </p>
      )}

      <section className="dsh-invest-trade-section">
        <h3>{t('activity.triggers')}</h3>
        <ul className="dsh-invest-trade-list">
          {triggers.map((trigger) => {
            const state = triggerStates.find((item) => item.id === trigger.id);
            const recent = state?.recentFires?.slice(-3).map((at) => new Date(at).toISOString().slice(11, 19)).join(', ') ?? '';
            return (
              <li key={trigger.id} className="dsh-invest-trade-muted">
                {trigger.instrumentId} · {trigger.kind} · {trigger.threshold} · {t('trading.trigger.fired', { count: state?.fireCount ?? 0 })}
                {recent === '' ? '' : ` · ${recent}`}
              </li>
            );
          })}
          {triggers.length === 0 ? <li className="dsh-invest-trade-muted">{t('activity.noTriggers')}</li> : null}
        </ul>
      </section>

      <section className="dsh-invest-trade-section">
        <h3>{t('activity.runAudit')}</h3>
        <button type="button" className="dsh-invest-trade-link" onClick={() => { setRunAuditLimit((value) => value + 20); }}>{t('activity.loadMore')}</button>
        <ul className="dsh-invest-trade-list">
          {runAudit.map((entry, index) => (
            <li key={index} className="dsh-invest-trade-muted">
              #{String(entry['seq'] ?? '?')} {String(entry['type'] ?? 'audit')}
            </li>
          ))}
          {runAudit.length === 0 ? <li className="dsh-invest-trade-muted">{t('activity.empty')}</li> : null}
        </ul>
      </section>

      <section className="dsh-invest-trade-section">
        <h3>{t('activity.events')}</h3>
        <select className="dsh-invest-activity-select" aria-label={t('activity.selectRun')} value={selectedRun} onChange={(event) => { setSelectedRun(event.target.value); }}>
          {runs.map((run) => <option key={run.id} value={run.id}>{run.name}</option>)}
        </select>
        <button type="button" className="dsh-invest-trade-link" onClick={() => { setEventLimit((value) => value + 20); }}>{t('activity.loadMore')}</button>
        <ul className="dsh-invest-trade-list">
          {events.map((record, index) => (
            <li key={index} className="dsh-invest-trade-muted">
              {String(record['type'] ?? 'event')}
              {' '}
              {String((record['signal'] as Record<string, unknown> | undefined)?.['digest'] ?? record['clientOrderId'] ?? '')}
            </li>
          ))}
          {events.length === 0 ? <li className="dsh-invest-trade-muted">{t('activity.noEvents')}</li> : null}
        </ul>
      </section>

      <section className="dsh-invest-trade-section">
        <h3>{t('activity.runs')}</h3>
        <ul className="dsh-invest-trade-list">
          {runs.map((run) => (
            <li key={run.id} className="dsh-invest-trade-muted">
              {run.name} · {run.status} · {run.riskMode}
            </li>
          ))}
          {runs.length === 0 ? <li className="dsh-invest-trade-muted">{t('activity.empty')}</li> : null}
        </ul>
      </section>
    </div>
  );
}
