import { useEffect, useRef, useState } from 'react';
import { Button, Menu, Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import { ChevronDown } from 'lucide-react';
import { useExecutorSessionList, useExecutorSessionView } from 'dsh-invest/client';
import { attributionOf } from '../../shared/review.ts';
import { formatMoney } from '../format.ts';
import type { Translate } from '../i18n.ts';
import type { ReviewApi } from '../review-api.ts';
import { FillJournal } from './fill-journal.tsx';
import { readExecutorEquityPage } from './session-equity-cache.ts';

interface ReviewProps {
  api: ReviewApi;
  t: Translate;
  locale: string;
  workspace?: string;
  sessionId?: string;
}

function Picker({ items, value, label, onChange, disabled }: {
  disabled?: boolean;
  items: { id: string; label: string }[];
  value: string;
  label: string;
  onChange(value: string): void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <Menu open={open} selectedId={value} align="start" portal anchorRef={ref} items={items}
      onSelect={(id) => { onChange(id); setOpen(false); }} onClose={() => setOpen(false)}
      anchor={(
        <button ref={ref} disabled={disabled} type="button" className="dsh-invest-asset-review-picker"
          aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span>{items.find((entry) => entry.id === value)?.label}</span>
          <ChevronDown size={14} aria-hidden="true" />
        </button>
      )}
    />
  );
}

function Failure({ t, retry }: { t: Translate; retry(): void }) {
  return <p role="alert">{t('review.unavailable')} <Button onClick={retry}>{t('asset.retry')}</Button></p>;
}

interface EquitySample { at: number; equity: number }

function Trend({ points, t, locale }: { points: readonly EquitySample[]; t: Translate; locale: string }) {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last || first.at >= last.at) return <p>{t('review.needPoints')}</p>;
  let low = Infinity, high = -Infinity;
  for (const point of points) {
    low = Math.min(low, point.equity);
    high = Math.max(high, point.equity);
  }
  return (
    <>
      <svg className="dsh-invest-asset-review-curve" role="img" aria-label={t('review.history')}
        viewBox="0 0 560 96" preserveAspectRatio="none">
        <polyline fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke"
          points={points.map((p) => [
            2 + 556 * (p.at - first.at) / (last.at - first.at),
            high === low ? 48 : 92 - 88 * (p.equity - low) / (high - low),
          ].join(',')).join(' ')} />
      </svg>
      <div className="dsh-invest-asset-review-line">
        {[first, last].map((point) => (
          <span key={point.at}>{new Date(point.at).toLocaleString(locale)} · {formatMoney(point.equity, '')}</span>
        ))}
      </div>
    </>
  );
}

// 会话的历史权益直接取日志。它与资产页逐日采集的账户快照分开，避免重复或错配。
function SessionTrend({ session, account, t, locale }: {
  session: string; account: string; t: Translate; locale: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [points, setPoints] = useState<readonly EquitySample[]>();
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!expanded) return;
    let active = true;
    setError(false);
    setPoints(undefined);
    void readExecutorEquityPage(session, { account, limit: 240 }).then((page) => {
      if (!active) return;
      setPoints(page.points.filter((point) =>
        (point.accountId === undefined || point.accountId === account) && Number.isFinite(point.equity) && Number.isFinite(point.at)));
    }, () => { if (active) setError(true); });
    return () => { active = false; };
  }, [expanded, session, account]);
  return (
    <details onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary>{t('review.sessionTrend')}</summary>
      {expanded && (error ? <p role="alert">{t('review.unavailable')}</p>
        : !points ? <p>{t('asset.loading')}</p> : <Trend points={points} locale={locale} t={t} />)}
    </details>
  );
}

