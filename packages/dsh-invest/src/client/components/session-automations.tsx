import { Button, IconChevronDownOutlineRegular, Input, Menu } from '@deepseek-ai/dsh-client-ui-primitives';
import type { ExecutorSessionView, ExecutorView } from 'dsh-invest-executor-api';
import { createElement, useEffect, useRef, useState, type ReactElement } from 'react';
import {
  automationBudget, isAutomationMarket, isAutomationTicker, parseAutomationPlan,
  type AutomationPlan, type AutomationStart, type AutomationView,
} from '../../shared/trading/automation.ts';
import { describeError } from '../../shared/errors.ts';
import { readSessionAutomations, updateSessionAutomation } from '../executor-session-api.ts';
import type { Translate } from '../i18n.ts';

type MarketExecutor = ExecutorView & { marketType: string; tickers: string[] };
type Kind = AutomationPlan['kind'];

function Choice<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: { id: T; label: string }[];
  onChange(value: T): void;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const text = options.find((option) => option.id === value)?.label ?? value;
  return (
    <div data-auto-field>
      <span>{label}</span>
      <Menu portal open={open} items={options} selectedId={value} onClose={() => setOpen(false)}
        onSelect={(id) => {
          setOpen(false);
          const selected = options.find((option) => option.id === id);
          if (selected !== undefined) onChange(selected.id);
        }}
        anchor={<Button type="button" variant="outline" size="sm" aria-haspopup="menu" aria-expanded={open}
          aria-label={label + ' · ' + text} onClick={() => setOpen(!open)}>
          <span>{text}</span>{createElement(IconChevronDownOutlineRegular, { size: 12 })}
        </Button>} />
    </div>
  );
}

function planSummary(t: Translate, plan: AutomationPlan): string {
  if (plan.kind === 'grid') return t('executor.automation.grid.summary', { ...plan });
  const side = t(`executor.ticket.side.${plan.kind === 'dca' ? 'buy' : plan.side}`);
  if (plan.kind === 'condition') {
    return t('executor.automation.condition.summary', { ...plan, side, direction: t(`executor.automation.${plan.direction}`) });
  }
  return t('executor.automation.schedule.summary', { ...plan, seconds: plan.intervalMs / 1000, side });
}

function accountText(t: Translate, executor: MarketExecutor): string {
  return [t(`executor.ticket.mode.${executor.mode}`), executor.venue, executor.marketType, executor.accountId].join(' · ');
}

function blockedReason(t: Translate, reason: string): string {
  if (reason === 'order-rejected') return t('executor.automation.rejected');
  if (reason === 'order-canceled') return t('executor.automation.canceled');
  if (reason === 'kill-switch') return t('executor.automation.halted');
  return t('executor.automation.checkOrders', { reason });
}

function progressText(t: Translate, item: AutomationView): string {
  const progress = item.progress;
  const parts: string[] = [];
  if (progress) {
    parts.push(t('executor.automation.filled', { count: progress.filled }));
    if (item.status === 'running') parts.push(t('executor.automation.pending', { count: progress.pending }));
  }
  if (item.plan.kind === 'condition') {
    if (progress?.lastPrice !== undefined && progress.lastPriceAt !== undefined) {
      parts.push(t('executor.automation.lastPrice', {
        price: progress.lastPrice,
        time: new Date(progress.lastPriceAt).toLocaleString(t.locale === 'en' ? 'en' : 'zh-CN'),
      }));
    } else if (item.status === 'running') parts.push(t('executor.automation.waiting'));
  }
  return parts.join(' · ');
}

