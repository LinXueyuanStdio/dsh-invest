import type { ExecutorSessionView, InboxView, StrategyLink } from 'dsh-invest-executor-api';
import { useEffect, useState, type ReactNode } from 'react';
import { formatChatClock } from './chat-clock.ts';
import { LOCAL_TRANSLATE, type Translate } from './i18n.ts';
import { modeLabel } from './labels.ts';

interface StrategyViewProps {
  readonly view: ExecutorSessionView;
  readonly selectedAccountIds?: readonly string[];
  readonly automationCard?: ReactNode;
  readonly t?: Translate;
}

const actionLabels = new Map([
  ['order.place', 'executor.strategy.place'],
  ['order.cancel', 'executor.strategy.cancel'],
  ['message.send', 'executor.strategy.message'],
  ['subscribe', 'executor.strategy.subscribe'],
  ['unsubscribe', 'executor.strategy.unsubscribe'],
]);

function actionName(item: InboxView, t: Translate) {
  const label = actionLabels.get(item.name);
  return label ? t(label) : item.name;
}

function InstanceIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <circle cx="5" cy="6" r="2.5" /><circle cx="5" cy="18" r="2.5" /><circle cx="19" cy="12" r="2.5" />
      <path d="M7.5 6C13 6 10 12 16.5 12M7.5 18C13 18 10 12 16.5 12" />
    </svg>
  );
}

function CopyValue({ label, value, t }: { label: string; value: string; t: Translate }) {
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 2200);
    return () => clearTimeout(timer);
  }, [notice]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setNotice(t('executor.header.copied'));
    } catch {
      setNotice(t('executor.strategy.failed'));
    }
  }
  return (
    <div data-strategy-value="">
      <span>{label}</span><code>{value}</code>
      <button type="button" onClick={() => void copy()} aria-label={t('executor.strategy.copy') + ' ' + label}>
        <span aria-live="polite">{notice || t('executor.strategy.copy')}</span>
      </button>
    </div>
  );
}

function Guide({ view, t }: { view: ExecutorSessionView; t: Translate }) {
  const mode = view.accounts[0]?.mode;
  const available = (view.status === 'running' || view.status === 'created')
    && mode && mode !== 'backtest' && view.accounts.every(account => account.mode === mode);
  return (
    <div data-strategy-guide="">
      <CopyValue t={t} label={t('executor.strategy.session')} value={view.executorSessionId} />
      {available ? <>
        <p>{t('executor.strategy.access')}</p>
        <code>{`POST /dsh-invest/executor-sessions/${view.executorSessionId}/link\nAuthorization: Bearer <EXECUTOR_SESSION_API_KEY>\nX-Strategy-Session-Id: sample-01\nContent-Type: application/json`}</code>
        <code>{JSON.stringify({ strategy: {
          kind: 'strategy', strategySessionId: 'sample-01', strategyId: 'sample', version: '1', expectedMode: mode,
        } }, null, 2)}</code>
        <p>{t('executor.strategy.encryption')}</p>
      </> : <p>{t('executor.strategy.stopped')}</p>}
    </div>
  );
}

function receiptState(item: InboxView, awaiting: ReadonlySet<string>) {
  if (item.status !== 'settled' && awaiting.has(item.actionId)) return 'approval';
  return item.status === 'settled' ? item.result ?? 'unknown' : item.status;
}

type Receipt = { item: InboxView; state: ReturnType<typeof receiptState> };

function statusText({ state }: Receipt, t: Translate) {
  if (state === 'approval') return t('executor.strategy.approval');
  if (state === 'claimed') return t('executor.strategy.claimed');
  return t(`executor.chat.result.${state}`);
}

function activityOf(view: ExecutorSessionView, selectedAccountIds: readonly string[]) {
  const awaiting = new Set(view.approvals.filter(row => row.outcome === undefined).map(row => row.actionId));
  const selected = new Set(selectedAccountIds);
  const groups = new Map<string, Receipt[]>();
  // Membership is session-wide. Only executor actions have an account to filter.
  for (const item of view.inbox) {
    if (item.actor !== 'strategy' || !item.strategySessionId) continue;
    if (selected.size && item.accountId && !selected.has(item.accountId)) continue;
    let group = groups.get(item.strategySessionId);
    if (!group) {
      group = [];
      groups.set(item.strategySessionId, group);
    }
    group.push({ item, state: receiptState(item, awaiting) });
  }
  return groups;
}

