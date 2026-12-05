/**
 * 东方财富 A 股/场内基金模拟盘执行器（`paper:<venue>:<etf|stock>`）。
 *
 * 规则与账本走核心的 `dsh-invest-executor-paper`；本文件只保留东财自己的知识：
 * 代码属于哪个交易所、缺哪个板块、ETF 免哪些税。价格与 instrument 只来自宿主
 * 注入的本地湖，不出网。
 *
 * @module dsh-invest-provider-eastmoney/host/eastmoney-paper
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
import { venueDeclOf, venueOfCode } from '../shared/descriptor.ts';

/**
 * A 股模拟盘的费率口径。
 *
 * 佣金按成交额 2.5bp、单边最低 5 元；过户费 0.1bp 双边；印花税只在卖出时按 0.05%。
 * 费率集中在这里，改档只改这四处。
 */
export const EASTMONEY_PAPER_FEES = {
  /** 佣金，基点（2.5bp = 0.025%）。 */
  commissionBps: 2.5,
  /** 单边佣金下限，元。 */
  commissionMin: 5,
  /** 过户费，基点（0.1bp = 0.001%），双边。 */
  transferBps: 0.1,
  /** 印花税，基点（5bp = 0.05%），仅卖出。 */
  stampBps: 5,
} as const;

/** 一手 = 100 股。 */
export const LOT_SIZE = 100;

/** 一次账户快照。 */
export type EastmoneyPaperSnapshot = CashPaperSnapshot;

/** 构造参数。 */
export interface EastmoneyPaperOptions {
  /** 执行器 id：`paper:<venue>:<market>`。 */
  readonly id: string;
  /** 行情 venue（`eastmoney.sh.etf` 这类）。 */
  readonly venue: string;
  /** 湖的市场键（`etf` / `stock`），与 `lakeMarketTypeOf(venue)` 同一取值。 */
  readonly market: string;
  /** 只认这个周期的已安装 bar（东财湖目前是日线）。 */
  readonly timeframe?: string;
  readonly scope: ExecutorScope;
  /** 时钟（测试注入）。 */
  readonly now?: () => number;
}

/** 模拟盘执行器：`TradingExecutor` + 账目明细。 */
export interface EastmoneyPaperExecutor extends TradingExecutor {
  place(intent: OrderIntent, account: TradingAccount): Promise<OrderFill>;
  snapshot(account: TradingAccount): Promise<EastmoneyPaperSnapshot>;
  snapshotExecutorSession(account: TradingAccount, executorSessionId: string): Promise<EastmoneyPaperSnapshot>;
  openOrders(account: TradingAccount): Promise<readonly unknown[]>;
  cancel(account: TradingAccount, clientOrderId: string): Promise<boolean>;
  readState(executorSessionId: string): unknown;
  restoreState(executorSessionId: string, state: unknown): void;
}

/** 标的写法里的裸代码；venue/市场段由规范解析器剥掉。 */
function bareCodeOf(instrumentId: string): string | undefined {
  const text = instrumentId.trim();
  const code = parseInstrumentRef(text)?.ticker ?? text;
  return /^\d{6}$/.test(code) ? code : undefined;
}

/**
 * 从标的写法里拆出 venue 与裸代码。
 *
 * 只认最后一段是 6 位数字的写法（`510050` / `eastmoney.sh.etf:510050` /
 * `eastmoney.sh.etf:etf:510050`）。带 `eastmoney.*` 前缀但不是本执行器 venue
 * 的委托直接判 `not-covered` —— 把沪深两市混进一本账比拒单更难查。
 * @param venue - 本执行器的 venue。
 * @param instrumentId - 订单里的标的。
 * @returns 裸代码；写法不认识时 undefined。
 */
export function paperCodeOf(venue: string, instrumentId: string): string | undefined {
  const code = bareCodeOf(instrumentId);
  if (code === undefined) return undefined;
  const declaredVenue = parseInstrumentRef(instrumentId.trim())?.venue;
  if (declaredVenue !== undefined) {
    const decl = venueDeclOf(declaredVenue);
    if (decl !== undefined && decl.id !== venue) return undefined;
  }
  // 代码段本身就属于另一个交易所/板块时不要放行：否则 `sh.etf` 能买深市 ETF，
  // 湖里查不到就会退到委托价成交。
  if (venueOfCode(code) !== venue) return undefined;
  return code;
}

