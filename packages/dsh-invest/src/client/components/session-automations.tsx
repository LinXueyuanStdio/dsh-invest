import { Button, IconChevronDownOutlineRegular, Input, Menu, Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import type { ExecutorSessionView, ExecutorView } from 'dsh-invest-executor-api';
import { createElement, useEffect, useRef, useState, type ReactElement } from 'react';
import {
  automationBudget, automationSide, isAutomationContractMarket, isAutomationMarket, isAutomationTicker,
  parseAutomationBudget, parseAutomationContract, parseAutomationPlan,
  type AutomationContract, type AutomationPlan, type AutomationStart, type AutomationView,
} from '../../shared/trading/automation.ts';
import type { AutomationPreview } from '../../shared/trading/automation-preview.ts';
import { DEFAULT_LOCALE } from '../../shared/locale.ts';
import { describeError } from '../../shared/errors.ts';
import { previewSessionAutomation, readSessionAutomations, updateSessionAutomation, type ReviewedAutomation } from '../executor-session-api.ts';
import type { Translate } from '../i18n.ts';

type MarketExecutor = ExecutorView & { marketType: string; tickers: string[] };
type Kind = AutomationPlan['kind'];
const planKinds = ['grid', 'condition', 'dca', 'twap', 'vwap'] as const;

function planOptions(t: Translate, derivative: boolean) {
  return planKinds.map(kind => ({
    id: kind, label: kind === 'dca' && derivative ? t('executor.automation.dcaContract') : t(`executor.automation.${kind}`),
  }));
}

/** 标识一次已核对的启动请求。旧浏览器和非安全上下文可能没有 randomUUID。 */
function newAutomationId(): string {
  const source = globalThis.crypto;
  if (typeof source?.randomUUID === 'function') return source.randomUUID();
  const bytes = new Uint8Array(16);
  if (typeof source?.getRandomValues === 'function') source.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index++) bytes[index] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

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

function planSummary(t: Translate, { plan, contract }: AutomationStart): string {
  if (plan.kind === 'grid') return t('executor.automation.grid.summary', { ...plan });
  const side = t(`executor.ticket.side.${contract ? automationSide(contract) : plan.kind === 'dca' ? 'buy' : plan.side}`);
  if (plan.kind === 'condition') {
    return t('executor.automation.condition.summary', { ...plan, side, direction: t(`executor.automation.${plan.direction}`) });
  }
  if (plan.kind === 'vwap') {
    return t('executor.automation.vwap.summary', {
      side, qty: plan.qty, price: plan.price, count: plan.count, minutes: plan.intervalMs / 60_000,
    });
  }
  return t('executor.automation.schedule.summary', { ...plan, seconds: plan.intervalMs / 1000, side });
}

function contractText(t: Translate, contract: AutomationContract): string {
  return [
    t(`executor.ticket.position.${contract.direction}`), contract.leverage + '×',
    t(contract.reduceOnly ? 'executor.automation.reduceOnly' : 'executor.automation.open'),
    t(`executor.ticket.side.${automationSide(contract)}`),
  ].join(' · ');
}

function strategyLabel(t: Translate, item: AutomationStart): string {
  if (item.contract && item.plan.kind === 'dca') return t('executor.automation.dcaContract');
  return t(`executor.automation.${item.plan.kind}`);
}

function PlanFacts({ t, item }: { t: Translate; item: AutomationView | ReviewedAutomation }): ReactElement {
  return <>
    {item.contract && <b>{contractText(t, item.contract)}</b>}
    <div>{planSummary(t, item)}</div>
    {item.contract && item.plan.kind === 'grid' && <div>{t('executor.automation.grid.close')}</div>}
    {item.budget !== undefined && !('reviewed' in item) && <div>{t('executor.automation.cap', { value: item.budget })}</div>}
    {'reserved' in item && item.reserved !== undefined && item.reserveCurrency &&
      <div>{t('executor.automation.held', { value: item.reserved, currency: item.reserveCurrency })}</div>}
  </>;
}

function accountText(t: Translate, executor: MarketExecutor): string {
  return [t(`executor.ticket.mode.${executor.mode}`), executor.venue, executor.marketType, executor.accountId].join(' · ');
}

function automationProblem(t: Translate, reason: string): string | undefined {
  if (reason === 'order-rejected') return t('executor.automation.rejected');
  if (reason === 'order-canceled') return t('executor.automation.canceled');
  if (reason === 'kill-switch') return t('executor.automation.halted');
  if (reason === 'automation-conflict') return t('executor.automation.conflict');
  if (reason === 'budget-exceeded') return t('executor.automation.lowBudget');
  if (reason === 'preview-changed') return t('executor.automation.changed');
  if (reason === 'preview-unavailable') return t('executor.automation.unavailable');
  if (reason === 'insufficient-capital') return t('executor.automation.error.insufficient-capital');
  if (reason === 'insufficient-position') return t('executor.automation.error.insufficient-position');
  if (reason === 'balance-unavailable') return t('executor.automation.error.balance-unavailable');
  if (reason === 'volume-unavailable') return t('executor.automation.error.volume-unavailable');
  if (reason === 'vwap-size-invalid') return t('executor.automation.error.vwap-size-invalid');
  if (reason === 'qty-step-unavailable') return t('executor.automation.error.qty-step-unavailable');
  if (reason === 'contract-size-unavailable') return t('executor.automation.error.contract-size-unavailable');
  if (reason === 'settlement-mismatch') return t('executor.automation.error.settlement-mismatch');
  if (reason === 'invalid-reduce-only') return t('executor.automation.error.invalid-reduce-only');
  if (reason === 'opposite-position') return t('executor.automation.error.opposite-position');
  if (reason === 'leverage-unavailable') return t('executor.automation.error.leverage-unavailable');
  if (reason === 'reduce-only-unavailable') return t('executor.automation.error.reduce-only-unavailable');
  if (reason === 'order-spec-invalid') return t('executor.automation.error.order-spec-invalid');
  if (reason === 'price-not-on-step') return t('executor.automation.error.price-not-on-step');
  if (reason === 'qty-not-on-step') return t('executor.automation.error.qty-not-on-step');
  if (reason === 'limit-unavailable') return t('executor.automation.error.limit-unavailable');
  return undefined;
}

function automationFailure(t: Translate, error: unknown): string {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    return automationProblem(t, error.code) ?? error.message;
  }
  return describeError(error);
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
        time: new Date(progress.lastPriceAt).toLocaleString((t.locale ?? DEFAULT_LOCALE) === 'en' ? 'en' : 'zh-CN'),
      }));
    } else if (item.status === 'running') parts.push(t('executor.automation.waiting'));
  }
  return parts.join(' · ');
}

