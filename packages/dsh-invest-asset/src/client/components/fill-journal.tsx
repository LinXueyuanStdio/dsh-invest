import { useEffect, useState } from 'react';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import type { AccountView, FillView } from 'dsh-invest-executor-api';
import { formatMoney } from '../format.ts';
import { tagsOf, type JournalNote } from '../../shared/review.ts';
import type { Translate } from '../i18n.ts';
import type { ReviewApi } from '../review-api.ts';

interface JournalProps {
  api: ReviewApi;
  session: string;
  account: AccountView;
  fills: readonly FillView[];
  t: Translate;
  locale: string;
  onEditing(value: boolean): void;
}

function localDay(time: number) {
  const date = new Date(time);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

function NoteForm({ t, note, save, cancel }: {
  t: Translate;
  note: JournalNote;
  save(next: JournalNote): Promise<void>;
  cancel(): void;
}) {
  const [text, setText] = useState(note.text);
  const [tags, setTags] = useState(note.tags.join(', '));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function submit() {
    if (pending) return;
    const next = tagsOf(tags);
    if (next.length > 20 || next.some((tag) => tag.length > 40)) {
      setError('review.invalidTags');
      return;
    }
    setPending(true);
    setError('');
    try {
      await save({ id: note.id, text: text.trim(), tags: next });
    } catch {
      setError('review.saveFailed');
      setPending(false);
    }
  }
  return (
    <form className="dsh-invest-asset-review-form" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <textarea rows={3} disabled={pending} value={text} maxLength={4000} onChange={(e) => setText(e.target.value)}
        aria-label={t('review.note')} placeholder={t('review.prompt')} />
      <input disabled={pending} value={tags} onChange={(e) => setTags(e.target.value)}
        aria-label={t('review.tags')} placeholder={t('review.tags')} />
      {error && <span role="alert">{t(error)}</span>}
      <div className="dsh-invest-asset-review-tools">
        <Button type="submit" variant="primary" disabled={pending}>{t('review.save')}</Button>
        <Button type="button" variant="outline" disabled={pending} onClick={cancel}>{t('review.cancel')}</Button>
        {(note.text || note.tags.length > 0) && <small>{t('review.remove')}</small>}
      </div>
    </form>
  );
}

const PAGE = 50;

export function FillJournal({ api, session, account, fills, t, locale, onEditing }: JournalProps) {
  const [notes, setNotes] = useState<Map<string, JournalNote>>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [editing, setEditing] = useState('');
  const edit = (id: string) => { setEditing(id); onEditing(Boolean(id)); };
  const [text, search] = useState('');
  const [day, selectDay] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const { accountId } = account;
  const money = (value: string | null | undefined) => value?.trim() && Number.isFinite(Number(value))
    ? formatMoney(Number(value), account.currency && account.currency !== 'mixed' ? account.currency + ' ' : '')
    : '—';
  useEffect(() => () => { onEditing(false); }, [onEditing]);
  useEffect(() => {
    let active = true;
    setError(false);
    setNotes(undefined);
    void api.notes(session, accountId).then((rows) => {
      if (active) setNotes(new Map(rows.map((row) => [row.id, row])));
    }, () => {
      if (active) setError(true);
    });
    return () => { active = false; };
  }, [api, session, accountId, attempt]);

  async function save(next: JournalNote) {
    await api.write(session, accountId, next);
    setNotes((previous) => {
      const updated = new Map(previous);
      if (next.text || next.tags.length) updated.set(next.id, next);
      else updated.delete(next.id);
      return updated;
    });
    edit('');
  }
  const needle = text.trim().toLowerCase();
  const rows = fills.flatMap((fill) => {
    if (fill.accountId !== accountId || (day && (!fill.time || localDay(fill.time) !== day))) return [];
    const id = JSON.stringify([fill.executorId, fill.fillId]);
    const note = notes?.get(id);
    const symbol = fill.instrument ? [fill.instrument.venue, fill.instrument.market, fill.instrument.ticker].filter(Boolean).join(' · ') : '';
    if (needle && ![symbol, fill.fillId, note?.text, ...(note?.tags ?? [])].join(' ').toLowerCase().includes(needle)) return [];
    return [{ fill, id, symbol, note }];
  }).sort((a, b) => (b.fill.time ?? 0) - (a.fill.time ?? 0) || (b.fill.seq ?? 0) - (a.fill.seq ?? 0));

  return (
    <>
      <dl className="dsh-invest-asset-review-metrics">
        <div><dt>{t('review.equity')}</dt><dd>{money(account.equity)}</dd></div>
        <div><dt>{t('review.booked')}</dt><dd>{money(account.realizedPnl)}</dd></div>
        <div><dt>{t('review.floating')}</dt><dd>{money(account.unrealizedPnl)}</dd></div>
      </dl>
      <div className="dsh-invest-asset-review-tools">
        <input type="search" disabled={!!editing} aria-label={t('review.search')} placeholder={t('review.search')} value={text}
          onChange={(e) => { search(e.target.value); setLimit(PAGE); }} />
        <input type="date" disabled={!!editing} aria-label={t('review.date')} value={day}
          onChange={(e) => { selectDay(e.target.value); setLimit(PAGE); }} />
        {(text || day) && <Button disabled={!!editing} onClick={() => { search(''); selectDay(''); setLimit(PAGE); }}>{t('review.reset')}</Button>}
      </div>
      <p>{t('review.counts', {
        n: rows.length, buy: rows.filter((r) => r.fill.side === 'buy').length,
        sell: rows.filter((r) => r.fill.side === 'sell').length,
        noted: notes ? rows.filter((r) => r.note).length : '—',
      })}</p>
      {error && <p role="alert">{t('review.notesFailed')} <Button onClick={() => setAttempt(attempt + 1)}>{t('asset.retry')}</Button></p>}
      {!rows.length && <p>{t('review.noFills')}</p>}
      {rows.filter((row, i) => i < limit || row.id === editing).map(({ fill, id, symbol, note }) => (
        <article key={id} className="dsh-invest-asset-review-fill">
          <div className="dsh-invest-asset-review-line">
            <strong title={symbol}>{fill.instrument?.ticker || fill.fillId}</strong>
            <small>{[fill.instrument?.venue, fill.instrument?.market].filter(Boolean).join(' · ')}</small>
            <time>{fill.time ? new Date(fill.time).toLocaleString(locale) : '—'}</time>
          </div>
          <div className="dsh-invest-asset-review-line">
            <span><strong>{fill.side ? t('review.' + fill.side) : '—'} {fill.qty}</strong> × {fill.price}
              {fill.fee !== undefined && ' · ' + t('review.fee') + ' ' + fill.fee}</span>
            {notes && editing !== id &&
              <Button variant="outline" disabled={!!editing} onClick={() => edit(id)}>{t(note ? 'review.edit' : 'review.add')}</Button>}
          </div>
          {editing === id
            ? <NoteForm t={t} note={note ?? { id, text: '', tags: [] }} save={save} cancel={() => edit('')} />
            : note && (
              <>
                <div className="dsh-invest-asset-review-note">{note.text}</div>
                <div className="dsh-invest-asset-review-tools">
                  {note.tags.map((tag) => <button key={tag} type="button" className="dsh-invest-asset-review-period"
                    disabled={!!editing} aria-pressed={tag === text} onClick={() => { search(text === tag ? '' : tag); setLimit(PAGE); }}>#{tag}</button>)}
                </div>
              </>
            )}
        </article>
      ))}
      {limit < rows.length && <Button onClick={() => setLimit(limit + PAGE)}>{t('review.more')}</Button>}
    </>
  );
}
