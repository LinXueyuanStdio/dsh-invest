/**
 * Portfolio / Run / 手工下单页。
 *
 * 这是 P2 的人类操作面：先建 paper 账户，再把账户挂进 Portfolio，然后在该
 * Portfolio 下建 Run；Run 起停与手工下单都走 `/dsh-invest/trading/*`。页面只
 * 负责表单与状态，合法性由 host 的 runtime 判定 —— 客户端不复制一份风控规则。
 *
 * @module dsh-invest/client/components/portfolio-page
 */

import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from 'react';
import { Wallet, RefreshCw, ArrowLeft } from 'lucide-react';
import type { AccountSummary, PositionView, TradingAccount, TradingRun, TriggerSpec, TriggerState } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import { getSessionId, getShell } from '../shell.ts';
import type { ExecutorInfo, PendingApproval, PlaceOrderInput, TradingApi, TradingState } from '../trading-api.ts';

/** 页面入参。 */
export interface PortfolioPageProps {
  /** 翻译函数。 */
  readonly t: Translate;
  /** 测试注入；缺省读页面壳里的客户端。 */
  readonly api?: TradingApi;
}

/** 默认 paper 账户限额：足够跑一次手工单，同时保留核心风控的意义。 */
const PAPER_LIMITS = {
  symbolAllowlist: ['BTC/USDT'],
  maxOrderNotional: 100_000,
  maxDailyNotional: 100_000,
  maxPositionNotional: 100_000,
} as const;

/** 已知失败码到字典键。 */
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
  'account-in-use': 'trading.error.accountInUse',
  'portfolio-in-use': 'trading.error.portfolioInUse',
  'position-check-failed': 'trading.error.positionCheckFailed',
  'binance-credentials-missing': 'trading.error.binanceCredentials',
  'binance-order-not-filled': 'trading.error.binanceNotFilled',
  'account-not-in-portfolio': 'trading.error.accountNotInPortfolio',
  'account-not-found': 'trading.error.accountNotFound',
  'portfolio-not-found': 'trading.error.portfolioNotFound',
  'run-not-found': 'trading.error.runNotFound',
  'mode-unsupported': 'trading.error.modeUnsupported',
  'approval-rejected': 'trading.error.approvalRejected',
  'approval-unavailable': 'trading.error.approvalUnavailable',
  'max-order-notional': 'trading.error.maxOrder',
  'max-daily-notional': 'trading.error.maxDailyNotional',
  'max-daily-orders': 'trading.error.maxDailyOrders',
  'max-position-notional': 'trading.error.maxPosition',
  'max-daily-loss': 'trading.error.maxDailyLoss',
  'max-drawdown': 'trading.error.maxDrawdown',
  'consecutive-losses': 'trading.error.consecutiveLosses',
  'symbol-not-allowed': 'trading.error.symbolNotAllowed',
  'kill-switch': 'trading.error.killLatched',
  'reduce-only-no-position': 'trading.error.reduceOnlyNoPosition',
  'reduce-only-no-short': 'trading.error.reduceOnlyNoShort',
};

/** 读错误的一句话；已知失败码翻成可操作提示。 */
function messageOf(error: unknown, t: Translate): string {
  const raw = error instanceof Error ? error.message : String(error);
  const key = ERROR_KEYS[raw.trim()];
  return key === undefined ? raw : t(key);
}

/** 一行账户：风险模式、测试、限额/模式/凭据、移除。 */
interface AccountRowProps {
  readonly account: TradingAccount;
  readonly t: Translate;
  readonly busy: boolean;
  readonly executors: readonly ExecutorInfo[];
  readonly onRisk: (mode: 'autonomous' | 'human-approval') => void;
  readonly onTest: () => void;
  readonly onRemove: () => void;
  readonly onSave: (patch: {
    label: string;
    mode: TradingAccount['mode'];
    executorId: string;
    credentialRef?: TradingAccount['credentialRef'];
    limits: TradingAccount['limits'];
  }) => void;
}

