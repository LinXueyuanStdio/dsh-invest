import type {
  AccountView, ActionCall, ActionView, ExecutorSessionView, ExecutorView, OrderForm,
  OrderFormPreview, OrderFormPreviewRequest, PositionView,
} from 'dsh-invest-executor-api';
import {
  OrderFormTicket, createOrderFormDraft, orderFormEntries, orderFormEntryOf, TicketHeader,
  type OrderFormDraft, type SymbolIdentityOf,
} from 'dsh-invest-executor-ticket';
import {
  resolveExecutorUi,
  type OrderBookLevel, type TicketFundingRate, type TicketMarkPrice, type TicketTicker,
} from 'dsh-invest-executor-ui';
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import type { Translate } from './i18n.ts';

export interface OrderFormInstrumentRow {
  readonly symbol: string;
  readonly label?: string;
  readonly instrumentRef?: { readonly venue: string; readonly ticker: string; readonly market?: string };
}

/** 与 views.tsx 的 TicketSeed 同形；这里只取 OrderFormFor 用到的字段。 */
export interface OrderFormSeed {
  readonly executorId: string;
  readonly instrument: string;
  readonly side: 'buy' | 'sell';
  readonly type: 'limit' | 'market';
  readonly qty: string;
  readonly price?: string;
  readonly reduceOnly?: boolean;
  readonly tpSlOpen?: boolean;
  readonly amendClientOrderId?: string;
  readonly nonce: number;
}

type FormLoadState =
  | { readonly status: 'loading' }
  | { readonly status: 'failed' }
  | { readonly status: 'not-covered' }
  | { readonly status: 'none' }
  | { readonly status: 'ready'; readonly ticker: string; readonly form: OrderForm };

function cacheKeyOf(sessionId: string | undefined, accountId: string, ticker: string): string {
  return `${sessionId ?? ''}\u0000${accountId}\u0000${ticker}`;
}

function isNotCovered(error: unknown): boolean {
  if (error !== null && typeof error === 'object' && (error as { code?: unknown }).code === 'not-covered') return true;
  const message = error instanceof Error ? error.message : String(error);
  return /(?:^|[:\s])not-covered(?:$|[:\s])/.test(message);
}

