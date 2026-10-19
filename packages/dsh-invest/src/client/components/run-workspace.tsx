/**
 * Run 状态页:持仓/挂单/决策与手工下单。
 *
 * 只消费 host 已判定的事实;页面不复制风控规则。所有按钮的 disabled 条件都在
 * 这里显式写出,以免「看起来能点、点了报错」——错误仍由 host 兜底。
 *
 * @module dsh-invest/client/components/run-workspace
 */

import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from 'react';
import type { AccountSummary, PositionView, TradingRun, TriggerSpec, TriggerState } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import { getShell } from '../shell.ts';
import type { PendingApproval, PlaceOrderInput, TradingApi, TradingState } from '../trading-api.ts';

/** 页面入参。 */
export interface RunWorkspaceProps {
  readonly t: Translate;
  readonly api?: TradingApi;
  readonly runId: string;
}

const ERROR_KEYS: Record<string, string> = {
  'run-active': 'trading.error.runActive',
  'position-open': 'trading.error.positionOpen',
  'attach the portfolio to this session first': 'trading.error.portfolioUnattached',
  'portfolio-unattached': 'trading.error.portfolioUnattached',
  'kill switch is latched': 'trading.error.killLatched',
  'run-not-startable': 'trading.error.runTerminal',
  'run-not-running': 'trading.error.runNotRunning',
  'insufficient-position': 'trading.error.insufficientPosition',
  'insufficient-funds': 'trading.error.insufficientFunds',
  'instrument-not-tradable': 'trading.error.instrumentNotTradable',
  'executor-missing': 'trading.error.executorMissing',
  'stale-revision': 'trading.error.staleRevision',
  'binance-order-not-filled': 'trading.error.binanceNotFilled',
  'approval-rejected': 'trading.error.approvalRejected',
  'max-order-notional': 'trading.error.maxOrder',
  'max-daily-notional': 'trading.error.maxDailyNotional',
  'max-daily-orders': 'trading.error.maxDailyOrders',
  'max-position-notional': 'trading.error.maxPosition',
  'max-daily-loss': 'trading.error.maxDailyLoss',
  'max-drawdown': 'trading.error.maxDrawdown',
  'consecutive-losses': 'trading.error.consecutiveLosses',
  'symbol-not-allowed': 'trading.error.symbolNotAllowed',
};

function messageOf(error: unknown, t: Translate): string {
  const raw = error instanceof Error ? error.message : String(error);
  const key = ERROR_KEYS[raw.trim()];
  return key === undefined ? raw : t(key);
}

