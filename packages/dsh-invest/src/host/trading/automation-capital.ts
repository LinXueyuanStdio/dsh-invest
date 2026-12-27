import type { OrderForm } from 'dsh-invest-executor';
import {
  automationBudget, automationQuantity, automationSide, gridOrder, gridPrice, vwapSlices,
  type AutomationPlacement, type AutomationStart, type AutomationView, type VwapPlan,
} from '../../shared/trading/automation.ts';
import type { AutomationPreview } from '../../shared/trading/automation-preview.ts';
import { instrumentKeyOf, type OrderInstrumentRef, type OrderIntent } from '../../shared/trading/types.ts';
import type { FeedBar } from '../feed/index.ts';
import type { OpenedExecution } from './executor-host.ts';
import type { TradingAccountSnapshot } from './executors.ts';

type Instrument = AutomationStart['instrument'];
interface Options {
  open(session: string, accountId: string): Promise<OpenedExecution>;
  bars(instrument: Instrument, intervalMs: number, limit: number): Promise<readonly FeedBar[]>;
}
export interface AutomationCapital {
  prepare(session: string, input: AutomationStart, active: readonly AutomationView[]): Promise<AutomationPreview>;
  checkOrder(session: string, entry: AutomationView, order: AutomationPlacement, active: readonly AutomationView[]): Promise<void>;
}

function reject(code: string): never {
  throw Object.assign(new Error(code), { code });
}

// 交易所异常可能携带请求细节。对话、HTTP 和策略日志只接收可展示的领域错误码。
async function readProvider<T>(code: string, read: () => T | Promise<T>): Promise<T> {
  try {
    return await read();
  } catch {
    return reject(code);
  }
}

function positive(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value > 0;
}

function same(a: number, b: number): boolean {
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= Math.max(Math.abs(a), Math.abs(b)) * 1e-12;
}

function onStep(value: number, step: number | undefined): boolean {
  return !positive(step) || same(Math.round(value / step) * step, value);
}

/** 冻结最近 count 根已收盘、互不重复的同周期 K 线的量。未收盘的最后一根不参与。 */
async function weightedPlan(options: Options, instrument: Instrument, plan: VwapPlan, step: number | undefined) {
  if (!positive(step)) reject('qty-step-unavailable');
  const bars = await readProvider('volume-unavailable', () => options.bars(instrument, plan.intervalMs, plan.count + 1));
  const now = Date.now();
  const samples = new Map<number, number>();
  for (const bar of bars) {
    if (Number.isSafeInteger(bar.time) && bar.time + plan.intervalMs <= now) samples.set(bar.time, bar.volume ?? 0);
  }
  const volumes = [...samples.keys()].sort((a, b) => a - b).slice(-plan.count).map((at) => samples.get(at)!);
  if (volumes.length < plan.count || volumes.some((volume) => !positive(volume))) reject('volume-unavailable');
  try {
    return { ...plan, slices: vwapSlices(plan, volumes, step) };
  } catch {
    return reject('vwap-size-invalid');
  }
}

/** 只有执行器知道原生代码和展示代码是否指向同一合约。 */
export function canonicalInstrument<T extends OrderInstrumentRef>(instrument: T, canonical?: (ticker: string) => string): T {
  return canonical ? { ...instrument, ticker: canonical(instrument.ticker) } : instrument;
}

function checkSellable(snapshot: TradingAccountSnapshot, instrument: Instrument, qty: number,
  canonical?: (ticker: string) => string) {
  const key = instrumentKeyOf(canonicalInstrument(instrument, canonical));
  let available = 0;
  for (const position of snapshot.positions) {
    if (instrumentKeyOf(canonicalInstrument(position.instrument, canonical)) !== key || !positive(position.qty)) continue;
    // sellableQty 已扣除冻结与 T+1 部分，不能再扣一次。
    const free = position.sellableQty ?? (position.qty - (position.frozenQty ?? 0));
    if (positive(free)) available += Math.min(position.qty, free);
  }
  if (available < qty && !same(available, qty)) reject('insufficient-position');
}