function matchesDraft(draft: AutomationStart, preview: AutomationPreview): boolean {
  const { instrument, contract, plan } = draft;
  if (!preview || preview.accountId !== draft.accountId || preview.instrument?.venue !== instrument.venue
    || preview.instrument.market !== instrument.market || preview.instrument.ticker !== instrument.ticker
    || preview.contract?.direction !== contract?.direction || preview.contract?.leverage !== contract?.leverage
    || preview.contract?.reduceOnly !== contract?.reduceOnly || (draft.budget !== undefined && preview.budget !== draft.budget)
    || !['contract', 'coin', 'share'].includes(preview.unit) || !preview.currency || !preview.reserveCurrency
    || !Number.isFinite(preview.budget) || !Number.isFinite(preview.notional) || !Number.isFinite(preview.reserved)
    || preview.budget <= 0 || preview.notional > preview.budget * (1 + 8 * Number.EPSILON)
    || preview.notional <= 0 || preview.reserved < 0) return false;
  try {
    const checked = parseAutomationPlan(preview.plan);
    return Object.entries(plan).every(([field, value]) => Reflect.get(checked, field) === value)
      && (checked.kind !== 'vwap' || checked.slices !== undefined);
  } catch { return false; }
}

function ReviewAmounts({ t, draft }: { t: Translate; draft: ReviewedAutomation }): ReactElement {
  const preview = draft.reviewed;
  if (!preview) {
    const estimated = Number(automationBudget(draft.plan).toPrecision(12));
    return <p>{t('executor.automation.budget', { value: estimated })}</p>;
  }
  const { plan, budget, notional, reserved, currency, reserveCurrency, step, priceStep, leverageMax } = preview;
  const unit = t(`executor.ticket.unit.${preview.unit}`);
  return <>
    <dl data-auto-amounts>
      <div><dt>{t('executor.automation.notional')}</dt><dd>{notional} {currency}</dd></div>
      <div><dt>{t('executor.automation.limit')}</dt><dd>{budget} {currency}</dd></div>
      <div><dt>{t('executor.automation.funds')}</dt><dd>{reserved} {reserveCurrency}</dd></div>
    </dl>
    <p>{[
      t('executor.automation.unit', { unit }),
      step !== undefined && t('executor.automation.step', { value: step }),
      priceStep !== undefined && t('executor.automation.priceStep', { value: priceStep }),
      leverageMax !== undefined && t('executor.automation.leverageMax', { value: leverageMax }),
    ].filter(Boolean).join(' · ')}</p>
    {plan.kind === 'vwap' && plan.slices && <details>
      <summary>{t('executor.automation.slices', { count: plan.slices.length, unit })}</summary>
      <p data-auto-slices>{plan.slices.join(' · ')}</p>
    </details>}
  </>;
}