function AccountRow({ account, t, busy, executors, onRisk, onTest, onRemove, onSave }: AccountRowProps): ReactElement {
  const [label, setLabel] = useState(account.label);
  const [mode, setMode] = useState(account.mode);
  const [executorId, setExecutorId] = useState(account.executorId);
  const [credentialName, setCredentialName] = useState(account.credentialRef?.[account.mode === 'live' ? 'live' : 'testnet'] ?? '');
  const [maxOrder, setMaxOrder] = useState(String(account.limits.maxOrderNotional));
  const [symbols, setSymbols] = useState(account.limits.symbolAllowlist.join(','));
  useEffect(() => {
    const key = mode === 'live' ? 'live' : mode === 'testnet' ? 'testnet' : undefined;
    setCredentialName(key === undefined ? '' : account.credentialRef?.[key] ?? '');
  }, [mode, account.credentialRef]);
  const credentialRef = account.credentialRef?.[account.mode === 'live' ? 'live' : 'testnet'];
  return (
    <li className="dsh-invest-trade-run">
      <span>{account.label} <span className="dsh-invest-trade-muted">{account.mode}{credentialRef === undefined ? '' : ` · ${credentialRef}`}{account.state === undefined ? '' : ` · ${account.state}`}</span></span>
      <select aria-label={t('trading.account.riskMode')} value={account.defaultRiskMode ?? 'autonomous'} onChange={(event) => { onRisk(event.target.value as 'autonomous' | 'human-approval'); }}>
        <option value="autonomous">{t('trading.risk.autonomous')}</option>
        <option value="human-approval">{t('trading.risk.human')}</option>
      </select>
      <button type="button" className="dsh-invest-trade-test" disabled={busy} onClick={onTest}>{t('trading.account.test')}</button>
      <button type="button" className="dsh-invest-trade-remove" disabled={busy} onClick={onRemove}>{t('trading.account.remove')}</button>
      <details className="dsh-invest-trade-limits">
        <summary>{t('trading.account.limits')}</summary>
        <div className="dsh-invest-trade-form">
          <input aria-label={t('trading.account.label')} value={label} onChange={(event) => { setLabel(event.target.value); }} />
          <select aria-label={t('trading.account.mode')} value={mode} onChange={(event) => {
              const nextMode = event.target.value as TradingAccount['mode'];
              setMode(nextMode);
              const compatible = executors.find((executor) => executor.modes.includes(nextMode));
              if (compatible !== undefined) setExecutorId(compatible.id);
            }}>
            <option value="paper">paper</option>
            <option value="testnet">testnet</option>
            <option value="live">live</option>
          </select>
          <select aria-label={t('trading.account.executor')} value={executorId} onChange={(event) => { setExecutorId(event.target.value); }}>
            {executors.filter((executor) => executor.modes.includes(mode)).map((executor) => <option key={executor.id} value={executor.id}>{executor.id}</option>)}
          </select>
          <input aria-label={t('trading.account.credential')} value={credentialName} placeholder={t('trading.account.credentialHint')} onChange={(event) => { setCredentialName(event.target.value); }} />
          <input aria-label={t('trading.account.maxOrder')} value={maxOrder} onChange={(event) => { setMaxOrder(event.target.value); }} />
          <input aria-label={t('trading.account.symbols')} value={symbols} onChange={(event) => { setSymbols(event.target.value); }} />
          <button type="button" disabled={busy || !executors.some((executor) => executor.modes.includes(mode))} onClick={() => {
            onSave({
              label,
              mode,
              executorId,
              ...(credentialName.trim() === '' || mode === 'paper' ? {} : { credentialRef: { [mode]: credentialName.trim() } }),
              limits: {
                ...account.limits,
                maxOrderNotional: Number(maxOrder) || account.limits.maxOrderNotional,
                symbolAllowlist: symbols.split(',').map((symbol) => symbol.trim()).filter((symbol) => symbol !== ''),
              },
            });
          }}>{t('trading.account.saveLimits')}</button>
        </div>
      </details>
    </li>
  );
}

/**
 * 交易操作页。
 * @param props - 见 {@link PortfolioPageProps}。
 * @returns 右侧栏正文。
 */
