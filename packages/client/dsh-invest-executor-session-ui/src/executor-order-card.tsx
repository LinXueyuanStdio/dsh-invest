import type { ExecutorSessionView, OrderView } from 'dsh-invest-executor-api';
import { resolveExecutorUi, type OrderIntent } from 'dsh-invest-executor-ui';
import type { ReactElement } from 'react';
import type { Translate } from './i18n.ts';

export interface ExecutorOrderCardInput {
  readonly t?: Translate;
  readonly view: ExecutorSessionView;
  readonly order: OrderView;
  /** 订单历史用 `history` 的紧凑卡；缺省是 dock / 审批的完整委托回单。 */
  readonly variant?: 'dock' | 'history';
  onAction?(intent: OrderIntent): void;
}

/**
 * 订单信息只有 executor 自己会画：这里只负责解析并传入 view model。
 * 没有注册 OrderCard 的 provider 返回 undefined，调用方回退自己的通用卡片。
 */
export function executorOrderCard({ t, view, order, variant, onAction }: ExecutorOrderCardInput): ReactElement | undefined {
  const executor = view.executors.find((entry) => entry.executorId === order.executorId);
  const account = view.accounts.find((entry) => entry.accountId === order.accountId);
  if (executor === undefined || account === undefined) return undefined;
  const OrderCard = resolveExecutorUi(executor.pluginId, executor.kind).OrderCard;
  if (OrderCard === undefined) return undefined;
  return (
    <OrderCard
      {...(t === undefined ? {} : { t })}
      executor={executor}
      account={account}
      order={order}
      {...(variant === undefined ? {} : { variant })}
      {...(onAction === undefined ? {} : { onAction })}
    />
  );
}
