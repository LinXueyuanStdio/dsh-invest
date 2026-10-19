/**
 * 设置对话框里的「交易账户」页。
 *
 * 账户的增删改、连接测试、密钥都集中在这里；交易页只消费账户，不再编辑账户。
 * 密钥字段由执行器声明（`ExecutorInfo.credentialFields`），所以不同市场/提供商的
 * 账户表单可以不一样：Binance 是 API Key + API Secret，paper 不需要，未来接入
 * 别的提供商只需在 host 侧声明字段。
 *
 * @module dsh-invest/client/components/trading-accounts
 */

import { useCallback, useEffect, useState, type FormEvent, type ReactElement } from 'react';
import { describeError } from '../../shared/errors.ts';
import { DEFAULT_RISK_LIMITS, type CredentialField, type TradingAccount } from '../../shared/trading/index.ts';
import type { Translate } from '../i18n.ts';
import type { CreateAccountInput, ExecutorInfo, TradingApi } from '../trading-api.ts';

/** 入参。 */
export interface TradingAccountsProps {
  readonly t: Translate;
  readonly api?: TradingApi;
  /** 账户变化后通知宿主页面刷新。 */
  readonly onChanged?: () => void;
}

const PAPER_LIMITS = { ...DEFAULT_RISK_LIMITS, symbolAllowlist: ['BTC/USDT'], maxOrderNotional: 100_000, maxDailyNotional: 100_000, maxPositionNotional: 100_000 };

/** 密钥字段的当前输入。 */
type Secrets = Record<string, string>;

/** 某一执行器的密钥字段；没有声明就是空。 */
function fieldsOf(executor: ExecutorInfo | undefined): readonly CredentialField[] {
  return executor?.credentialFields ?? [];
}

/** 表单里的凭据输入；编辑时留空表示不改。 */
function CredentialInputs({ t, fields, values, onChange, editing }: {
  t: Translate;
  fields: readonly CredentialField[];
  values: Secrets;
  onChange: (key: string, value: string) => void;
  editing: boolean;
}): ReactElement | null {
  if (fields.length === 0) return null;
  return (
    <div className="dsh-invest-trade-form">
      {fields.map((field) => (
        <label key={field.key} className="dsh-invest-trade-field">
          <span>{field.label}</span>
          <input
            type={field.secret === true ? 'password' : 'text'}
            aria-label={field.label}
            autoComplete="off"
            placeholder={editing ? t('trading.account.credentialsSaved') : field.placeholder ?? ''}
            value={values[field.key] ?? ''}
            onChange={(event) => { onChange(field.key, event.target.value); }}
          />
        </label>
      ))}
      <p className="dsh-invest-trade-muted">{t('trading.account.secretsNote')}</p>
    </div>
  );
}

/** 一行账户 + 可展开的编辑区。 */
function AccountRow({ account, t, busy, executors, revision, onTest, onRemove, onSave }: {
  account: TradingAccount;
  t: Translate;
  busy: boolean;
  executors: readonly ExecutorInfo[];
  revision: number;
  onTest: () => void;
  onRemove: () => void;
  onSave: (patch: {
    label: string;
    mode: TradingAccount['mode'];
    executorId: string;
    defaultRiskMode: 'autonomous' | 'human-approval';
    limits: TradingAccount['limits'];
    credentials: Secrets;
  }) => void;
}): ReactElement {
  const [label, setLabel] = useState(account.label);
  const [mode, setMode] = useState(account.mode);
  const [executorId, setExecutorId] = useState(account.executorId);
  const [risk, setRisk] = useState(account.defaultRiskMode);
  const [maxOrder, setMaxOrder] = useState(String(account.limits.maxOrderNotional));
  const [symbols, setSymbols] = useState(account.limits.symbolAllowlist.join(','));
  const [credentials, setCredentials] = useState<Secrets>({});
  const executor = executors.find((item) => item.id === executorId);

  useEffect(() => { setMode(account.mode); setExecutorId(account.executorId); }, [account.mode, account.executorId]);

  function changeMode(next: TradingAccount['mode']): void {
    setMode(next);
    if (next === 'live') setRisk('human-approval');
    const compatible = executors.find((item) => item.modes.includes(next));
    if (compatible !== undefined) setExecutorId(compatible.id);
    setCredentials({});
  }

  return (
    <li className="dsh-invest-trade-account">
      <div className="dsh-invest-trade-account-head">
        <span>
          {account.label}
          <span className="dsh-invest-trade-muted"> · {account.id} · {account.mode} · {account.executorId}</span>
        </span>
        <span className="dsh-invest-trade-actions">
          <button type="button" disabled={busy} onClick={onTest}>{t('trading.account.test')}</button>
          <button type="button" disabled={busy} onClick={onRemove}>{t('trading.account.remove')}</button>
        </span>
      </div>
      <details className="dsh-invest-trade-limits">
        <summary>{t('trading.account.edit')}</summary>
        <div className="dsh-invest-trade-form">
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
              {executors.filter((item) => item.modes.includes(mode)).map((item) => <option key={item.id} value={item.id}>{item.id}</option>)}
            </select>
          </label>
          <CredentialInputs
            t={t}
            fields={fieldsOf(executor)}
            values={credentials}
            editing
            onChange={(key, value) => { setCredentials((current) => ({ ...current, [key]: value })); }}
          />
          <label className="dsh-invest-trade-field"><span>{t('trading.account.riskMode')}</span>
            <select aria-label={t('trading.account.riskMode')} value={risk} onChange={(event) => { setRisk(event.target.value as 'autonomous' | 'human-approval'); }}>
              <option value="autonomous">{t('trading.risk.autonomous')}</option>
              <option value="human-approval">{t('trading.risk.human')}</option>
            </select>
          </label>
          <label className="dsh-invest-trade-field"><span>{t('trading.account.maxOrder')}</span>
            <input aria-label={t('trading.account.maxOrder')} value={maxOrder} onChange={(event) => { setMaxOrder(event.target.value); }} />
          </label>
          <label className="dsh-invest-trade-field"><span>{t('trading.account.symbols')}</span>
            <input aria-label={t('trading.account.symbols')} value={symbols} onChange={(event) => { setSymbols(event.target.value); }} />
          </label>
          <button type="button" disabled={busy || !executors.some((item) => item.modes.includes(mode))} onClick={() => {
            onSave({
              label,
              mode,
              executorId,
              defaultRiskMode: risk,
              limits: {
                ...account.limits,
                maxOrderNotional: Number(maxOrder) || account.limits.maxOrderNotional,
                symbolAllowlist: symbols.split(',').map((symbol) => symbol.trim()).filter((symbol) => symbol !== ''),
              },
              credentials,
            });
          }}>{t('trading.account.save')}</button>
          <input type="hidden" value={revision} readOnly />
        </div>
      </details>
    </li>
  );
}

