/**
 * 设置对话框里的「交易账户」页。
 *
 * 视觉参照 docs/trading 的提供商卡片：每个执行器一张卡（图标、名称、连接状态、
 * 说明、连接按钮），连接时弹出密钥表单。账户的增删改、测试连接、密钥都在这里；
 * 交易页只消费账户。
 *
 * 密钥字段由执行器声明（`ExecutorInfo.credentialFields`），所以不同市场/提供商的
 * 表单可以不一样：需要 API Key 的提供商声明两个 secret，paper 不声明。界面上不按
 * 交易所 id 分支——品牌名与链接都来自 `/sources` 的投影。
 *
 * @module dsh-invest/client/components/trading-accounts
 */

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactElement } from 'react';
import { useModalLayer } from '@deepseek-ai/dsh-client-ui-primitives';
import { Check, CircleAlert, CircleCheck, CircleX, Eye, EyeOff, Link2, Loader2, Lock, Pencil, RefreshCw, ShieldAlert, ShieldCheck, Wallet, X } from 'lucide-react';
import { describeError } from '../../shared/errors.ts';
import { DEFAULT_RISK_LIMITS, type CredentialField, type TradingAccount } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import type { PluginLink, PluginSourceInfo } from '../../shared/sources.ts';
import type { CreateAccountInput, ExecutorInfo, TradingApi } from '../trading-api.ts';
import { formatMoney } from '../trading-format.ts';
import { EgressIpRow } from './egress-ip.tsx';

/** 入参。 */
export interface TradingAccountsProps {
  readonly t: Translate;
  readonly api?: TradingApi;
  /** 账户变化后通知宿主页面刷新。 */
  readonly onChanged?: () => void;
  /** 跳到「交易所」页:交易所适配器派生的账户只从那里管理,不再在这里手工连接。 */
  readonly onOpenExchange?: () => void;
  /**
   * `/sources` 的注册面。只用于展示面(API Key 外链等):链接由源自己声明,
   * 客户端不写任何交易所 URL。读不到就不渲染那一行。
   */
  readonly sources?: readonly PluginSourceInfo[];
}

/** paper 账户的默认起始现金;界面上是可改的输入,不是一个隐形常量。 */

/** 密钥字段的当前输入。 */
type Secrets = Record<string, string>;

/** 某一执行器的密钥字段。 */
function fieldsOf(executor: ExecutorInfo | undefined): readonly CredentialField[] {
  return executor?.credentialFields ?? [];
}

/** `<mode>:<venue>:<market...>`；旧 id 不解析。 */
function executorPartsOf(executorId: string): { readonly mode: string; readonly venue: string; readonly market: string } | undefined {
  const [mode, venue, ...rest] = executorId.split(':');
  if (mode === 'paper' || mode === 'testnet' || mode === 'live') {
    return { mode, venue: venue ?? '', market: rest.join(':') };
  }
  return undefined;
}

/** 执行器的展示名。优先源投影的 label;没有投影时才用字典/原 id,不编品牌名。 */
function providerName(
  t: Translate,
  executorId: string,
  sources?: readonly PluginSourceInfo[],
): string {
  if (executorId === 'paper') return 'Paper';
  if (executorId.startsWith('paper:')) return `Paper · ${executorId.slice('paper:'.length)}`;
  const parts = executorPartsOf(executorId);
  if (parts !== undefined) {
    const venue = providerName(t, parts.venue, sources);
    return `${venue} · ${parts.mode} · ${parts.market}`;
  }
  const source = sourceOfExecutor(sources, executorId);
  if (source !== undefined) {
    const label = t.locale === 'zh' ? source.label.zh : source.label.en;
    if (label.trim() !== '') return label;
  }
  const key = `trading.provider.name.${executorId}`;
  const translated = t(key);
  if (translated !== key) return translated;
  return executorId.charAt(0).toUpperCase() + executorId.slice(1);
}

/**
 * 执行器的说明。现货/永续不能共用一条「现货」文案 —— 那正是永续卡片最容易被
 * 认错的地方。执行器没有自己的文案时按它声明的市场走通用那一条。
 */