function History({ api, t, locale }: ReviewProps) {
  const [result, setResult] = useState<Awaited<ReturnType<ReviewApi['history']>>>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [choice, choose] = useState('');
  const [days, setDays] = useState(0);
  useEffect(() => {
    let active = true;
    setError(false);
    setResult(undefined);
    void api.history().then((next) => {
      if (active) setResult(next);
    }, () => {
      if (active) setError(true);
    });
    return () => { active = false; };
  }, [api, attempt]);
  const retry = () => setAttempt((value) => value + 1);
  if (error) return <Failure t={t} retry={retry} />;
  if (!result) return <p role="status">{t('asset.loading')}</p>;
  const options = result.series.map((series) => ({
    id: JSON.stringify([series.account, series.currency]),
    label: [series.label, series.label === series.account ? '' : series.account, series.currency || t('review.noCurrency')].filter(Boolean).join(' · '),
    series,
  }));
  const selected = options.find((entry) => entry.id === choice) ?? options[0];
  const all = selected?.series.points ?? [];
  const last = all.at(-1);
  const from = new Date(last?.at ?? 0);
  from.setHours(0, 0, 0, 0);
  from.setDate(from.getDate() - days + 1);
  const points = days ? all.filter((point) => point.at >= from.getTime()) : all;
  const first = points[0];
  const delta = attributionOf(points);
  return (
    <>
      <p>{t('review.snapshots')}</p>
      {result.captureFailed && <p role="alert">{t('review.captureFailed')}</p>}
      {selected && first && last ? (
        <>
          <div className="dsh-invest-asset-review-tools">
            <Picker items={options} value={selected.id} label={t('review.account')} onChange={choose} />
            {[7, 30, 0].map((n) => (
              <button className="dsh-invest-asset-review-period" key={n} type="button"
                aria-pressed={days === n} onClick={() => setDays(n)}>
                {n ? t('review.days', { n }) : t('review.all')}
              </button>
            ))}
          </div>
          <div className="dsh-invest-asset-review-line">
            <span>{t('review.equity')} · {new Date(last.at).toLocaleString(locale)}</span>
            <strong>{formatMoney(last.equity, selected.series.currency ? selected.series.currency + ' ' : '')}</strong>
          </div>
          {delta ? (
            <>
              <Trend points={points} locale={locale} t={t} />
              <dl className="dsh-invest-asset-review-metrics">
                {(['change', 'pnl', 'realized', 'open', 'residual'] as const).map((key) => (
                  <div key={key} data-metric={key}><dt>{t('review.' + key)}</dt><dd>{formatMoney(delta[key], '')}</dd></div>
                ))}
              </dl>
              <p>{t('review.attribution')}</p>
              <details>
                <summary>{t('review.daily', { n: points.length })}</summary>
                {points.slice().reverse().map((point) => (
                  <div key={point.at} className="dsh-invest-asset-review-line">
                    <time>{new Date(point.at).toLocaleString(locale)}</time>
                    <span>{formatMoney(point.equity, '')}</span>
                  </div>
                ))}
              </details>
            </>
          ) : <p>{t('review.needTwo')}</p>}
        </>
      ) : <p>{t('review.empty')}</p>}
      <Button variant="outline" onClick={retry}>{t('review.reload')}</Button>
    </>
  );
}

function Journal({ t, api, workspace, sessionId, locale }: ReviewProps) {
  const list = useExecutorSessionList({ workspace, sessionId });
  const [choice, choose] = useState('');
  const [accountId, selectAccount] = useState('');
  const [editing, setEditing] = useState(false);
  const session = list.rows.find((entry) => entry.executorSessionId === choice) ?? list.rows[0];
  const id = session?.executorSessionId;
  const snapshot = useExecutorSessionView({ sessionId: id, workspace });
  if (list.status === 'error') return <Failure t={t} retry={list.retry} />;
  if (!id) return <p role="status">{t(list.status === 'loading' ? 'asset.loading' : 'review.noSessions')}</p>;
  const view = snapshot.view?.executorSessionId === id ? snapshot.view : undefined;
  const account = view?.accounts.find((entry) => entry.accountId === accountId) ?? view?.accounts[0];
  return (
    <>
      <div className="dsh-invest-asset-review-tools">
        <Picker value={id} disabled={editing} label={t('review.session')} onChange={(next) => { choose(next); selectAccount(''); }}
          items={list.rows.map((row) => ({
            id: row.executorSessionId,
            label: [row.title || row.executorSessionId, row.mode, new Date(row.createdAt).toLocaleDateString(locale)].filter(Boolean).join(' · '),
          }))} />
        {view && account && <Picker value={account.accountId} disabled={editing} label={t('review.account')} onChange={selectAccount}
          items={view.accounts.map((a) => ({ id: a.accountId, label: [a.label || a.accountId, a.currency].filter(Boolean).join(' · ') }))} />}
      </div>
      {account && account.currency !== 'mixed' && snapshot.status === 'ready' &&
        <SessionTrend key={JSON.stringify(['trend', id, account.accountId])} session={id} account={account.accountId} t={t} locale={locale} />}
      {snapshot.stale && <p role="status">{t('review.stale')} <Button onClick={snapshot.retry}>{t('asset.retry')}</Button></p>}
      {snapshot.status === 'error' ? <Failure t={t} retry={snapshot.retry} />
        : !view ? <p>{t('asset.loading')}</p>
          : !account ? <p>{t('review.noFills')}</p>
            : <FillJournal key={JSON.stringify([id, account.accountId])} session={id}
              api={api} account={account} fills={view.fills} t={t} locale={locale} onEditing={setEditing} />}
    </>
  );
}

export function ReviewPanel(props: ReviewProps & { mode: 'history' | 'journal'; onClose(): void }) {
  const { mode, t, onClose } = props;
  return (
    <Modal open onClose={onClose} title={t('review.' + mode)} closeLabel={t('asset.live.dismiss')}
      className="dsh-invest-asset-review-modal">
      <div className="dsh-invest-asset-review">
        {!props.workspace && !props.sessionId ? <p>{t('review.noWorkspace')}</p>
          : mode === 'history' ? <History {...props} /> : <Journal {...props} />}
      </div>
    </Modal>
  );
}