/**
 * 交易账户面板。
 * @param props - 见 {@link TradingAccountsProps}。
 * @returns 面板。
 */
export function TradingAccounts({ t, api, onChanged }: TradingAccountsProps): ReactElement {
  const [accounts, setAccounts] = useState<readonly TradingAccount[]>([]);
  const [executors, setExecutors] = useState<readonly ExecutorInfo[]>([]);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>(undefined);
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  const [id, setId] = useState('');
  const [label, setLabel] = useState('');
  const [mode, setMode] = useState<TradingAccount['mode']>('paper');
  const [executorId, setExecutorId] = useState('paper');
  const [risk, setRisk] = useState<'autonomous' | 'human-approval'>('autonomous');
  const [maxOrder, setMaxOrder] = useState(String(PAPER_LIMITS.maxOrderNotional));
  const [symbols, setSymbols] = useState(PAPER_LIMITS.symbolAllowlist.join(','));
  const [credentials, setCredentials] = useState<Secrets>({});

  const executor = executors.find((item) => item.id === executorId);

  const load = useCallback(async (): Promise<void> => {
    if (api === undefined) { setLoading(false); return; }
    setLoading(true);
    try {
      const [state, list] = await Promise.all([api.readState(), api.listExecutors()]);
      setAccounts(state.accounts.items);
      setRevision(state.accounts.revision);
      setExecutors(list);
      setError(undefined);
      const first = list.find((item) => item.modes.includes(mode));
      if (first !== undefined) setExecutorId((current) => list.some((item) => item.id === current && item.modes.includes(mode)) ? current : first.id);
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setLoading(false);
    }
  }, [api, mode]);

  useEffect(() => { void load(); }, [load]);

  async function perform(run: () => Promise<unknown>, message: string): Promise<void> {
    setBusy(true);
    setError(undefined);
    setNotice(undefined);
    try {
      await run();
      setNotice(message);
      await load();
      onChanged?.();
    } catch (failure) {
      setError(describeError(failure));
    } finally {
      setBusy(false);
    }
  }

  function changeMode(next: TradingAccount['mode']): void {
    setMode(next);
    setCredentials({});
    if (next === 'live') setRisk('human-approval');
    const compatible = executors.find((item) => item.modes.includes(next));
    if (compatible !== undefined) setExecutorId(compatible.id);
  }

  function create(event: FormEvent): void {
    event.preventDefault();
    if (id.trim() === '' || label.trim() === '') { setError(t('trading.account.idRequired')); return; }
    if (!executors.some((item) => item.modes.includes(mode))) { setError(t('trading.account.noExecutor')); return; }
    const input: CreateAccountInput = {
      id: id.trim(), label: label.trim(), executorId, mode,
      balance: 10_000, defaultRiskMode: risk,
      ...(Object.values(credentials).some((value) => value.trim() !== '') ? { credentials } : {}),
      limits: {
        ...PAPER_LIMITS,
        maxOrderNotional: Number(maxOrder) || PAPER_LIMITS.maxOrderNotional,
        symbolAllowlist: symbols.split(',').map((symbol) => symbol.trim()).filter((symbol) => symbol !== ''),
      },
      baseRevision: revision,
    };
    void perform(() => api!.createAccount(input), t('trading.account.created')).then(() => {
      setId(''); setLabel(''); setCredentials({});
    });
  }

  if (api === undefined) {
    return <p className="dsh-invest-trade-muted">{t('prefs.trading.unavailable')}</p>;
  }

  return (
    <div className="dsh-invest-trading-accounts">
      {error === undefined ? null : <p className="dsh-invest-trade-error" role="alert">{error}</p>}
      {notice === undefined ? null : <p className="dsh-invest-trade-notice">{notice}</p>}
      {loading ? <p className="dsh-invest-trade-muted">{t('trading.loading')}</p> : null}

      <ul className="dsh-invest-trade-list">
        {accounts.map((account) => (
          <AccountRow
            key={account.id}
            account={account}
            t={t}
            busy={busy}
            executors={executors}
            revision={revision}
            onTest={() => {
              void perform(async () => {
                const result = await api.testAccount(account.id);
                if (!result.ok) throw new Error(result.message ?? result.code ?? 'probe failed');
                if (result.state !== 'connected') throw new Error(t('trading.account.notConnected', { state: result.state ?? 'unknown' }));
              }, t('trading.account.tested'));
            }}
            onRemove={() => { void perform(() => api.removeAccount(account.id), t('trading.account.removed')); }}
            onSave={(patch) => {
              void perform(() => api.updateAccount(account.id, {
                label: patch.label,
                mode: patch.mode,
                executorId: patch.executorId,
                defaultRiskMode: patch.defaultRiskMode,
                limits: patch.limits,
                ...(Object.values(patch.credentials).some((value) => value.trim() !== '') ? { credentials: patch.credentials } : {}),
                baseRevision: revision,
              }), t('trading.account.updated'));
            }}
          />
        ))}
        {accounts.length === 0 && !loading ? <li className="dsh-invest-trade-muted">{t('trading.empty')}</li> : null}
      </ul>

      <form className="dsh-invest-trade-form dsh-invest-trade-account-create" onSubmit={create}>
        <label className="dsh-invest-trade-field"><span>{t('trading.account.id')}</span>
          <input data-testid="account-id" aria-label={t('trading.account.id')} value={id} onChange={(event) => { setId(event.target.value); }} />
        </label>
        <label className="dsh-invest-trade-field"><span>{t('trading.account.label')}</span>
          <input data-testid="account-label" aria-label={t('trading.account.label')} value={label} onChange={(event) => { setLabel(event.target.value); }} />
        </label>
        <label className="dsh-invest-trade-field"><span>{t('trading.account.mode')}</span>
          <select data-testid="account-mode" aria-label={t('trading.account.mode')} value={mode} onChange={(event) => { changeMode(event.target.value as TradingAccount['mode']); }}>
            <option value="paper">paper</option>
            <option value="testnet">testnet</option>
            <option value="live">live</option>
          </select>
        </label>
        <label className="dsh-invest-trade-field"><span>{t('trading.account.executor')}</span>
          <select data-testid="account-executor" aria-label={t('trading.account.executor')} value={executorId} onChange={(event) => { setExecutorId(event.target.value); setCredentials({}); }}>
            {executors.filter((item) => item.modes.includes(mode)).map((item) => <option key={item.id} value={item.id}>{item.id}</option>)}
          </select>
        </label>
        <CredentialInputs
          t={t}
          fields={fieldsOf(executor)}
          values={credentials}
          editing={false}
          onChange={(key, value) => { setCredentials((current) => ({ ...current, [key]: value })); }}
        />
        <label className="dsh-invest-trade-field"><span>{t('trading.account.riskMode')}</span>
          <select aria-label={t('trading.account.riskMode')} value={risk} onChange={(event) => { setRisk(event.target.value as 'autonomous' | 'human-approval'); }}>
            <option value="autonomous">{t('trading.risk.autonomous')}</option>
            <option value="human-approval">{t('trading.risk.human')}</option>
          </select>
        </label>
        <label className="dsh-invest-trade-field"><span>{t('trading.account.maxOrder')}</span>
          <input aria-label={t('trading.account.maxOrder')} value={maxOrder} onChange={(event) => { setMaxOrder(event.target.value); }} />
        </label>
        <label className="dsh-invest-trade-field"><span>{t('trading.account.symbols')}</span>
          <input aria-label={t('trading.account.symbols')} value={symbols} onChange={(event) => { setSymbols(event.target.value); }} />
        </label>
        <button data-testid="account-create" type="submit" disabled={busy || !executors.some((item) => item.modes.includes(mode))}>{t('trading.account.create')}</button>
      </form>
    </div>
  );
}
