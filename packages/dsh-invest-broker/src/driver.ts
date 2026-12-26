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
export interface Balance {
  cash: number;
  availableCash?: number;
  equity?: number;
  positions: { ticker: string; qty: number; avgPrice: number; availableQty?: number }[];
  readOnly?: boolean;
}
export interface Ticket {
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
  /** 受理单号保持十进制原文。无确认时抛错，不重发。 */
  place(
    ctx: BrokerContext,
    order: Ticket,
    preflight?: { readonly context: BrokerContext; readonly balance: Balance },
  ): Promise<string>;
  status(ctx: BrokerContext, order: OrderRef): Promise<Progress>;
  /** 只有已确认撤销才能返回 true。 */
  cancel(ctx: BrokerContext, order: OrderRef): Promise<boolean>;
}
