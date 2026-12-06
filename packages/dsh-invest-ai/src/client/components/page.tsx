/**
 * Token Plan 详情页。
 *
 * 页面只读 store 的快照;登录、刷新、续期都调 store,不直接发请求。版式是一张
 * 对账单:账户行 → 余额 → 套餐 → 模型 → 凭据脚注。
 *
 * @module dsh-invest-ai/client/components/page
 */

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactElement,
} from 'react';
import type { PageRenderProps } from 'dsh-invest/client/service';
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import { ArrowLeft, ExternalLink, Eye, EyeOff, LogIn, RefreshCw, TriangleAlert } from 'lucide-react';
import type { AiPlan, AiStatus, AiTurnstileChallenge } from '../../shared/wire.ts';
import {
  boundTranslate,
  localeIdOf,
  type LocaleSource,
  type Translate,
} from '../i18n.ts';
import {
  effectiveRemaining,
  failureText,
  formatDate,
  formatPrice,
  formatQuota,
  formatRelative,
  formatUnitRate,
  subscriptionRatio,
} from '../format.ts';
import type { LoginResult, TokenPlanSnapshot, TokenPlanStore } from '../store.ts';

/** 页面注入。 */
export interface TokenPlanPageInjected {
  readonly store: TokenPlanStore;
  readonly localeSource: LocaleSource;
}

/** 页面 props。 */
export type TokenPlanPageProps = PageRenderProps<unknown> & TokenPlanPageInjected;

/** 页面标题。 */
function titleOf(t: Translate): string {
  return t('page.title');
}

/** 头部:返回、标题、刷新/退出。 */
function Head(props: {
  readonly t: Translate;
  readonly back: () => void;
  readonly loggedIn: boolean;
  readonly busy: boolean;
  readonly onRefresh: () => void;
  readonly onLogout: () => void;
}): ReactElement {
  const { t } = props;
  return (
    <header className="dsh-invest-ai-head">
      <button type="button" className="dsh-invest-ai-back" aria-label={t('page.back')} title={t('page.back')} onClick={props.back}>
        <ArrowLeft size={17} strokeWidth={1.8} aria-hidden="true" />
      </button>
      <h1 className="dsh-invest-ai-title">{titleOf(t)}</h1>
      <div className="dsh-invest-ai-head-actions">
        <button
          type="button"
          className="dsh-invest-ai-icon-button"
          aria-label={t('page.refresh')}
          title={t('page.refresh')}
          disabled={props.busy}
          onClick={props.onRefresh}
        >
          <RefreshCw size={15} strokeWidth={1.8} aria-hidden="true" />
        </button>
        {props.loggedIn
          ? <button type="button" className="dsh-invest-ai-text-button" disabled={props.busy} onClick={props.onLogout}>{t('page.logout')}</button>
          : null}
      </div>
    </header>
  );
}

/** 账户行。 */
function AccountRow(props: {
  readonly t: Translate;
  readonly status: AiStatus;
}): ReactElement {
  const { t, status } = props;
  const name = status.user?.displayName ?? status.user?.username ?? t('page.title');
  const sub = status.user?.email ?? status.user?.username ?? t('entry.loggedOut');
  const initial = (status.user?.username ?? 'T').slice(0, 1).toUpperCase();
  return (
    <div className="dsh-invest-ai-account">
      <span className="dsh-invest-ai-avatar" aria-hidden="true">{initial}</span>
      <span className="dsh-invest-ai-account-name">
        <b>{name}</b>
        <span>{sub}</span>
      </span>
      <span className="dsh-invest-ai-account-right">
        <span className="dsh-invest-ai-state" data-state={status.loggedIn ? 'ok' : undefined}>
          <i className="dsh-invest-ai-dot" aria-hidden="true" />
          {status.loggedIn ? t('entry.signedIn') : t('account.notSignedIn')}
        </span>
      </span>
    </div>
  );
}

/** 金额拆成符号与大数字。 */
function amountParts(amount: string, balance: AiStatus['balance']): { symbol?: string; main: string } {
  if (balance === undefined || balance.display === 'tokens') return { main: amount };
  if (amount.startsWith(balance.symbol)) return { symbol: balance.symbol, main: amount.slice(balance.symbol.length) };
  return { main: amount };
}

