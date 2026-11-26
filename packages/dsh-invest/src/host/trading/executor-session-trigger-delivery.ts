/**
 * trigger/fired 之后把信号交给订阅者。
 *
 * 定义里没有 `subscriptionKind` / `subscriptionKey` = 这条触发不面向 agent（held）；
 * 有目标但一个 agent 都没连 = no-agent，仍要留痕。两种情况都不猜订阅者。
 */

import { isKindId } from '../../shared/mux/wire.ts';
import type { PublishFrame } from '../mux/session-subscriptions.ts';
import type { TriggerDefinition, TriggerFire, TriggerOutcome } from './executor-session-triggers.ts';

export interface TriggerDeliveryInput {
  readonly definition: TriggerDefinition;
  readonly fire: TriggerFire;
  /** 该执行会话当前连着的 agent。 */
  readonly agents: readonly string[];
  readonly publish: (frame: PublishFrame) => Promise<number>;
}

export async function deliverTriggerFire(input: TriggerDeliveryInput): Promise<TriggerOutcome> {
  const kind = input.definition.params['subscriptionKind'];
  const key = input.definition.params['subscriptionKey'];
  if (typeof kind !== 'string' || !isKindId(kind) || key === undefined) return 'held';
  if (input.agents.length === 0) return 'no-agent';
  const delivered = await input.publish({
    kind,
    key,
    payload: {
      triggerId: input.fire.triggerId,
      fireId: input.fire.fireId,
      occurrenceKey: input.fire.occurrenceKey,
    },
    meta: { asOf: input.fire.at },
    agentSessionIds: input.agents,
  });
  return delivered > 0 ? 'injected' : 'no-agent';
}