function AutomationEditor({ t, sessionId, executors, busy, start, initialKind }: {
  initialKind: Kind;
  t: Translate;
  sessionId: string;
  executors: MarketExecutor[];
  busy: boolean;
  start(command: ReviewedAutomation): void;
}): ReactElement {
  const [accountId, setAccountId] = useState(executors[0]!.accountId);
  const [selectedTicker, setSelectedTicker] = useState('');
  const [kind, setKind] = useState<Kind>(initialKind);
  const [cashSide, setCashSide] = useState<'buy' | 'sell'>('buy');
  const [position, setPosition] = useState<'long' | 'short'>('long');
  const [reduceOnly, setReduceOnly] = useState(false);
  const [direction, setDirection] = useState<'above' | 'below'>('above');
  const [review, setReview] = useState<ReviewedAutomation>();
  const [units, setUnits] = useState<Pick<AutomationPreview, 'unit' | 'currency'>>();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const executor = executors.find((entry) => entry.accountId === accountId)!;
  const live = executor.mode === 'live';
  const derivative = isAutomationContractMarket(executor.marketType);
  const canReduce = kind !== 'grid' && kind !== 'dca';
  const vwap = kind === 'vwap';
  const scheduled = kind === 'dca' || kind === 'twap';
  const field = (name: string, min = 0, max?: number, label = t(`executor.automation.${name}`)) => (
    <label data-auto-field>
      <span>{label}</span>
      <Input name={name} type="number" min={min} max={max} step={min === 1 ? 1 : 'any'} required />
    </label>
  );
  const prepare = async (form: HTMLFormElement): Promise<void> => {
    const values = new FormData(form);
    const n = (field: string): number => Number(values.get(field));
    const ticker = executor.tickers.length ? selectedTicker : String(values.get('ticker') ?? '').trim();
    const invalid = (name: string, message: string) => {
      const input = form.elements.namedItem(name);
      if (input instanceof HTMLInputElement) {
        input.focus();
        input.setCustomValidity(message);
        input.reportValidity();
        input.setCustomValidity('');
      } else form.querySelector<HTMLButtonElement>('[data-auto-ticker] button')?.focus();
      setError(message);
    };
    if (!isAutomationTicker(ticker)) return invalid('ticker', t('executor.automation.invalid'));
    if (kind === 'grid' && n('upper') <= n('lower')) return invalid('upper', t('executor.automation.upperError'));
    for (const name of ['qty', 'lower', 'threshold', 'price', 'budget']) {
      if (values.get(name) && n(name) <= 0) return invalid(name, t('executor.automation.invalid'));
    }
    const qty = n('qty');
    const price = n('price');
    const contract: AutomationContract | undefined = derivative
      ? { direction: position, reduceOnly: canReduce && reduceOnly, leverage: n('leverage') }
      : undefined;
    const side = contract ? automationSide(contract) : cashSide;
    const slices = { count: n('count'), intervalMs: n('interval') * (vwap ? 60_000 : 1000) };
    const input = kind === 'grid'
      ? { kind, qty, lower: n('lower'), upper: n('upper'), levels: n('levels'), cycles: n('cycles') }
      : kind === 'condition'
        ? { kind, qty, price, threshold: n('threshold'), direction, side }
        : { kind, qty, price, ...slices, ...(kind === 'dca' ? {} : { side }) };
    let draft: AutomationStart;
    try {
      const plan = parseAutomationPlan(input);
      parseAutomationContract(executor.marketType, plan, contract);
      const budget = parseAutomationBudget(values.get('budget') === '' ? undefined : n('budget'));
      if (derivative && budget === undefined) { setError(t('executor.automation.requiredBudget')); return; }
      if (!derivative && budget !== undefined && budget * (1 + 8 * Number.EPSILON) < automationBudget(plan)) {
        invalid('budget', t('executor.automation.lowBudget'));
        return;
      }
      setError('');
      // The reviewed request keeps its id for retries, including a dropped POST response.
      draft = {
        id: newAutomationId(), accountId, instrument: { venue: executor.venue, market: executor.marketType, ticker }, plan,
        ...(contract ? { contract } : {}), ...(budget !== undefined ? { budget } : {}),
      };
    } catch {
      setError(t('executor.automation.invalid'));
      return;
    }
    if (!derivative && !vwap) { setReview(draft); return; }
    setChecking(true);
    try {
      const { preview } = await previewSessionAutomation(sessionId, draft);
      if (!matchesDraft(draft, preview)) {
        setError(t('executor.automation.previewFailed'));
        return;
      }
      setUnits(preview);
      setReview({ ...draft, reviewed: preview });
    } catch (reason) {
      setError(t('executor.automation.failed', { error: automationFailure(t, reason) }));
    } finally { setChecking(false); }
  };
  return (
    <>
      <form hidden={review !== undefined} onSubmit={(event) => {
        event.preventDefault();
        if (!review && !checking) void prepare(event.currentTarget);
      }}>
        <fieldset disabled={checking} onInput={() => setError('')}>
          <div data-auto-fields>
            <Choice label={t('executor.automation.account')} value={accountId}
              options={executors.map((entry) => ({ id: entry.accountId, label: accountText(t, entry) }))}
              onChange={(id) => {
                setUnits(undefined); setAccountId(id); setSelectedTicker(''); setPosition('long'); setReduceOnly(false); setCashSide('buy'); setError('');
              }} />
            <div data-auto-ticker key={accountId}>
              {executor.tickers.length ? <Choice label={t('executor.automation.ticker')}
                value={selectedTicker || t('executor.automation.pick')} onChange={(value) => { setUnits(undefined); setSelectedTicker(value); }}
                options={executor.tickers.map((id) => ({ id, label: id }))} /> : <label data-auto-field>
                <span>{t('executor.automation.ticker')}</span>
                <Input name="ticker" onChange={() => setUnits(undefined)} required maxLength={100} autoComplete="off" spellCheck={false} />
              </label>}
            </div>
          </div>
          <Choice<Kind> label={t('executor.automation.kind')} value={kind}
            onChange={(value) => { setKind(value); setReduceOnly(false); setError(''); }}
            options={planOptions(t, derivative)} />
          <div data-auto-group key={kind + ':' + accountId}>
            {derivative && <div data-auto-fields>
              <Choice<'long' | 'short'> label={t('executor.automation.position')} value={position} onChange={setPosition}
                options={(['long', 'short'] as const).map((id) => ({ id, label: t(`executor.ticket.position.${id}`) }))} />
              {field('leverage', 1, 125, t('executor.ticket.leverage'))}
              {canReduce && <div data-auto-field>
                <span>{t('executor.automation.reduceOnly')}</span>
                <div><Switch label={t('executor.automation.reduceOnly')} checked={reduceOnly} onChange={setReduceOnly} /></div>
              </div>}
            </div>}
            {kind === 'grid' && <>
              <div data-auto-fields>{field('lower')}{field('upper')}</div>
              <div data-auto-fields>{field('levels', 1, 100)}{field('cycles', 1, 1000)}</div>
            </>}
            {kind === 'condition' && <>
              <Choice<'above' | 'below'> label={t('executor.automation.direction')} value={direction} onChange={setDirection}
                options={(['above', 'below'] as const).map((id) => ({ id, label: t(`executor.automation.${id}`) }))} />
              {field('threshold')}
            </>}
            {!derivative && canReduce &&
              <Choice<'buy' | 'sell'> label={t('executor.ticket.side')} value={cashSide} onChange={setCashSide}
                options={(['buy', 'sell'] as const).map((id) => ({ id, label: t(`executor.ticket.side.${id}`) }))} />}
            {kind !== 'grid' && field('price')}
            {scheduled && <div data-auto-fields>{field('count', 1, 1000)}{field('interval', 1, 31_536_000)}</div>}
            {vwap && <>
              <label data-auto-field>
                <span>{t('executor.automation.vwapCount')}</span>
                <Input name="count" type="number" min={2} max={1000} step={1} required />
              </label>
              <label data-auto-field>
                <span>{t('executor.automation.minutes')}</span>
                <Input name="interval" type="number" min={1} step={1} defaultValue={1} required />
              </label>
            </>}
            <div data-auto-fields>
              {field('qty', 0, undefined, t(vwap ? 'executor.automation.totalQty' : 'executor.automation.qty') + (units ? ' · ' + t(`executor.ticket.unit.${units.unit}`) : ''))}
              <label data-auto-field>
                <span>{t(derivative ? 'executor.automation.requiredBudget' : 'executor.automation.optionalBudget')}{units && ' · ' + units.currency}</span>
                <Input name="budget" type="number" min={0} step="any" required={derivative} />
              </label>
            </div>
            {!units && <small>{t('executor.automation.checkUnit')}</small>}
          </div>
          <p>{kind === 'grid' && derivative ? t('executor.automation.grid.contract') :
            t(`executor.automation.${scheduled ? 'schedule' : kind}.help`)}</p>
          <p>{t(derivative ? 'executor.automation.contractBudget' : 'executor.automation.cashBudget')}</p>
          <p>{t('executor.automation.scope')}</p>
          {error && <p role="alert">{error}</p>}
          <Button size="sm" type="submit" variant="outline" disabled={busy || checking}>
            {t(checking ? 'executor.automation.checking' : 'executor.automation.review')}
          </Button>
        </fieldset>
      </form>
      {review && <div data-auto-review>
        <b data-auto-mode={executor.mode}>{accountText(t, executor)}</b>
        <b>{review.instrument.ticker} · {strategyLabel(t, review)}</b>
        <PlanFacts t={t} item={review} />
        <ReviewAmounts t={t} draft={review} />
        <p>{t('executor.automation.scope')}</p>
        <p>{t('executor.automation.stopHint')}</p>
        <div data-auto-confirm>
          {derivative && <p data-auto-warning>{t('executor.automation.contractRisk')}</p>}
          {live && <p data-auto-warning>{t('executor.automation.liveRisk')}</p>}
          <div data-auto-row>
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setReview(undefined)}>
              {t('executor.automation.edit')}
            </Button>
            <Button type="button" size="sm" variant="primary" data-auto-start disabled={busy}
              onClick={() => start(live ? { ...review, confirmLive: true } : review)}>
              {t(live ? 'executor.automation.startLive' : 'executor.automation.start')}
            </Button>
          </div>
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
  const [editing, setEditing] = useState<Kind>();
  const plans = useRef<HTMLElement>(null);
  useEffect(() => {
    if (editing) plans.current?.scrollIntoView?.({ block: 'start' });
  }, [editing]);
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
        }
      } catch (error) {
        if (!closed) setReadError(describeError(error));
      } finally {
        // 聊天和其他页面也能启动策略。空表、终态和暂时断线都不能中断刷新。
        if (!closed) timer = setTimeout(() => void read(), 5000);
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
      if (command.action === 'start') setEditing(undefined);
    } catch (error) {
      setWriteError(automationFailure(t, error));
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
        <b>{item.instrument.ticker} · {strategyLabel(t, item)}</b>
        <span>{t(`executor.automation.${item.status}`)}</span>
        {item.status === 'running' &&
          <Button type="button" variant="outline" size="sm" disabled={busy}
            onClick={() => void submit({ action: 'stop', id: item.id })}>{t('executor.automation.stop')}</Button>}
      </div>
      <div>{progressText(t, item)}</div>
      <details><summary>{t('executor.automation.details')}</summary>
        <div>{accountText(t, executors.find((executor) => executor.accountId === item.accountId)!)}</div>
        <PlanFacts t={t} item={item} />
      </details>
      {item.reason && <div data-auto-warning>{automationProblem(t, item.reason) ??
        t('executor.automation.checkOrders', { reason: item.reason })} {t('executor.automation.next')}</div>}
    </div>
  );

  return (
    <section ref={plans} className="dsh-invest-executor-session-automation" data-automation aria-busy={busy}>
      <div data-auto-row>
        <b>{t('executor.automation.title')}</b>
        {items && <span data-auto-count="running">{t('executor.automation.activePlans', {
          count: active.filter(item => item.status === 'running').length,
        })}</span>}
        {active.some(item => item.status === 'blocked') && <span data-auto-count="blocked">{t('executor.automation.blockedPlans', {
          count: active.filter(item => item.status === 'blocked').length,
        })}</span>}
        <Button type="button" size="sm" disabled={busy} onClick={() => setAttempt((n) => n + 1)}>{t('executor.automation.refresh')}</Button>
        <Button type="button" size="sm" variant="outline" disabled={busy || items === undefined}
          aria-expanded={!!editing} onClick={() => { setEditing(editing ? undefined : 'grid'); setWriteError(''); }}>
          {editing ? t('close') : t('executor.automation.new')}
        </Button>
      </div>
      {!editing && items && !active.length && !readError && <div data-auto-presets="">
        <p>{t('executor.automation.empty')}</p>
        {planOptions(t, isAutomationContractMarket(executors[0]!.marketType)).map(option => (
          <Button key={option.id} type="button" variant="outline" size="sm" disabled={busy}
            onClick={() => { setEditing(option.id); setWriteError(''); }}>{option.label}</Button>
        ))}
      </div>}
      {editing && <AutomationEditor initialKind={editing} t={t} sessionId={sessionId} executors={executors} busy={busy}
        start={(command) => void submit({ action: 'start', ...command })} />}
      {(writeError || readError) && <p role="alert">{t('executor.automation.failed', { error: writeError || readError })}</p>}
      {active.length > 0 && <div data-auto-warning>{t('executor.automation.stopHint')}</div>}
      {active.map(row)}
      {past.length > 0 && <details>
        <summary>{t('executor.automation.history', { count: past.length })}</summary>
        {past.map(row)}
      </details>}
    </section>
  );
}
