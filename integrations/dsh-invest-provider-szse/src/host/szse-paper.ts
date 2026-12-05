/**
 * 深交所 ETF 的本地模拟盘执行器（`paper:szse:etf`）。
 *
 * 撮合/账本/挂单走核心的现金账户引擎；本文件只保留深交所的知识：只接
 * `15/16/17/18` 开头的 6 位代码、只读本地湖的日线、ETF 免印花税与过户费。
 *
 * @module dsh-invest-provider-szse/host/szse-paper
 */

import type {
  ExecutorScope,
  OrderFill,
  OrderIntent,
  PaperBar,
  PaperInstrument,
  TradingAccount,
  TradingExecutor,
} from 'dsh-invest';
import { createCashPaperExecutor, type CashPaperInstrumentRef, type CashPaperSnapshot } from 'dsh-invest-executor-paper';
import { parseInstrumentRef } from 'dsh-invest/identity';

/** 一个市场的交易规则与费用。 */
export interface SzseMarketRules {
  readonly lotSize: number;
  readonly t1: boolean;
  readonly priceLimitBps?: number;
  readonly commissionBps: number;
  readonly commissionMin: number;
  readonly stampDutyBps: number;
  readonly stampDutyOnSellOnly: boolean;
  readonly transferBps: number;
}

/** 构造参数。 */
export interface SzsePaperOptions {
  readonly scope: ExecutorScope;
  readonly id: string;
  readonly venue: string;
  readonly marketType: string;
  readonly rules: SzseMarketRules;
  readonly timeframe?: string;
  readonly now?: () => number;
}

/** 一次快照。 */
export type SzseSnapshot = CashPaperSnapshot;

/** 深交所 ETF 模拟盘执行器。 */
export interface SzsePaperExecutor extends TradingExecutor {
  place(intent: OrderIntent, account: TradingAccount): Promise<OrderFill>;
  snapshot(account: TradingAccount): Promise<SzseSnapshot>;
  snapshotExecutorSession(account: TradingAccount, executorSessionId: string): Promise<SzseSnapshot>;
  openOrders(account: TradingAccount): Promise<readonly unknown[]>;
  cancel(account: TradingAccount, clientOrderId: string): Promise<boolean>;
  readState(executorSessionId: string): unknown;
  restoreState(executorSessionId: string, state: unknown): void;
}

/**
 * 造一个深交所 ETF 模拟盘执行器。
 * @param options - 作用域、身份与规则。
 * @returns `TradingExecutor`。
 */
export function createSzsePaperExecutor(options: SzsePaperOptions): SzsePaperExecutor {
  const data = options.scope.paper;
  const exchange = 'sz';

  function codeOf(instrumentId: string): string | undefined {
    const parts = parseInstrumentRef(instrumentId);
    if (parts !== undefined && parts.venue !== 'szse') return undefined;
    const code = parts?.ticker ?? instrumentId.trim();
    return /^1[5-8]\d{4}$/.test(code) ? code : undefined;
  }

  function tickerOfIntent(intent: OrderIntent): string {
    const ref = intent.instrument;
    return ref !== undefined && ref.venue === options.venue.toLowerCase() ? ref.ticker : intent.instrumentId;
  }

  function refOfIntent(intent: OrderIntent): CashPaperInstrumentRef | undefined {
    const code = codeOf(tickerOfIntent(intent));
    return code === undefined ? undefined : { key: code, code, exchange };
  }

  function refOfKey(key: string): CashPaperInstrumentRef | undefined {
    return /^1[5-8]\d{4}$/.test(key) ? { key, code: key, exchange } : undefined;
  }

  async function barOf(ref: CashPaperInstrumentRef): Promise<PaperBar | undefined> {
    if (data === undefined) return undefined;
    return await data.bar({
      venue: options.venue,
      marketType: options.marketType,
      exchange,
      ticker: ref.code,
      ...(options.timeframe === undefined ? {} : { timeframe: options.timeframe }),
    });
  }

  async function metaOf(ref: CashPaperInstrumentRef): Promise<PaperInstrument | undefined> {
    if (data === undefined) return undefined;
    return await data.instrument({ venue: options.venue, marketType: options.marketType, exchange, ticker: ref.code });
  }

  return createCashPaperExecutor({
    scope: options.scope,
    id: options.id,
    venue: options.venue,
    marketType: options.marketType,
    settleCurrency: 'CNY',
    rules: {
      missingBar: 'reference',
      instrumentErrorLabel: 'szse-paper-instrument-invalid',
      lotSize: options.rules.lotSize,
      t1: options.rules.t1,
      ...(options.rules.priceLimitBps === undefined ? {} : { priceLimitBps: options.rules.priceLimitBps }),
      fee: {
        commissionBps: options.rules.commissionBps,
        commissionMin: options.rules.commissionMin,
        transferBps: options.rules.transferBps,
        stampDutyBps: options.rules.stampDutyBps,
        stampDutyOnSellOnly: options.rules.stampDutyOnSellOnly,
      },
    },
    instrumentOf: refOfIntent,
    barOf,
    metaOf,
    refOfKey,
    label: {
      zh: `深市 ETF 模拟盘：${options.rules.t1 ? 'T+1' : 'T+0'}、${options.rules.lotSize} 份一手、免印花税`,
      en: `SZSE ETFs paper: ${options.rules.t1 ? 'T+1' : 'T+0'}, ${options.rules.lotSize}-unit lots, no stamp duty`,
    },
    ...(options.now === undefined ? {} : { now: options.now }),
  }) as unknown as SzsePaperExecutor;
}
