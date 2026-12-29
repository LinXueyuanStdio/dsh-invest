import type { ActionCall, OwnAction, PendingExecutorEvent } from 'dsh-invest-executor';
import { barTimeOf, takeClosedBar, type BarCloseState } from '../mux/bar-close.ts';
import type { MuxHandle, MuxOpener, MuxSink } from '../mux/server.ts';
import { isKindId } from '../../shared/mux/wire.ts';

import { MARKET_KIND_IDS } from '../mux/kinds/market.ts';

const publicKinds: ReadonlySet<string> = new Set(MARKET_KIND_IDS);

export function marketSubscriptionId(executorSessionId: string, actionId: string) {
  return 'market:' + executorSessionId + ':' + actionId;
}

interface Owner {
  executorSessionId: string;
  strategySessionId: string;
  stop(): void;
}

/** Market subscriptions are attached to the host lifetime. Reopen after host restart. */
export function createStrategyMarket(workspace: string, open: MuxOpener,
  append: (executorSessionId: string, event: PendingExecutorEvent) => Promise<void>) {
  const active = new Map<string, Owner>();
  function close(executorSessionId?: string, strategySessionId?: string) {
    for (const owner of active.values()) {
      if (executorSessionId && executorSessionId !== owner.executorSessionId) continue;
      if (strategySessionId && strategySessionId !== owner.strategySessionId) continue;
      owner.stop();
    }
  }
  function forSession(executorSessionId: string): OwnAction['execute'] {
    return async (call: ActionCall) => {
      const strategySessionId = call.strategySessionId;
      const args = call.args as Record<string, unknown> | null;
      const reject = (code: string) => ({ status: 'rejected' as const, data: { code } });
      if (!strategySessionId || call.actor !== 'strategy' || !args) return reject('bad-actor');
      if (call.name === 'unsubscribe') {
        const subscriptionId = args['subscriptionId'];
        const owner = typeof subscriptionId === 'string' ? active.get(subscriptionId) : undefined;
        if (owner?.executorSessionId !== executorSessionId || owner.strategySessionId !== strategySessionId) {
          return reject('unknown-subscription');
        }
        owner.stop();
        return { status: 'accepted', data: { subscriptionId } };
      }
      const kind = args['kind'];
      const key = args['key'];
      if (call.name !== 'subscribe' || typeof kind !== 'string' || !isKindId(kind) || !publicKinds.has(kind)
        || !key || typeof key !== 'object' || Array.isArray(key) || 'credential' in key) return reject('unsupported');
      const closedOnly = kind === 'bars' && 'closedOnly' in key && key.closedOnly === true;
      const bar: BarCloseState<{ payload: unknown; meta?: Parameters<MuxSink['push']>[1] }> = {};
      const subscriptionId = marketSubscriptionId(executorSessionId, call.actionId);
      if (active.has(subscriptionId) || active.size >= 256) return reject('subscription-limit');
      const controller = new AbortController();
      let handle: MuxHandle | undefined;
      const owner = {
        strategySessionId, executorSessionId,
        stop() {
          active.delete(subscriptionId);
          controller.abort();
          handle?.stop();
        },
      };
      active.set(subscriptionId, owner);
      // Keep ordered trades and closed bars. Report overflow instead of silently skipping a gap.
      const pending: Record<string, unknown>[] = [];
      const journal = kind === 'trades' || kind === 'bars' || kind === 'liquidations';
      let writing = false;
      async function flush() {
        writing = true;
        try {
          while (pending.length && !controller.signal.aborted) {
            const data = { strategySessionId, subscriptionId, kind, ...pending.shift()! };
            await append(executorSessionId, { v: 2, type: 'plugin:strategy-market', ignorable: true, data });
          }
        } catch {
          owner.stop();
        } finally {
          writing = false;
        }
      }
      function push(frame: Record<string, unknown>) {
        if (controller.signal.aborted) return false;
        if (pending.length >= 64) {
          pending.splice(0, pending.length, { code: 'overflow' });
          return false;
        }
        if (!journal && 'payload' in frame && pending.length && 'payload' in pending.at(-1)!) pending.pop();
        pending.push(frame);
        if (!writing) void flush();
        return true;
      }
      try {
        handle = await open({ workspace, kind, key, signal: controller.signal, sink: {
          // Filter per downstream consumer. The shared subscription still delivers intrabar updates.
          push(payload, meta) {
            const frame = { payload, ...(meta && { meta }) };
            if (!closedOnly) return push(frame);
            const time = barTimeOf(payload);
            if (time === undefined) return meta?.closed ? push(frame) : true;
            const ready = takeClosedBar(bar, time, frame, meta?.closed === true);
            if (!ready || ready === 'coalesced') return true;
            return ready.meta?.closed ? push(ready) : push({ ...ready, meta: { ...ready.meta, inferredClose: true } });
          },
          error: code => { push({ code }); }, status: status => { push({ status }); },
        } });
        if (controller.signal.aborted) {
          handle.stop();
          return reject('closed');
        }
        return { status: 'accepted', data: { subscriptionId } };
      } catch {
        owner.stop();
        return reject('unsupported');
      }
    };
  }
  return { close, forSession };
}