/** 余额段。 */
function BalanceSection(props: {
  readonly t: Translate;
  readonly status: AiStatus;
  readonly locale: string | undefined;
}): ReactElement {
  const { t, status, locale } = props;
  const balance = status.balance;
  const subscription = status.subscription;
  const failure = status.lastFailure;
  const effective = effectiveRemaining(status);
  const low = effective !== 'unlimited' && effective <= 0;
  const amount = formatQuota(balance?.remainingQuota ?? 0, balance, t);
  const parts = amountParts(amount, balance);
  const used = formatQuota(subscription?.amountUsed ?? balance?.usedQuota ?? 0, balance, t);
  const usedLabel = subscription === undefined ? t('balance.usedLifetime') : t('balance.used');
  const ratio = subscriptionRatio(subscription);
  const percent = ratio === undefined ? undefined : Math.round(ratio * 100);
  const failureAt = failure === undefined ? undefined : formatRelative(failure.at, locale);
  return (
    <div className="dsh-invest-ai-balance">
      <div className="dsh-invest-ai-balance-top">
        <span className="dsh-invest-ai-eyebrow">{t('balance.remaining')}</span>
        {balance === undefined || balance.display === 'tokens' || balance.perUnit <= 0
          ? null
          : <span className="dsh-invest-ai-currency">{t('balance.perUnit', { price: formatUnitRate(balance) })}</span>}
      </div>
      <div className="dsh-invest-ai-amount" data-tone={low ? 'warn' : undefined} aria-live="polite">
        {parts.symbol === undefined ? null : <small>{parts.symbol}</small>}
        <span>{parts.main}</span>
      </div>
      {subscription === undefined || ratio === undefined
        ? null
        : (
          <div
            className="dsh-invest-ai-meter"
            data-tone={low ? 'warn' : undefined}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-label={t('balance.percent', { percent: percent ?? 0 })}
          >
            <i style={{ width: `${String(percent ?? 0)}%` }} />
            <div className="dsh-invest-ai-meter-ticks" aria-hidden="true"><span /><span /><span /><span /><span /></div>
          </div>
        )}
      {subscription === undefined
        ? null
        : (
          <div className="dsh-invest-ai-meter-caption">
            <span>{t('balance.percent', { percent: percent ?? 0 })}</span>
            <span>{t('balance.periodEnd')} {formatDate(subscription.endTime, locale)}</span>
          </div>
        )}
      <ul className="dsh-invest-ai-ledger">
        <li><span>{usedLabel}</span><span className="lead" aria-hidden="true" /><span className="val">{used}</span></li>
        {subscription === undefined
          ? null
          : (
            <li>
              <span>{t('balance.total')}</span><span className="lead" aria-hidden="true" />
              <span className="val muted">
                {subscription.amountTotal === 0 ? t('balance.unlimited') : formatQuota(subscription.amountTotal, balance, t)}
              </span>
            </li>
          )}

        {failure === undefined
          ? null
          : (
            <li>
              <span>{t('balance.failure')}</span><span className="lead" aria-hidden="true" />
              <span className="val warn">{failureText(t, failure.code)}</span>
            </li>
          )}
      </ul>
      {failure === undefined
        ? null
        : (
          <div className="dsh-invest-ai-failure" role="status">
            <TriangleAlert size={15} strokeWidth={1.6} aria-hidden="true" />
            <span>
              <b>{t('balance.failure')}</b> · {failureText(t, failure.code)}
              {failureAt === undefined ? null : <> · {failureAt}</>}
            </span>
          </div>
        )}
    </div>
  );
}

/** 失败/提示条。 */
function Notice(props: { readonly text: string; readonly tone?: 'warn' | 'bad' }): ReactElement {
  return <p className={props.tone === 'bad' ? 'dsh-invest-ai-error' : 'dsh-invest-ai-note'} role="status">{props.text}</p>;
}