function providerDescription(t: Translate, executor: ExecutorInfo | undefined, name: string): string {
  const executorId = executor?.id ?? '';
  if (executorId === 'paper' || executorId.startsWith('paper:')) return t('trading.provider.paper.desc');
  /*
   * 永续优先于按 id 的文案:同一个执行器 id 的现货卡与永续卡不能共用一条「现货」。
   * 按 id 的文案只在该执行器没有声明市场时兜底。
   */
  if (executor?.supportsLeverage ?? executor?.market === 'perp') return t('trading.provider.market.perp.desc', { provider: name });
  const key = `trading.provider.${executorId}.desc`;
  const template = t(key);
  if (template !== key) return t(key, { provider: name });
  return t('trading.provider.market.spot.desc', { provider: name });
}

/**
 * 执行器 id 的 venue 段（`testnet:binance:spot` → `binance`）。
 *
 * 旧 id（没有 `mode:venue:market` 结构）原样返回；认不出来就等于「不知道是哪个源」。
 */
function executorVenueOf(executorId: string): string {
  return (executorPartsOf(executorId)?.venue ?? executorId).trim().toLowerCase();
}

/**
 * 这个执行器对应的数据源。
 *
 * 只按**声明过的身份**匹配（源 id / venue id / aliases），不做前缀猜测：猜错会把
 * 别家的链接挂到这张卡上，而这张卡正是用户要去申请密钥的地方。
 */
function sourceOfExecutor(
  sources: readonly PluginSourceInfo[] | undefined,
  executorId: string,
): PluginSourceInfo | undefined {
  const venue = executorVenueOf(executorId);
  if (venue === '') return undefined;
  return (sources ?? []).find((source) => {
    const ids = [source.id, source.venue?.id, ...(source.aliases ?? [])];
    return ids.some((id) => id !== undefined && id.trim().toLowerCase() === venue);
  });
}

/**
 * 去源自己声明的地址创建 API Key。
 *
 * 链接来自 `/sources` 的 `links[].rel === 'api-key'`；先挑模式匹配的那条，再退
 * 「不分模式」的通用条目。一条都读不到就返回 undefined —— 不编 URL。
 */
function apiKeyLinkOf(
  sources: readonly PluginSourceInfo[] | undefined,
  executorId: string,
  mode: TradingAccount['mode'],
): PluginLink | undefined {
  const links = (sourceOfExecutor(sources, executorId)?.links ?? []).filter((link) => link.rel === 'api-key');
  if (links.length === 0) return undefined;
  const wanted = mode === 'testnet' || mode === 'live' ? mode : undefined;
  return links.find((link) => link.mode === wanted)
    ?? links.find((link) => link.mode === undefined)
    ?? links[0];
}

/** 把用户可读的 label 变成稳定、可放进 URL/文件名的 id。 */
export function accountSlug(label: string, fallback: string): string {
  const normalized = label
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return normalized === '' ? fallback : normalized;
}