/** 合约的方向必须与持仓一致。双向账户按有符号的腿分别计量。 */
export function contractPositionIssue(snapshot: TradingAccountSnapshot, hedge: boolean,
  order: { instrument: OrderInstrumentRef; side: 'buy' | 'sell'; qty: number; leverage?: number; reduceOnly?: boolean },
  canonical?: (ticker: string) => string) {
  const key = instrumentKeyOf(canonicalInstrument(order.instrument, canonical));
  const sign = order.side === 'buy' ? -1 : 1;
  let opposite = 0;
  for (const position of snapshot.positions) {
    if (instrumentKeyOf(canonicalInstrument(position.instrument, canonical)) !== key || position.qty === 0) continue;
    // 执行器可能在下单时对整个标的设置杠杆，不能顺带修改已有仓位。
    if (position.leverage !== undefined && position.leverage !== order.leverage) return 'leverage-unavailable';
    if (Math.sign(position.qty) === sign) opposite += Math.abs(position.qty);
  }
  if (order.reduceOnly && opposite < order.qty && !same(opposite, order.qty)) return 'invalid-reduce-only';
  if (!order.reduceOnly && opposite > 0 && !hedge) return 'opposite-position';
  return undefined;
}

export async function automationSnapshot({ trading, tradingAccount }: OpenedExecution, session: string) {
  const snapshot = await readProvider('balance-unavailable', () => trading.snapshotExecutorSession
    ? trading.snapshotExecutorSession(tradingAccount, session)
    : trading.snapshot?.(tradingAccount));
  if (!snapshot) reject('balance-unavailable');
  return snapshot;
}

function validateRules(form: OrderForm | undefined, spec: AutomationStart) {
  const { contract, plan, instrument } = spec;
  const entry = form?.entries.find((item) => item.type === 'limit');
  if (form && (!entry || (entry.quantityUnit ?? form.quantity.unit) === 'quote')) reject('limit-unavailable');
  if (contract) {
    const leverage = form?.leverage;
    if (!leverage || !entry?.fields.includes('leverage')
      || contract.leverage < leverage.min || contract.leverage > leverage.max
      || !onStep(contract.leverage - leverage.min, leverage.step)) reject('leverage-unavailable');
    if ((plan.kind === 'grid' || contract.reduceOnly) && !entry.fields.includes('reduceOnly')) reject('reduce-only-unavailable');
    if (instrument.market.startsWith('inverse-') && form?.quantity.inverse !== true) reject('contract-size-unavailable');
    if (instrument.market.startsWith('linear-') && form?.quantity.inverse) reject('contract-size-unavailable');
    if (!positive(form?.quantity.step)) reject('qty-step-unavailable');
  }
  const quantity = form?.quantity;
  const sizes = plan.kind === 'vwap' ? plan.slices ?? [] : [plan.qty];
  if (sizes.some((qty) => qty < (quantity?.minQty ?? 0) || !onStep(qty, quantity?.step))) reject('qty-not-on-step');
  if (plan.kind === 'grid') {
    for (let i = 0; i <= plan.levels; i++) {
      if (!onStep(gridPrice(plan, i), form?.price.tick)) reject('price-not-on-step');
    }
  } else if (!onStep(plan.price, form?.price.tick)) reject('price-not-on-step');
}

