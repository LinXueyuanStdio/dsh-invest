/**
 * trigger/fired 之后把信号交给订阅者。
 *
 * 定义里点名了 `subscriptionKind` / `subscriptionKey` 就投到那里；没点名就是这条
 * 会话的信号通道（dataset `session-signals`）—— agent 订了才收得到，不订 = 不推。
 * 一个 agent 都没连 = no-agent，仍要留痕。
 */

import { SESSION_SIGNALS_DATASET_ID } from '../../shared/invest/session.ts';
import { isKindId, type KindId } from '../../shared/mux/wire.ts';
import type { PublishFrame } from '../mux/session-subscriptions.ts';
import type { TriggerDefinition, TriggerFire, TriggerOutcome } from './executor-session-triggers.ts';

export interface TriggerDeliveryInput {
  readonly sessionId: string;
  readonly definition: TriggerDefinition;
  readonly fire: TriggerFire;
  /** 该执行会话当前连着的 agent。 */
  readonly agents: readonly string[];
  readonly publish: (frame: PublishFrame) => Promise<number>;
}

/** 投递目标：定义点名的 kind+key，或这条会话的信号通道；点名了却写坏 = 不投。 */
function targetOf(input: TriggerDeliveryInput): { kind: KindId; key: unknown } | undefined {
  const kind = input.definition.params['subscriptionKind'];
  const key = input.definition.params['subscriptionKey'];
  if (kind === undefined && key === undefined) {
    // 与 agent 订阅时的 key 形状一致：sessionId 在 params 里，不是顶层。
    return { kind: 'dataset', key: { dataset: SESSION_SIGNALS_DATASET_ID, params: { sessionId: input.sessionId } } };
  }
  if (typeof kind !== 'string' || !isKindId(kind) || key === undefined) return undefined;
  return { kind, key };
}

export async function deliverTriggerFire(input: TriggerDeliveryInput): Promise<TriggerOutcome> {
  const target = targetOf(input);
  if (target === undefined) return 'held';
  if (input.agents.length === 0) return 'no-agent';
  const delivered = await input.publish({
    kind: target.kind,
    key: target.key,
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