/** 自动生成不与现有账户冲突的 id。 */
export function suggestAccountId(label: string, executorId: string, existing: readonly string[]): string {
  const base = accountSlug(label, executorId === 'paper' ? 'paper' : executorId);
  let candidate = base;
  let suffix = 2;
  while (existing.includes(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

/** 表单里的凭据输入；编辑时留空表示不改。 */
function CredentialInputs({ t, fields, values, onChange, editing, showHint = true }: {
  t: Translate;
  fields: readonly CredentialField[];
  values: Secrets;
  onChange: (key: string, value: string) => void;
  editing: boolean;
  showHint?: boolean;
}): ReactElement | null {
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  if (fields.length === 0) return null;
  return (
    <div className="dsh-invest-connect-fields">
      {fields.map((field) => (
        <label key={field.key} className="dsh-invest-connect-field">
          <span>{field.label}{field.required === true && !editing ? <span className="dsh-invest-connect-required" aria-hidden="true">*</span> : null}</span>
          <span className="dsh-invest-connect-input-wrap">
            <input
              type={field.secret === true && revealed[field.key] !== true ? 'password' : 'text'}
              aria-label={field.label}
              autoComplete="off"
              placeholder={editing
                ? t('trading.account.credentialsSaved')
                : field.placeholder ?? (field.env === undefined ? '' : t('trading.account.envDefault', { env: field.env }))}
              value={values[field.key] ?? ''}
              onChange={(event) => { onChange(field.key, event.target.value); }}
            />
            {field.secret === true ? (
              <button
                type="button"
                className="dsh-invest-connect-reveal"
                aria-label={revealed[field.key] === true ? t('trading.account.hideSecret') : t('trading.account.showSecret')}
                onClick={() => { setRevealed((current) => ({ ...current, [field.key]: current[field.key] !== true })); }}
              >
                {revealed[field.key] === true ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
              </button>
            ) : null}
          </span>
        </label>
      ))}
      {showHint ? <p className="dsh-invest-connect-hint">{t('trading.account.secretsNote')}</p> : null}
    </div>
  );
}

/** 一个已有账户：连接状态、测试、编辑、移除。 */
function AccountRow({ account, t, api, error, busy, testing, testResult, executors, sources, onTest, onRemove, onSave }: {
  account: TradingAccount;
  t: Translate;
  api?: TradingApi;
  error?: string;
  busy: boolean;
  /** 这一行的「测试连接」正在进行。 */
  testing: boolean;
  /** 这一行的测试结果；挂在这一行上，不占整页的 notice。 */
  testResult?: { readonly kind: 'ok' | 'warn' | 'error'; readonly text: string };
  executors: readonly ExecutorInfo[];
  sources?: readonly PluginSourceInfo[];
  onTest: () => void;
  onRemove: () => void;
  onSave: (patch: {
    label: string;
    mode: TradingAccount['mode'];
    executorId: string;
    defaultRiskRuleId: string;
    leverage?: number;
    marginMode?: 'cross' | 'isolated';
    credentials: Secrets;
  }) => Promise<boolean> | boolean;
}): ReactElement {
  const [label, setLabel] = useState(account.label);
  const [mode, setMode] = useState(account.mode);
  const [executorId, setExecutorId] = useState(account.executorId);
  const [risk, setRisk] = useState(account.defaultRiskRuleId);
  const [leverage, setLeverage] = useState(account.leverage === undefined ? '' : String(account.leverage));
  const [marginMode, setMarginMode] = useState<'inherit' | 'cross' | 'isolated'>(account.marginMode ?? 'inherit');
  const [credentials, setCredentials] = useState<Secrets>({});
  const [editing, setEditing] = useState(false);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  /*
   * 测试结果出现在行尾;账户行在列表底部时它会被滚动容器裁掉。结论一出现就把
   * 这一行滚进可视区,用户才看得到「已连接 / 警告」而不是一个没反应的按钮。
   */
  const rowRef = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    if (testResult !== undefined) rowRef.current?.scrollIntoView({ block: 'nearest' });
  }, [testResult]);
  // 交易所 Key 派生的账户卡是**派生视图**:改它等于让卡与 Key 的能力脱节。
  const managed = account.connectionId !== undefined;
  const executor = executors.find((item) => item.id === executorId);
  const perp = executor?.supportsLeverage ?? executor?.market === 'perp';
  const leverageOk = !perp || leverage.trim() === '' || (Number(leverage) >= 1 && Number(leverage) <= (executor?.maxLeverage ?? 125));

  function changeMode(next: TradingAccount['mode']): void {
    setMode(next);
    if (next === 'live') setRisk('human-approval');
    const compatible = executors.find((item) => item.modes.includes(next));
    if (compatible !== undefined) setExecutorId(compatible.id);
    setCredentials({});
  }

  async function save(): Promise<void> {
    const ok = await onSave({
      label,
      mode,
      executorId,
      defaultRiskRuleId: risk,
      ...(perp && leverage.trim() !== '' ? { leverage: Number(leverage) } : {}),
      ...(perp && marginMode !== 'inherit' ? { marginMode } : {}),
      credentials,
    });
    if (ok) setEditing(false);
  }

  /*
   * 编辑框是**套在设置对话框里的第二层模态**:Esc 交给宿主的 `useModalLayer`,
   * 它只关最上层(设置对话框不会被同一按键一起关掉),关闭后焦点回到「编辑」。
   */
  const editRef = useRef<HTMLFormElement | null>(null);
  useModalLayer(editRef, editing, () => { setEditing(false); });

  return (
    <li className="dsh-invest-account-row" ref={rowRef}>
      <div className="dsh-invest-account-row-head">
        <div className="dsh-invest-account-identity">
          <div className="dsh-invest-account-title">
            <span className="dsh-invest-account-name" title={account.label}>{account.label}</span>
            <span className={`dsh-invest-account-state is-${account.state ?? 'none'}`}>
              {account.state === undefined ? t('trading.account.state.none') : t(`trading.account.state.${account.state}`)}
            </span>
          </div>
          <span className="dsh-invest-account-sub">{account.id} · {account.mode} · {providerName(t, executorId, sources)}</span>
          {managed ? (
            <span className="dsh-invest-account-managed" title={t('trading.account.managedHint')}>
              <Lock size={10} aria-hidden="true" /> {t('trading.account.managed')}
            </span>
          ) : null}
        </div>
        <div className="dsh-invest-trade-actions">
          {managed ? null : (
            <button type="button" onClick={() => { setConfirmingRemove(false); setEditing(true); }}><Pencil size={12} aria-hidden="true" /> {t('trading.account.edit')}</button>
          )}
          <button type="button" data-testid={`account-test-${account.id}`} disabled={busy || testing} onClick={() => { setConfirmingRemove(false); onTest(); }}>
            {testing ? <Loader2 size={12} className="dsh-invest-exchange-spin" aria-hidden="true" /> : <RefreshCw size={12} aria-hidden="true" />}
            {testing ? t('trading.account.testing') : t('trading.account.test')}
          </button>
          {managed ? null : (
            <button type="button" className={confirmingRemove ? 'is-danger' : undefined} disabled={busy} onClick={() => {
              if (!confirmingRemove) { setConfirmingRemove(true); return; }
              setConfirmingRemove(false);
              onRemove();
            }}>{t(confirmingRemove ? 'trading.account.confirmRemove' : 'trading.account.remove')}</button>
          )}
        </div>
      </div>
      {testResult === undefined ? null : (
        <p className={`dsh-invest-account-test-note is-${testResult.kind}`} role="status" data-testid={`account-test-note-${account.id}`}>
          {testResult.kind === 'ok'
            ? <CircleCheck size={12} aria-hidden="true" />
            : testResult.kind === 'warn'
              ? <CircleAlert size={12} aria-hidden="true" />
              : <CircleX size={12} aria-hidden="true" />}
          <span>{testResult.text}</span>
        </p>
      )}
      {editing ? (
        <div className="dsh-invest-account-dialog-backdrop" onClick={(event) => { if (event.target === event.currentTarget) setEditing(false); }}>
          <form ref={editRef} className="dsh-invest-account-dialog" role="dialog" aria-modal="true" aria-label={t('trading.account.edit')} onSubmit={(event) => { event.preventDefault(); void save(); }}>
            <header className="dsh-invest-account-dialog-head">
              <span>
                <h3>{t('trading.account.edit')}</h3>
                <span className="dsh-invest-trade-muted">{account.label} · {account.id}</span>
              </span>
              <button type="button" className="dsh-invest-connect-close" aria-label={t('trading.account.cancel')} onClick={() => { setEditing(false); }}><X size={16} aria-hidden="true" /></button>
            </header>
            <div className="dsh-invest-account-dialog-body">
              {error === undefined ? null : <p className="dsh-invest-connect-error" role="alert">{error}</p>}
              <div className="dsh-invest-account-form">
                <label className="dsh-invest-trade-field"><span>{t('trading.account.label')}</span>
                  <input aria-label={t('trading.account.label')} value={label} onChange={(event) => { setLabel(event.target.value); }} />
                </label>
                <label className="dsh-invest-trade-field"><span>{t('trading.account.mode')}</span>
                  <select aria-label={t('trading.account.mode')} value={mode} onChange={(event) => { changeMode(event.target.value as TradingAccount['mode']); }}>
                    <option value="paper">paper</option>
                    <option value="testnet">testnet</option>
                    <option value="live">live</option>
                  </select>
                </label>
                <label className="dsh-invest-trade-field"><span>{t('trading.account.executor')}</span>
                  <select aria-label={t('trading.account.executor')} value={executorId} onChange={(event) => { setExecutorId(event.target.value); setCredentials({}); }}>
                    {executors.filter((item) => item.modes.includes(mode)).map((item) => <option key={item.id} value={item.id}>{providerName(t, item.id)}</option>)}
                  </select>
                </label>
                <label className="dsh-invest-trade-field"><span>{t('trading.account.riskMode')}</span>
                  <select aria-label={t('trading.account.riskMode')} value={risk} onChange={(event) => { setRisk(event.target.value); }}>
                    <option value="full-access">{t('trading.risk.fullAccess')}</option>
                    <option value="human-approval">{t('trading.risk.human')}</option>
                  </select>
                </label>
                {perp ? (
                  <>
                    <label className="dsh-invest-trade-field"><span>{t('trading.account.leverage')}</span>
                      <input aria-label={t('trading.account.leverage')} inputMode="numeric" placeholder="1–125" value={leverage} onChange={(event) => { setLeverage(event.target.value); }} />
                    </label>
                    <label className="dsh-invest-trade-field"><span>{t('trading.account.marginMode')}</span>
                      <select aria-label={t('trading.account.marginMode')} value={marginMode} onChange={(event) => { setMarginMode(event.target.value as 'inherit' | 'cross' | 'isolated'); }}>
                        <option value="inherit">{t('trading.account.marginInherit')}</option>
                        <option value="cross">{t('trading.account.marginCross')}</option>
                        <option value="isolated">{t('trading.account.marginIsolated')}</option>
                      </select>
                    </label>
                  </>
                ) : null}
                <CredentialInputs t={t} fields={fieldsOf(executor)} values={credentials} editing onChange={(key, value) => { setCredentials((current) => ({ ...current, [key]: value })); }} />
                {fieldsOf(executor).length === 0 ? null : <EgressIpRow t={t} api={api} />}
              </div>
            </div>
            <footer className="dsh-invest-account-dialog-foot">
              <button type="button" className="dsh-invest-account-cancel" onClick={() => { setEditing(false); }}>{t('trading.account.cancel')}</button>
              <button type="submit" disabled={busy || label.trim() === '' || !leverageOk || !executors.some((item) => item.modes.includes(mode))}>{t('trading.account.save')}</button>
            </footer>
          </form>
        </div>
      ) : null}
    </li>
  );
}

/**
 * 交易账户面板。
 * @param props - 见 {@link TradingAccountsProps}。
 * @returns 提供商卡片 + 连接表单。
 */
export function TradingAccounts({ t, api, onChanged, onOpenExchange, sources }: TradingAccountsProps): ReactElement {
  const [accounts, setAccounts] = useState<readonly TradingAccount[]>([]);
  const [executors, setExecutors] = useState<readonly ExecutorInfo[]>([]);
  /** 由某个交易所适配器创建的执行器;它们的账户只能从交易所页派生。 */
  const [exchangeExecutorIds, setExchangeExecutorIds] = useState<readonly string[]>([]);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>(undefined);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [testingId, setTestingId] = useState<string | undefined>(undefined);
  const [testResults, setTestResults] = useState<Record<string, { kind: 'ok' | 'warn' | 'error'; text: string }>>({});

  const [connect, setConnect] = useState<ExecutorInfo | undefined>(undefined);
  const [label, setLabel] = useState('');
  const [mode, setMode] = useState<TradingAccount['mode']>('paper');
  const [risk, setRisk] = useState('full-access');
  const [credentials, setCredentials] = useState<Secrets>({});
  const [leverage, setLeverage] = useState('');
  const [marginMode, setMarginMode] = useState<'inherit' | 'cross' | 'isolated'>('inherit');

  const load = useCallback(async (): Promise<void> => {
    if (api === undefined) { setLoading(false); return; }
    setLoading(true);
    try {
      const [state, list, exchangeList] = await Promise.all([
        api.readState(),
        api.listExecutors(),
        // 交易所目录是可选信息:读不到只影响「哪些执行器走交易所页」的提示,
        // 不该把整个账户面板打成错误。
        api.listExchanges === undefined
          ? Promise.resolve(undefined)
          : api.listExchanges().catch(() => undefined),
      ]);
      setAccounts(state.accounts.items);
      setRevision(state.accounts.revision);
      setExecutors(list);
      setExchangeExecutorIds(
        exchangeList === undefined
          ? []
          : [...new Set(exchangeList.exchanges.flatMap((descriptor) => descriptor.executorIds))],
      );
      setError(undefined);
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => { void load(); }, [load]);

  /*
   * 连接表单也是设置对话框里的第二层模态:Esc 由 `useModalLayer` 只发给最上层,
   * 不会再顺带关掉设置对话框。
   */
  const connectRef = useRef<HTMLFormElement | null>(null);
  useModalLayer(connectRef, connect !== undefined, closeConnect);

  async function perform(run: () => Promise<unknown>, message: string): Promise<boolean> {
    setBusy(true);
    setError(undefined);
    setNotice(undefined);
    try {
      await run();
      setNotice(message);
      await load();
      onChanged?.();
      return true;
    } catch (failure) {
      setError(describeError(failure));
      return false;
    } finally {
      setBusy(false);
    }
  }

  /**
   * 测试连接。结论落在**这一行**上，而不是整页的 notice：测试是单行动作，
   * 页面级横幅会让人以为整个账户列表坏了。read-only 是「连上了、但没有交易
   * 权限」，按警告处理而不是失败。
   */
  async function test(account: TradingAccount): Promise<void> {
    if (api === undefined) return;
    setTestingId(account.id);
    setTestResults((prev) => {
      const next = { ...prev };
      delete next[account.id];
      return next;
    });
    try {
      const result = await api.testAccount(account.id);
      const state = result.state ?? 'unknown';
      const label = state === 'unknown' ? state : t(`trading.account.state.${state}`);
      let kind: 'ok' | 'warn' | 'error';
      let text: string;
      if (result.ok === false) {
        kind = 'error';
        text = result.message ?? result.code ?? t('trading.account.testFailed');
      } else if (state === 'read-only') {
        kind = 'warn';
        text = t('trading.account.testWarn.readOnly');
      } else if (state === 'connected' || state === 'unknown') {
        kind = 'ok';
        text = t('trading.account.testOk');
      } else {
        kind = 'error';
        text = t('trading.account.notConnected', { state: label });
      }
      setTestResults((prev) => ({ ...prev, [account.id]: { kind, text } }));
      if (result.ok !== false) await load();
    } catch (failure) {
      setTestResults((prev) => ({ ...prev, [account.id]: { kind: 'error', text: describeError(failure) } }));
    } finally {
      setTestingId(undefined);
    }
  }

  function openConnect(executor: ExecutorInfo): void {
    const nextMode = executor.modes.includes('paper') ? 'paper' : executor.modes.includes('testnet') ? 'testnet' : executor.modes[0]!;
    setConnect(executor);
    setMode(nextMode);
    setLabel('');
    setCredentials({});
    setLeverage('');
    setMarginMode('inherit');
    setRisk(nextMode === 'live' ? 'human-approval' : 'full-access');
  }

  function closeConnect(): void {
    setConnect(undefined);
    setLabel('');
    setCredentials({});
    setLeverage('');
    setMarginMode('inherit');
  }

  /*
   * paper 没有全局账户：paper 执行器只作为 Executor Session 的后端，不出现在账户连接/新建里。
   * 每条 Executor Session 的纸面账户由 host 在创建 Executor Session 时生成，账户列表里看不到。
   */
  const accountExecutors = executors.filter((item) =>
    item.mode !== 'paper' && item.id !== 'paper' && !item.id.startsWith('paper:'));
  const orderedExecutors = [...accountExecutors].sort((a, b) => a.id.localeCompare(b.id));
  const autoId = suggestAccountId(label, connect?.id ?? 'account', accounts.map((account) => account.id));
  // 有 env 默认值的字段允许留空；执行器会在读取时回退到环境/凭据域。
  const missingRequired = fieldsOf(connect).some((field) =>
    field.required === true && field.env === undefined && (credentials[field.key] ?? '').trim() === '');
  /** 当前连接表单的「创建密钥」入口；源没声明就没有这一行。 */
  const apiKeyLink = connect === undefined ? undefined : apiKeyLinkOf(sources, connect.id, mode);

  function create(event: FormEvent): void {
    event.preventDefault();
    if (label.trim() === '') { setError(t('trading.account.idRequired')); return; }
    const input: CreateAccountInput = {
      id: autoId, label: label.trim(), executorId: connect!.id, mode,
      ...(connect!.market === 'perp' && leverage.trim() !== '' ? { leverage: Number(leverage) } : {}),
      ...(connect!.market === 'perp' && marginMode !== 'inherit' ? { marginMode } : {}),
      defaultRiskRuleId: risk,
      ...(Object.values(credentials).some((value) => value.trim() !== '') ? { credentials } : {}),
      baseRevision: revision,
    };
    void perform(() => api!.createAccount(input), t('trading.account.created')).then(closeConnect);
  }

  if (api === undefined) {
    return <p className="dsh-invest-trade-muted">{t('prefs.trading.unavailable')}</p>;
  }

  return (
    <div className="dsh-invest-trading-accounts">
      {error === undefined ? null : (
        <div className="dsh-invest-workspace-error">
          <p className="dsh-invest-trade-error" role="alert">{error}</p>
          {/* 编辑面读失败自带重试:刷新设置页会丢掉对话框里的输入。 */}
          <button type="button" data-testid="accounts-retry" onClick={() => { void load(); }}>{t('trading.files.retry')}</button>
        </div>
      )}
      {notice === undefined ? null : <p className="dsh-invest-trade-notice">{notice}</p>}
      {loading ? <p className="dsh-invest-trade-muted">{t('trading.loading')}</p> : null}

      <div className="dsh-invest-provider-grid">
        {orderedExecutors.map((executor) => {
          const providerAccounts = accounts.filter((account) => account.executorId === executor.id);
          // read-only 仍然是「连上了」:它是权限收窄,不是连接失败。
          const connected = providerAccounts.some((account) =>
            account.state === 'connected' || account.state === 'read-only');
          const exchangeExecutor = exchangeExecutorIds.includes(executor.id);
          const name = providerName(t, executor.id, sources);
          return (
            <section key={executor.id} data-testid={`provider-${executor.id}`} className="dsh-invest-provider-card">
              <header className="dsh-invest-provider-head">
                <span className="dsh-invest-provider-icon"><Wallet size={18} aria-hidden="true" /></span>
                <span className="dsh-invest-provider-title">{t('trading.provider.title', { provider: name })}</span>
                <span className={`dsh-invest-provider-status${connected ? ' is-connected' : ''}`}>
                  <span className="dsh-invest-provider-dot" aria-hidden="true" />
                  {connected ? t('trading.provider.connected') : t('trading.provider.disconnected')}
                </span>
              </header>
              <div className="dsh-invest-provider-body">
                <p className="dsh-invest-provider-desc">{providerDescription(t, executor, name)}</p>
                {exchangeExecutor && onOpenExchange !== undefined ? (
                  <>
                    <button data-testid={`provider-${executor.id}-connect`} type="button" onClick={() => { onOpenExchange(); }}>
                      <Link2 size={14} aria-hidden="true" />
                      {t('trading.provider.goExchange')}
                    </button>
                    <p className="dsh-invest-provider-managed-note">{t('trading.provider.exchangeManaged', { provider: name })}</p>
                  </>
                ) : (
                  <button data-testid={`provider-${executor.id}-connect`} type="button" disabled={busy} onClick={() => { openConnect(executor); }}>
                    <Link2 size={14} aria-hidden="true" />
                    {providerAccounts.length === 0 ? t('trading.provider.connect') : t('trading.provider.add')}
                  </button>
                )}
              </div>
              {/* 空态明说,而不是只画一个按钮让用户猜这张卡是不是没加载出来。 */}
              {providerAccounts.length === 0 ? <p className="dsh-invest-provider-empty">{t('trading.provider.empty')}</p> : null}
              {providerAccounts.length === 0 ? null : (
                <ul className="dsh-invest-provider-accounts">
                  {providerAccounts.map((account) => (
                    <AccountRow
                      key={account.id}
                      account={account}
                      t={t}
                      api={api}
                      error={error}
                      busy={busy}
                      testing={testingId === account.id}
                      testResult={testResults[account.id]}
                      executors={executors}
                      sources={sources}
                      onTest={() => { void test(account); }}
                      onRemove={() => { void perform(() => api.removeAccount(account.id), t('trading.account.removed')); }}
                      onSave={(patch) => {
                        return perform(() => api.updateAccount(account.id, {
                          label: patch.label,
                          mode: patch.mode,
                          executorId: patch.executorId,
                          defaultRiskRuleId: patch.defaultRiskRuleId,
                          ...(patch.leverage === undefined ? {} : { leverage: patch.leverage }),
                          ...(patch.marginMode === undefined ? {} : { marginMode: patch.marginMode }),
                          ...(Object.values(patch.credentials).some((value) => value.trim() !== '') ? { credentials: patch.credentials } : {}),
                          baseRevision: revision,
                        }), t('trading.account.updated'));
                      }}
                    />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
      <p className="dsh-invest-provider-more">{t('trading.provider.more')}</p>

      {connect === undefined ? null : (
        <div className="dsh-invest-connect-backdrop" onClick={(event) => { if (event.target === event.currentTarget) closeConnect(); }}>
          <form ref={connectRef} className="dsh-invest-trade-account-create dsh-invest-connect-modal" role="dialog" aria-modal="true" aria-label={t('trading.connect.title', { provider: providerName(t, connect.id, sources) })} onSubmit={create}>
            <header className="dsh-invest-connect-head">
              <div className="dsh-invest-connect-title">
                <span className="dsh-invest-connect-icon"><Wallet size={20} aria-hidden="true" /></span>
                <span>
                  <h3>{t('trading.connect.title', { provider: providerName(t, connect.id, sources) })}</h3>
                  <span className="dsh-invest-connect-subtitle">{providerName(t, connect.id, sources)} · {mode}</span>
                </span>
              </div>
              <button className="dsh-invest-connect-close" type="button" aria-label={t('trading.connect.close')} onClick={closeConnect}><X size={16} aria-hidden="true" /></button>
            </header>
            <div className="dsh-invest-connect-body">
            <p className="dsh-invest-connect-note"><ShieldCheck size={14} aria-hidden="true" /> {t('trading.account.secretsNote')}</p>
            {error === undefined ? null : <p className="dsh-invest-connect-error" role="alert">{error}</p>}
            <div className="dsh-invest-connect-section">{t('trading.connect.accountSection')}</div>
            <div className="dsh-invest-connect-meta">
              <label className="dsh-invest-connect-field"><span>{t('trading.account.label')}</span>
                <input data-testid="account-label" aria-label={t('trading.account.label')} autoFocus placeholder={t('trading.account.labelPlaceholder')} value={label} onChange={(event) => { setLabel(event.target.value); }} />
              </label>
              <label className="dsh-invest-connect-field"><span>{t('trading.account.mode')}</span>
                <select data-testid="account-mode" aria-label={t('trading.account.mode')} value={mode} onChange={(event) => {
                  const next = event.target.value as TradingAccount['mode'];
                  setMode(next);
                  if (next === 'live') setRisk('human-approval');
                }}>
                  {connect.modes.map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </label>
              {connect.market === 'perp' ? (
                <>
                  <label className="dsh-invest-connect-field"><span>{t('trading.account.leverage')}</span>
                    <input data-testid="account-leverage" aria-label={t('trading.account.leverage')} inputMode="numeric" placeholder="1–125" value={leverage} onChange={(event) => { setLeverage(event.target.value); }} />
                  </label>
                  <label className="dsh-invest-connect-field"><span>{t('trading.account.marginMode')}</span>
                    <select data-testid="account-margin-mode" aria-label={t('trading.account.marginMode')} value={marginMode} onChange={(event) => { setMarginMode(event.target.value as 'inherit' | 'cross' | 'isolated'); }}>
                      <option value="inherit">{t('trading.account.marginInherit')}</option>
                      <option value="cross">{t('trading.account.marginCross')}</option>
                      <option value="isolated">{t('trading.account.marginIsolated')}</option>
                    </select>
                  </label>
                </>
              ) : null}
            </div>
            <p className="dsh-invest-connect-id" title={t('trading.account.idHint')}>
              <Check className="dsh-invest-connect-id-check" size={11} aria-hidden="true" />
              {t('trading.account.idAuto')}
              <code data-testid="account-id">{autoId}</code>
            </p>
            {fieldsOf(connect).length === 0 ? null : (
              <>
                <div className="dsh-invest-connect-section-head">
                  <span className="dsh-invest-connect-section">{t('trading.connect.credentialSection')}</span>
                  {apiKeyLink === undefined ? null : (
                    <a className="dsh-invest-connect-link" href={apiKeyLink.url} target="_blank" rel="noreferrer">
                      {t('trading.connect.createKey', { provider: providerName(t, connect.id, sources) })}
                    </a>
                  )}
                </div>
                <CredentialInputs t={t} fields={fieldsOf(connect)} values={credentials} editing={false} showHint={false} onChange={(key, value) => { setCredentials((current) => ({ ...current, [key]: value })); }} />
                <p className="dsh-invest-connect-scope">{t('trading.connect.scope')}</p>
                <EgressIpRow t={t} api={api} />
              </>
            )}
            <p className="dsh-invest-connect-warning"><ShieldAlert className="dsh-invest-connect-warning-icon" size={14} aria-hidden="true" /> {t('trading.connect.warning')}</p>
            {mode === 'live' ? <p className="dsh-invest-connect-live"><ShieldAlert size={14} aria-hidden="true" /> {t('trading.connect.liveWarning')}</p> : null}
            </div>
            <footer className="dsh-invest-connect-footer">
              <button data-testid="account-create" className="dsh-invest-connect-submit" type="submit" disabled={busy || label.trim() === '' || missingRequired || (connect.market === 'perp' && leverage.trim() !== '' && !(Number(leverage) >= 1 && Number(leverage) <= 125))}>{busy ? t('trading.connect.connecting') : t('trading.provider.connect')}</button>
              <button type="button" className="dsh-invest-connect-later" onClick={closeConnect}>{t('trading.connect.close')}</button>
            </footer>
          </form>
        </div>
      )}
    </div>
  );
}
