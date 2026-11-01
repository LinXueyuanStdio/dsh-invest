/**
 * 执行器面：一个描述符 + 一组操作。
 *
 * 关键变化是 `place()` 不再返回 `unknown`：`TradeReceipt` 把「已成交 / 挂单中 /
 * 结果未知」做成类型里的三支。实盘最危险的状态不是失败，而是**不知道** ——
 * 旧签名让调用方只能把它当普通返回值猜。
 *
 * 所有操作返回 `Result`（裁定 4）；抛异常只表示 bug。
 *
 * @module dsh-invest/shared/plugin/executor
 */

import type { ClientOrderId, ExecutorId, VenueId } from '../ids.ts';
import type { InstrumentKey } from '../market/ids.ts';
import type { Result } from '../market/result.ts';
import type {
  AccountState,
  ExecutionMode,
  FundingView,
  HoldingView,
  OpenOrderView,
  OrderFill,
  OrderIntent,
  OrderType,
  RestingOrder,
  TradingAccount,
} from '../trading/index.ts';
import type { Identified, Featured, Owned, Presentable } from './atom.ts';
import type { CredentialField, Credentials } from './credential.ts';
import type { MarketType } from './kinds.ts';

/** 执行器目录。 */
export interface ExecutorDescriptor
  extends Identified<'executor'>, Owned, Presentable, Featured {
  readonly modes: readonly ExecutionMode[];
  readonly marketType: MarketType;
  readonly orderTypes: readonly OrderType[];
  readonly credentials: readonly CredentialField[];
  /** 这个执行器消费哪个数据端点；缺省由账户/Run 决定。 */
  readonly venue?: VenueId;
}

/** 一次下单的结论。 */
export type TradeReceipt =
  | { readonly status: 'filled'; readonly fills: readonly OrderFill[] }
  | { readonly status: 'resting'; readonly order: RestingOrder }
  | { readonly status: 'unknown'; readonly clientOrderId: ClientOrderId };

/** 账户快照。 */
export interface AccountSnapshot {
  readonly cash: number;
  /** 衍生品的权益不等于 `cash + Σ notional`，所以单独给口子。 */
  readonly equity?: number;
  readonly positions: readonly HoldingView[];
}

/** 一次对账的结论。 */
export interface ReconcileReport {
  readonly ok: boolean;
  readonly message?: string;
}

/** 执行器操作。 */
export interface ExecutorBehavior {
  readonly place: (
    intent: OrderIntent,
    account: TradingAccount,
    credentials?: Credentials,
  ) => Promise<Result<TradeReceipt>>;
  readonly cancel?: (
    clientOrderId: ClientOrderId,
    account: TradingAccount,
    credentials?: Credentials,
  ) => Promise<Result<boolean>>;
  readonly openOrders?: (
    account: TradingAccount,
    credentials?: Credentials,
  ) => Promise<Result<readonly OpenOrderView[]>>;
  readonly snapshot?: (
    account: TradingAccount,
    credentials?: Credentials,
  ) => Promise<Result<AccountSnapshot>>;
  readonly funding?: (
    account: TradingAccount,
    instrument: InstrumentKey,
    credentials?: Credentials,
  ) => Promise<Result<FundingView>>;
  readonly reconcile?: (
    account: TradingAccount,
    credentials?: Credentials,
  ) => Promise<Result<ReconcileReport>>;
  readonly probe?: (
    account: TradingAccount,
    credentials?: Credentials,
  ) => Promise<Result<AccountState>>;
}

/** 一次注册的执行器贡献。 */
export interface ExecutorContribution {
  readonly descriptor: ExecutorDescriptor;
  readonly behavior: ExecutorBehavior;
}