function AutomationEditor({ t, executors, busy, start }: {
  t: Translate;
  executors: MarketExecutor[];
  busy: boolean;
  start(command: AutomationStart): void;
}): ReactElement {
  const [accountId, setAccountId] = useState(executors[0]!.accountId);
  const [selectedTicker, setSelectedTicker] = useState('');
  const [kind, setKind] = useState<Kind>('grid');
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [direction, setDirection] = useState<'above' | 'below'>('above');
  const [review, setReview] = useState<AutomationStart>();
  const [invalid, setInvalid] = useState(false);
  const executor = executors.find((entry) => entry.accountId === accountId)!;
  const live = executor.mode === 'live';
  const scheduled = kind === 'dca' || kind === 'twap';
  const field = (name: string, min = 0, max?: number) => (
    <label data-auto-field>
      <span>{t(`executor.automation.${name}`)}</span>
      <Input name={name} type="number" min={min} max={max} step={min === 1 ? 1 : 'any'} required />
    </label>
  );
  const prepare = (form: HTMLFormElement): void => {
    const values = new FormData(form);
    const n = (field: string): number => Number(values.get(field));
    const ticker = executor.tickers.length ? selectedTicker : String(values.get('ticker') ?? '').trim();
    const qty = n('qty');
    const price = n('price');
    const slices = { count: n('count'), intervalMs: n('interval') * 1000 };
    const input = kind === 'grid'
      ? { kind, qty, lower: n('lower'), upper: n('upper'), levels: n('levels'), cycles: n('cycles') }
      : kind === 'condition'
        ? { kind, qty, price, threshold: n('threshold'), direction, side }
        : { kind, qty, price, ...slices, ...(kind === 'twap' ? { side } : {}) };
    try {
      const plan = parseAutomationPlan(input);
      if (!isAutomationTicker(ticker)) { setInvalid(true); return; }
      setInvalid(false);
      // The reviewed request keeps its id for retries, including a dropped POST response.
      setReview({ id: crypto.randomUUID(), accountId, instrument: { venue: executor.venue, market: executor.marketType, ticker }, plan });
    } catch {
      setInvalid(true);
    }
  };
  return (
    <>
      <form hidden={review !== undefined} onSubmit={(event) => {
        event.preventDefault();
        if (!review) prepare(event.currentTarget);
      }}>
        <Choice label={t('executor.automation.account')} value={accountId}
          options={executors.map((entry) => ({ id: entry.accountId, label: accountText(t, entry) }))}
          onChange={(id) => { setAccountId(id); setSelectedTicker(''); }} />
        <div data-auto-fields key={accountId}>
          <Choice<Kind> label={t('executor.automation.kind')} value={kind} onChange={setKind}
            options={(['grid', 'condition', 'dca', 'twap'] as const).map((id) => ({ id, label: t(`executor.automation.${id}`) }))} />
          {executor.tickers.length ? <Choice label={t('executor.automation.ticker')}
            value={selectedTicker || t('executor.automation.pick')} onChange={setSelectedTicker}
            options={executor.tickers.map((id) => ({ id, label: id }))} /> : <label data-auto-field>
            <span>{t('executor.automation.ticker')}</span>
            <Input name="ticker" required maxLength={100} autoComplete="off" spellCheck={false} />
          </label>}
        </div>
        <div data-auto-fields key={kind + ':' + accountId}>
          {kind === 'grid' && <>{field('lower')}{field('upper')}{field('levels', 1, 100)}{field('cycles', 1, 1000)}</>}
          {kind === 'condition' && <>
            <Choice<'above' | 'below'> label={t('executor.automation.direction')} value={direction} onChange={setDirection}
              options={(['above', 'below'] as const).map((id) => ({ id, label: t(`executor.automation.${id}`) }))} />
            {field('threshold')}
          </>}
          {(kind === 'condition' || kind === 'twap') &&
            <Choice<'buy' | 'sell'> label={t('executor.ticket.side')} value={side} onChange={setSide}
              options={(['buy', 'sell'] as const).map((id) => ({ id, label: t(`executor.ticket.side.${id}`) }))} />}
          {field('qty')}
          {kind !== 'grid' && field('price')}
          {scheduled && <>{field('count', 1, 1000)}{field('interval', 1, 31_536_000)}</>}
        </div>
        <p>{t(`executor.automation.${scheduled ? 'schedule' : kind}.help`)}</p>
        <p>{t('executor.automation.scope')}</p>
        {invalid && <p role="alert">{t('executor.automation.invalid')}</p>}
        <Button size="sm" type="submit" variant="outline" disabled={busy}>{t('executor.automation.review')}</Button>
      </form>
      {review && <div data-auto-review>
        <b>{t(`executor.automation.${review.plan.kind}`)} · {review.instrument.ticker}</b>
        <div>{accountText(t, executor)}</div>
        <p>{planSummary(t, review.plan)}</p>
        <p>{t('executor.automation.budget', { value: Number(automationBudget(review.plan).toPrecision(12)) })}</p>
        {live && <p data-auto-warning>{t('executor.automation.liveRisk')}</p>}
        <p>{t('executor.automation.scope')}</p>
        <p>{t('executor.automation.stopHint')}</p>
        <div data-auto-row>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setReview(undefined)}>
            {t('executor.automation.edit')}
          </Button>
          <Button type="button" size="sm" variant="primary" disabled={busy}
            onClick={() => start(live ? { ...review, confirmLive: true } : review)}>
            {t(live ? 'executor.automation.startLive' : 'executor.automation.start')}
          </Button>
        </div>
      </div>}
    </>
  );
}

