import type { OwnAction, PendingExecutorEvent } from 'dsh-invest-executor';

interface MessagePort {
  executorSessionId: string;
  agents(): unknown;
  listAgents(): Promise<readonly string[]>;
  hasStrategy(strategySessionId: string): Promise<boolean>;
  history(): Promise<readonly { type: string; data?: unknown }[]>;
  append(event: PendingExecutorEvent): Promise<void>;
}

interface Recipient {
  kind?: unknown;
  strategySessionId?: unknown;
  agentSessionId?: unknown;
  broadcast?: unknown;
}

interface Agent {
  followup?(message: unknown): unknown;
}

function reject(code: string, delivered: string[] = []) {
  return { status: 'rejected' as const, data: { code, delivered } };
}

/** One durable receipt per recipient. A reply can only refer to an incoming delivery. */
export function createMessageAction(port: MessagePort): OwnAction {
  return {
    descriptor: {
      name: 'message.send', owner: 'compose', riskClass: 'write',
      inputSchema: {
        type: 'object', required: ['text'], additionalProperties: false,
        properties: {
          text: { type: 'string', minLength: 1, maxLength: 4096 },
          replyTo: { type: 'string' },
          to: { type: 'object', properties: {
            kind: { enum: ['strategy', 'agent'] },
            agentSessionId: { type: 'string' }, strategySessionId: { type: 'string' }, broadcast: { type: 'boolean' },
          } },
        },
      },
      errors: ['bad-args', 'unbound', 'invalid-reply', 'no-recipient', 'specify-recipient', 'offline'],
    },
    async execute(call) {
      const args = call.args as { text?: unknown; to?: Recipient; replyTo?: unknown } | null;
      if (typeof args?.text !== 'string' || !args.text.trim() || args.text.length > 4096) return reject('bad-args');
      const fromStrategy = call.actor === 'strategy';
      if (!fromStrategy && call.actor !== 'agent') return reject('bad-actor');
      const { replyTo, text } = args;
      let to = args.to;
      if (replyTo !== undefined) {
        if (typeof replyTo !== 'string' || !replyTo || to !== undefined) return reject('bad-args');
        const original = (await port.history()).find(event => {
          if (event.type !== 'plugin:executor-message') return false;
          const data = event.data as Record<string, unknown>;
          return data['actionId'] === replyTo && data['sender'] !== call.actor && (fromStrategy
            ? data['strategySessionId'] === call.strategySessionId : data['agentSessionId'] === call.agentSessionId);
        })?.data as Recipient | undefined;
        if (!original) return reject('invalid-reply');
        to = fromStrategy ? { kind: 'agent', agentSessionId: original.agentSessionId }
          : { kind: 'strategy', strategySessionId: original.strategySessionId };
      }
      if (fromStrategy && to === undefined) to = { kind: 'agent' };
      if (!to || to.kind !== (fromStrategy ? 'agent' : 'strategy') ||
        (fromStrategy ? to.strategySessionId !== undefined : to.agentSessionId !== undefined || to.broadcast !== undefined) ||
        (to.broadcast !== undefined && (to.broadcast !== true || to.agentSessionId !== undefined))) return reject('bad-args');
      const strategySessionId = fromStrategy ? call.strategySessionId : to.strategySessionId;
      const agentSessionId = fromStrategy ? to.agentSessionId : call.agentSessionId;
      if (typeof strategySessionId !== 'string' || !await port.hasStrategy(strategySessionId)) return reject('unbound');
      const agents = await port.listAgents();
      if (!agents.length) return reject('no-recipient');
      if (agentSessionId === undefined && !to.broadcast && agents.length > 1) return reject('specify-recipient');
      const selected = agentSessionId ?? agents[0];
      if (typeof selected !== 'string' || !agents.includes(selected) ||
        (!fromStrategy && !call.agentSessionId) || agentSessionId === null) return reject('unbound');
      const delivered: string[] = [];
      const failed: string[] = [];
      for (const recipient of to.broadcast ? agents : [selected]) {
        const data = { actionId: call.actionId, sender: call.actor, strategySessionId, agentSessionId: recipient,
          ...(replyTo === undefined ? {} : { replyTo }), text };
        if (fromStrategy) {
          try {
            const agent = (port.agents() as { get?(agentSessionId: string): Agent } | undefined)?.get?.(recipient);
            if (!agent?.followup) throw new Error('offline');
            await agent.followup({
              id: 'msg_' + port.executorSessionId + '_' + call.actionId + '_' + recipient,
              role: 'user',
              content: [{ type: 'text', text: JSON.stringify({ executorSessionId: port.executorSessionId, ...data }) }],
              source: { kind: 'dsh-invest.executor', kindId: 'message.send', subscriptionId: call.actionId },
            });
          } catch {
            failed.push(recipient);
            continue;
          }
        }
        await port.append({ v: 2, type: 'plugin:executor-message', ignorable: true, data });
        delivered.push(fromStrategy ? recipient : strategySessionId);
      }
      return failed.length ? reject('offline', delivered) : { status: 'accepted', data: { delivered } };
    },
  };
}
