/**
 * 策略/Portfolio 与 Run 的管理面。
 *
 * 只做「建策略、挂账户、建 Run」;运行中的下单/审批已经属于 RunWorkspace。
 * testid 与旧页面保持兼容,E2E 可以逐步迁移而不是重写全部轨迹。
 *
 * @module dsh-invest/client/components/strategy-manage
 */

import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from 'react';
import { slugOf, type TradingRun } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import { getSessionId, getShell } from '../shell.ts';
import type { TradingApi, TradingState } from '../trading-api.ts';

/** 入参。 */
export interface StrategyManageProps {
  readonly t: Translate;
  readonly api?: TradingApi;
  readonly onOpenRun: (runId: string, portfolioId: string) => void;
  /** 打开创建向导;缺省时只保留旧的内联表单。 */
  readonly onNewStrategy?: () => void;
}

/**
 * 管理工作区。
 * @param props - 见 {@link StrategyManageProps}。
 * @returns 页面。
 */
export function StrategyManage({ t, api, onOpenRun, onNewStrategy }: StrategyManageProps): ReactElement {
  const client = api ?? getShell()?.trading;
  const [state, setState] = useState<TradingState | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [portfolioId, setPortfolioId] = useState('');
  const [portfolioName, setPortfolioName] = useState('');
  const [accountId, setAccountId] = useState('');
  const [runPortfolio, setRunPortfolio] = useState('');
  /*
   * Run 名与 slug 都从空白起算。预填 `BTC breakout` / `btc-breakout` 会让每一次
   * 新建都得到一个与用户无关的名字,并可能撞上已有的 slug —— 那是拿常量冒充输入。
   * slug 跟随名字自动生成,用户一旦手改就不再覆盖。
   */
  const [runName, setRunName] = useState('');
  const [runSlug, setRunSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [runRisk, setRunRisk] = useState<'autonomous' | 'human-approval'>('autonomous');

  const suggestedSlug = (() => {
    try {
      return slugOf(runName);
    } catch {
      return '';
    }
  })();
  const effectiveSlug = slugEdited ? runSlug : suggestedSlug;

  const load = useCallback(async (): Promise<void> => {
    if (client === undefined) { setError(t('trading.unavailable')); return; }
    try {
      const next = await client.readState();
      setState(next);
      setAccountId((current) => next.accounts.items.some((account) => account.id === current) ? current : next.accounts.items[0]?.id ?? '');
      setRunPortfolio((current) => next.portfolios.items.some((portfolio) => portfolio.id === current) ? current : next.portfolios.items[0]?.id ?? '');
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

  function onCreatePortfolio(event: FormEvent): void {
    event.preventDefault();
    void perform(() => client!.createPortfolio({
      id: portfolioId, name: portfolioName, slug: portfolioId, accountIds: [], baseRevision: state?.portfolios.revision ?? 0,
    }), 'trading.portfolio.created').then(() => { setRunPortfolio(portfolioId); });
  }

  function onCreateRun(event: FormEvent): void {
    event.preventDefault();
    void perform(() => client!.createRun({
      portfolioId: runPortfolio, accountId, name: runName, riskMode: runRisk,
      ...(effectiveSlug === '' ? {} : { slug: effectiveSlug }),
      ...(getSessionId() === undefined ? {} : { sessionId: getSessionId() }),
    }), 'trading.run.created');
  }

  const runs = state?.runs ?? [];
  return (
    <div className="dsh-invest-root dsh-invest-trade-root">
      {error === undefined ? null : <p className="dsh-invest-trade-error" role="alert">{error}</p>}
      {notice === undefined ? null : <p className="dsh-invest-trade-notice" role="status">{notice}</p>}
      <section className="dsh-invest-trade-section">
        <div className="dsh-invest-manage-bar">
          <h3>{t('trading.portfolios')}</h3>
          {onNewStrategy === undefined ? null : (
            <button type="button" className="dsh-invest-workspace-action is-primary" data-testid="manage-new-strategy" onClick={onNewStrategy}>
              {t('trading.workspace.newStrategy')}
            </button>
          )}
        </div>
        <form className="dsh-invest-manage-form" onSubmit={onCreatePortfolio}>
          <input data-testid="portfolio-id" aria-label={t('trading.portfolio.id')} placeholder={t('trading.portfolio.id')} value={portfolioId} onChange={(event) => { setPortfolioId(event.target.value); }} />
          <input data-testid="portfolio-name" aria-label={t('trading.portfolio.name')} placeholder={t('trading.portfolio.name')} value={portfolioName} onChange={(event) => { setPortfolioName(event.target.value); }} />
          <button type="submit" data-testid="portfolio-create" disabled={busy || portfolioId.trim() === '' || portfolioName.trim() === ''}>{t('trading.portfolio.create')}</button>
        </form>
        <ul className="dsh-invest-trade-list">
          {state?.portfolios.items.map((portfolio) => (
            <li key={portfolio.id} className="dsh-invest-trade-run dsh-invest-manage-row">
              <span><strong>{portfolio.name}</strong> <span className="dsh-invest-trade-muted">{portfolio.slug}{portfolio.attachedSessionId === undefined ? '' : ' · attached'}</span></span>
              <span className="dsh-invest-manage-actions">
                <select aria-label={t('trading.account.select')} value={accountId} onChange={(event) => { setAccountId(event.target.value); }}>
                  {state.accounts.items.filter((account) => !portfolio.accountIds.includes(account.id)).map((account) => <option key={account.id} value={account.id}>{account.label}</option>)}
                </select>
                <button type="button" data-testid={`portfolio-${portfolio.id}-add`} disabled={busy || accountId === ''} onClick={() => { void perform(() => client!.addAccountToPortfolio(portfolio.id, accountId), 'trading.portfolio.accountAdded'); }}>{t('trading.portfolio.addAccount')}</button>
                <select aria-label={t('trading.portfolio.active')} value={portfolio.activeAccountId ?? ''} onChange={(event) => { void perform(() => client!.setActiveAccount(portfolio.id, event.target.value), 'trading.portfolio.activeSaved'); }}>
                  <option value="">{t('trading.portfolio.noActive')}</option>
                  {state.accounts.items.filter((account) => portfolio.accountIds.includes(account.id)).map((account) => <option key={account.id} value={account.id}>{account.label}</option>)}
                </select>
                <button type="button" data-testid={`portfolio-${portfolio.id}-remove`} disabled={busy || portfolio.activeAccountId === undefined} onClick={() => { void perform(() => client!.removeAccountFromPortfolio(portfolio.id, portfolio.activeAccountId!), 'trading.portfolio.accountRemoved'); }}>{t('trading.portfolio.removeAccount')}</button>
                <button type="button" data-testid={`portfolio-${portfolio.id}-attach`} disabled={busy} onClick={() => {
                  const sessionId = getSessionId();
                  if (sessionId === undefined) { setError(t('trading.noSession')); return; }
                  void perform(() => portfolio.attachedSessionId === sessionId ? client!.detachPortfolio(portfolio.id) : client!.attachPortfolio(portfolio.id, sessionId), portfolio.attachedSessionId === sessionId ? 'trading.portfolio.detached' : 'trading.portfolio.attached');
                }}>{t(portfolio.attachedSessionId === undefined ? 'trading.portfolio.attach' : 'trading.portfolio.detach')}</button>
              </span>
            </li>
          ))}
          {state?.portfolios.items.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.empty')}</li> : null}
        </ul>
      </section>

      <section className="dsh-invest-trade-section">
        <h3>{t('trading.run.create')}</h3>
        <form className="dsh-invest-manage-form" onSubmit={onCreateRun}>
          <select data-testid="run-portfolio" aria-label={t('trading.run.portfolio')} value={runPortfolio} onChange={(event) => { setRunPortfolio(event.target.value); }}>
            {state?.portfolios.items.map((portfolio) => <option key={portfolio.id} value={portfolio.id}>{portfolio.name}</option>)}
          </select>
          <select aria-label={t('trading.run.account')} value={accountId} onChange={(event) => { setAccountId(event.target.value); }}>
            {state?.accounts.items.map((account) => <option key={account.id} value={account.id}>{account.label}</option>)}
          </select>
          <input data-testid="run-name" aria-label={t('trading.run.name')} value={runName} onChange={(event) => { setRunName(event.target.value); }} />
          <input data-testid="run-slug" aria-label={t('trading.run.slug')} value={effectiveSlug} onChange={(event) => { setSlugEdited(true); setRunSlug(event.target.value); }} />
          <select data-testid="run-risk" aria-label={t('trading.run.riskMode')} value={runRisk} onChange={(event) => { setRunRisk(event.target.value as 'autonomous' | 'human-approval'); }}>
            <option value="autonomous">{t('trading.risk.autonomous')}</option>
            <option value="human-approval">{t('trading.risk.human')}</option>
          </select>
          <button type="submit" data-testid="run-create" disabled={busy || runPortfolio === '' || accountId === '' || runName.trim() === ''}>{t('trading.run.create')}</button>
        </form>
        <ul className="dsh-invest-trade-list">
          {runs.map((run) => (
            <li key={run.id} className="dsh-invest-trade-run dsh-invest-manage-row">
              <span><strong>{run.name}</strong> <span className="dsh-invest-trade-muted">{run.slug} · {t(`trading.run.status.${run.status}`)}</span></span>
              <button type="button" data-testid={`manage-run-open-${run.id}`} disabled={busy} onClick={() => { onOpenRun(run.id, run.portfolioId); }}>{t('trading.run.open')}</button>
            </li>
          ))}
          {runs.length === 0 ? <li className="dsh-invest-trade-muted">{t('trading.runs.empty')}</li> : null}
        </ul>
      </section>
    </div>
  );
}

/** 仅给测试/调用方使用的 Run 类型再导出,避免它们从 shared 深路径猜。 */
export type { TradingRun };
