import type { ExecutorAccountEvent, ExecutorScope } from 'dsh-invest';

export type Mode = 'testnet' | 'live';
export interface BrokerContext {
  mode: Mode;
  credentials: Readonly<Record<string, string>>;
  now: () => number;
  fetch(
    url: string,
    init?: {
      method?: string;
      headers?: Record<string, string>;
      body?: string;
    },
  ): Promise<{ status: number; headers?: { get(key: string): string | null }; text(): Promise<string> }>;
}
export type BrokerWatch = (options: {
  key: string;
  context: () => Promise<BrokerContext>;
  connect: NonNullable<ExecutorScope['connect']>;
  notify: (event: ExecutorAccountEvent) => void;
}) => () => void;

export interface Balance {
  cash: number;
  availableCash?: number;
  frozenCash?: number;
  equity?: number;
  positions: { ticker: string; qty: number; avgPrice: number; availableQty?: number; markPrice?: number }[];
  readOnly?: boolean;
}
export type TimeInForce = 'GTC' | 'IOC' | 'FOK';
/** 账户挂单快照。venueOrderId 必须与受理回执一致，仅在可还原会话原始 id 时提供 clientOrderId。 */
export interface OpenOrder {
  venueOrderId: string;
  clientOrderId?: string;
  ticker: string;
  side: 'buy' | 'sell';
  qty: number;
  price: number;
  filledQty: number;
  filledNotional?: number;
  type?: 'limit' | 'market';
  triggerPrice?: number;
}

export interface Ticket {
  /** 只有显式支持的驱动才接收市价和止损委托。市价单的 price 仅用于预检。 */
  type?: 'market' | 'limit';
  stopPrice?: number;
  timeInForce?: TimeInForce;
  ticker: string;
  side: 'buy' | 'sell';
  qty: number;
  price: number;
  clientOrderId: string;
}
export interface OrderRef {
  venueOrderId: string;
  clientOrderId: string;
}
export interface Progress {
  status: 'open' | 'filled' | 'canceled' | 'rejected' | 'expired' | 'unknown';
  filledQty: number;
  avgPrice?: number;
  fee?: number;
}
interface AccountDriver {
  id: string;
  /** 默认使用 accountId；终端、渠道或其他标识必须单独声明。 */
  identityFields?: readonly string[];
  label: string;
  currency: string;
  modes: readonly Mode[];
  fields: readonly { key: string; label: string; secret: boolean; required: boolean; multiline?: boolean }[];
  /** 收到的代码不含 venue 前缀，需拒绝不支持的市场。 */
  ticker(raw: string): string;
  snapshot(ctx: BrokerContext): Promise<Balance>;
  /** 只接受完整快照，翻页失败或无法确认归属时抛错。 */
  openOrders?(ctx: BrokerContext): Promise<readonly OpenOrder[]>;
  lotSize?: number;
  priceStep?: number;
}

export interface ReadOnlyBrokerDriver extends AccountDriver {
  readOnly: true;
  status?: BrokerDriver['status'];
}

export type Broker = BrokerDriver | ReadOnlyBrokerDriver;

export interface BrokerDriver extends AccountDriver {
  readOnly?: false;
  timeInForces?: readonly TimeInForce[];
  marketOrders?: boolean;
  stopOrders?: boolean;
  createWatch?(): BrokerWatch;
  /** 受理单号保持十进制原文。无确认时抛错，不重发。 */
  place(
    ctx: BrokerContext,
    order: Ticket,
    preflight?: { readonly context: BrokerContext; readonly balance: Balance },
  ): Promise<string>;
  status(ctx: BrokerContext, order: OrderRef): Promise<Progress>;
  /** 原地修改限价并回查，不能撤旧重报。 */
  modifyPrice?(ctx: BrokerContext, ref: OrderRef, order: Ticket, price: number): Promise<Progress>;
  /** 只有已确认撤销才能返回 true。 */
  cancel(ctx: BrokerContext, order: OrderRef): Promise<boolean>;
}
