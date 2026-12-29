import type { ExecutorApiKey, ExecutorKeyManagement, ExecutorSessionView, IssuedExecutorApiKey } from 'dsh-invest-executor-api';
import { useEffect, useState } from 'react';
import type { Translate } from './i18n.ts';
import { CopyButton } from './StrategyCopy.tsx';

export function StrategyKeys({ view, api, t }: { view: ExecutorSessionView; api: ExecutorKeyManagement; t: Translate }) {
  const { executorSessionId, accounts } = view;
  const [keys, setKeys] = useState<readonly ExecutorApiKey[]>([]);
  const [issued, setIssued] = useState<IssuedExecutorApiKey>();
  const [name, setName] = useState('');
  const [pending, setPending] = useState<string>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const mode = accounts[0]?.mode;
  const canIssue = (view.status === 'running' || view.status === 'created') && mode && mode !== 'backtest'
    && accounts.every(account => account.mode === mode);

  useEffect(() => {
    let disposed = false;
    setBusy(true);
    setError(false);
    void api.listApiKeys(executorSessionId).then(items => {
      if (!disposed) setKeys(items);
    }).catch(() => { if (!disposed) setError(true); })
      .finally(() => { if (!disposed) setBusy(false); });
    return () => { disposed = true; };
  }, [api, executorSessionId, revision]);

  async function update(keyId?: string) {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      if (keyId) {
        await api.deleteApiKey(executorSessionId, keyId);
        setKeys(current => current.filter(key => key.keyId !== keyId));
        setPending(undefined);
      } else {
        const created = await api.createApiKey(executorSessionId, name.trim());
        const { apiKey: _secret, ...metadata } = created;
        setKeys(current => [metadata, ...current]);
        setIssued(created);
        setName('');
      }
    } catch { setError(true); }
    finally { setBusy(false); }
  }

  return (
    <section data-strategy-guide="" data-strategy-keys="">
      <header>
        <b>{t('executor.keys.title')}</b>
        <code>{executorSessionId}</code>
        <button type="button" disabled={busy} onClick={() => setRevision(value => value + 1)}>{t('executor.keys.refresh')}</button>
      </header>
      <p>{t('executor.keys.scope')}</p>
      {mode === 'live' && <strong role="alert">{t('executor.keys.live')}</strong>}
      {issued ? <div data-guide-check="">
        <b>{t('executor.keys.once', { name: issued.name })}</b>
        <div data-key-secret="">
          <code>{issued.apiKey}</code>
          <CopyButton value={issued.apiKey} label={t('executor.keys.title')} t={t} />
          <button type="button" onClick={() => setIssued(undefined)}>{t('executor.keys.saved')}</button>
        </div>
      </div> : canIssue ? <form onSubmit={event => {
        event.preventDefault();
        if (!busy && name.trim() && !pending) void update();
      }}>
        <label>{t('executor.keys.name')}
          <input maxLength={80} value={name} placeholder={t('executor.keys.example')} disabled={busy}
            onChange={event => setName(event.target.value)} autoComplete="off" />
        </label>
        <button type="submit" disabled={busy || !name.trim() || !!pending}>{t('executor.keys.create')}</button>
      </form> : <p>{t('executor.strategy.stopped')}</p>}
      {error && <strong role="alert">{t('executor.keys.failed')}</strong>}
      {!busy && !error && !keys.length && <p>{t('executor.keys.empty')}</p>}
      {keys.map(key => <section key={key.keyId} data-key-row="">
        <header>
          <b>{key.name}</b>
          <code>••••{key.suffix}</code>
          <time dateTime={new Date(key.createdAt).toISOString()}>{new Date(key.createdAt).toLocaleString()}</time>
          {pending !== key.keyId && <button type="button" data-key-delete="" disabled={busy || !!issued}
            onClick={() => setPending(key.keyId)}>{t('executor.keys.delete')}</button>}
        </header>
        <code>{key.keyId}</code>
        {pending === key.keyId && <header>
          <p>{t('executor.keys.confirm')}</p>
          <button type="button" disabled={busy} onClick={() => setPending(undefined)}>{t('executor.keys.cancel')}</button>
          <button type="button" data-key-delete="" disabled={busy} onClick={() => void update(key.keyId)}>{t('executor.keys.remove')}</button>
        </header>}
      </section>)}
    </section>
  );
}
