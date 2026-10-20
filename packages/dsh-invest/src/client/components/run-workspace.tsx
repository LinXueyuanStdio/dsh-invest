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
import { formatMoney, formatPct, formatSignedMoney, pnlTone } from '../trading-format.ts';
import { RunContext } from './run-context.tsx';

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

/** 缺失数据的占位符。 */
const MISSING = '—';

/**
 * `result.json` 的 metrics 是按 key 读的未知对象:只有有限数字才算「有值」。
 *
 * 关键在「读不到」与「0」的区别:手续费这条数据不存在时不能让界面画出 `$0.00`,
 * 那是把「不知道」说成「没有」。
 * @param metrics - `report.metrics`。
 * @param key - 指标名。
 * @returns 有限数字,或 undefined。
 */
function metricNumber(metrics: Record<string, unknown>, key: string): number | undefined {
  const value = metrics[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * 敞口是比率,不是涨跌:不带 `+` 号,保留一位小数(设计稿 `14.2%`)。
 *
 * 刻意不用 `formatPct`:它给正数加 `+`,那是 PnL 的语法,用在敞口上会把
 * 「仓位占比」读成「今天赚了」。
 * @param value - 百分数。
 * @returns 例如 `14.2%`;缺失时 `—`。
 */
function percentOf(value: number | undefined): string {
  return value === undefined ? MISSING : `${value.toFixed(1)}%`;
}

/**
 * 数量:不分组、不带货币、最多 8 位小数(币的最小单位可以很小)。
 * @param value - 数量(带符号)。
 * @returns 例如 `0.012`、`-2`。
 */
function quantityOf(value: number): string {
  return Number.isFinite(value) ? value.toLocaleString('en-US', { maximumFractionDigits: 8, useGrouping: false }) : MISSING;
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
  const account = state?.accounts.items.find((item) => item.id === run?.accountId);
  const portfolio = state?.portfolios.items.find((item) => item.id === run?.portfolioId);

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
  /*
   * 路径 = `strategies/<portfolio.slug>/runs/<run.slug>`。portfolio 读不到(slug 为空)
   * 时整条不画:拿 portfolioId 顶替会指向一个不存在的目录。
   */
  const runPath = run === undefined || portfolio === undefined || portfolio.slug === '' ? undefined : `strategies/${portfolio.slug}/runs/${run.slug}`;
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
          <RunContext t={t} run={run} account={account?.label ?? run.accountId} path={runPath} startedAt={run.startedAt} />

          <div className="dsh-invest-run-controls">
            <button type="button" data-testid="run-start" disabled={busy || run.status === 'running' || run.status === 'stopped'} onClick={doStart}>{t(run.status === 'paused' || run.status === 'interrupted' ? 'trading.run.resume' : 'trading.run.start')}</button>
            <button type="button" data-testid="run-pause" disabled={busy || run.status !== 'running'} onClick={() => { void perform(() => client!.pauseRun(run.id), 'trading.run.pause'); }}>{t('trading.run.pause')}</button>
            <button type="button" data-testid="run-stop" disabled={busy || run.status === 'stopped'} onClick={() => { void perform(() => client!.stopRun(run.id), 'trading.run.stop'); }}>{t('trading.run.stop')}</button>
            <button type="button" data-testid="run-reconcile" disabled={busy} onClick={() => { void perform(async () => { const result = await client!.reconcileRun(run.id); if (!result.ok) throw new Error(result.message ?? t('trading.reconcile.failed')); }, 'trading.reconcile.done'); }}>{t('trading.reconcile')}</button>
            {/* 危险色是常驻的:熔断按钮不是「已经出事了才红」,它本身就是那个动作。 */}
            <button type="button" data-testid="run-kill" className="is-danger" disabled={busy} onClick={toggleKill}>{t(killed ? 'trading.kill.reset' : 'trading.kill.switch')}</button>
          </div>

          {/*
            * 六个数字分成两组来源:权益/现金/今日盈亏来自账户聚合(accountSummary),
            * 它们描述账户本身;Pnl% 与敞口/手续费来自 Run 的 result.json(host 已按
            * 起始权益算好)。不在界面里用 equity/pnl 反推百分比 —— 那是把 host 的
            * 口径复制一份到这里,两处迟早不一致;缺失就单独画 —。
            */}
          <section className="dsh-invest-run-kpis" aria-label={t('trading.run.accountSummary')}>
            <div><span>{t('trading.metric.equity')}</span><strong>{formatMoney(summary?.equity)}</strong></div>
            <div><span>{t('trading.account.cash')}</span><strong>{formatMoney(summary?.cash)}</strong></div>
            <div>
              <span>{t('trading.metric.pnl')}</span>
              <strong data-tone={pnlTone(summary?.pnl ?? Number.NaN)}>
                {summary === undefined ? MISSING : formatSignedMoney(summary.pnl)}
                <small>{formatPct(metricNumber(metrics, 'returnPct'))}</small>
              </strong>
            </div>
            <div><span>{t('trading.account.dayPnl')}</span><strong data-tone={pnlTone(summary?.dayPnl ?? Number.NaN)}>{summary === undefined ? MISSING : formatSignedMoney(summary.dayPnl)}</strong></div>
            <div><span>{t('trading.metric.exposure')}</span><strong>{percentOf(metricNumber(metrics, 'exposurePct'))}</strong></div>
            <div><span>{t('trading.metric.fees')}</span><strong>{formatMoney(metricNumber(metrics, 'fees'))}</strong></div>
          </section>

          <div className="dsh-invest-run-columns">
            <div className="dsh-invest-run-main">
              <section className="dsh-invest-run-card">
                <div className="dsh-invest-run-card-head">
                  <h3>{t('trading.positions')}</h3>
                  <span className="dsh-invest-run-card-count">{positions.length}</span>
                </div>
                {/*
                  * 七列都 nowrap,窄侧栏里必须让表格自己横向滚动,否则会把卡片撑破
                  * 或把数字裁掉(设计稿的 table-wrap 是同一个处理)。
                  */}
                <div className="dsh-invest-run-table-wrap">
                  <table className="dsh-invest-run-table dsh-invest-position-table">
                    <thead>
                      <tr>
                        <th data-col="symbol">{t('trading.instrument')}</th>
                        <th data-col="side">{t('trading.side')}</th>
                        <th data-col="qty">{t('trading.qty')}</th>
                        <th data-col="avg">{t('trading.avgPrice')}</th>
                        <th data-col="mark">{t('trading.markPrice')}</th>
                        <th data-col="upnl">{t('trading.upnl')}</th>
                        <th data-col="notional">{t('trading.notional')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {positions.map((position) => {
                        const upnl = (position.markPrice - position.avgPrice) * position.qty;
                        return (
                          <tr key={position.instrumentId}>
                            <td data-col="symbol">{position.instrumentId}</td>
                            <td data-col="side">
                              <span className="dsh-invest-position-side" data-side={position.qty < 0 ? 'short' : 'long'}>
                                {t(position.qty < 0 ? 'trading.position.short' : 'trading.position.long')}
                              </span>
                            </td>
                            <td data-col="qty">{quantityOf(position.qty)}</td>
                            <td data-col="avg">{formatMoney(position.avgPrice)}</td>
                            <td data-col="mark">{formatMoney(position.markPrice)}</td>
                            <td data-col="upnl" data-tone={pnlTone(upnl)}>{formatSignedMoney(upnl)}</td>
                            <td data-col="notional">{formatMoney(position.notional)}</td>
                          </tr>
                        );
                      })}
                      {positions.length === 0 ? <tr><td colSpan={7} className="dsh-invest-trade-muted">{t('trading.positions.empty')}</td></tr> : null}
                    </tbody>
                  </table>
                </div>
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
                {/* 标题复用已有的 trading.riskPolicies,不再造一个同义的 trading.risk.policies。 */}
                <h3>{t('trading.riskPolicies')}</h3>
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