/** 量价使用交易所的委托单位。反向按张数和面值，正向还可能有每张基础资产乘数。 */
async function estimate(opened: OpenedExecution, session: string, spec: AutomationStart,
  form: OrderForm | undefined, order?: AutomationPlacement) {
  const { trading, tradingAccount } = opened;
  const { contract, plan, instrument } = spec;
  const inverse = form?.quantity.inverse === true;
  const lowest = plan.kind === 'grid' ? plan.lower : plan.price;
  const qty = order?.qty ?? (plan.kind === 'vwap' ? Math.min(...plan.slices!) : plan.qty);
  const price = order?.price ?? (plan.kind === 'grid' && contract?.direction === 'short' ? gridPrice(plan, 1) : lowest);
  const side = order?.side ?? (contract ? automationSide(contract) : 'side' in plan ? plan.side : 'buy');
  const reducing = order?.reduceOnly ?? contract?.reduceOnly ?? false;
  const intent: OrderIntent = {
    accountId: spec.accountId, executorSessionId: session, clientOrderId: 'automation-preview', basis: 'automation-preview',
    type: 'limit', instrument, side, qty, limitPrice: price,
    ...(contract ? { leverage: contract.leverage, reduceOnly: reducing } : {}),
  };
  const checkPreview = async (request: OrderIntent & { type: 'limit' }) => {
    const preview = await readProvider('preview-unavailable', () => trading.previewOrder?.(request, tradingAccount));
    if ((contract || plan.kind === 'vwap') && !preview) reject('preview-unavailable');
    if (preview && (preview.issues?.length || !same(preview.qty, request.qty)
      || !same(preview.price, request.limitPrice))) reject('order-spec-invalid');
    return preview;
  };
  const preview = await checkPreview(intent);
  const amount = await readProvider('contract-size-unavailable',
    () => trading.riskNotional?.(instrument.ticker, side, qty, price, tradingAccount));
  if (!positive(amount) && (inverse || (form?.quantity.contractSize ?? 1) !== 1
    || (form?.quantity.unit === 'contract' && !positive(form?.quantity.contractSize)))) {
    reject('contract-size-unavailable');
  }
  const unit = form?.entries.find((entry) => entry.type === 'limit')?.quantityUnit
    ?? form?.quantity.unit ?? (instrument.market === 'spot' ? 'coin' : 'share');
  const multiplier = form?.quantity.contractSize ?? (unit === 'contract' && amount !== undefined
    ? amount / (inverse ? qty : qty * price) : 1);
  const value = multiplier * qty * (inverse ? 1 : price);
  if (!positive(value) || (amount !== undefined && !same(amount, value))
    || (preview && !same(preview.notional, value))) reject('contract-size-unavailable');
  if (!order && plan.kind === 'grid') {
    // 开仓满足限制不代表反向腿也满足。每档只查一轮，后续轮次的交易参数相同。
    for (let index = 0; index < plan.levels; index++) {
      for (const leg of [0, 1]) {
        const next = gridOrder(plan, index, leg, contract);
        if (next.price === price && next.side === side) continue;
        const checked = await checkPreview({
          ...intent, side: next.side, limitPrice: next.price,
          ...(contract ? { reduceOnly: next.reduceOnly } : {}),
        });
        if (checked && !same(checked.notional, multiplier * next.qty * (inverse ? 1 : next.price))) {
          reject('contract-size-unavailable');
        }
      }
    }
  }
  const notional = Number(((inverse ? automationQuantity(plan) : automationBudget(plan, contract)) * multiplier).toPrecision(15));
  const budget = spec.budget ?? notional;
  if (!positive(notional) || !positive(budget) || (budget < notional && !same(budget, notional))) reject('budget-exceeded');
  const currency = form?.currency || trading.settleCurrency || 'quote';
  const reserveCurrency = form?.settlement?.currency || trading.settleCurrency || currency;
  if (inverse && (!form?.settlement?.currency || (trading.settleCurrency && trading.settleCurrency !== reserveCurrency))) {
    reject('settlement-mismatch');
  }
  const capital = (amount: number, reference: number) => amount / (contract?.leverage ?? 1) / (inverse ? reference : 1);
  const reserved = contract?.reduceOnly || (!contract && 'side' in plan && plan.side === 'sell')
    ? 0 : capital(budget, lowest);
  const needed = reducing || (!contract && side === 'sell') ? 0 : order ? capital(value, price) : reserved;
  if (![reserved, needed].every(Number.isFinite)) reject('budget-exceeded');
  const result: AutomationPreview = {
    accountId: spec.accountId, instrument, plan, ...(contract ? { contract } : {}),
    notional, budget, reserved, currency, reserveCurrency, unit,
    ...(positive(form?.quantity.step) ? { step: form.quantity.step } : {}),
    ...(positive(form?.price.tick) ? { priceStep: form.price.tick } : {}),
    ...(form?.leverage ? { leverageMax: form.leverage.max } : {}),
  };
  return { result, needed, reducing, side };
}

