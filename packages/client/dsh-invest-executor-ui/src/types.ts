import type { ComponentType } from 'react';
import type { AccountView, ActionView, ExecutorView, OrderView, PositionView } from 'dsh-invest-executor-api';

/** 三种可替换的 executor UI 切面。 */
export type ExecutorUiSlot = 'ticket' | 'position' | 'order';

/** 解析键：`kind` 缺席表示该 plugin 的所有市场。 */
export interface ExecutorUiKey {
  readonly pluginId: string;
  readonly kind?: string;
}

/** ticket 只产出一份动作意图；actionId/actor/target 由 session-ui 补齐。 */
export interface TicketIntent {
  readonly actionName: string;
  readonly args: Readonly<Record<string, unknown>>;
}

/** 持仓卡只请求「打开平仓/保护单」；真正提交仍在 dock。 */
export type PositionIntent =
  | { readonly kind: 'close'; readonly position: PositionView }
  | { readonly kind: 'protect'; readonly position: PositionView };

/** 挂单卡只请求撤单/改价等动作。 */
export type OrderIntent =
  | {
    readonly kind: 'cancel';
    readonly order: OrderView;
    /** provider 可覆盖动作名与参数；缺省由 session-ui 用 order.cancel + clientOrderId。 */
    readonly actionName?: string;
    readonly args?: Readonly<Record<string, unknown>>;
  };

/** 从持仓带进 ticket 的种子；与 session-ui 的 TicketSeed 结构一致。 */
export interface TicketSeed {
  readonly instrument: string;
  readonly side: 'buy' | 'sell';
  readonly type: 'limit' | 'market';
  readonly qty: string;
  readonly price?: string;
  readonly reduceOnly?: boolean;
  readonly tpSlOpen?: boolean;
  readonly nonce: number;
}

export interface OrderBookLevel {
  readonly price: string;
  readonly qty: string;
  readonly side: 'bid' | 'ask';
}

/**
 * provider 自己拥有表单状态与 model。
 *
 * 核心只给原始 action、标的目录与可选种子；provider 可以从 action.capabilities
 * 造自己的 model，也可以完全不使用 `dsh-invest-executor-ticket` 的通用模型。
 */
export interface TicketUiProps {
  readonly executor: ExecutorView;
  readonly account: AccountView;
  readonly action: ActionView;
  readonly instruments: readonly { readonly symbol: string; readonly label?: string }[];
  readonly seed?: TicketSeed;
  readonly position?: { readonly instrument: string; readonly qty: string };
  readonly book?: readonly OrderBookLevel[];
  readonly loadBook?: (venue: string, instrument: string) => Promise<readonly OrderBookLevel[]>;
  readonly disabled?: boolean;
  readonly onPickSymbol?: (current: string) => Promise<string | undefined>;
  submit(intent: TicketIntent): void;
}

export interface PositionCardUiProps {
  readonly executor: ExecutorView;
  readonly account: AccountView;
  readonly position: PositionView;
  onAction?(intent: PositionIntent): void;
}

export interface OrderCardUiProps {
  readonly executor: ExecutorView;
  readonly account: AccountView;
  readonly order: OrderView;
  onAction?(intent: OrderIntent): void;
}

/** 一个 executor 的 UI 贡献；可以只提供其中一部分。 */
export interface ExecutorUiContribution extends ExecutorUiKey {
  readonly Ticket?: ComponentType<TicketUiProps>;
  readonly PositionCard?: ComponentType<PositionCardUiProps>;
  readonly OrderCard?: ComponentType<OrderCardUiProps>;
}

/** 解析结果：每个切面独立回退。 */
export interface ResolvedExecutorUi {
  readonly Ticket?: ComponentType<TicketUiProps>;
  readonly PositionCard?: ComponentType<PositionCardUiProps>;
  readonly OrderCard?: ComponentType<OrderCardUiProps>;
}