/** 套餐段。 */
function PlanSection(props: {
  readonly t: Translate;
  readonly status: AiStatus;
  readonly snapshot: TokenPlanSnapshot;
  readonly store: TokenPlanStore;
  readonly locale: string | undefined;
}): ReactElement {
  const { t, status, snapshot, store, locale } = props;
  const [confirm, setConfirm] = useState<AiPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [manual, setManual] = useState<string | undefined>(undefined);
  const subscription = status.subscription;
  const plans = snapshot.plans.filter((plan) => plan.allowBalancePay);
  const current = plans.find((plan) => plan.id === subscription?.planId) ?? plans[0];
  const balance = status.balance;

  useEffect(() => {
    if (status.loggedIn) void store.loadPlans();
  }, [status.loggedIn, store]);

  const open = async (): Promise<void> => {
    setBusy(true);
    setError(undefined);
    setManual(undefined);
    const result = await store.openRecharge();
    setBusy(false);
    if (!result.ok) {
      setError(result.code ?? 'recharge-failed');
      return;
    }
    if (result.opened === false && result.url !== undefined) setManual(result.url);
  };

  const buy = async (plan: AiPlan): Promise<void> => {
    setBusy(true);
    setError(undefined);
    const result = await store.recharge(plan.id);
    setBusy(false);
    if (!result.ok) {
      setError(result.code ?? 'recharge-failed');
      return;
    }
    setConfirm(null);
  };

  return (
    <section className="dsh-invest-ai-section">
      <div className="dsh-invest-ai-section-head">
        <h2 className="dsh-invest-ai-section-title">{t('plan.title')}</h2>
        <span className="dsh-invest-ai-section-note">
          {subscription === undefined ? t('plan.none') : t('plan.expires', { date: formatDate(subscription.endTime, locale) })}
        </span>
      </div>
      <div className="dsh-invest-ai-plan">
        <span className="dsh-invest-ai-plan-name">
          <b>{subscription === undefined ? t('plan.none') : (current?.title ?? `#${String(subscription.planId)}`)}</b>
          <span>
            {subscription === undefined
              ? t('plan.noneNote')
              : `${t('plan.amount', {
                total: subscription.amountTotal === 0
                  ? t('balance.unlimited')
                  : formatQuota(subscription.amountTotal, balance, t),
              })}`}
          </span>
        </span>
        <span className="dsh-invest-ai-plan-actions">
          {subscription !== undefined && current !== undefined
            ? <button type="button" className="dsh-invest-ai-button" disabled={busy} onClick={() => { setConfirm(current); }}>{t('plan.renew')}</button>
            : null}
          <button type="button" className="dsh-invest-ai-button primary" disabled={busy} onClick={() => { void open(); }}>{t('recharge.open')}</button>
        </span>
      </div>
      {confirm === null
        ? null
        : (
          <div className="dsh-invest-ai-confirm">
            <span>{t('plan.confirm', { title: confirm.title, price: formatPrice(confirm) })}</span>
            <button type="button" className="dsh-invest-ai-button" disabled={busy} onClick={() => { setConfirm(null); }}>{t('plan.confirmNo')}</button>
            <button type="button" className="dsh-invest-ai-button primary" disabled={busy} onClick={() => { void buy(confirm); }}>
              {busy ? t('plan.renewing') : t('plan.confirmYes')}
            </button>
          </div>
        )}
      {subscription !== undefined || plans.length === 0
        ? null
        : (
          <ul className="dsh-invest-ai-plans">
            {plans.map((plan) => (
              <li key={plan.id}>
                <span className="dsh-invest-ai-plans-name">
                  <b>{plan.title}</b>
                  <span>{plan.subtitle ?? t('plan.amount', { total: plan.totalAmount === 0 ? t('balance.unlimited') : formatQuota(plan.totalAmount, balance, t) })}</span>
                </span>
                <button type="button" className="dsh-invest-ai-button" disabled={busy} onClick={() => { setConfirm(plan); }}>{t('plan.buy')}</button>
              </li>
            ))}
          </ul>
        )}
      {plans.length === 0 && !snapshot.plansLoading
        ? <Notice text={t('plan.noPlans')} />
        : null}
      {snapshot.plansLoading && plans.length === 0
        ? <p className="dsh-invest-ai-loading" role="status">{t('state.loading')}</p>
        : null}
      {error === undefined ? null : <Notice text={t('plan.purchaseFailed', { reason: failureText(t, error) })} tone="bad" />}
      {manual === undefined
        ? null
        : (
          <p className="dsh-invest-ai-note">
            <a className="dsh-invest-ai-link" href={manual} target="_blank" rel="noreferrer">{t('recharge.fallback', { url: manual })}</a>
          </p>
        )}
    </section>
  );
}