function money(value: number | undefined): string {
  return value === undefined ? '—' : value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

/**
 * Run 工作区。
 * @param props - 见 {@link RunWorkspaceProps}。
 * @returns 右侧栏正文。
 */
export function RunWorkspace({ t, api, runId }: RunWorkspaceProps): ReactElement {
  const client = api ?? getShell()?.trading;
  const [state, setState] = useState<TradingState | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [positions, setPositions] = useState<readonly PositionView[]>([]);
  const [summary, setSummary] = useState<AccountSummary | undefined>(undefined);
  const [report, setReport] = useState<Record<string, unknown> | undefined>(undefined);
  const [log, setLog] = useState<readonly Record<string, unknown>[]>([]);
  const [decisions, setDecisions] = useState<readonly Record<string, unknown>[]>([]);
  const [openOrders, setOpenOrders] = useState<readonly Record<string, unknown>[]>([]);
  const [triggers, setTriggers] = useState<readonly TriggerSpec[]>([]);
  const [triggerStates, setTriggerStates] = useState<readonly TriggerState[]>([]);
  const [triggerInstrument, setTriggerInstrument] = useState('BTC/USDT');
  const [triggerThreshold, setTriggerThreshold] = useState('100');
  const [triggerKind, setTriggerKind] = useState<'price.cross' | 'pct.change'>('price.cross');
  const [triggerDirection, setTriggerDirection] = useState<'above' | 'below'>('above');
  const [killed, setKilled] = useState(false);
  const [tab, setTab] = useState<'log' | 'decisions'>('log');
  const [pending, setPending] = useState<{ approval: PendingApproval; order: PlaceOrderInput } | undefined>(undefined);
  const [instrumentId, setInstrumentId] = useState('BTC/USDT');
  const [qty, setQty] = useState('0.01');
  const [price, setPrice] = useState('60000');
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [reduceOnly, setReduceOnly] = useState(false);
  const [factsNonce, setFactsNonce] = useState(0);
  const [clock, setClock] = useState(() => Date.now());
  const [confirmingUnknown, setConfirmingUnknown] = useState(false);

  const load = useCallback(async (): Promise<void> => {
    if (client === undefined) { setError(t('trading.unavailable')); return; }
    try {
      const next = await client.readState();
      setState(next);
      setError(next.runs.some((run) => run.id === runId) ? undefined : t('trading.error.runNotFound'));
    } catch (caught) {
      setError(messageOf(caught, t));
    }
  }, [client, runId, t]);

  useEffect(() => { void load(); }, [load]);

  const run: TradingRun | undefined = state?.runs.find((item) => item.id === runId);

  useEffect(() => {
    setKilled(run?.killSwitch === true);
  }, [run?.killSwitch, runId]);

  useEffect(() => {
    if (client === undefined || run === undefined) return undefined;
    let cancelled = false;
    void Promise.all([
      client.accountPositions(run.accountId),
      client.accountSummary(run.accountId),
    ]).then(([nextPositions, nextSummary]) => {
      if (!cancelled) { setPositions(nextPositions); setSummary(nextSummary); }
    }).catch(() => { if (!cancelled) { setPositions([]); setSummary(undefined); } });
    return () => { cancelled = true; };
  }, [client, run?.accountId, runId]);

  useEffect(() => {
    if (client === undefined) return undefined;
    let cancelled = false;
    void Promise.all([
      client.readRunReport(runId),
      client.readRunJournal(runId, 'transactions', 20),
      client.readRunJournal(runId, 'events', 20),
      client.openOrders(runId),
      client.listTriggers(runId),
      client.listTriggerStates(runId),
    ]).then(([nextReport, nextLog, nextDecisions, nextOrders, nextTriggers, nextStates]) => {
      if (cancelled) return;
      setReport(nextReport);
      setLog(nextLog.records);
      setDecisions(nextDecisions.records);
      setOpenOrders(nextOrders as Array<Record<string, unknown>>);
      setTriggers(nextTriggers);
      setTriggerStates(nextStates);
    }).catch((caught: unknown) => { if (!cancelled) setError(messageOf(caught, t)); });
    return () => { cancelled = true; };
  }, [client, runId, factsNonce, t]);

  useEffect(() => {
    if (pending === undefined) return undefined;
    const timer = setInterval(() => { setClock(Date.now()); }, 1000);
    return () => { clearInterval(timer); };
  }, [pending]);

  async function perform(task: () => Promise<unknown>, okKey = 'trading.done'): Promise<void> {
    /* v8 ignore next -- 渲染出按钮后 client 必在;保留防御分支避免回调里非空断言。 */
    if (client === undefined) return;
    setBusy(true);
    setNotice(undefined);
    try {
      await task();
      setNotice(t(okKey));
      await load();
      setFactsNonce((value) => value + 1);
    } catch (caught) {
      setError(messageOf(caught, t));
    } finally {
      setBusy(false);
    }
  }

  function doStart(): void {
    /* v8 ignore next -- 按钮只在 run 存在时渲染。 */
    if (run === undefined) return;
    const action = run.status === 'paused' || run.status === 'interrupted' ? 'resume' : 'start';
    void perform(() => action === 'resume' ? client!.resumeRun(run.id) : client!.startRun(run.id), `trading.run.${action}`);
  }

  function onOrder(event: FormEvent): void {
    event.preventDefault();
    /* v8 ignore next -- 表单只在 run 存在时渲染。 */
    if (run === undefined) return;
    const order: PlaceOrderInput = {
      runId: run.id, instrumentId, side, qty: Number(qty), limitPrice: Number(price),
      ...(reduceOnly ? { reduceOnly: true } : {}),
    };
    void perform(async () => {
      const result = await client!.placeOrder(order) as { approval?: PendingApproval };
      setPending(result.approval === undefined ? undefined : { approval: result.approval, order });
    }, 'trading.order.placed');
  }

  function decide(outcome: 'allowed-once' | 'rejected'): void {
    /* v8 ignore next -- 按钮只在 pending 存在时渲染。 */
    if (pending === undefined) return;
    void perform(async () => {
      await client!.decideApproval(pending.approval.id, outcome);
      if (outcome === 'allowed-once') await client!.placeOrder({ ...pending.order, approvalId: pending.approval.id });
      setPending(undefined);
    }, outcome === 'allowed-once' ? 'trading.order.placed' : 'trading.order.rejected');
  }

  function addTrigger(event: FormEvent): void {
    event.preventDefault();
    void perform(() => client!.addTrigger({
      runId, instrumentId: triggerInstrument, kind: triggerKind, threshold: Number(triggerThreshold),
      ...(triggerKind === 'price.cross' ? { direction: triggerDirection } : {}), cooldownMs: 60_000,
    }), 'trading.trigger.added');
  }

  function toggleKill(): void {
    /* v8 ignore next -- 按钮只在 run 存在时渲染。 */
    if (run === undefined) return;
    void perform(async () => {
      await client!.setKillSwitch(run.id, !killed);
      setKilled((current) => !current);
    }, killed ? 'trading.kill.resetDone' : 'trading.kill.latched');
  }

  const resolvedUnknown = new Set(log.filter((record) => record['type'] === 'order-resolved' && typeof record['clientOrderId'] === 'string').map((record) => record['clientOrderId'] as string));
  const unknownOrder = log.find((record) => {
    if (record['type'] !== 'order-unknown') return false;
    const intent = record['intent'];
    const id = typeof intent === 'object' && intent !== null ? (intent as { clientOrderId?: unknown }).clientOrderId : undefined;
    return typeof id !== 'string' || !resolvedUnknown.has(id);
  });
  const unknownOrderId = (() => {
    const intent = unknownOrder?.['intent'];
    return typeof intent === 'object' && intent !== null && typeof (intent as { clientOrderId?: unknown }).clientOrderId === 'string'
      ? (intent as { clientOrderId: string }).clientOrderId
      : undefined;
  })();
  const metrics = (report?.['metrics'] ?? {}) as Record<string, unknown>;
  const pendingExpired = pending !== undefined && pending.approval.expiresAt <= clock;
  const decisionRecords = pending === undefined ? decisions : [{ type: 'approval.pending', approval: pending.approval }, ...decisions];

  return (
    <div className="dsh-invest-run-page">
      {error === undefined ? null : <p className="dsh-invest-trade-error" role="alert">{error}</p>}
      {notice === undefined ? null : <p className="dsh-invest-trade-notice" role="status">{notice}</p>}
      {unknownOrder === undefined ? null : (
        <div className="dsh-invest-trade-unknown" role="alert">
          <span>{t('trading.unknownOrder', { id: unknownOrderId ?? '—' })}</span>
          <span className="dsh-invest-trade-unknown-actions">
            <button type="button" onClick={() => { void perform(async () => { const result = await client!.reconcileRun(runId); if (!result.ok) throw new Error(result.message ?? t('trading.reconcile.failed')); }, 'trading.reconcile.done'); }}>{t('trading.reconcile')}</button>
            {unknownOrderId === undefined ? null : (
              <button type="button" className="is-danger" onClick={() => {
                if (!confirmingUnknown) { setConfirmingUnknown(true); return; }
                void perform(() => client!.resolveUnknown(runId, unknownOrderId), 'trading.unknown.resolved').then(() => { setConfirmingUnknown(false); });
              }}>{t(confirmingUnknown ? 'trading.unknown.confirm' : 'trading.unknown.resolve')}</button>
            )}
          </span>
        </div>
      )}
      {run === undefined ? <p className="dsh-invest-trade-muted">{t('trading.loading')}</p> : (
        <>
          <div className="dsh-invest-run-heading"><h2>{run.name}</h2><span>{run.slug}</span></div>
          <section className="dsh-invest-run-facts">
            <div className="dsh-invest-run-fact"><span>{t('trading.run.status')}</span><strong data-status={run.status}>{t(`trading.run.status.${run.status}`)}</strong></div>
            <div className="dsh-invest-run-fact"><span>{t('trading.run.account')}</span><strong>{state?.accounts.items.find((account) => account.id === run.accountId)?.label ?? run.accountId}</strong></div>
            <div className="dsh-invest-run-fact"><span>{t('trading.run.riskMode')}</span><strong>{t(`trading.risk.${run.riskMode === 'human-approval' ? 'human' : 'autonomous'}`)}</strong></div>
            <div className="dsh-invest-run-fact"><span>{t('trading.run.executionMode')}</span><strong>{t(`trading.mode.${run.executionMode}`)}</strong></div>
          </section>

          <div className="dsh-invest-run-controls">
            <button type="button" data-testid="run-start" disabled={busy || run.status === 'running' || run.status === 'stopped'} onClick={doStart}>{t(run.status === 'paused' || run.status === 'interrupted' ? 'trading.run.resume' : 'trading.run.start')}</button>
            <button type="button" data-testid="run-pause" disabled={busy || run.status !== 'running'} onClick={() => { void perform(() => client!.pauseRun(run.id), 'trading.run.pause'); }}>{t('trading.run.pause')}</button>
            <button type="button" data-testid="run-stop" disabled={busy || run.status === 'stopped'} onClick={() => { void perform(() => client!.stopRun(run.id), 'trading.run.stop'); }}>{t('trading.run.stop')}</button>
            <button type="button" data-testid="run-reconcile" disabled={busy} onClick={() => { void perform(async () => { const result = await client!.reconcileRun(run.id); if (!result.ok) throw new Error(result.message ?? t('trading.reconcile.failed')); }, 'trading.reconcile.done'); }}>{t('trading.reconcile')}</button>
            <button type="button" data-testid="run-kill" className={killed ? 'is-danger' : undefined} disabled={busy} onClick={toggleKill}>{t(killed ? 'trading.kill.reset' : 'trading.kill.switch')}</button>
          </div>

          <section className="dsh-invest-run-kpis">
            <div><span>{t('trading.metric.equity')}</span><strong>{money(summary?.equity)}</strong></div>
            <div><span>{t('trading.metric.pnl')}</span><strong data-tone={(summary?.pnl ?? 0) >= 0 ? 'up' : 'down'}>{money(summary?.pnl)}</strong></div>
            <div><span>{t('trading.metric.exposure')}</span><strong>{String(metrics['exposurePct'] ?? '—')}</strong></div>
            <div><span>{t('trading.metric.trades')}</span><strong>{String(metrics['trades'] ?? '—')}</strong></div>
          </section>

          <div className="dsh-invest-run-columns">
            <div className="dsh-invest-run-main">
              <section className="dsh-invest-run-card">
                <h3>{t('trading.positions')}</h3>
                <table className="dsh-invest-run-table">
                  <thead><tr><th>{t('trading.instrument')}</th><th>{t('trading.qty')}</th><th>{t('trading.avgPrice')}</th><th>{t('trading.pnl')}</th></tr></thead>
                  <tbody>
                    {positions.map((position) => (
                      <tr key={position.instrumentId}><td>{position.instrumentId}</td><td>{position.qty}</td><td>{money(position.avgPrice)}</td><td data-tone={(position.markPrice - position.avgPrice) * position.qty >= 0 ? 'up' : 'down'}>{money((position.markPrice - position.avgPrice) * position.qty)}</td></tr>
                    ))}
                    {positions.length === 0 ? <tr><td colSpan={4} className="dsh-invest-trade-muted">{t('trading.positions.empty')}</td></tr> : null}
                  </tbody>
                </table>
              </section>

              <section className="dsh-invest-run-card">
                <h3>{t('trading.triggers')}</h3>
                <form className="dsh-invest-run-trigger-form" onSubmit={addTrigger}>
                  <input aria-label={t('trading.order.instrument')} value={triggerInstrument} onChange={(event) => { setTriggerInstrument(event.target.value); }} />
                  <select aria-label={t('trading.trigger.kind')} value={triggerKind} onChange={(event) => { setTriggerKind(event.target.value as 'price.cross' | 'pct.change'); }}><option value="price.cross">price.cross</option><option value="pct.change">pct.change</option></select>
                  <input aria-label={t('trading.trigger.threshold')} value={triggerThreshold} inputMode="decimal" onChange={(event) => { setTriggerThreshold(event.target.value); }} />
                  {triggerKind === 'price.cross' ? <select aria-label={t('trading.trigger.direction')} value={triggerDirection} onChange={(event) => { setTriggerDirection(event.target.value as 'above' | 'below'); }}><option value="above">above</option><option value="below">below</option></select> : null}
                  <button type="submit" disabled={busy || triggerInstrument.trim() === '' || Number(triggerThreshold) <= 0}>{t('trading.trigger.add')}</button>
                </form>
                <ul className="dsh-invest-run-list">
                  {triggers.map((trigger) => {
                    const state = triggerStates.find((item) => item.id === trigger.id);
                    return <li key={trigger.id}><span>{trigger.instrumentId} · {trigger.kind} {String(trigger.threshold)}</span><span className="dsh-invest-run-trigger-actions">{state === undefined ? null : <span className="dsh-invest-trade-muted">{t('trading.trigger.fired', { count: state.fireCount })}</span>}<button type="button" disabled={busy} onClick={() => { void perform(() => client!.removeTrigger(trigger.id), 'trading.trigger.removed'); }}>{t('trading.trigger.remove')}</button></span></li>;
                  })}
                  {triggers.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.trigger.empty')}</li> : null}
                </ul>
              </section>

              <section className="dsh-invest-run-card">
                <h3>{t('trading.risk.policies')}</h3>
                <ul className="dsh-invest-run-list">
                  {run.riskPolicies.map((policy) => <li key={policy.id}><span>{policy.id}</span><span className="dsh-invest-trade-muted">{policy.version ?? '—'}</span></li>)}
                  {run.riskPolicies.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.risk.none')}</li> : null}
                </ul>
              </section>

              <section className="dsh-invest-run-card">
                <h3>{t('trading.openOrders')}</h3>
                <ul className="dsh-invest-run-list">
                  {openOrders.map((order, index) => <li key={index}><span>{String(order['clientOrderId'] ?? order['id'] ?? 'order')}</span><span>{String(order['side'] ?? '')} {String(order['qty'] ?? '')}</span></li>)}
                  {openOrders.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.openOrders.empty')}</li> : null}
                </ul>
              </section>
            </div>

            <aside className="dsh-invest-run-side">
              <form className="dsh-invest-run-card" onSubmit={onOrder}>
                <h3>{t('trading.order')}</h3>
                <label>{t('trading.instrument')}<input data-testid="order-instrument" value={instrumentId} onChange={(event) => { setInstrumentId(event.target.value); }} /></label>
                <div className="dsh-invest-run-order-row">
                  <label>{t('trading.side')}<select data-testid="order-side" value={side} onChange={(event) => { setSide(event.target.value as 'buy' | 'sell'); }}><option value="buy">{t('trading.buy')}</option><option value="sell">{t('trading.sell')}</option></select></label>
                  <label>{t('trading.qty')}<input data-testid="order-qty" value={qty} onChange={(event) => { setQty(event.target.value); }} inputMode="decimal" /></label>
                  <label>{t('trading.price')}<input data-testid="order-price" value={price} onChange={(event) => { setPrice(event.target.value); }} inputMode="decimal" /></label>
                </div>
                <label className="dsh-invest-run-check"><input type="checkbox" checked={reduceOnly} onChange={(event) => { setReduceOnly(event.target.checked); }} />{t('trading.reduceOnly')}</label>
                <button type="submit" data-testid="order-place" disabled={busy || run.status !== 'running'}>{t('trading.order.place')}</button>
                {run.status !== 'running' ? <p className="dsh-invest-trade-muted">{t('trading.run.notRunning')}</p> : null}
              </form>

              {pending === undefined ? null : (
                <section className="dsh-invest-run-card dsh-invest-trade-pending">
                  <h3>{t('trading.order.pending')}</h3>
                  <p>{pending.approval.summary}</p>
                  <p className="dsh-invest-trade-muted">{pendingExpired ? t('trading.order.expired') : t('trading.order.expires', { seconds: Math.max(0, Math.ceil((pending.approval.expiresAt - clock) / 1000)) })}</p>
                  <div className="dsh-invest-run-order-row">
                    <button type="button" disabled={pendingExpired || busy} onClick={() => { decide('allowed-once'); }}>{t('trading.order.approve')}</button>
                    <button type="button" disabled={pendingExpired || busy} onClick={() => { decide('rejected'); }}>{t('trading.order.reject')}</button>
                  </div>
                </section>
              )}

              <section className="dsh-invest-run-card">
                <div className="dsh-invest-run-tabs" role="tablist">
                  <button type="button" role="tab" aria-selected={tab === 'log'} onClick={() => { setTab('log'); }}>{t('trading.run.log')}</button>
                  <button type="button" role="tab" aria-selected={tab === 'decisions'} onClick={() => { setTab('decisions'); }}>{t('trading.run.decision')}</button>
                </div>
                <ul className="dsh-invest-run-list">
                  {(tab === 'log' ? log : decisionRecords).slice(0, 12).map((record, index) => (
                    <li key={index}><span>{String(record['type'] ?? 'event')}</span><span className="dsh-invest-trade-muted">{String((record['intent'] as Record<string, unknown> | undefined)?.['instrumentId'] ?? (record['fill'] as Record<string, unknown> | undefined)?.['instrumentId'] ?? (record['fill'] as Record<string, unknown> | undefined)?.['clientOrderId'] ?? record['signalId'] ?? '')} {String((record['intent'] as Record<string, unknown> | undefined)?.['qty'] ?? '')}</span></li>
                  ))}
                  {(tab === 'log' ? log : decisionRecords).length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.run.noEvents')}</li> : null}
                </ul>
              </section>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
