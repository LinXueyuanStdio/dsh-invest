/** agent 的执行事件提示：dataset `dsh-invest:session-execution-events` 的载荷。 */

/** 产生提示的日志类型。 */
export const SESSION_EXECUTION_EVENT_TYPES = [
  'order/partial',
  'order/filled',
  'order/canceled',
  'order/rejected',
  'order/unknown',
  'order/adopted',
  'fill/fill',
  'risk/liquidation',
] as const;

export type SessionExecutionEventType = (typeof SESSION_EXECUTION_EVENT_TYPES)[number];

/**
 * 一条唤醒提示。
 *
 * 只带身份/归属/状态；量价费与持仓在 snapshot 里，不在提示里，避免提示变成第二份账本。
 */
export interface SessionExecutionEventHint {
  /** 合并后该组最大事件的日志 seq。 */
  readonly seq: number;
  /** 代表事件的完整日志类型。 */
  readonly eventType: SessionExecutionEventType;
  readonly at: number;
  readonly executorId?: string;
  readonly accountId?: string;
  readonly instrument?: { readonly venue: string; readonly market?: string; readonly ticker: string };
  readonly clientOrderId?: string;
  readonly orderId?: string;
  readonly fillId?: string;
  readonly status?: string;
  readonly source?: string;
}