/** 每笔委托复核本金和可用额。账户权益限制全部计划之和，可用额限制本次实际新增占用。 */
export function createAutomationCapital(options: Options): AutomationCapital {
  async function assess(session: string, input: AutomationStart, active: readonly AutomationView[], order?: AutomationPlacement) {
    const opened = await readProvider('account-mismatch', () => options.open(session, input.accountId));
    const { trading, tradingAccount } = opened;
    const { instrument, contract } = input;
    if (tradingAccount.id !== input.accountId || trading.marketType !== instrument.market) reject('account-mismatch');
    const form = await readProvider('preview-unavailable',
      () => trading.orderForm?.({ account: tradingAccount, ticker: instrument.ticker }));
    const plan = input.plan.kind === 'vwap' && !order
      ? await weightedPlan(options, instrument, input.plan, form?.quantity.step) : input.plan;
    const spec = { ...input, plan };
    validateRules(form, spec);
    const { result, needed, reducing, side } = await estimate(opened, session, spec, form, order);
    const snapshot = await automationSnapshot(opened, session);
    const canonical = trading.canonicalTicker?.bind(trading);
    if (contract) {
      const issue = contractPositionIssue(snapshot, tradingAccount.positionMode === 'hedge', {
        instrument, side, qty: order?.qty ?? automationQuantity(plan), leverage: contract.leverage, reduceOnly: reducing,
      }, canonical);
      if (issue) reject(issue);
    } else if (side === 'sell') {
      checkSellable(snapshot, instrument, order?.qty ?? automationQuantity(plan), canonical);
    }
    if (needed > 0) {
      let total = result.reserved;
      for (const other of active) {
        if (other.accountId !== input.accountId || other.id === input.id || other.reserved === 0) continue;
        if (!positive(other.reserved) || other.reserveCurrency !== result.reserveCurrency) reject('settlement-mismatch');
        total += other.reserved;
      }
      const equity = snapshot.equity ?? snapshot.cash;
      // 合约钱包余额含其他仓位和挂单占用。未报告可用额时，只接受可完整还原的保证金数据。
      let available = snapshot.availableCash;
      if (available === undefined) {
        if (contract && (snapshot.margin === undefined || snapshot.frozenCash === undefined
          || snapshot.margin < 0 || snapshot.frozenCash < 0 || snapshot.equity === undefined)) reject('balance-unavailable');
        available = (contract ? equity : snapshot.cash) - (snapshot.margin ?? 0) - (snapshot.frozenCash ?? 0);
      }
      if (!positive(equity) || !positive(available) || (total > equity && !same(equity, total))
        || (needed > available && !same(needed, available))) reject('insufficient-capital');
    }
    return result;
  }
  return {
    prepare: (session, input, active) => assess(session, input, active),
    async checkOrder(session, entry, order, active) {
      const current = await assess(session, entry, active, order);
      if ((entry.reserved !== undefined && !same(entry.reserved, current.reserved))
        || (entry.notional !== undefined && !same(entry.notional, current.notional))
        || (entry.reserveCurrency && entry.reserveCurrency !== current.reserveCurrency)) reject('preview-changed');
    },
  };
}