/** Keep drafts scoped to the same account, execution session and workspace. */
export function SessionAutomations({ t, view, selectedAccountIds }: {
  t: Translate;
  view: Pick<ExecutorSessionView, 'executorSessionId' | 'executors' | 'accounts' | 'status'>;
  selectedAccountIds: readonly string[];
}): ReactElement | null {
  if (view.status !== 'running') return null;
  const executors = view.executors.flatMap((entry): MarketExecutor[] => {
    const { marketType, accountId } = entry;
    if (entry.mode === 'backtest' || !marketType || !isAutomationMarket(marketType)
      || (selectedAccountIds.length && !selectedAccountIds.includes(accountId))) return [];
    const account = view.accounts.find((item) => item.accountId === accountId && item.executorId === entry.executorId);
    if (!account || account.mode !== entry.mode) return [];
    const scoped = account.instruments ?? [];
    const tickers = scoped.filter((item) => item.venue === entry.venue && (!item.market || item.market === marketType))
      .map((item) => item.ticker);
    return scoped.length && !tickers.length ? [] : [{ ...entry, marketType, tickers }];
  });
  if (!executors.length) return null;
  const identity = JSON.stringify(executors.map(({ accountId, executorId, mode, marketType, venue, tickers }) =>
    [accountId, executorId, mode, marketType, venue, tickers]));
  return <StrategyList key={view.executorSessionId + ':' + identity} t={t} executors={executors} sessionId={view.executorSessionId} />;
}

function StrategyList({ t, executors, sessionId }: {
  t: Translate;
  executors: MarketExecutor[];
  sessionId: string;
}): ReactElement {
  const [items, setItems] = useState<AutomationView[]>();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [readError, setReadError] = useState('');
  const [writeError, setWriteError] = useState('');
  const writing = useRef(false);
  useEffect(() => {
    if (busy) return;
    let closed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      try {
        const result = await readSessionAutomations(sessionId);
        if (!closed) {
          setItems(result.items);
          setReadError('');
          if (result.items.some((item) => item.status === 'running')) timer = setTimeout(() => void read(), 5000);
        }
      } catch (error) {
        if (!closed) setReadError(describeError(error));
      }
    };
    void read();
    return () => { closed = true; clearTimeout(timer); };
  }, [sessionId, busy, attempt]);

  const submit = async (command: Parameters<typeof updateSessionAutomation>[1]) => {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setWriteError('');
    try {
      const { item } = await updateSessionAutomation(sessionId, command);
      setItems((old) => [item, ...(old ?? []).filter((row) => row.id !== item.id)]);
      if (command.action === 'start') setEditing(false);
    } catch (error) {
      const detail = describeError(error);
      setWriteError(detail.includes('automation-conflict') ? t('executor.automation.conflict') : detail);
    } finally {
      writing.current = false;
      setBusy(false);
      setAttempt((n) => n + 1);
    }
  };

  const visible = (items ?? []).filter((item) => executors.some((entry) => entry.accountId === item.accountId));
  const active = visible.filter((item) => item.status === 'running' || item.status === 'blocked');
  const past = visible.filter((item) => item.status === 'completed' || item.status === 'stopped');
  const row = (item: AutomationView) => (
    <div key={item.id} data-auto-item={item.status}>
      <div data-auto-row>
        <b>{item.instrument.ticker} · {t(`executor.automation.${item.plan.kind}`)}</b>
        <span>{t(`executor.automation.${item.status}`)}</span>
        {item.status === 'running' &&
          <Button type="button" variant="outline" size="sm" disabled={busy}
            onClick={() => void submit({ action: 'stop', id: item.id })}>{t('executor.automation.stop')}</Button>}
      </div>
      <div>{accountText(t, executors.find((executor) => executor.accountId === item.accountId)!)}</div>
      <div>{planSummary(t, item.plan)}</div>
      <div>{progressText(t, item)}</div>
      {item.reason && <div data-auto-warning>{blockedReason(t, item.reason)}</div>}
    </div>
  );

  return (
    <section className="dsh-invest-executor-session-automation" data-automation aria-busy={busy}>
      <div data-auto-row>
        <b>{t('executor.automation.title')}</b>
        <Button type="button" size="sm" disabled={busy} onClick={() => setAttempt((n) => n + 1)}>{t('executor.automation.refresh')}</Button>
        <Button type="button" size="sm" variant="outline" disabled={busy || items === undefined}
          aria-expanded={editing} onClick={() => { setEditing(!editing); setWriteError(''); }}>
          {editing ? t('close') : t('executor.automation.new')}
        </Button>
      </div>
      {editing && <AutomationEditor t={t} executors={executors} busy={busy}
        start={(command) => void submit({ action: 'start', ...command })} />}
      {(writeError || readError) && <p role="alert">{t('executor.automation.failed', { error: writeError || readError })}</p>}
      {active.length > 0 && <div data-auto-warning>{t('executor.automation.stopHint')}</div>}
      {active.map(row)}
      {past.length > 0 && <details>
        <summary>{t('executor.automation.history', { count: past.length })}</summary>
        {past.map(row)}
      </details>}
      {!editing && items !== undefined && visible.length === 0 && !readError && <span>{t('executor.automation.empty')}</span>}
    </section>
  );
}