function Activity({ strategy, receipts, view, t }: {
  strategy: StrategyLink; receipts: Receipt[]; view: ExecutorSessionView; t: Translate;
}) {
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [limit, setLimit] = useState(6);
  const issues = receipts.filter(row => ['approval', 'rejected', 'unknown'].includes(row.state));
  const visible = onlyIssues ? issues : receipts;
  const accounts = new Map(view.accounts.map(account => [account.accountId, account.label || account.accountId]));
  return (
    <section data-strategy-activity="">
      <details data-strategy-info="">
        <summary>
          <b>{strategy.strategyId}</b>
          <span>{modeLabel(t, strategy.expectedMode)}</span>
          <span>{t('executor.strategy.detail')}</span>
        </summary>
        <CopyValue t={t} label={t('executor.strategy.instance')} value={strategy.strategySessionId} />
        <CopyValue t={t} label={t('executor.strategy.version')} value={strategy.version} />
      </details>
      <div data-strategy-toolbar="">
        <b>{t('executor.strategy.recent')}</b>
        <div>
          {[false, true].map(filter => (
            <button key={String(filter)} type="button" aria-pressed={filter === onlyIssues}
              onClick={() => { setOnlyIssues(filter); setLimit(6); }}>
              {filter ? t('executor.strategy.attention') : t('executor.strategy.all')}
              <span>{filter ? issues.length : receipts.length}</span>
            </button>
          ))}
        </div>
      </div>
      {visible.length === 0 && <p data-strategy-quiet="">{t(onlyIssues ? 'executor.strategy.clear' : 'executor.strategy.none')}</p>}
      {visible.slice(0, limit).map(receipt => {
        const { item, state } = receipt;
        const reason = item.message || item.reason;
        return (
          <details key={item.actionId} data-strategy-receipt={item.actionId} data-outcome={state}>
            <summary>
              <time>{formatChatClock(item.time, t)}</time>
              <span><b>{actionName(item, t)}</b><small>{item.accountId ? accounts.get(item.accountId) ?? item.accountId : t('executor.strategy.shared')}</small></span>
              <strong>{statusText(receipt, t)}</strong>
            </summary>
            <div data-strategy-facts="">
              {reason && <p>{reason}</p>}
              {item.rationale && <p>{item.rationale}</p>}
              <code>{[item.name, item.accountId].filter(Boolean).join(' · ')}</code>
              <CopyValue t={t} label={t('executor.strategy.receipt')} value={item.actionId} />
            </div>
          </details>
        );
      })}
      {visible.length > limit && <button type="button" data-strategy-more="" onClick={() => setLimit(limit + 12)}>{t('executor.strategy.more')}</button>}
    </section>
  );
}

export function StrategyView({ view, selectedAccountIds = [], automationCard, t = LOCAL_TRANSLATE }: StrategyViewProps) {
  const [selected, setSelected] = useState<string>();
  const [guide, setGuide] = useState(false);
  const strategies = view.strategies ?? [];
  const current = strategies.find(strategy => strategy.strategySessionId === selected) ?? strategies[0];
  const groups = activityOf(view, selectedAccountIds);
  const filtered = selectedAccountIds.length > 0 && selectedAccountIds.length < view.accounts.length;
  return (
    <section className="dsh-invest-executor-session-pane dsh-invest-executor-session-strategies" data-strategies="">
      <header>
        <h3>{t('executor.strategy.linked')}{view.strategies && <span>{strategies.length}</span>}</h3>
        <button type="button" aria-expanded={guide} onClick={() => setGuide(!guide)}>
          {t('executor.strategy.guide')}
        </button>
      </header>
      {guide && <Guide key={view.executorSessionId} view={view} t={t} />}
      {!current ? (
        <div data-strategy-empty="">
          <InstanceIcon />
          <b>{t(view.strategies ? 'executor.strategy.empty' : 'executor.strategy.unavailable')}</b>
          <p>{t('executor.strategy.connect')}</p>
          {!guide && <CopyValue t={t} label={t('executor.strategy.session')} value={view.executorSessionId} />}
        </div>
      ) : <>
        <p>{t(filtered ? 'executor.strategy.scope' : 'executor.strategy.bound')}</p>
        <div data-strategy-layout="">
          <div data-strategy-list="" role="group" aria-label={t('executor.strategy.instance')}>
            {strategies.map(strategy => {
              const instance = strategy.strategySessionId;
              const recent = (groups.get(instance) ?? []).slice(0, 12).reverse();
              const latest = recent.at(-1);
              return (
                <button type="button" key={instance} data-strategy-instance={instance} aria-pressed={current === strategy}
                  onClick={() => setSelected(instance)}>
                  <InstanceIcon />
                  <span><b>{strategy.strategyId}</b><code>{instance}</code></span>
                  <span data-strategy-trend="">
                    {latest && <span data-strategy-strip="" title={t('executor.strategy.strip', { count: recent.length })}>
                      {recent.map(receipt => <i key={receipt.item.actionId} data-outcome={receipt.state}
                        title={[formatChatClock(receipt.item.time, t), actionName(receipt.item, t), statusText(receipt, t)].join(' · ')} />)}
                    </span>}
                    <small>{latest ? formatChatClock(latest.item.time, t) : t('executor.strategy.emptyActivity')}</small>
                  </span>
                </button>
              );
            })}
          </div>
          <Activity key={current.strategySessionId} t={t} strategy={current}
            receipts={groups.get(current.strategySessionId) ?? []} view={view} />
        </div>
      </>}
      {automationCard}
    </section>
  );
}
