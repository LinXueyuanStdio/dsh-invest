/**
 * 策略/Strategy 与 Executor Session 的管理面。
 *
 * 只做「建策略、挂账户、建 Executor Session」;运行中的下单/审批已经属于 ExecutorSessionWorkspace。
 * testid 与旧页面保持兼容,E2E 可以逐步迁移而不是重写全部轨迹。
 *
 * @module dsh-invest/client/components/strategy-manage
 */

import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from 'react';
import { DEFAULT_RISK_LIMITS, slugOf, executionForAccount, type CreateExecutorSessionExecution, type ExecutorSession } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import { getSessionId, getShell } from '../shell.ts';
import type { ExecutorInfo, TradingApi, TradingState } from '../trading-api.ts';

/** 入参。 */
export interface StrategyManageProps {
  readonly t: Translate;
  readonly api?: TradingApi;
  readonly onOpenExecutorSession: (executorSessionId: string, strategyId: string) => void;
  /** 打开创建向导;缺省时只保留旧的内联表单。 */
  readonly onNewStrategy?: () => void;
}

/**
 * 管理工作区。
 * @param props - 见 {@link StrategyManageProps}。
 * @returns 页面。
 */
export function StrategyManage({ t, api, onOpenExecutorSession, onNewStrategy }: StrategyManageProps): ReactElement {
  const client = api ?? getShell()?.trading;
  const [state, setState] = useState<TradingState | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [strategyId, setStrategyId] = useState('');
  const [strategyName, setStrategyName] = useState('');
  const [strategyMaxOrder, setStrategyMaxOrder] = useState(String(DEFAULT_RISK_LIMITS.maxOrderNotional));
  const [strategyAllowlist, setStrategyAllowlist] = useState('');
  const [accountId, setAccountId] = useState('');
  const [runStrategy, setExecutorSessionStrategy] = useState('');
  /*
   * Executor Session 名与 slug 都从空白起算。预填 `BTC breakout` / `btc-breakout` 会让每一次
   * 新建都得到一个与用户无关的名字,并可能撞上已有的 slug —— 那是拿常量冒充输入。
   * slug 跟随名字自动生成,用户一旦手改就不再覆盖。
   */
  const [executorSessionName, setExecutorSessionName] = useState('');
  const [executorSessionSlug, setExecutorSessionSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [sessionRisk, setExecutorSessionRisk] = useState('full-access');
  /*
   * paper 没有全局账户：这里的「paper」是给这条 Executor Session 选的执行后端 + 起始资金，
   * host 创建 Executor Session 时会生成该 Executor Session 自己的隐藏账户。
   */
  const [paperExecutors, setPaperExecutors] = useState<readonly ExecutorInfo[]>([]);
  const [paperExecutorIds, setPaperExecutorIds] = useState<readonly string[]>([]);
  const [paperCash, setPaperCash] = useState('10000');
  const [paperLeverage, setPaperLeverage] = useState('');

  const suggestedSlug = (() => {
    try {
      return slugOf(executorSessionName);
    } catch {
      return '';
    }
  })();
  const effectiveSlug = slugEdited ? executorSessionSlug : suggestedSlug;

  const load = useCallback(async (): Promise<void> => {
    if (client === undefined) { setError(t('trading.unavailable')); return; }
    try {
      const next = await client.readState();
      setState(next);
      if (typeof client.listExecutors === 'function') {
        const executors = await client.listExecutors().catch(() => []);
        setPaperExecutors(executors.filter((item) => (item.mode ?? item.id.split(':')[0]) === 'paper'));
      }
      setAccountId((current) => next.accounts.items.some((account) => account.id === current) ? current : next.accounts.items[0]?.id ?? '');
      setExecutorSessionStrategy((current) => next.strategies.items.some((strategy) => strategy.id === current) ? current : next.strategies.items[0]?.id ?? '');
      setError(undefined);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, [client, t]);

  useEffect(() => { void load(); }, [load]);

  async function perform(task: () => Promise<unknown>, ok: string): Promise<void> {
    if (client === undefined) return;
    setBusy(true);
    setNotice(undefined);
    try {
      await task();
      setNotice(t(ok));
      await load();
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
    const target = state?.accounts.items.find((account) => account.id === accountId);
    if (selected.length === 0 && target === undefined) { setError(t('trading.account.select')); return; }
    const execution: CreateExecutorSessionExecution = selected.length === 0
      ? executionForAccount(target!)
      : {
        kind: 'paper',
        accounts: selected.map((item) => ({
          executorId: item.id,
          initialCash: Number(paperCash),
          ...((item.supportsLeverage ?? item.market === 'perp') && paperLeverage.trim() !== '' ? { leverage: Number(paperLeverage) } : {}),
        })),
      };
    void perform(() => client!.createExecutorSession({
      strategyId: runStrategy,
      name: executorSessionName,
      execution,
      riskRuleId: sessionRisk,
      ...(effectiveSlug === '' ? {} : { slug: effectiveSlug }),
      ...(getSessionId() === undefined ? {} : { sessionId: getSessionId() }),
    }), 'trading.session.created');
  }

  const executorSessions = state?.executorSessions ?? [];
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
            {state?.accounts.items.map((account) => <option key={account.id} value={account.id}>{account.label}</option>)}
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
          <input data-testid="session-name" aria-label={t('trading.session.name')} value={executorSessionName} onChange={(event) => { setExecutorSessionName(event.target.value); }} />
          <input data-testid="session-slug" aria-label={t('trading.session.slug')} value={effectiveSlug} onChange={(event) => { setSlugEdited(true); setExecutorSessionSlug(event.target.value); }} />
          <select data-testid="session-risk" aria-label={t('trading.session.riskRuleId')} value={sessionRisk} onChange={(event) => { setExecutorSessionRisk(event.target.value); }}>
            <option value="full-access">{t('trading.risk.fullAccess')}</option>
            <option value="human-approval">{t('trading.risk.human')}</option>
          </select>
          <button type="submit" data-testid="session-create" disabled={busy || runStrategy === '' || executorSessionName.trim() === '' || (paperExecutorIds.length === 0 && accountId === '') || (paperExecutorIds.length > 0 && !(Number(paperCash) > 0))}>{t('trading.session.create')}</button>
        </form>
        <ul className="dsh-invest-trade-list">
          {executorSessions.map((executorSession) => (
            <li key={executorSession.id} className="dsh-invest-trade-session dsh-invest-manage-row">
              <span><strong>{executorSession.name}</strong> <span className="dsh-invest-trade-muted">{executorSession.slug} · {t(`trading.session.status.${executorSession.status}`)}</span></span>
              <button type="button" data-testid={`manage-session-open-${executorSession.id}`} disabled={busy} onClick={() => { onOpenExecutorSession(executorSession.id, executorSession.strategyId); }}>{t('trading.session.open')}</button>
            </li>
          ))}
          {executorSessions.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.sessions.empty')}</li> : null}
        </ul>
      </section>
    </div>
  );
}

/** 仅给测试/调用方使用的 Executor Session 类型再导出,避免它们从 shared 深路径猜。 */
export type { ExecutorSession };
