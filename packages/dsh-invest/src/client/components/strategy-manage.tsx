/**
 * 策略/Strategy 与 Executor Session 的管理面。
 *
 * 只做「建策略、挂账户、建 Executor Session」;运行中的下单/审批属于执行会话页。
 *
 * @module dsh-invest/client/components/strategy-manage
 */

import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from 'react';
import { DEFAULT_CLOCK_EVERY_MS } from 'dsh-invest-executor-session-format';
import type { ExecutorSessionCreateInput, ExecutorSessionSummaryView } from 'dsh-invest-executor-api';
import { DEFAULT_RISK_LIMITS, riskLimitsOf } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import { getSessionId, getShell } from '../shell.ts';
import { createExecutorSession, listExecutorSessions } from '../executor-session-api.ts';
import { executorInfoOf, newExecutorSessionId, paperSessionAccounts, sessionAccountOf } from '../executor-session-create.ts';
import type { ExecutorInfo, TradingApi, TradingState } from '../trading-api.ts';

/** 入参。 */
export interface StrategyManageProps {
  readonly t: Translate;
  readonly api?: TradingApi;
  readonly onOpenExecutorSession: (executorSessionId: string, strategyId: string) => void;
  /** 打开创建向导;缺省时只保留旧的内联表单。 */
  readonly onNewStrategy?: () => void;
  /** 测试注入；缺省走 `/executor-sessions`。 */
  readonly createSession?: (input: ExecutorSessionCreateInput) => Promise<{ readonly executorSessionId: string }>;
  /** 测试注入；缺省读 `/executor-sessions`。 */
  readonly listSessions?: () => Promise<readonly ExecutorSessionSummaryView[]>;
}

/**
 * 管理工作区。
 * @param props - 见 {@link StrategyManageProps}。
 * @returns 页面。
 */