function nextActionId(): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  return uuid ?? `ui-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * 改单票据提交成 `order.modify`：只带改单能改的字段，方向/类型/标的由目标订单决定。
 * `timeInForce` / `postOnly` 不在改单动作里（各交易所的 amend 支持不一）。
 */
function amendIntentOf(
  clientOrderId: string,
  args: Readonly<Record<string, unknown>>,
): { readonly actionName: string; readonly args: Readonly<Record<string, unknown>> } {
  const next: Record<string, unknown> = { clientOrderId };
  for (const key of ['qty', 'price', 'stopPrice'] as const) {
    const value = args[key];
    if (typeof value === 'string' || typeof value === 'number') next[key] = value;
  }
  return { actionName: 'order.modify', args: next };
}

/** 把字符串标的补成结构化身份：venue / market 来自会话账户与执行器，不从 ticker 拆。 */
function structuredArgsOf(args: Readonly<Record<string, unknown>>, executor: ExecutorView): Readonly<Record<string, unknown>> {
  const raw = args['instrument'];
  if (typeof raw !== 'string' || raw === '') return args;
  return {
    ...args,
    instrument: {
      venue: executor.venue,
      ticker: raw,
      ...(executor.marketType === undefined || executor.marketType === '' ? {} : { market: executor.marketType }),
    },
  };
}

export interface OrderFormForProps {
  readonly t: Translate;
  readonly view: ExecutorSessionView;
  readonly sessionId?: string;
  readonly executor: ExecutorView;
  readonly account: AccountView;
  readonly action: ActionView;
  readonly instruments: readonly OrderFormInstrumentRow[];
  readonly positions: readonly PositionView[];
  readonly seed?: OrderFormSeed;
  onSubmitTicket(call: ActionCall): void;
  readonly loadOrderForm?: (accountId: string, ticker: string) => Promise<OrderForm | null>;
  readonly loadOrderPreview?: (request: OrderFormPreviewRequest) => Promise<OrderFormPreview | null>;
  readonly pickSymbol?: (venue: string, current: string, kind: string) => Promise<string | undefined>;
  readonly loadBook?: (venue: string, instrument: string, market: string) => Promise<readonly OrderBookLevel[]>;
  readonly subscribeBook?: (venue: string, instrument: string, market: string, onLevels: (levels: readonly OrderBookLevel[]) => void) => () => void;
  readonly subscribeTicker?: (venue: string, instrument: string, market: string, onTick: (tick: TicketTicker) => void) => () => void;
  readonly subscribeMarkPrice?: (venue: string, instrument: string, market: string, onPrice: (price: TicketMarkPrice) => void) => () => void;
  readonly subscribeFundingRate?: (venue: string, instrument: string, market: string, onRate: (rate: TicketFundingRate) => void) => () => void;
  readonly onInstrumentChange?: (instrument: string) => void;
  readonly onOpenInstrument?: (instrument: string) => void;
  /** 退出改单态，回到挂单列表。 */
  readonly onCancelAmend?: () => void;
}

function OrderFormStatus(props: {
  readonly t: Translate;
  readonly state: 'loading' | 'failed' | 'none' | 'not-covered';
  readonly executor: ExecutorView;
  readonly instruments: readonly OrderFormInstrumentRow[];
  readonly symbolIdentity?: SymbolIdentityOf;
  readonly ticker: string;
  onTickerChange(next: string): void;
  readonly onPickSymbol?: (current: string) => Promise<string | undefined>;
  readonly onRetry?: () => void;
  readonly onOpenInstrument?: (instrument: string) => void;
}): ReactElement {
  const { t, state, ticker } = props;
  const message = state === 'loading'
    ? t('executor.ticket.form.loading')
    : state === 'failed'
      ? t('executor.ticket.form.failed')
      : state === 'none'
        ? t('executor.ticket.form.noForm')
        : t('executor.ticket.form.notCovered');
  return (
    <div className="dsh-invest-ticket" data-ticket data-ticket-form-state={state}>
      <TicketHeader t={t} source={props} instrument={ticker} onInstrument={props.onTickerChange} />
      <form className="dsh-invest-ticket-form" onSubmit={(event) => { event.preventDefault(); }}>
        <p className="dsh-invest-ticket-error" data-ticket-form-message role="status">{message}</p>
        {state === 'failed' && props.onRetry !== undefined ? (
          <button className="dsh-invest-ticket-submit" type="button" data-ticket-form-retry onClick={props.onRetry}>
            {t('executor.ticket.form.retry')}
          </button>
        ) : null}
      </form>
    </div>
  );
}

/**
 * 读取执行器表单。标的切换完成后再挂载独立的新草稿。
 *
 * 合约档位与持仓杠杆会变，切回合约时重新读取。其余表单按账户和标的缓存；`not-covered`
 * 是终态，网络错误可重试。
 */
export function OrderFormFor(props: OrderFormForProps): ReactElement {
  const { t, executor, account, action, instruments } = props;
  const executorUi = resolveExecutorUi(executor.pluginId, action.kind);
  const seededTicker = props.seed !== undefined
    && (instruments.length === 0 || instruments.some((instrument) => instrument.symbol === props.seed!.instrument))
    ? props.seed.instrument
    : undefined;
  const initialTicker = seededTicker ?? instruments[0]?.symbol ?? props.seed?.instrument ?? '';
  const formCacheRef = useRef<Map<string, OrderForm | null>>(new Map());
  const [ticker, setTicker] = useState(initialTicker);
  const [formState, setFormState] = useState<FormLoadState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const loadOrderFormRef = useRef(props.loadOrderForm);
  useEffect(() => { loadOrderFormRef.current = props.loadOrderForm; }, [props.loadOrderForm]);

  const onInstrumentChangeRef = useRef(props.onInstrumentChange);
  useEffect(() => { onInstrumentChangeRef.current = props.onInstrumentChange; }, [props.onInstrumentChange]);
  useEffect(() => {
    if (ticker !== '') onInstrumentChangeRef.current?.(ticker);
  }, [ticker]);

  useEffect(() => {
    if (ticker === '' && instruments[0]?.symbol !== undefined) setTicker(instruments[0].symbol);
  }, [ticker, instruments]);

  useEffect(() => {
    if (ticker === '') {
      setFormState({ status: 'loading' });
      return undefined;
    }
    const key = cacheKeyOf(props.sessionId, account.accountId, ticker);
    if (formCacheRef.current.has(key)) return;
    const loader = loadOrderFormRef.current;
    if (loader === undefined) {
      setFormState({ status: 'failed' });
      return undefined;
    }
    let alive = true;
    void loader(account.accountId, ticker)
      .then((form) => {
        if (!alive) return;
        if (form !== undefined && !form?.leverage) formCacheRef.current.set(key, form);
        setFormState(form === null ? { status: 'none' } : form === undefined ? { status: 'failed' } : { status: 'ready', ticker, form });
      })
      .catch((error: unknown) => {
        if (!alive) return;
        setFormState(isNotCovered(error) ? { status: 'not-covered' } : { status: 'failed' });
      });
    return () => { alive = false; };
  }, [props.sessionId, account.accountId, ticker, attempt]);

  function applyTicker(next: string): void {
    if (props.seed?.amendClientOrderId !== undefined || next === ticker) return;
    const cached = formCacheRef.current.get(cacheKeyOf(props.sessionId, account.accountId, next));
    setTicker(next);
    setAttempt(0);
    // 命中缓存直接换票。请求期间保留上一张票的排版，锁住操作，避免 dock 收起再展开。
    if (cached !== undefined) setFormState(cached === null ? { status: 'none' } : { status: 'ready', ticker: next, form: cached });
    else if (formState.status !== 'ready') setFormState({ status: 'loading' });
  }

  if (formState.status !== 'ready') {
    const state = formState.status;
    return (
      <OrderFormStatus
        t={t}
        state={state}
        executor={executor}
        instruments={instruments}
        {...(executorUi.symbolIdentity === undefined ? {} : { symbolIdentity: executorUi.symbolIdentity })}
        ticker={ticker}
        onTickerChange={applyTicker}
        {...(props.pickSymbol === undefined ? {} : { onPickSymbol: (current: string) => props.pickSymbol!(executor.pluginId, current, action.kind) })}
        {...(state === 'failed' ? { onRetry: () => { setFormState({ status: 'loading' }); setAttempt((value) => value + 1); } } : {})}
        {...(props.onOpenInstrument === undefined ? {} : { onOpenInstrument: props.onOpenInstrument })}
      />
    );
  }

  return (
    <TicketStage instrument={formState.ticker}>
      <ReadyTicket key={formState.ticker} {...props} ticker={formState.ticker} form={formState.form}
        requested={ticker} applyTicker={applyTicker} />
    </TicketStage>
  );
}

// 盘口和首笔报价可能晚于交易规则到达。只在切换后的短窗口内平滑调整实际高度。
function TicketStage({ instrument, children }: { instrument: string; children: ReactElement }): ReactElement {
  const stage = useRef<HTMLDivElement>(null);
  const previous = useRef(instrument);
  const height = useRef(0);
  useLayoutEffect(() => {
    const node = stage.current;
    const content = node?.firstElementChild;
    if (!node || !content || typeof ResizeObserver === 'undefined') return;
    const switching = previous.current !== instrument;
    previous.current = instrument;
    const until = switching ? performance.now() + 600 : 0;
    let animation: Animation | undefined;
    const resize = () => {
      const next = content.getBoundingClientRect().height;
      if (height.current === next) return;
      const from = animation?.playState === 'running' ? node.getBoundingClientRect().height : height.current;
      height.current = next;
      animation?.cancel();
      if (!from || !next || Math.abs(next - from) < 2 || performance.now() > until
        || !node.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
      animation = node.animate([{ height: from + 'px', overflow: 'clip' }, { height: next + 'px', overflow: 'clip' }],
        { delay: 45, fill: 'backwards', duration: 160, easing: 'ease-out' });
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(content);
    return () => { observer.disconnect(); animation?.cancel(); };
  }, [instrument]);
  return <div ref={stage}><div>{children}</div></div>;
}

function ReadyTicket(props: OrderFormForProps & {
  readonly ticker: string;
  readonly form: OrderForm;
  readonly requested: string;
  applyTicker(next: string): void;
}): ReactElement {
  const { t, executor, action, account, instruments, form, ticker, requested, applyTicker } = props;
  const executorUi = resolveExecutorUi(executor.pluginId, action.kind);
  const switching = requested !== ticker;
  const [lastActionId, setLastActionId] = useState<string | undefined>(undefined);
  const [draft, setDraft] = useState<OrderFormDraft>(() => {
    const base = createOrderFormDraft(form);
    const seeded = props.seed !== undefined && props.seed.instrument === ticker;
    if (!seeded) return { ...base, instrument: ticker };
    const available = orderFormEntries(form).map((entry) => entry.type);
    const entry = orderFormEntryOf(form, props.seed.type);
    return {
      ...base,
      instrument: ticker,
      side: props.seed.side,
      type: available.includes(props.seed.type) ? props.seed.type : base.type,
      qty: props.seed.qty,
      price: props.seed.price ?? base.price,
      timeInForce: entry?.timeInForces?.includes('GTC') === false ? (entry.timeInForces?.[0] ?? base.timeInForce) : base.timeInForce,
      reduceOnly: props.seed.reduceOnly === true,
    };
  });

  const submitIssue = (() => {
    if (lastActionId === undefined) return undefined;
    const receipt = props.view.inbox.find((entry) => entry.actionId === lastActionId);
    if (receipt === undefined || (receipt.result !== 'rejected' && receipt.reason !== 'order-protection-failed')) return undefined;
    return receipt.message ?? receipt.reason;
  })();

  function submitIntent(intent: { readonly actionName: string; readonly args: Readonly<Record<string, unknown>> }): void {
    if (switching) return;
    const actionId = nextActionId();
    setLastActionId(actionId);
    const amendId = props.seed?.amendClientOrderId;
    const nextIntent = amendId !== undefined && intent.actionName === 'order.place'
      ? amendIntentOf(amendId, intent.args)
      : intent;
    props.onSubmitTicket({
      actionId,
      name: nextIntent.actionName,
      actor: 'human',
      admission: 'next-step',
      target: { kind: 'executor', executorId: executor.executorId, accountId: account.accountId },
      args: structuredArgsOf(nextIntent.args, executor),
    });
  }

  function handleDraftChange(next: OrderFormDraft): void {
    if (props.seed?.amendClientOrderId !== undefined) {
      // 改单只允许改价/改量；方向、类型与标的保持原订单的值。
      next = { ...next, instrument: draft.instrument, side: draft.side, type: draft.type };
    }
    if (next.instrument !== ticker) {
      applyTicker(next.instrument);
      return;
    }
    setLastActionId(undefined);
    setDraft(next);
  }

  const defaultProviderType = orderFormEntries(form)[0]?.type ?? 'limit';
  const providerSeed = props.seed !== undefined && props.seed.instrument === ticker
    ? props.seed
    : ticker === (instruments[0]?.symbol ?? '')
      ? undefined
      : {
        instrument: ticker,
        side: 'buy' as const,
        type: (defaultProviderType === 'limit' || defaultProviderType === 'market' ? defaultProviderType : 'limit') as 'limit' | 'market',
        qty: '',
        nonce: 0,
      };
  const Component = executorUi.Ticket;
  /*
   * 改单态由目标挂单本身给出基线：上一次改单成功后 view.orders 已经换了新价，
   * 再点改价时旧价自然变成这一次的「原价」。
   */
  const amendId = props.seed?.amendClientOrderId;
  const amendingOrder = amendId === undefined
    ? undefined
    : props.view.orders.find((order) => order.clientOrderId === amendId);
  const amend = amendId === undefined
    ? undefined
    : {
      clientOrderId: amendId,
      originalQty: amendingOrder?.qty ?? props.seed?.qty ?? '',
      ...(amendingOrder?.price === undefined || amendingOrder.price === '' ? {} : { originalPrice: amendingOrder.price }),
      ...(props.onCancelAmend === undefined ? {} : { onCancel: props.onCancelAmend }),
    };
  if (Component !== undefined) {
    const position = props.positions.find((row) => row.executorId === executor.executorId && row.accountId === account.accountId
      && row.instrument.ticker === ticker);
    const mappedPosition = position === undefined ? undefined : {
      instrument: position.instrument.ticker,
      qty: position.qty,
      ...(position.sellable === undefined ? {} : { sellable: position.sellable }),
    };
    return (
      <Component
        t={t}
        executor={executor}
        account={account}
        action={action}
        form={form}
        instruments={instruments}
        {...(executorUi.symbolIdentity === undefined ? {} : { symbolIdentity: executorUi.symbolIdentity })}
        {...(amend === undefined ? {} : { amend })}
        {...(providerSeed === undefined ? {} : { seed: providerSeed })}
        {...(mappedPosition === undefined ? {} : { position: mappedPosition })}
        {...(props.pickSymbol === undefined ? {} : { onPickSymbol: (current: string) => props.pickSymbol!(executor.pluginId, current, action.kind) })}
        submit={submitIntent}
        {...(submitIssue === undefined ? {} : { submitIssue })}
        onInstrumentChange={applyTicker}
        {...(switching ? { pendingInstrument: requested, disabled: true } : {})}
        {...(props.loadOrderPreview === undefined ? {} : { loadOrderPreview: props.loadOrderPreview })}
        {...(props.loadBook === undefined ? {} : { loadBook: props.loadBook })}
        {...(props.subscribeBook === undefined ? {} : { subscribeBook: props.subscribeBook })}
        {...(props.subscribeTicker === undefined ? {} : { subscribeTicker: props.subscribeTicker })}
        {...(props.subscribeMarkPrice === undefined ? {} : { subscribeMarkPrice: props.subscribeMarkPrice })}
        {...(props.subscribeFundingRate === undefined ? {} : { subscribeFundingRate: props.subscribeFundingRate })}
        {...(props.onOpenInstrument === undefined ? {} : { onOpenInstrument: props.onOpenInstrument })}
      />
    );
  }
  const position = props.positions.find((row) => row.executorId === executor.executorId && row.accountId === account.accountId
    && row.instrument.ticker === ticker);
  return (
    <OrderFormTicket
      t={t}
      form={form}
      draft={draft}
      onInstrumentChange={applyTicker}
      {...(switching ? { pendingInstrument: requested, disabled: true } : {})}
      {...(props.loadOrderPreview === undefined ? {} : { loadOrderPreview: props.loadOrderPreview })}
      {...(props.subscribeMarkPrice === undefined ? {} : { subscribeMarkPrice: props.subscribeMarkPrice })}
      {...(props.subscribeFundingRate === undefined ? {} : { subscribeFundingRate: props.subscribeFundingRate })}
      {...(submitIssue === undefined ? {} : { submitIssue })}
      executor={executor}
      account={account}
      action={action}
      instruments={instruments}
      {...(executorUi.symbolIdentity === undefined ? {} : { symbolIdentity: executorUi.symbolIdentity })}
      {...(amend === undefined ? {} : { amend })}
      onChange={handleDraftChange}
      submit={submitIntent}
      {...(position === undefined ? {} : {
        position: {
          instrument: position.instrument.ticker,
          qty: position.qty,
          ...(position.sellable === undefined ? {} : { sellable: position.sellable }),
        },
      })}
      {...(props.pickSymbol === undefined ? {} : { onPickSymbol: (current: string) => props.pickSymbol!(executor.pluginId, current, action.kind) })}
      {...(props.loadBook === undefined ? {} : { loadBook: props.loadBook })}
      {...(props.subscribeBook === undefined ? {} : { subscribeBook: props.subscribeBook })}
      {...(props.subscribeTicker === undefined ? {} : { subscribeTicker: props.subscribeTicker })}
      {...(props.onOpenInstrument === undefined ? {} : { onOpenInstrument: props.onOpenInstrument })}
    />
  );
}