/** 模型段。 */
function ModelsSection(props: {
  readonly t: Translate;
  readonly snapshot: TokenPlanSnapshot;
}): ReactElement {
  const { t, snapshot } = props;
  const count = snapshot.value.models.count;
  return (
    <section className="dsh-invest-ai-section">
      <div className="dsh-invest-ai-section-head">
        <h2 className="dsh-invest-ai-section-title">{t('models.title')}</h2>
        <span className="dsh-invest-ai-section-note">
          {t('models.count', { count })}{snapshot.value.models.updatedAt === undefined ? '' : ` · ${t('models.synced')}`}
        </span>
      </div>
      {snapshot.modelsLoading && snapshot.models.length === 0
        ? <p className="dsh-invest-ai-loading" role="status">{t('state.loading')}</p>
        : snapshot.models.length === 0
          ? (
            <div className="dsh-invest-ai-empty">
              <p className="dsh-invest-ai-note">{t('models.empty')}</p>
              <p className="dsh-invest-ai-note">{t('models.emptyHint')}</p>
            </div>
          )
          : (
            <div className="dsh-invest-ai-models">
              {snapshot.models.map((model) => <span key={model} className="dsh-invest-ai-chip" title={model}>{model}</span>)}
            </div>
          )}
      <p className="dsh-invest-ai-models-hint">
        <ExternalLink size={14} strokeWidth={1.7} aria-hidden="true" />
        <span>{t('models.hint')}</span>
      </p>
    </section>
  );
}

/** 凭据脚注。 */
function CredentialFoot(props: { readonly t: Translate; readonly status: AiStatus }): ReactElement {
  const { t, status } = props;
  const key = status.key.configured
    ? `sk-••••••••••••${status.key.last4 ?? ''}`
    : t('credentials.missing');
  return (
    <div className="dsh-invest-ai-foot">
      <span>{t('credentials.note')}</span>
      <span><code>{key}</code></span>
      <span><code>{status.endpoints.baseUrl}</code></span>
      {status.credentials === 'memory'
        ? <span>{t('credentials.memory')}</span>
        : null}
    </div>
  );
}

/** 登录结果 → 页面状态。 */
function applyLoginResult(
  result: LoginResult,
  setError: (code: string | undefined) => void,
  setTwoFactor: (value: { flowToken: string; methods: readonly string[] } | null) => void,
  setTurnstile: (value: AiTurnstileChallenge | null) => void,
  store: TokenPlanStore,
): void {
  if (!result.ok) {
    setError(result.code);
    return;
  }
  if ('turnstile' in result) {
    setTurnstile(result.turnstile);
    return;
  }
  if ('twoFactor' in result) {
    setTwoFactor(result.twoFactor);
    return;
  }
  setError(undefined);
  setTwoFactor(null);
  setTurnstile(null);
  void store.loadModels();
}

/** 未登录封面:登录入口与网页注册。 */
function SignedOut(props: {
  readonly t: Translate;
  readonly status: AiStatus;
  readonly onOpen: () => void;
}): ReactElement {
  const { t, status, onOpen } = props;
  const site = status.endpoints.siteUrl;
  const webRegister = site === '' ? undefined : `${site}/sign-up`;
  return (
    <div className="dsh-invest-ai-auth">
      <p className="dsh-invest-ai-auth-lead">{t('login.lead')}</p>
      <div className="dsh-invest-ai-auth-actions">
        <button type="button" className="dsh-invest-ai-button primary" data-testid="token-plan-sign-in" onClick={onOpen}>
          {t('login.submit')}
        </button>
      </div>
      {webRegister === undefined
        ? null
        : (
          <p className="dsh-invest-ai-register-hint">
            {t('login.noAccount')}{' '}
            <a className="dsh-invest-ai-link" data-testid="token-plan-web-register" href={webRegister} target="_blank" rel="noreferrer">
              {t('login.webRegister')}
              <ExternalLink size={12} strokeWidth={1.7} aria-hidden="true" />
            </a>
          </p>
        )}
    </div>
  );
}

/**
 * 登录弹窗。
 *
 * 注册只在站点完成:弹窗里只有登录,底部给「在网页注册」。宿主 `Modal` 负责
 * portal、遮罩、Esc、焦点与关闭按钮;2FA 与浏览器 OAuth 仍落在同一弹窗。
 */