export function StrategyManage({
  t, api, onOpenExecutorSession, onNewStrategy, createSession: createSessionProp, listSessions: listSessionsProp,
}: StrategyManageProps): ReactElement {
  const client = api ?? getShell()?.trading;
  const createSession = createSessionProp ?? createExecutorSession;
  const listSessions = listSessionsProp ?? listExecutorSessions;
  const [state, setState] = useState<TradingState | undefined>(undefined);
  const [sessions, setSessions] = useState<readonly ExecutorSessionSummaryView[]>([]);
  const [error, setError] = useState<string | undefined>(undefined);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [strategyId, setStrategyId] = useState('');
  const [strategyName, setStrategyName] = useState('');
  const [strategyMaxOrder, setStrategyMaxOrder] = useState(String(DEFAULT_RISK_LIMITS.maxOrderNotional));
  const [strategyAllowlist, setStrategyAllowlist] = useState('');
  const [accountId, setAccountId] = useState('');
  const [runStrategy, setExecutorSessionStrategy] = useState('');
  const [sessionRisk, setExecutorSessionRisk] = useState('full-access');
  /*
   * paper 没有全局账户：这里的「paper」是给这条 Executor Session 选的执行后端 + 起始资金，
   * host 创建 Executor Session 时会生成该 Executor Session 自己的隐藏账户。
   */
  const [paperExecutors, setPaperExecutors] = useState<readonly ExecutorInfo[]>([]);
  const [paperExecutorIds, setPaperExecutorIds] = useState<readonly string[]>([]);
  const [paperCash, setPaperCash] = useState('10000');
  const [paperLeverage, setPaperLeverage] = useState('');

  const load = useCallback(async (): Promise<void> => {
    if (client === undefined) { setError(t('trading.unavailable')); return; }
    try {
      const [next, running] = await Promise.all([
        client.readState(),
        listSessions().catch(() => [] as const),
      ]);
      setState(next);
      setSessions(running);
      if (typeof client.listExecutors === 'function') {
        const executors = await client.listExecutors().catch(() => []);
        setPaperExecutors(executors.filter((item) => item.modes.includes('paper')));
      }
      setAccountId((current) => next.accounts.items.some((account) => account.id === current && account.mode !== 'live')
        ? current
        : next.accounts.items.find((account) => account.mode !== 'live')?.id ?? '');
      setExecutorSessionStrategy((current) => next.strategies.items.some((strategy) => strategy.id === current) ? current : next.strategies.items[0]?.id ?? '');
      setError(undefined);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, [client, t, listSessions]);

  useEffect(() => { void load(); }, [load]);

  async function perform(task: () => Promise<unknown>, ok: string, reload = true): Promise<void> {
    if (client === undefined) return;
    setBusy(true);
    setNotice(undefined);
    try {
      await task();
      setNotice(t(ok));
      if (reload) await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  function onCreateStrategy(event: FormEvent): void {
    event.preventDefault();
    void perform(() => client!.createStrategy({
      id: strategyId, name: strategyName, slug: strategyId, baseRevision: state?.strategies.revision ?? 0,
      riskRuleId: 'full-access',
      riskRuleConfig: {
        limits: {
          ...DEFAULT_RISK_LIMITS,
          maxOrderNotional: Number(strategyMaxOrder) || DEFAULT_RISK_LIMITS.maxOrderNotional,
          symbolAllowlist: strategyAllowlist.split(',').map((symbol) => symbol.trim()).filter((symbol) => symbol !== ''),
        },
      },
    }), 'trading.strategy.created').then(() => { setExecutorSessionStrategy(strategyId); });
  }

  function onCreateExecutorSession(event: FormEvent): void {
    event.preventDefault();
    const selected = paperExecutors.filter((item) => paperExecutorIds.includes(item.id));
    const target = state?.accounts.items.find((account) => account.id === accountId && account.mode !== 'live');
    if (selected.length === 0 && target === undefined) { setError(t('trading.account.select')); return; }
    const strategy = state?.strategies.items.find((item) => item.id === runStrategy);
    if (strategy === undefined) { setError(t('trading.error.strategyNotFound')); return; }
    void perform(async () => {
      const executorSessionId = newExecutorSessionId();
      const accounts = selected.length === 0
        ? [sessionAccountOf(target!, await executorInfoOf(client!, target!.executorId))]
        : paperSessionAccounts(executorSessionId, selected, Number(paperCash), paperLeverage);
      const riskMode = sessionRisk.trim() === '' ? (strategy.riskRuleId ?? 'full-access') : sessionRisk;
      const agentSessionId = getSessionId();
      const created = await createSession({
        sessionId: executorSessionId,
        by: 'human',
        accounts,
        strategyId: runStrategy,
        scheduler: { kind: 'every', everyMs: DEFAULT_CLOCK_EVERY_MS },
        riskMode,
        policies: { risk: { version: 1, value: { mode: riskMode, limits: riskLimitsOf(strategy.riskRuleConfig) } } },
        ...(agentSessionId === undefined || agentSessionId === '' ? {} : { agentSessionId }),
      });
      onOpenExecutorSession(created.executorSessionId, runStrategy);
      return created;
    }, 'trading.session.created', false);
  }

  return (
    <div className="dsh-invest-root dsh-invest-trade-root">
      {error === undefined ? null : <p className="dsh-invest-trade-error" role="alert">{error}</p>}
      {notice === undefined ? null : <p className="dsh-invest-trade-notice" role="status">{notice}</p>}
      <section className="dsh-invest-trade-section">
        <div className="dsh-invest-manage-bar">
          <h3>{t('trading.strategies')}</h3>
          {onNewStrategy === undefined ? null : (
            <button type="button" className="dsh-invest-workspace-action is-primary" data-testid="manage-new-strategy" onClick={onNewStrategy}>
              {t('trading.workspace.newStrategy')}
            </button>
          )}
        </div>
        <form className="dsh-invest-manage-form" onSubmit={onCreateStrategy}>
          <input data-testid="strategy-id" aria-label={t('trading.strategy.id')} placeholder={t('trading.strategy.id')} value={strategyId} onChange={(event) => { setStrategyId(event.target.value); }} />
          <input data-testid="strategy-name" aria-label={t('trading.strategy.name')} placeholder={t('trading.strategy.name')} value={strategyName} onChange={(event) => { setStrategyName(event.target.value); }} />
          <input data-testid="strategy-max-order" aria-label={t('trading.account.maxOrder')} value={strategyMaxOrder} onChange={(event) => { setStrategyMaxOrder(event.target.value); }} />
          <input data-testid="strategy-allowlist" aria-label={t('trading.account.symbols')} placeholder="BTC/USDT" value={strategyAllowlist} onChange={(event) => { setStrategyAllowlist(event.target.value); }} />
          <button type="submit" data-testid="strategy-create" disabled={busy || strategyId.trim() === '' || strategyName.trim() === ''}>{t('trading.strategy.create')}</button>
        </form>
        <ul className="dsh-invest-trade-list">
          {state?.strategies.items.map((strategy) => (
            <li key={strategy.id} className="dsh-invest-trade-session dsh-invest-manage-row">
              <span><strong>{strategy.name}</strong> <span className="dsh-invest-trade-muted">{strategy.slug}{strategy.attachedSessionId === undefined ? '' : ' · attached'}</span></span>
              <span className="dsh-invest-manage-actions">
                <button type="button" data-testid={`strategy-${strategy.id}-attach`} disabled={busy} onClick={() => {
                  const sessionId = getSessionId();
                  if (sessionId === undefined) { setError(t('trading.noSession')); return; }
                  void perform(() => strategy.attachedSessionId === sessionId ? client!.detachStrategy(strategy.id) : client!.attachStrategy(strategy.id, sessionId), strategy.attachedSessionId === sessionId ? 'trading.strategy.detached' : 'trading.strategy.attached');
                }}>{t(strategy.attachedSessionId === undefined ? 'trading.strategy.attach' : 'trading.strategy.detach')}</button>
              </span>
            </li>
          ))}
          {state?.strategies.items.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.empty')}</li> : null}
        </ul>
      </section>

      <section className="dsh-invest-trade-section">
        <h3>{t('trading.session.create')}</h3>
        <form className="dsh-invest-manage-form" onSubmit={onCreateExecutorSession}>
          <select data-testid="session-strategy" aria-label={t('trading.session.strategy')} value={runStrategy} onChange={(event) => { setExecutorSessionStrategy(event.target.value); }}>
            {state?.strategies.items.map((strategy) => <option key={strategy.id} value={strategy.id}>{strategy.name}</option>)}
          </select>
          <select data-testid="session-account" aria-label={t('trading.session.account')} value={accountId} onChange={(event) => { setAccountId(event.target.value); setPaperExecutorIds([]); }}>
            {state?.accounts.items
              .filter((account) => account.mode !== 'live')
              .map((account) => <option key={account.id} value={account.id}>{account.label}</option>)}
          </select>
          {paperExecutors.length > 0 ? (
            <select data-testid="session-paper-executor" multiple size={Math.min(4, Math.max(2, paperExecutors.length))} aria-label={t('trading.session.paper')} value={[...paperExecutorIds]} onChange={(event) => { setPaperExecutorIds(Array.from(event.target.selectedOptions).map((option) => option.value)); }}>
              <option value="">—</option>
              {paperExecutors.map((item) => <option key={item.id} value={item.id}>{item.id}</option>)}
            </select>
          ) : null}
          {paperExecutorIds.length > 0 ? (
            <>
              <input data-testid="session-paper-cash" aria-label={t('trading.session.paperCash')} value={paperCash} onChange={(event) => { setPaperCash(event.target.value); }} inputMode="decimal" />
              {paperExecutors.some((item) => paperExecutorIds.includes(item.id) && (item.supportsLeverage ?? item.market === 'perp')) ? (
                <input data-testid="session-paper-leverage" aria-label={t('trading.session.paperLeverage')} value={paperLeverage} onChange={(event) => { setPaperLeverage(event.target.value); }} inputMode="numeric" placeholder="1" />
              ) : null}
            </>
          ) : null}
          <select data-testid="session-risk" aria-label={t('trading.session.riskRuleId')} value={sessionRisk} onChange={(event) => { setExecutorSessionRisk(event.target.value); }}>
            <option value="full-access">{t('trading.risk.fullAccess')}</option>
            <option value="human-approval">{t('trading.risk.human')}</option>
          </select>
          <button type="submit" data-testid="session-create" disabled={busy || runStrategy === '' || (paperExecutorIds.length === 0 && accountId === '') || (paperExecutorIds.length > 0 && !(Number(paperCash) > 0))}>{t('trading.session.create')}</button>
        </form>
        <ul className="dsh-invest-trade-list">
          {sessions.map((executorSession) => {
            const strategyId = executorSession.strategyId;
            return (
              <li key={executorSession.executorSessionId} className="dsh-invest-trade-session dsh-invest-manage-row">
                <span>
                  <strong>{executorSession.title ?? executorSession.executorSessionId}</strong>
                  <span className="dsh-invest-trade-muted">
                    {executorSession.status === undefined ? '' : ` · ${t(`trading.session.status.${executorSession.status}`)}`}
                  </span>
                </span>
                <button
                  type="button"
                  data-testid={`manage-session-open-${executorSession.executorSessionId}`}
                  disabled={busy || strategyId === undefined}
                  onClick={() => { if (strategyId !== undefined) onOpenExecutorSession(executorSession.executorSessionId, strategyId); }}
                >
                  {t('trading.session.open')}
                </button>
              </li>
            );
          })}
          {sessions.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.sessions.empty')}</li> : null}
        </ul>
      </section>
    </div>
  );
}