export function PortfolioPage({ t, api }: PortfolioPageProps): ReactElement {
  const client = api ?? getShell()?.trading;
  const [state, setState] = useState<TradingState | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Record<string, unknown> | undefined>(undefined);
  const [activity, setActivity] = useState<Array<Record<string, unknown>>>([]);
  const [factsNonce, setFactsNonce] = useState(0);
  const [killed, setKilled] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState<{ approval: PendingApproval; order: PlaceOrderInput } | undefined>(undefined);
  const [clock, setClock] = useState(() => Date.now());
  const [triggers, setTriggers] = useState<readonly TriggerSpec[]>([]);
  const [triggerStates, setTriggerStates] = useState<readonly TriggerState[]>([]);
  const [positions, setPositions] = useState<readonly PositionView[]>([]);
  const [openOrders, setOpenOrders] = useState<readonly Record<string, unknown>[]>([]);
  const [summary, setSummary] = useState<AccountSummary | undefined>(undefined);
  const [riskPolicies, setRiskPolicies] = useState<readonly { id: string; version?: string }[]>([]);
  const [triggerInstrument, setTriggerInstrument] = useState('BTC/USDT');
  const [triggerThreshold, setTriggerThreshold] = useState('100');
  const [triggerKind, setTriggerKind] = useState<'price.cross' | 'pct.change'>('price.cross');
  const [triggerDirection, setTriggerDirection] = useState<'above' | 'below'>('above');

  const [accountId, setAccountId] = useState('paper');
  const [accountLabel, setAccountLabel] = useState('Paper');
  const [defaultRiskMode, setDefaultRiskMode] = useState<'autonomous' | 'human-approval'>('autonomous');
  const [maxOrder, setMaxOrder] = useState(String(PAPER_LIMITS.maxOrderNotional));
  const [symbols, setSymbols] = useState('BTC/USDT');
  const [executors, setExecutors] = useState<readonly ExecutorInfo[]>([{ id: 'paper', modes: ['paper'] }]);
  const [executorId, setExecutorId] = useState('paper');
  const [accountMode, setAccountMode] = useState<'paper' | 'testnet' | 'live'>('paper');
  const [credentialName, setCredentialName] = useState('');
  const [portfolioId, setPortfolioId] = useState('main');
  const [portfolioName, setPortfolioName] = useState('Main');
  const [runName, setRunName] = useState('BTC breakout');
  const [runSlug, setRunSlug] = useState('btc-breakout');
  const [runRiskMode, setRunRiskMode] = useState<'autonomous' | 'human-approval'>('autonomous');
  const [selectedRun, setSelectedRun] = useState('');
  const [instrumentId, setInstrumentId] = useState('BTC/USDT');
  const [qty, setQty] = useState('0.01');
  const [price, setPrice] = useState('60000');
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [reduceOnly, setReduceOnly] = useState(false);

  const load = useCallback(async () => {
    if (client === undefined) {
      setError(t('trading.unavailable'));
      return;
    }
    try {
      const [next, available, policies] = await Promise.all([client.readState(), client.listExecutors(), client.listRiskPolicies()]);
      setState(next);
      const firstAccount = next.accounts.items[0];
      setAccountId((current) => next.accounts.items.some((account) => account.id === current) ? current : firstAccount?.id ?? '');
      const firstPortfolio = next.portfolios.items[0];
      setPortfolioId((current) => next.portfolios.items.some((portfolio) => portfolio.id === current) ? current : firstPortfolio?.id ?? 'main');
      setExecutors(available.length === 0 ? [{ id: 'paper', modes: ['paper'] }] : available);
      setRiskPolicies(policies);
      setError(undefined);
      const firstRun = next.runs.find((run) => run.status === 'running') ?? next.runs[0];
      setSelectedRun((current) => current === '' && firstRun !== undefined ? firstRun.id : current);
    } catch (caught) {
      setError(messageOf(caught, t));
    }
  }, [client, t]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (client === undefined) return undefined;
    const run = state?.runs.find((item) => item.id === selectedRun);
    if (run === undefined) {
      setPositions([]);
      setSummary(undefined);
      return undefined;
    }
    let cancelled = false;
    void Promise.all([client.accountPositions(run.accountId), client.accountSummary(run.accountId)]).then(([nextPositions, nextSummary]) => {
      if (cancelled) return;
      setPositions(nextPositions);
      setSummary(nextSummary);
    }).catch(() => { if (!cancelled) { setPositions([]); setSummary(undefined); } });
    return () => { cancelled = true; };
  }, [client, selectedRun, state?.runs]);

  useEffect(() => {
    if (client === undefined || selectedRun === '') return;
    let cancelled = false;
    void (async () => {
      try {
        const [nextReport, nextJournal, nextTriggers, nextStates, nextOrders] = await Promise.all([
          client.readRunReport(selectedRun),
          client.readRunJournal(selectedRun, 'transactions', 5),
          client.listTriggers(selectedRun),
          client.listTriggerStates(selectedRun),
          client.openOrders(selectedRun),
        ]);
        if (cancelled) return;
        setReport(nextReport);
        setActivity(nextJournal.records);
        setTriggers(nextTriggers);
        setTriggerStates(nextStates);
        setOpenOrders(nextOrders as Array<Record<string, unknown>>);
      } catch (caught) {
        if (!cancelled) setError(messageOf(caught, t));
      }
    })();
    return () => { cancelled = true; };
  }, [client, selectedRun, factsNonce]);

  async function perform(task: () => Promise<unknown>, okKey = 'trading.done'): Promise<void> {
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

  function onCreateAccount(event: FormEvent): void {
    event.preventDefault();
    void perform(() => client!.createAccount({
      id: accountId, label: accountLabel, executorId, mode: accountMode,
      balance: 10_000, defaultRiskMode,
      ...(credentialName.trim() === '' || accountMode === 'paper' ? {} : { credentialRef: { [accountMode]: credentialName.trim() } }),
      limits: {
        ...PAPER_LIMITS,
        maxOrderNotional: Number(maxOrder) || PAPER_LIMITS.maxOrderNotional,
        symbolAllowlist: symbols.split(',').map((symbol) => symbol.trim()).filter((symbol) => symbol !== ''),
      },
      baseRevision: state?.accounts.revision ?? 0,
    }), 'trading.account.created');
  }

  function onCreatePortfolio(event: FormEvent): void {
    event.preventDefault();
    void perform(() => client!.createPortfolio({
      id: portfolioId, name: portfolioName, slug: portfolioId,
      accountIds: [accountId], activeAccountId: accountId,
      baseRevision: state?.portfolios.revision ?? 0,
    }), 'trading.portfolio.created');
  }

  function onCreateRun(event: FormEvent): void {
    event.preventDefault();
    void perform(() => client!.createRun({
      portfolioId, accountId, name: runName, riskMode: runRiskMode,
      ...(runSlug === '' ? {} : { slug: runSlug }),
      ...(getSessionId() === undefined ? {} : { sessionId: getSessionId() }),
    }), 'trading.run.created');
  }

  function setAccountRisk(account: { id: string; label: string; defaultRiskMode?: 'autonomous' | 'human-approval' }, mode: 'autonomous' | 'human-approval'): void {
    void perform(() => client!.updateAccount(account.id, {
      label: account.label, defaultRiskMode: mode, baseRevision: state?.accounts.revision ?? 0,
    }), 'trading.account.updated');
  }

  function saveAccount(account: TradingAccount, patch: {
    label: string;
    mode: TradingAccount['mode'];
    executorId: string;
    credentialRef?: TradingAccount['credentialRef'];
    limits: TradingAccount['limits'];
  }): void {
    void perform(() => client!.updateAccount(account.id, {
      label: patch.label,
      mode: patch.mode,
      executorId: patch.executorId,
      ...(patch.credentialRef === undefined ? {} : { credentialRef: patch.credentialRef }),
      defaultRiskMode: account.defaultRiskMode,
      limits: patch.limits,
      baseRevision: state?.accounts.revision ?? 0,
    }), 'trading.account.limitsSaved');
  }

  function testAccount(accountId: string): void {
    void perform(async () => {
      const result = await client!.testAccount(accountId);
      if (!result.ok) throw new Error(result.message ?? result.code ?? 'probe failed');
      if (result.state !== 'connected') throw new Error(t('trading.account.notConnected', { state: result.state ?? 'unknown' }));
    }, 'trading.account.tested');
  }

  function addTrigger(event: FormEvent): void {
    event.preventDefault();
    if (selectedRun === '') return;
    void perform(() => client!.addTrigger({
      runId: selectedRun, instrumentId: triggerInstrument, kind: triggerKind,
      threshold: Number(triggerThreshold), ...(triggerKind === 'price.cross' ? { direction: triggerDirection } : {}),
      cooldownMs: 60_000,
    }), 'trading.trigger.added');
  }

  function cancelOrder(clientOrderId: string): void {
    void perform(() => client!.cancelOrder(selectedRun, clientOrderId), 'trading.order.cancelled');
  }

  function removeTrigger(id: string): void {
    void perform(() => client!.removeTrigger(id), 'trading.trigger.removed');
  }

  function removeAccount(accountId: string): void {
    void perform(() => client!.removeAccount(accountId), 'trading.account.removed');
  }

  function toggleKill(run: TradingRun): void {
    const latched = !(run.killSwitch === true || killed.has(run.id));
    void perform(async () => {
      await client!.setKillSwitch(run.id, latched);
      setKilled((current) => {
        const next = new Set(current);
        if (latched) next.add(run.id);
        else next.delete(run.id);
        return next;
      });
    }, latched ? 'trading.kill.latched' : 'trading.kill.resetDone');
  }

  function addToPortfolio(portfolioId: string): void {
    void perform(() => client!.addAccountToPortfolio(portfolioId, accountId), 'trading.portfolio.accountAdded');
  }

  function removeFromPortfolio(portfolio: { id: string; activeAccountId?: string }): void {
    const accountId = portfolio.activeAccountId;
    if (accountId === undefined) return;
    void perform(() => client!.removeAccountFromPortfolio(portfolio.id, accountId), 'trading.portfolio.accountRemoved');
  }

  function reconcileRun(run: TradingRun): void {
    void perform(async () => {
      const result = await client!.reconcileRun(run.id);
      if (!result.ok) throw new Error(result.message ?? t('trading.reconcile.failed'));
    }, 'trading.reconcile.done');
  }

  function setActiveAccount(portfolioId: string, accountId: string): void {
    void perform(() => client!.setActiveAccount(portfolioId, accountId), 'trading.portfolio.activeSaved');
  }

  function toggleAttach(portfolio: { id: string; attachedSessionId?: string }): void {
    const sessionId = getSessionId();
    if (sessionId === undefined) {
      setError(t('trading.noSession'));
      return;
    }
    void perform(() => portfolio.attachedSessionId === sessionId
      ? client!.detachPortfolio(portfolio.id)
      : client!.attachPortfolio(portfolio.id, sessionId), portfolio.attachedSessionId === sessionId ? 'trading.portfolio.detached' : 'trading.portfolio.attached');
  }

  function onOrder(event: FormEvent): void {
    event.preventDefault();
    const order: PlaceOrderInput = {
      runId: selectedRun, instrumentId, side, qty: Number(qty), limitPrice: Number(price),
      ...(reduceOnly ? { reduceOnly: true } : {}),
    };
    void perform(async () => {
      const result = await client!.placeOrder(order) as { approval?: PendingApproval };
      setPending(result.approval === undefined ? undefined : { approval: result.approval, order });
    }, 'trading.order.placed');
  }

  useEffect(() => {
    if (pending === undefined) return undefined;
    const timer = setInterval(() => { setClock(Date.now()); }, 1000);
    return () => { clearInterval(timer); };
  }, [pending]);

  function decidePending(outcome: 'allowed-once' | 'rejected'): void {
    const current = pending;
    if (current === undefined) return;
    void perform(async () => {
      await client!.decideApproval(current.approval.id, outcome);
      if (outcome === 'allowed-once') {
        await client!.placeOrder({ ...current.order, approvalId: current.approval.id });
      }
      setPending(undefined);
    }, outcome === 'allowed-once' ? 'trading.order.placed' : 'trading.order.rejected');
  }

  function runAction(run: TradingRun, action: 'start' | 'pause' | 'stop' | 'resume'): void {
    void perform(() => {
      if (action === 'start') return client!.startRun(run.id);
      if (action === 'pause') return client!.pauseRun(run.id);
      if (action === 'stop') return client!.stopRun(run.id);
      return client!.resumeRun(run.id);
    }, `trading.run.${action}`);
  }

  const activePortfolio = state?.portfolios.items.find((portfolio) => portfolio.id === portfolioId);
  const selectedRunStatus = state?.runs.find((run) => run.id === selectedRun)?.status;
  const sessionId = getSessionId();
  const operatorOf = (portfolioId: string): boolean => {
    const portfolio = state?.portfolios.items.find((item) => item.id === portfolioId);
    return portfolio?.attachedSessionId === undefined || portfolio.attachedSessionId === sessionId;
  };
  const selectedRunPortfolioId = state?.runs.find((run) => run.id === selectedRun)?.portfolioId;
  const selectedIsOperator = selectedRunPortfolioId === undefined || operatorOf(selectedRunPortfolioId);
  const runAccounts = state === undefined ? [] : state.accounts.items.filter((account) => activePortfolio === undefined || activePortfolio.accountIds.includes(account.id));
  return (
    <div className="dsh-invest-root dsh-invest-trade-root">
      {selectedIsOperator ? null : <p className="dsh-invest-trade-notice">{t('trading.readOnly')}</p>}
      <header className="dsh-invest-header">
        <h2 className="dsh-invest-title"><Wallet size={15} aria-hidden="true" /> {t('trading.title')}</h2>
        <button type="button" className="dsh-invest-trade-link" onClick={() => getShell()?.navigate('chart')}>
          <ArrowLeft size={13} aria-hidden="true" /> {t('trading.back')}
        </button>
        <button type="button" className="dsh-invest-trade-link" onClick={() => getShell()?.navigate('activity')}>
          {t('trading.activity')}
        </button>
        <button type="button" className="dsh-invest-trade-link" onClick={() => { void load(); }}>
          <RefreshCw size={13} aria-hidden="true" /> {t('trading.refresh')}
        </button>
      </header>
      <p className="dsh-invest-intro">{t('trading.intro')}</p>
      {error === undefined ? null : <p className="dsh-invest-trade-error" role="alert">{error}</p>}
      {notice === undefined ? null : <p className="dsh-invest-trade-notice" role="status">{notice}</p>}
      {state === undefined ? <p className="dsh-invest-trade-muted">{t('trading.loading')}</p> : (
        <>
          <section className="dsh-invest-trade-section">
            <h3>{t('trading.accounts')}</h3>
            <ul className="dsh-invest-trade-list">
              {state.accounts.items.map((account) => (
                <AccountRow
                  key={account.id}
                  account={account}
                  t={t}
                  busy={busy}
                  executors={executors}
                  onRisk={(mode) => { setAccountRisk(account, mode); }}
                  onTest={() => { testAccount(account.id); }}
                  onRemove={() => { removeAccount(account.id); }}
                  onSave={(patch) => { saveAccount(account, patch); }}
                />
              ))}
              {state.accounts.items.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.empty')}</li> : null}
            </ul>
            <form className="dsh-invest-trade-form" onSubmit={onCreateAccount}>
              <input aria-label={t('trading.account.id')} value={accountId} onChange={(event) => { setAccountId(event.target.value); }} />
              <input aria-label={t('trading.account.label')} value={accountLabel} onChange={(event) => { setAccountLabel(event.target.value); }} />
              <input aria-label={t('trading.account.maxOrder')} value={maxOrder} onChange={(event) => { setMaxOrder(event.target.value); }} />
              <input aria-label={t('trading.account.symbols')} value={symbols} onChange={(event) => { setSymbols(event.target.value); }} />
              <select aria-label={t('trading.account.mode')} value={accountMode} onChange={(event) => {
                const nextMode = event.target.value as 'paper' | 'testnet' | 'live';
                setAccountMode(nextMode);
                const compatible = executors.find((executor) => executor.modes.includes(nextMode));
                if (compatible !== undefined) setExecutorId(compatible.id);
              }}>
                <option value="paper">paper</option>
                <option value="testnet">testnet</option>
                <option value="live">live</option>
              </select>
              <select aria-label={t('trading.account.executor')} value={executorId} onChange={(event) => { setExecutorId(event.target.value); }}>
                {executors.filter((executor) => executor.modes.includes(accountMode)).map((executor) => <option key={executor.id} value={executor.id}>{executor.id}</option>)}
              </select>
              <input aria-label={t('trading.account.credential')} value={credentialName} placeholder={t('trading.account.credentialHint')} onChange={(event) => { setCredentialName(event.target.value); }} />
              <select aria-label={t('trading.account.riskMode')} value={defaultRiskMode} onChange={(event) => { setDefaultRiskMode(event.target.value as 'autonomous' | 'human-approval'); }}>
                <option value="autonomous">{t('trading.risk.autonomous')}</option>
                <option value="human-approval">{t('trading.risk.human')}</option>
              </select>
              <button type="submit" disabled={busy || !executors.some((executor) => executor.modes.includes(accountMode))}>{t('trading.account.create')}</button>
            </form>
          </section>

          <section className="dsh-invest-trade-section">
            <h3>{t('trading.portfolios')}</h3>
            <ul className="dsh-invest-trade-list">
              {state.portfolios.items.map((portfolio) => (
                <li key={portfolio.id} className="dsh-invest-trade-run">
                  <span>{portfolio.name} <span className="dsh-invest-trade-muted">{portfolio.slug}{portfolio.attachedSessionId === undefined ? '' : ' · attached'}</span></span>
                  <select className="dsh-invest-portfolio-active" aria-label={t('trading.portfolio.active')} value={portfolio.activeAccountId ?? ''} onChange={(event) => { setActiveAccount(portfolio.id, event.target.value); }}>
                    <option value="">{t('trading.portfolio.noActive')}</option>
                    {state.accounts.items.filter((account) => portfolio.accountIds.includes(account.id)).map((account) => (
                      <option key={account.id} value={account.id}>{account.label}</option>
                    ))}
                  </select>
                  <button type="button" disabled={busy} onClick={() => { addToPortfolio(portfolio.id); }}>{t('trading.portfolio.addAccount')}</button>
                  <button type="button" disabled={busy || portfolio.activeAccountId === undefined} onClick={() => { removeFromPortfolio(portfolio); }}>{t('trading.portfolio.removeAccount')}</button>
                  <span className="dsh-invest-trade-attach">
                    <button type="button" disabled={busy} onClick={() => { toggleAttach(portfolio); }}>{t(portfolio.attachedSessionId === undefined ? 'trading.portfolio.attach' : 'trading.portfolio.detach')}</button>
                  </span>
                </li>
              ))}
              {state.portfolios.items.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.empty')}</li> : null}
            </ul>
            <form className="dsh-invest-trade-form" onSubmit={onCreatePortfolio}>
              <input aria-label={t('trading.portfolio.id')} value={portfolioId} onChange={(event) => { setPortfolioId(event.target.value); }} />
              <input aria-label={t('trading.portfolio.name')} value={portfolioName} onChange={(event) => { setPortfolioName(event.target.value); }} />
              <button type="submit" disabled={busy}>{t('trading.portfolio.create')}</button>
            </form>
          </section>

          <section className="dsh-invest-trade-section">
            <h3>{t('trading.runs')}</h3>
            <form className="dsh-invest-trade-form" onSubmit={onCreateRun}>
              <select aria-label={t('trading.run.account')} value={accountId} onChange={(event) => { setAccountId(event.target.value); }}>
                {runAccounts.map((account) => <option key={account.id} value={account.id}>{account.label}</option>)}
              </select>
              <select aria-label={t('trading.run.portfolio')} value={portfolioId} onChange={(event) => {
                const nextId = event.target.value;
                setPortfolioId(nextId);
                const portfolio = state.portfolios.items.find((item) => item.id === nextId);
                const nextAccount = portfolio?.activeAccountId ?? portfolio?.accountIds[0];
                if (nextAccount !== undefined) setAccountId(nextAccount);
              }}>
                {state.portfolios.items.map((portfolio) => <option key={portfolio.id} value={portfolio.id}>{portfolio.name}</option>)}
              </select>
              <input aria-label={t('trading.run.name')} value={runName} onChange={(event) => { setRunName(event.target.value); }} />
              <input aria-label={t('trading.run.slug')} value={runSlug} onChange={(event) => { setRunSlug(event.target.value); }} />
              <select aria-label={t('trading.run.riskMode')} value={runRiskMode} onChange={(event) => { setRunRiskMode(event.target.value as 'autonomous' | 'human-approval'); }}>
                <option value="autonomous">{t('trading.risk.autonomous')}</option>
                <option value="human-approval">{t('trading.risk.human')}</option>
              </select>
              <button type="submit" disabled={busy || runAccounts.length === 0}>{t('trading.run.create')}</button>
            </form>
            <ul className="dsh-invest-trade-list">
              {state.runs.map((run) => (
                <li key={run.id} className="dsh-invest-trade-run">
                  <span>{run.name} <span className="dsh-invest-trade-muted">{run.slug} · {run.status} · {run.riskMode} · {state.accounts.items.find((account) => account.id === run.accountId)?.label ?? run.accountId} · {state.portfolios.items.find((portfolio) => portfolio.id === run.portfolioId)?.name ?? run.portfolioId}</span></span>
                  <span className="dsh-invest-trade-actions">
                    {run.status === 'running'
                      ? <button type="button" disabled={busy || !operatorOf(run.portfolioId)} onClick={() => { runAction(run, 'pause'); }}>{t('trading.run.pause')}</button>
                      : run.status === 'stopped'
                        ? <button type="button" disabled>{t('trading.run.stopped')}</button>
                        : <button type="button" disabled={busy} onClick={() => { runAction(run, run.status === 'paused' ? 'resume' : 'start'); }}>{t(run.status === 'paused' ? 'trading.run.resume' : 'trading.run.start')}</button>}
                    {run.status === 'stopped' ? null : <button type="button" disabled={busy || !operatorOf(run.portfolioId)} onClick={() => { runAction(run, 'stop'); }}>{t('trading.run.stop')}</button>}
                    <button type="button" disabled={busy || !operatorOf(run.portfolioId)} onClick={() => { reconcileRun(run); }}>{t('trading.reconcile')}</button>
                    <button type="button" disabled={busy || !operatorOf(run.portfolioId)} onClick={() => { toggleKill(run); }}>{t(run.killSwitch === true || killed.has(run.id) ? 'trading.kill.reset' : 'trading.kill.latch')}</button>
                  </span>
                </li>
              ))}
              {state.runs.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.empty')}</li> : null}
            </ul>
          </section>

          <section className="dsh-invest-trade-section">
            <h3>{t('trading.order')}</h3>
            <form className="dsh-invest-trade-form" onSubmit={onOrder}>
              <select aria-label={t('trading.run.select')} value={selectedRun} onChange={(event) => { setSelectedRun(event.target.value); }}>
                <option value="">{t('trading.run.select')}</option>
                {state.runs.map((run) => <option key={run.id} value={run.id}>{run.name}</option>)}
              </select>
              <input aria-label={t('trading.order.instrument')} value={instrumentId} onChange={(event) => { setInstrumentId(event.target.value); }} />
              <select aria-label={t('trading.order.side')} value={side} onChange={(event) => { setSide(event.target.value as 'buy' | 'sell'); }}>
                <option value="buy">{t('trading.order.buy')}</option>
                <option value="sell">{t('trading.order.sell')}</option>
              </select>
              <input aria-label={t('trading.order.qty')} value={qty} onChange={(event) => { setQty(event.target.value); }} />
              <input aria-label={t('trading.order.price')} value={price} onChange={(event) => { setPrice(event.target.value); }} />
              <label className="dsh-invest-trade-muted">
                <input type="checkbox" checked={reduceOnly} onChange={(event) => { setReduceOnly(event.target.checked); }} />
                {' '}{t('trading.order.reduceOnly')}
              </label>
              <button type="submit" disabled={busy || selectedRun === '' || selectedRunStatus !== 'running' || !selectedIsOperator}>{t('trading.order.place')}</button>
            </form>
            {selectedRun !== '' && selectedRunStatus !== 'running' ? <p className="dsh-invest-trade-muted">{t('trading.error.runNotRunning')}</p> : null}
            {pending === undefined ? null : (
              <div className="dsh-invest-trade-pending" role="status" data-expired={pending.approval.expiresAt <= clock ? 'true' : 'false'}>
                <p>{t('trading.order.pending')} {pending.approval.summary}</p>
                <p className="dsh-invest-trade-muted">
                  {pending.approval.expiresAt <= clock
                    ? t('trading.order.expired')
                    : t('trading.order.expires', { seconds: Math.ceil((pending.approval.expiresAt - clock) / 1000) })}
                </p>
                <div className="dsh-invest-trade-actions">
                  <button type="button" disabled={busy || pending.approval.expiresAt <= clock} onClick={() => { decidePending('allowed-once'); }}>{t('trading.order.approve')}</button>
                  <button type="button" disabled={busy || pending.approval.expiresAt <= clock} onClick={() => { decidePending('rejected'); }}>{t('trading.order.reject')}</button>
                  <button type="button" disabled={busy || pending.approval.expiresAt <= clock} onClick={() => {
                    const current = pending;
                    if (current === undefined) return;
                    void perform(async () => { await client!.cancelApproval(current.approval.id); setPending(undefined); }, 'trading.order.dismissed');
                  }}>{t('trading.order.dismiss')}</button>
                </div>
              </div>
            )}
          </section>

          <section className="dsh-invest-trade-section">
            <h3>{t('trading.riskPolicies')}</h3>
            <ul className="dsh-invest-trade-list">
              {riskPolicies.map((policy) => (
                <li key={policy.id} className="dsh-invest-trade-muted">{policy.id}{policy.version === undefined ? '' : ` · v${policy.version}`}</li>
              ))}
              {riskPolicies.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.empty')}</li> : null}
            </ul>
          </section>

          <section className="dsh-invest-trade-section">
            <h3>{t('trading.openOrders')}</h3>
            <ul className="dsh-invest-trade-list">
              {openOrders.map((order, index) => (
                <li key={String(order['clientOrderId'] ?? index)} className="dsh-invest-trade-muted">
                  {String(order['clientOrderId'] ?? order['id'] ?? 'order')}
                  <button type="button" disabled={busy || !selectedIsOperator} onClick={() => { cancelOrder(String(order['clientOrderId'] ?? order['id'] ?? '')); }}>{t('trading.order.cancel')}</button>
                </li>
              ))}
              {openOrders.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.openOrders.empty')}</li> : null}
            </ul>
          </section>

          <section className="dsh-invest-trade-section">
            <h3>{t('trading.triggers')}</h3>
            <form className="dsh-invest-trade-form" onSubmit={addTrigger}>
              <input aria-label={t('trading.order.instrument')} value={triggerInstrument} onChange={(event) => { setTriggerInstrument(event.target.value); }} />
              <select aria-label={t('trading.trigger.kind')} value={triggerKind} onChange={(event) => { setTriggerKind(event.target.value as 'price.cross' | 'pct.change'); }}>
                <option value="price.cross">price.cross</option>
                <option value="pct.change">pct.change</option>
              </select>
              <input aria-label={t('trading.trigger.threshold')} value={triggerThreshold} onChange={(event) => { setTriggerThreshold(event.target.value); }} />
              {triggerKind === 'price.cross' ? (
                <select aria-label={t('trading.trigger.direction')} value={triggerDirection} onChange={(event) => { setTriggerDirection(event.target.value as 'above' | 'below'); }}>
                  <option value="above">above</option>
                  <option value="below">below</option>
                </select>
              ) : null}
              <button type="submit" disabled={busy || selectedRun === '' || !selectedIsOperator}>{t('trading.trigger.add')}</button>
            </form>
            <ul className="dsh-invest-trade-list">
              {triggers.map((trigger) => (
                <li key={trigger.id} className="dsh-invest-trade-muted">
                  {trigger.instrumentId} · {trigger.kind} · {trigger.threshold}
                  {' '}
                  <span className="dsh-invest-trade-muted">
                    {t('trading.trigger.fired', { count: triggerStates.find((state) => state.id === trigger.id)?.fireCount ?? 0 })}
                    {triggerStates.find((state) => state.id === trigger.id)?.lastFiredAt === undefined
                      ? ''
                      : ` · ${new Date(triggerStates.find((state) => state.id === trigger.id)!.lastFiredAt!).toISOString().slice(11, 19)}`}
                  </span>
                  <button type="button" disabled={busy} onClick={() => { removeTrigger(trigger.id); }}>{t('trading.trigger.remove')}</button>
                </li>
              ))}
              {triggers.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.trigger.empty')}</li> : null}
            </ul>
          </section>

          <section className="dsh-invest-trade-section">
            <h3>{t('trading.positions')}</h3>
            {summary === undefined ? null : (
              <p className="dsh-invest-trade-muted">
                {t('trading.account.cash')} {summary.cash.toFixed(2)} · {t('trading.account.equity')} {summary.equity.toFixed(2)} · {t('trading.account.pnl')} {summary.pnl.toFixed(2)} · {t('trading.account.dayPnl')} {summary.dayPnl.toFixed(2)}
              </p>
            )}
            <ul className="dsh-invest-trade-list">
              {positions.map((position) => (
                <li key={position.instrumentId} className="dsh-invest-trade-muted">
                  {position.instrumentId} · {position.qty} @ {position.avgPrice} · mark {position.markPrice} · {position.notional.toFixed(2)}
                </li>
              ))}
              {positions.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.positions.empty')}</li> : null}
            </ul>
          </section>

          <section className="dsh-invest-trade-section">
            <h3>
              {t('trading.facts')}
              {typeof report?.['asOf'] === 'number' ? <span className="dsh-invest-trade-muted"> · {new Date(report['asOf']).toISOString().slice(11, 19)}</span> : null}
            </h3>
            {report === undefined ? <p className="dsh-invest-trade-muted">{t('trading.loading')}</p> : (
              <dl className="dsh-invest-trade-metrics">
                {(['trades', 'equity', 'pnl', 'exposurePct'] as const).map((key) => (
                  <div key={key}>
                    <dt>{t(`trading.metric.${key}`)}</dt>
                    <dd>{String((report['metrics'] as Record<string, unknown> | undefined)?.[key] ?? '—')}</dd>
                  </div>
                ))}
              </dl>
            )}
            <ul className="dsh-invest-trade-list">
              {activity.map((record, index) => (
                <li key={index} className="dsh-invest-trade-muted">
                  {String(record['type'] ?? 'event')}
                  {' '}
                  {String((record['fill'] as Record<string, unknown> | undefined)?.['clientOrderId']
                    ?? (record['intent'] as Record<string, unknown> | undefined)?.['clientOrderId']
                    ?? record['signalId'] ?? '')}
                </li>
              ))}
              {activity.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.activity.empty')}</li> : null}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