/** 涨跌停幅度（基点）：ST 5%、北交所 30%、创业板/科创板 20%、其余 10%。 */
function priceLimitBpsOf(code: string, name: string | undefined): number {
  // 创业板/科创板与北交所的 ST 仍走各自板块的幅度；ST 5% 只落在主板。
  if (/^(?:4|8|92)/.test(code)) return 3_000;
  if (/^(?:300|301|688|689)/.test(code)) return 2_000;
  if (name !== undefined && /^\*?ST/i.test(name.replace(/\s/g, ''))) return 500;
  return 1_000;
}

/**
 * 造一个东方财富模拟盘执行器。
 * @param options - venue、湖市场键、工作区作用域与时钟。
 * @returns `TradingExecutor`。
 */
export function createEastmoneyPaperExecutor(options: EastmoneyPaperOptions): EastmoneyPaperExecutor {
  const data = options.scope.paper;
  const exchange = venueDeclOf(options.venue)?.exchange ?? '';
  const etf = options.market === 'etf';

  /** 意图里的源侧 ticker：结构化身份优先（旧事件才回退到拆 instrumentId）。 */
  function tickerOfIntent(intent: OrderIntent): string {
    const ref = intent.instrument;
    return ref !== undefined && ref.venue === options.venue.toLowerCase() ? ref.ticker : intent.instrumentId;
  }

  function keyOf(code: string): string {
    return `${options.venue}:${code}`;
  }

  function refOfIntent(intent: OrderIntent): CashPaperInstrumentRef | undefined {
    const code = paperCodeOf(options.venue, tickerOfIntent(intent));
    return code === undefined ? undefined : { key: keyOf(code), code, exchange };
  }

  function refOfKey(key: string): CashPaperInstrumentRef | undefined {
    const code = key.startsWith(`${options.venue}:`) ? key.slice(options.venue.length + 1) : key;
    return /^\d{6}$/.test(code) ? { key: keyOf(code), code, exchange } : undefined;
  }

  async function barOf(ref: CashPaperInstrumentRef): Promise<PaperBar | undefined> {
    if (data === undefined) return undefined;
    return await data.bar({
      venue: options.venue,
      marketType: options.market,
      exchange,
      ticker: ref.code,
      ...(options.timeframe === undefined ? {} : { timeframe: options.timeframe }),
    });
  }

  async function metaOf(ref: CashPaperInstrumentRef): Promise<PaperInstrument | undefined> {
    if (data === undefined) return undefined;
    return await data.instrument({ venue: options.venue, marketType: options.market, exchange, ticker: ref.code });
  }

  return createCashPaperExecutor({
    scope: options.scope,
    id: options.id,
    venue: options.venue,
    marketType: options.market,
    settleCurrency: 'CNY',
    rules: {
      lotSize: LOT_SIZE,
      t1: true,
      priceLimitBps: 1_000,
      priceLimitBpsOf: (ref, name) => priceLimitBpsOf(ref.code, name),
      missingBar: 'reject',
      instrumentErrorLabel: 'eastmoney-paper-instrument-invalid',
      fee: {
        commissionBps: EASTMONEY_PAPER_FEES.commissionBps,
        commissionMin: EASTMONEY_PAPER_FEES.commissionMin,
        transferBps: etf ? 0 : EASTMONEY_PAPER_FEES.transferBps,
        stampDutyBps: etf ? 0 : EASTMONEY_PAPER_FEES.stampBps,
        stampDutyOnSellOnly: true,
      },
      settlementDays: 1,
    },
    instrumentOf: refOfIntent,
    barOf,
    metaOf,
    refOfKey,
    label: {
      zh: `${etf ? '场内基金' : 'A 股'}模拟盘：T+1、${LOT_SIZE} 股一手${etf ? '、免印花税与过户费' : ''}`,
      en: `${etf ? 'ETFs' : 'A-shares'} paper: T+1, ${LOT_SIZE}-share lots${etf ? ', no stamp duty or transfer fee' : ''}`,
    },
    ...(options.now === undefined ? {} : { now: options.now }),
  }) as unknown as EastmoneyPaperExecutor;
}
