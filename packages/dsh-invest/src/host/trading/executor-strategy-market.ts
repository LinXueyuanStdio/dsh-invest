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
  topics: number;
  stop(): void;
}

/** Market subscriptions are attached to the host lifetime. Reopen after host restart. */
export function createStrategyMarket(workspace: string, open: MuxOpener,
  append: (executorSessionId: string, event: PendingExecutorEvent) => Promise<void>,
  publicDataset: (dataset: string) => boolean = () => false) {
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
      if (call.name !== 'subscribe' || typeof kind !== 'string' || !isKindId(kind) || (!publicKinds.has(kind) && kind !== 'dataset')
        || !key || typeof key !== 'object' || Array.isArray(key) || 'credential' in key) return reject('unsupported');
      if (kind === 'dataset' && (Object.keys(key).length !== 1 || !('dataset' in key) ||
        typeof key.dataset !== 'string' || !publicDataset(key.dataset))) return reject('unsupported');
      const closedOnly = kind === 'bars' && 'closedOnly' in key && key.closedOnly === true;
      const boundariesOnly = kind === 'bars' && 'boundariesOnly' in key && key.boundariesOnly === true;
      const symbols = 'symbols' in key ? key.symbols : undefined;
      if (symbols !== undefined && (kind !== 'bars' || 'symbol' in key ||
        !Array.isArray(symbols) || !symbols.length || symbols.length > 512 ||
        symbols.some(symbol => typeof symbol !== 'string' || !symbol.trim() || symbol !== symbol.trim()) ||
        new Set(symbols).size !== symbols.length || !(closedOnly || boundariesOnly))) return reject('bad-symbols');
      if (closedOnly && boundariesOnly) return reject('bad-bar-mode');
      const group = symbols as string[] | undefined;
      const topics = group?.length ?? 1;
      const subscriptionId = marketSubscriptionId(executorSessionId, call.actionId);
      if (active.has(subscriptionId) || active.size >= 256 ||
        Array.from(active.values()).reduce((sum, entry) => sum + entry.topics, topics) > 2048) return reject('subscription-limit');
      const controller = new AbortController();
      const handles: MuxHandle[] = [];
      let timer: ReturnType<typeof setTimeout> | undefined;
      const owner = {
        strategySessionId, executorSessionId, topics,
        stop() {
          active.delete(subscriptionId);
          controller.abort();
          clearTimeout(timer);
          for (const handle of handles) handle.stop();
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
            const entry = group ? { frames: pending.splice(0, 32) } : pending.shift()!;
            const data = { strategySessionId, subscriptionId, kind, ...entry };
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
        if (pending.length >= Math.max(64, topics * 4)) {
          pending.splice(0, pending.length, { code: 'overflow' });
          return false;
        }
        if (!journal && 'payload' in frame && pending.length && 'payload' in pending.at(-1)!) pending.pop();
        pending.push(frame);
        if (!writing && !timer) {
          if (!group) void flush();
          else timer = setTimeout(() => { timer = undefined; void flush(); }, 5);
        }
        return true;
      }
      const attach = async (symbol?: string) => {
        // Preserve the normal per-market identity so groups, charts and single readers share topics.
        const topic = { ...key } as Record<string, unknown>;
        delete topic['symbols'];
        if (symbol) topic['symbol'] = symbol;
        const bar: BarCloseState<{ payload: unknown; meta?: Parameters<MuxSink['push']>[1] }> = {};
        let openedAt = -Infinity;
        let lastDataset: string | undefined;
        const emit = (entry: Record<string, unknown>) => push(symbol ? { symbol, ...entry } : entry);
        const handle = await open({ workspace, kind,
          key: topic, signal: controller.signal, sink: {
            push(payload, meta) {
              if (kind === 'dataset') {
                if (meta?.stale) return true;
                const current = JSON.stringify(payload);
                if (current === lastDataset) return true;
                lastDataset = current;
              }
              const frame = { payload, ...(meta && { meta: meta.closed && meta.receivedAt !== undefined
                ? { ...meta, routedAt: Date.now() } : meta }) };
              if (!closedOnly && !boundariesOnly) return emit(frame);
              const time = barTimeOf(payload);
              if (time === undefined) return meta?.closed ? emit(frame) : true;
              if (boundariesOnly) {
                // Only the opening price is final on the first update. Never infer a missing close.
                if (meta?.closed) {
                  if (time <= (bar.lastTime ?? -Infinity)) return true;
                  bar.lastTime = time;
                  return emit(frame);
                }
                if (time <= Math.max(openedAt, bar.lastTime ?? -Infinity)) return true;
                openedAt = time;
                return emit({ payload, meta: { ...meta, first: true } });
              }
              const ready = takeClosedBar(bar, time, frame, meta?.closed === true);
              if (!ready || ready === 'coalesced') return true;
              return ready.meta?.closed ? emit(ready) : emit({ ...ready, meta: { ...ready.meta, inferredClose: true } });
            },
            error: code => { emit({ code }); }, status: status => { emit({ status }); },
          } });
        if (controller.signal.aborted) handle.stop();
        else handles.push(handle);
      };
      try {
        if (group) await Promise.all(group.map(attach));
        else await attach();
        if (controller.signal.aborted) return reject('closed');
        return { status: 'accepted', data: { subscriptionId } };
      } catch {
        owner.stop();
        return reject('unsupported');
      }
    };
  }
  return { close, forSession };
}