function AuthDialog(props: {
  readonly t: Translate;
  readonly status: AiStatus;
  readonly store: TokenPlanStore;
  readonly open: boolean;
  readonly onClose: () => void;
}): ReactElement {
  const { t, status, store, open, onClose } = props;
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [twoFactor, setTwoFactor] = useState<{ flowToken: string; methods: readonly string[] } | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [oauth, setOauth] = useState<{ state: string; url: string } | null>(null);
  const [turnstile, setTurnstile] = useState<AiTurnstileChallenge | null>(null);
  const startedAt = useRef(0);

  // 每次重新打开都清掉上一次的临时状态;用户名保留,密码在关闭时清空。
  useEffect(() => {
    if (!open) {
      setOauth(null);
      setTwoFactor(null);
      setPassword('');
      setTwoFactorCode('');
      setError(undefined);
      setShowPassword(false);
      return;
    }
    setError(undefined);
    setTwoFactor(null);
    setOauth(null);
    setTurnstile(null);
    setShowPassword(false);
  }, [open]);

  // 关掉弹窗时取消还在等的挑战;回调服务器随即关闭。
  useEffect(() => {
    if (open || turnstile === null) return;
    void store.turnstileCancel(turnstile.state);
    setTurnstile(null);
  }, [open, turnstile, store]);

  // 挑战页回调后轮询结果;拿到 status/2FA/错误就收尾。
  useEffect(() => {
    if (turnstile === null) return undefined;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async (): Promise<void> => {
      if (stopped) return;
      const poll = await store.turnstilePoll(turnstile.state);
      if (stopped) return;
      if (poll === undefined) {
        setError('network');
        setTurnstile(null);
        return;
      }
      if (poll.status === 'pending') {
        timer = setTimeout(() => { void tick(); }, 1_000);
        return;
      }
      if (poll.status === 'expired') {
        setError('turnstile');
        setTurnstile(null);
        return;
      }
      if (poll.status === 'error') {
        setError(poll.code);
        setTurnstile(null);
        return;
      }
      setTurnstile(null);
      applyLoginResult(store.applyTurnstile(poll.result), setError, setTwoFactor, setTurnstile, store);
    };
    timer = setTimeout(() => { void tick(); }, 800);
    return () => {
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [turnstile, store]);

  useEffect(() => {
    if (oauth === null) return undefined;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    startedAt.current = Date.now();
    const poll = async (): Promise<void> => {
      if (stopped) return;
      if (Date.now() - startedAt.current > 5 * 60_000) {
        setError('oauth-failed');
        setOauth(null);
        return;
      }
      const result = await store.oauthPoll(oauth.state);
      if (stopped) return;
      if (result === undefined) {
        timer = setTimeout(() => { void poll(); }, 1_500);
        return;
      }
      if (result.status === 'pending') {
        timer = setTimeout(() => { void poll(); }, 1_000);
        return;
      }
      if (result.status === 'done') {
        setOauth(null);
        await store.refresh(true);
        return;
      }
      setError(result.code ?? 'oauth-failed');
      setOauth(null);
    };
    timer = setTimeout(() => { void poll(); }, 800);
    return () => {
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [oauth, store]);

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(undefined);
    if (twoFactor !== null) {
      const result = await store.login2fa(twoFactor.flowToken, twoFactorCode);
      setBusy(false);
      applyLoginResult(result, setError, setTwoFactor, setTurnstile, store);
      return;
    }
    const result = await store.login(username, password);
    setBusy(false);
    applyLoginResult(result, setError, setTwoFactor, setTurnstile, store);
  };

  const startOauth = async (provider: string): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    const result = await store.oauthStart(provider);
    setBusy(false);
    if (!result.ok || result.value === undefined) {
      setError(result.code ?? 'oauth-failed');
      return;
    }
    if (result.value.opened === false && result.value.url !== '') {
      try {
        window.open(result.value.url, '_blank', 'noopener');
      } catch {
        /* 被拦截时下面的链接仍可用 */
      }
    }
    setOauth({ state: result.value.state, url: result.value.url });
  };

  const title = twoFactor !== null ? t('login.twoFactor') : t('login.dialog.login');
  const canSubmit = twoFactor !== null
    ? twoFactorCode.trim() !== ''
    : username.trim() !== '' && password !== '';
  const site = status.endpoints.siteUrl;
  const webRegister = site === '' ? undefined : `${site}/sign-up`;
  const isLogin = twoFactor === null;

  return (
    <Modal
      open={open}
      title={title}
      closeLabel={t('login.close')}
      description={twoFactor === null ? t('login.lead') : t('login.twoFactorLead')}
      onClose={onClose}
      className="dsh-invest-ai-dialog"
    >
      <div className="dsh-invest-ai-dialog-body" data-testid="token-plan-auth">
        {isLogin && status.turnstile === true && turnstile === null
          ? <p className="dsh-invest-ai-note" data-testid="token-plan-turnstile-hint">{t('login.turnstileBefore')}</p>
          : null}
        {turnstile !== null
          ? (
            <div className="dsh-invest-ai-turnstile" data-testid="token-plan-turnstile">
              <p className="dsh-invest-ai-note" role="status">{t('login.turnstileWaiting')}</p>
              <p className="dsh-invest-ai-note">{t('login.turnstileHint')}</p>
              <a
                className="dsh-invest-ai-button primary dsh-invest-ai-turnstile-open"
                href={turnstile.url}
                target="_blank"
                rel="noreferrer"
                data-testid="token-plan-turnstile-open"
              >
                {t('login.turnstileOpen')}
                <ExternalLink size={12} strokeWidth={1.7} aria-hidden="true" />
              </a>
              <button
                type="button"
                className="dsh-invest-ai-text-button"
                onClick={() => { void store.turnstileCancel(turnstile.state); setTurnstile(null); }}
              >
                {t('login.turnstileCancel')}
              </button>
            </div>
          )
          : twoFactor === null
          ? (
            <form onSubmit={(event) => { void submit(event); }}>
              <div className="dsh-invest-ai-field">
                <label htmlFor="dsh-invest-ai-username">{t('login.username')}</label>
                <input
                  id="dsh-invest-ai-username"
                  className="dsh-invest-ai-input"
                  type="text"
                  autoComplete="username"
                  data-modal-autofocus
                  value={username}
                  onChange={(event) => { setUsername(event.target.value); }}
                />
              </div>
              <div className="dsh-invest-ai-field">
                <label htmlFor="dsh-invest-ai-password">{t('login.password')}</label>
                <div className="dsh-invest-ai-password">
                  <input
                    id="dsh-invest-ai-password"
                    className="dsh-invest-ai-input"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => { setPassword(event.target.value); }}
                  />
                  <button
                    type="button"
                    className="dsh-invest-ai-password-toggle"
                    aria-label={showPassword ? t('login.hidePassword') : t('login.showPassword')}
                    title={showPassword ? t('login.hidePassword') : t('login.showPassword')}
                    onClick={() => { setShowPassword((visible) => !visible); }}
                  >
                    {showPassword
                      ? <EyeOff size={15} strokeWidth={1.7} aria-hidden="true" />
                      : <Eye size={15} strokeWidth={1.7} aria-hidden="true" />}
                  </button>
                </div>
              </div>
              <button type="submit" className="dsh-invest-ai-button primary dsh-invest-ai-dialog-submit" disabled={busy || !canSubmit} aria-busy={busy}>
                {busy ? t('login.busy') : t('login.submit')}
              </button>
            </form>
          )
          : (
            <form onSubmit={(event) => { void submit(event); }}>
              <div className="dsh-invest-ai-field">
                <label htmlFor="dsh-invest-ai-2fa">{t('login.code')}</label>
                <input
                  id="dsh-invest-ai-2fa"
                  className="dsh-invest-ai-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  data-modal-autofocus
                  value={twoFactorCode}
                  onChange={(event) => { setTwoFactorCode(event.target.value); }}
                />
              </div>
              <button type="submit" className="dsh-invest-ai-button primary dsh-invest-ai-dialog-submit" disabled={busy || !canSubmit} aria-busy={busy}>
                {busy ? t('login.busy') : t('login.twoFactorSubmit')}
              </button>
            </form>
          )}
        {error === undefined ? null : <Notice text={failureText(t, error)} tone="bad" />}
        {isLogin && turnstile === null ? <p className="dsh-invest-ai-note">{t('login.note')}</p> : null}
        {isLogin && turnstile === null && webRegister !== undefined
          ? (
            <div className="dsh-invest-ai-dialog-register">
              {webRegister === undefined
                ? null
                : (
                  <p>
                    {t('login.noAccount')}{' '}
                    <a className="dsh-invest-ai-link" data-testid="token-plan-dialog-web-register" href={webRegister} target="_blank" rel="noreferrer">
                      {t('login.webRegister')}
                      <ExternalLink size={12} strokeWidth={1.7} aria-hidden="true" />
                    </a>
                  </p>
                )}
            </div>
          )
          : null}
        {isLogin && turnstile === null && status.oauth.length > 0
          ? (
            <div className="dsh-invest-ai-dialog-alt">
              <span className="dsh-invest-ai-dialog-or">{t('login.or')}</span>
              <div className="dsh-invest-ai-oauth">
                {status.oauth.map((provider) => (
                  <button key={provider} type="button" className="dsh-invest-ai-button" disabled={busy} onClick={() => { void startOauth(provider); }}>
                    <LogIn size={13} strokeWidth={1.7} aria-hidden="true" />
                    {t('login.oauth')} · {provider}
                  </button>
                ))}
              </div>
            </div>
          )
          : null}
        {oauth === null
          ? null
          : (
            <p className="dsh-invest-ai-note" role="status">
              {t('login.oauthPending')}
              {oauth.url === '' ? null : <a className="dsh-invest-ai-link" href={oauth.url} target="_blank" rel="noreferrer">{t('login.oauth')}</a>}
            </p>
          )}
      </div>
    </Modal>
  );
}

/**
 * 造 Token Plan 详情页。
 * @param store - 状态 store。
 * @param localeSource - 语言面。
 * @returns 页面组件。
 */
export function createTokenPlanPage(
  store: TokenPlanStore,
  localeSource: LocaleSource,
): (props: PageRenderProps<unknown>) => ReactElement {
  return function TokenPlanPage({ back }: PageRenderProps<unknown>): ReactElement {
    const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
    const localeFace = useSyncExternalStore(localeSource.subscribe, localeSource.getSnapshot);
    const t = boundTranslate(localeFace);
    const locale = localeIdOf(localeFace);
    const [busy, setBusy] = useState(false);
    const [authOpen, setAuthOpen] = useState(false);
    const status = snapshot.value;
    const loggedIn = status.loggedIn;
    const loading = snapshot.status === 'loading' && status.endpoints.baseUrl === '';

    useEffect(() => {
      if (loggedIn) void store.loadModels();
    }, [loggedIn, store]);

    const refresh = async (): Promise<void> => {
      setBusy(true);
      await store.refresh(true);
      setBusy(false);
    };
    const logout = async (): Promise<void> => {
      setBusy(true);
      await store.logout();
      setBusy(false);
    };

    const body = (): ReactElement => {
      if (loading) return <p className="dsh-invest-ai-loading" role="status">{t('page.loading')}</p>;
      if (!loggedIn) {
        return (
          <>
            <AccountRow t={t} status={status} />
            <SignedOut t={t} status={status} onOpen={() => { setAuthOpen(true); }} />
            <AuthDialog
              t={t}
              status={status}
              store={store}
              open={authOpen}
              onClose={() => { setAuthOpen(false); }}
            />
          </>
        );
      }
      return (
        <>
          <AccountRow t={t} status={status} />
          <BalanceSection t={t} status={status} locale={locale} />
          <PlanSection t={t} status={status} snapshot={snapshot} store={store} locale={locale} />
          <ModelsSection t={t} snapshot={snapshot} />
          <CredentialFoot t={t} status={status} />
          {status.credentials === 'memory'
            ? <p className="dsh-invest-ai-note">{t('page.memory')}</p>
            : null}
        </>
      );
    };

    return (
      <div className="dsh-invest-ai-page">
        <Head
          t={t}
          back={back}
          loggedIn={loggedIn}
          busy={busy}
          onRefresh={() => { void refresh(); }}
          onLogout={() => { void logout(); }}
        />
        <div className="dsh-invest-ai-body">
          {snapshot.status === 'error' && snapshot.error !== undefined && !loggedIn
            ? (
              <div className="dsh-invest-ai-unavailable">
                <p className="dsh-invest-ai-error" role="status">{failureText(t, snapshot.error)}</p>
                <button type="button" className="dsh-invest-ai-button" onClick={() => { void refresh(); }}>{t('page.retry')}</button>
              </div>
            )
            : body()}
          {loggedIn && snapshot.status === 'error' && snapshot.error !== undefined
            ? <Notice text={failureText(t, snapshot.error)} tone="bad" />
            : null}
          {status.error === undefined ? null : <Notice text={t('page.error', { message: failureText(t, status.error.code) })} tone="warn" />}
        </div>
      </div>
    );
  };
}
