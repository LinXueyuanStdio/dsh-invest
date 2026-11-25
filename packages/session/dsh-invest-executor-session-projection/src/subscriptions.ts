/**
 * 订阅表的投影：只从 action 折叠，不单独写订阅事件。
 *
 * v1 日志里 subscribe/unsubscribe 是普通 action，所以「开」要等 accepted result 里的
 * subscriptionId。unsubscribe 按 id 关且不看 result（用户意图），但认 agentSessionId：
 * port 会拒绝外来 close，投影跟着日志走。v2 的 inject/* 归属留给后续。
 *
 * @module dsh-invest-executor-session-projection/subscriptions
 */

import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import type { SubscriptionState } from './types.ts';

interface PendingSubscribe {
  readonly agentSessionId: string;
  readonly kind: string;
  readonly key: unknown;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/** 只关还没关的行；给了 agentSessionId 就只关那个 agent 会话的。 */
function closeOpen(
  subscriptions: readonly SubscriptionState[],
  at: number,
  agentSessionId?: string,
): readonly SubscriptionState[] {
  return subscriptions.map((subscription): SubscriptionState => (
    subscription.closedAt !== undefined || (agentSessionId !== undefined && subscription.agentSessionId !== agentSessionId)
      ? subscription
      : { ...subscription, closedAt: at }
  ));
}

export function projectSubscriptions(events: readonly ExecutorEvent[]): readonly SubscriptionState[] {
  let subscriptions: readonly SubscriptionState[] = [];
  const pending = new Map<string, PendingSubscribe>();
  for (const event of events) {
    if (event.type === 'session/stopped' || event.type === 'session/failed') {
      // 会话已终态，迟到的 result 不该再开出一条订阅。
      pending.clear();
      subscriptions = closeOpen(subscriptions, event.time);
      continue;
    }
    if (event.type === 'link/unlinked') {
      const data = record(event.data);
      // v1 的 unlinked 可以没有 sessionId（见 link.ts），那时按「全部失效」处理。
      const sessionId = data === undefined ? undefined : text(data['sessionId']);
      subscriptions = closeOpen(subscriptions, event.time, sessionId);
      // 已解链的 agent 不该再靠迟到的 result 开出一条活订阅。
      for (const [actionId, opened] of pending) {
        if (sessionId === undefined || opened.agentSessionId === sessionId) pending.delete(actionId);
      }
      continue;
    }
    if (event.type !== 'action/call' && event.type !== 'action/result') continue;
    const data = record(event.data);
    const actionId = data === undefined ? undefined : text(data['actionId']);
    if (data === undefined || actionId === undefined) continue;
    if (event.type === 'action/call') {
      const name = text(data['name']);
      const agentSessionId = text(data['agentSessionId']);
      const args = record(data['args']);
      if (name === 'subscribe') {
        const kind = args === undefined ? undefined : text(args['kind']);
        const key = args === undefined ? undefined : args['key'];
        if (agentSessionId === undefined || kind === undefined || key === undefined) continue;
        if (!pending.has(actionId)) pending.set(actionId, { agentSessionId, kind, key });
        continue;
      }
      if (name === 'unsubscribe') {
        const subscriptionId = args === undefined ? undefined : text(args['subscriptionId']);
        if (subscriptionId === undefined) continue;
        subscriptions = subscriptions.map((subscription): SubscriptionState => (
          subscription.subscriptionId === subscriptionId
            && subscription.closedAt === undefined
            && (agentSessionId === undefined || subscription.agentSessionId === agentSessionId)
            ? { ...subscription, closedAt: event.time }
            : subscription
        ));
      }
      continue;
    }
    if (data['status'] !== 'accepted') continue;
    const opened = pending.get(actionId);
    const result = record(data['data']);
    const subscriptionId = result === undefined ? undefined : text(result['subscriptionId']);
    if (opened === undefined || subscriptionId === undefined) continue;
    pending.delete(actionId);
    if (subscriptions.some((subscription) => subscription.subscriptionId === subscriptionId)) continue;
    subscriptions = [...subscriptions, { subscriptionId, ...opened, openedAt: event.time }];
  }
  return subscriptions;
}
