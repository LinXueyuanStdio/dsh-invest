import type { ExecutorSessionView, StrategyLink } from 'dsh-invest-executor-api';
import { useState } from 'react';
import { formatChatClock } from './chat-clock.ts';
import type { Translate } from './i18n.ts';
import { modeLabel } from './labels.ts';
import { CopyButton, CopyValue } from './StrategyCopy.tsx';
import { connectionSample, transports, type Transport } from './strategy-samples.ts';

function validOrigin(value: string) {
  try {
    const url = new URL(value);
    return url.origin === value && !value.includes("'") && (url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)));
  } catch { return false; }
}

function defaultInstance(view: ExecutorSessionView) {
  const used = new Set(view.strategies?.map(strategy => strategy.strategySessionId));
  for (let index = 1; ; index++) {
    const candidate = 'sample-' + String(index).padStart(2, '0');
    if (!used.has(candidate)) return candidate;
  }
}

export function StrategyGuide({ view, t }: { view: ExecutorSessionView; t: Translate }) {
  const [transport, setTransport] = useState<Transport>('REST');
  const [origin, setOrigin] = useState(() => globalThis.location?.origin ?? '');
  const [strategySessionId, setInstance] = useState(() => defaultInstance(view));
  const [strategyId, setStrategy] = useState('sample');
  const [version, setVersion] = useState('1');
  const { executorSessionId, accounts } = view;
  const mode = accounts[0]?.mode;
  const accountId = accounts[0]?.accountId;
  const instrument = accounts[0]?.instruments?.[0];
  const market = instrument?.market ?? view.executors.find(item => item.accountId === accountId)?.marketType;
  const marketQuery = instrument && market
    ? { executorSessionId, accountId, kind: 'bars', instrument: { ...instrument, market }, timeframe: '15m', limit: 100 }
    : { executorSessionId, accountId, kind: 'instruments' };
  const available = (view.status === 'running' || view.status === 'created')
    && mode && mode !== 'backtest' && accounts.every(account => account.mode === mode);
  const session = <CopyValue t={t} label={t('executor.strategy.session')} value={executorSessionId} />;
  if (!available || !/^[a-zA-Z0-9_-]{1,160}$/.test(executorSessionId)) {
    return <div data-strategy-guide="">{session}<p>{t('executor.strategy.stopped')}</p></div>;
  }
  const strategy: StrategyLink = { kind: 'strategy', strategySessionId, strategyId, version, expectedMode: mode };
  const addressValid = validOrigin(origin);
  const instanceValid = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(strategySessionId);
  const validPart = (value: string) => /^[a-zA-Z0-9_.@+:/-]{1,160}$/.test(value);
  const linked = view.strategies?.find(item => item.strategySessionId === strategySessionId);
  const latest = view.strategyReports?.find(report => report.strategySessionId === strategySessionId);
  const conflict = linked && (linked.strategyId !== strategyId || linked.version !== version || linked.expectedMode !== mode);
  const error = !addressValid ? 'badOrigin' : !instanceValid ? 'badInstance'
    : !validPart(strategyId) || !validPart(version) ? 'badVersion' : conflict ? 'conflict' : undefined;
  const keyPromptTitle = t('executor.strategy.keyPromptTitle');
  const keyPrompt = t('executor.strategy.keyPrompt', { executorSessionId });
  const sample = error ? '' : connectionSample(transport, origin, executorSessionId, strategy, t('executor.strategy.sample'));
  return (
    <div data-strategy-guide="">
      <header><b>{t('executor.strategy.target')}</b><strong data-mode={mode}>{modeLabel(t, mode)}</strong>
        <code>{accounts.map(account => account.accountId).join(' · ')}</code>
      </header>
      {session}
      <label>{t('executor.strategy.origin')}
        <input value={origin} spellCheck={false} aria-invalid={!addressValid} onChange={e => setOrigin(e.target.value)} />
      </label>
      {mode === 'live' && <strong role="alert">{t('executor.strategy.liveWarning')}</strong>}
      <p>{t('executor.strategy.access')}</p>
      <details>
        <summary>{t('executor.strategy.configure')}</summary>
        <p>{t('executor.strategy.keyActions')}</p>
        <div data-key-prompt="">
          <header>
            <b>{keyPromptTitle}</b>
            <CopyButton t={t} label={keyPromptTitle} value={keyPrompt} />
          </header>
          <p>{keyPrompt}</p>
        </div>
        <p>{t('executor.strategy.encryption')}</p>
      </details>
      <section>
        <b>{t('executor.strategy.identity')}</b>
        <div data-guide-fields="">
          <label>{t('executor.strategy.strategyId')}<input value={strategyId} spellCheck={false} aria-invalid={!validPart(strategyId)} onChange={e => setStrategy(e.target.value)} /></label>
          <label>{t('executor.strategy.instanceId')}<input value={strategySessionId} spellCheck={false} aria-invalid={!instanceValid || !!conflict} onChange={e => setInstance(e.target.value)} /></label>
          <label>{t('executor.strategy.version')}<input value={version} spellCheck={false} aria-invalid={!validPart(version)} onChange={e => setVersion(e.target.value)} /></label>
        </div>
        <p>{t('executor.strategy.reuse')}</p>
      </section>
      <section>
        <b>{t('executor.strategy.try')}</b>
        <div data-guide-options="" role="group" aria-label={t('executor.strategy.transport')}>
          {transports.map(option => <button type="button" key={option} aria-pressed={option === transport}
            onClick={() => setTransport(option)}>{option}</button>)}
        </div>
        {error ? <strong role="alert">{t(`executor.strategy.${error}`)}</strong> : <>
          <p>{t('executor.strategy.reporting', { instance: strategySessionId })}</p>
          {linked && <div role="status" data-guide-check="">
            {latest ? <>
              <b>{t('executor.strategy.latestCheck', { instance: strategySessionId, time: formatChatClock(latest.receivedAt, t) })}</b>
              <p>{latest.summary}</p>
            </> : t('executor.strategy.linkedCheck', { instance: strategySessionId })}
          </div>}
          <div data-guide-source="">
            <header><span>{t(`executor.strategy.with${transport}`)}</span>
              <CopyButton key={sample} value={sample} label={t('executor.strategy.code')} t={t} />
            </header>
            <pre tabIndex={0} aria-label={t('executor.strategy.code')}><code>{sample}</code></pre>
          </div>
        </>}
        <details>
          <summary>{t('executor.strategy.nextSteps')}</summary>
          <p><code>executor.read_market</code> · GET /market</p>
          <p>{t('executor.strategy.readMarket')}</p>
          <pre><code>{JSON.stringify(marketQuery, null, 2)}</code></pre>
          <p><code>executor.submit</code> · POST /actions</p>
          <p>{t('executor.strategy.submitAction')}</p>
          <p>{t('executor.strategy.notify')}</p>
          <p><code>executor.report</code> · POST /report</p>
          <p>{t('executor.strategy.reportKinds')}</p>
        </details>
        <details>
          <summary>{t('executor.strategy.help')}</summary>
          <p>{t('executor.strategy.denied')}</p>
          <p>{t('executor.strategy.reconnect')}</p>
          <p>{t('executor.strategy.sync')}</p>
        </details>
      </section>
    </div>
  );
}
