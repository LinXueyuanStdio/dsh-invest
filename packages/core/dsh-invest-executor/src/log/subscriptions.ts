import type { ActionCallLog, ActionDescriptor } from './contract.ts';
import { ComposeErrorLog } from './contract.ts';
import type { OwnActionLog, OwnActionResultLog } from './compose.ts';

export interface SubscriptionPortLog {
  open(input: { agentSessionId: string; kind: string; key: unknown }): Promise<{ subscriptionId: string }>;
  close(input: { agentSessionId: string; subscriptionId: string }): Promise<boolean>;
}

const SUBSCRIBE_SCHEMA: ActionDescriptor['inputSchema'] = Object.freeze({
  type: 'object',
  required: ['kind', 'key'],
  properties: {
    kind: { type: 'string', minLength: 1 },
    key: {},
  },
});

const UNSUBSCRIBE_SCHEMA: ActionDescriptor['inputSchema'] = Object.freeze({
  type: 'object',
  required: ['subscriptionId'],
  properties: {
    subscriptionId: { type: 'string', minLength: 1 },
  },
});

function rejected(code: string, message: string): OwnActionResultLog {
  return { status: 'rejected', data: { code, message } };
}

function plainArgs(call: ActionCallLog): Record<string, unknown> | undefined {
  const args = call.args;
  if (args === null || typeof args !== 'object' || Array.isArray(args)) return undefined;
  return args as Record<string, unknown>;
}

type AgentGate =
  | { readonly ok: true; readonly agentSessionId: string }
  | { readonly ok: false; readonly result: OwnActionResultLog };

/** 订阅属于某个 agent session：没有它的调用无法归属，也进不了投递。 */
function agentGate(call: ActionCallLog, args: Record<string, unknown> | undefined): AgentGate {
  if (call.actor !== 'agent') return { ok: false, result: rejected('bad-actor', `${call.name} requires actor agent`) };
  const agentSessionId = call.agentSessionId;
  if (typeof agentSessionId !== 'string' || agentSessionId.trim() === '') {
    return { ok: false, result: rejected('missing-agent-session', `${call.name} requires agentSessionId`) };
  }
  if (args === undefined) return { ok: false, result: rejected('bad-args', `${call.name} args must be a plain object`) };
  return { ok: true, agentSessionId };
}

function subscribeAction(port: SubscriptionPortLog): OwnActionLog {
  return {
    descriptor: { name: 'subscribe', owner: 'compose', riskClass: 'write', inputSchema: SUBSCRIBE_SCHEMA },
    async execute(call) {
      const args = plainArgs(call);
      const gate = agentGate(call, args);
      if (!gate.ok) return gate.result;
      const kind = args!['kind'];
      if (typeof kind !== 'string' || kind.trim() === '') return rejected('bad-args', 'subscribe requires kind');
      const key = args!['key'];
      if (key === undefined) return rejected('bad-args', 'subscribe requires key');
      const { subscriptionId } = await port.open({ agentSessionId: gate.agentSessionId, kind, key });
      return { status: 'accepted', data: { subscriptionId } };
    },
  };
}

function unsubscribeAction(port: SubscriptionPortLog): OwnActionLog {
  return {
    descriptor: { name: 'unsubscribe', owner: 'compose', riskClass: 'write', inputSchema: UNSUBSCRIBE_SCHEMA },
    async execute(call) {
      const args = plainArgs(call);
      const gate = agentGate(call, args);
      if (!gate.ok) return gate.result;
      const subscriptionId = args!['subscriptionId'];
      if (typeof subscriptionId !== 'string' || subscriptionId.trim() === '') {
        return rejected('bad-args', 'unsubscribe requires subscriptionId');
      }
      const closed = await port.close({ agentSessionId: gate.agentSessionId, subscriptionId });
      if (!closed) throw new ComposeErrorLog('unknown-subscription', subscriptionId);
      return { status: 'accepted', data: { subscriptionId } };
    },
  };
}

export function createSubscriptionActionsLog(port: SubscriptionPortLog): OwnActionLog[] {
  return [subscribeAction(port), unsubscribeAction(port)];
}
