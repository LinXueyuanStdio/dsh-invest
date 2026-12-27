import { createExecutorBridge } from 'dsh-invest-executor-bridge';
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import type { ExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence';
import type { LiveBars, LiveSubscription } from '../feed/live.ts';
import type { FeedBar } from '../feed/index.ts';
import { describeError } from '../../shared/errors.ts';
import { createAutomationRuntime, type AutomationDispatchOrder, type AutomationSend, type AutomationView } from './automation-runtime.ts';
import type { ExecutorSessionHost } from './executor-session-host.ts';
import type { AutomationCapital } from './automation-capital.ts';

type Runtime = ReturnType<typeof createAutomationRuntime>;
export type AutomationControl = Pick<Runtime, 'preview' | 'list' | 'start' | 'stop'>;
interface Options {
  host: Pick<ExecutorSessionHost, 'inspect' | 'composeOf' | 'wake' | 'activeIds'>;
  persistence: Pick<ExecutorSessionPersistence, 'read'>;
  capital?: AutomationCapital;
  canonicalTicker?(executorId: string, ticker: string): string;
  marketOf(executorId: string): string | undefined;
  live(): Pick<LiveBars, 'subscribe'>;
  warn(message: string): void;
}

const MINUTE = 60_000;
const PULSE = 1_000;

// 行情源可能按批重放历史。仅使用明确收盘或已出现后继的 1m bar，拒绝过期回补。
function closedMinute(emit: (close: number, at: number) => void): Parameters<LiveBars['subscribe']>[1] {
  let latest: FeedBar | undefined;
  let sent = -Infinity;
  return ({ bar, closed }) => {
    if (!Number.isFinite(bar.time) || (latest && bar.time < latest.time)) return;
    const previous = latest;
    latest = bar;
    const report = (value: FeedBar) => {
      const at = value.time + MINUTE;
      const age = Date.now() - at;
      if (at <= sent || age < 0 || age >= MINUTE || !Number.isFinite(value.close) || value.close <= 0) return;
      sent = at;
      emit(value.close, at);
    };
    if (previous && previous.time < bar.time) report(previous);
    if (closed) report(bar);
  };
}

function inactive(): never {
  throw Object.assign(new Error('Session is not attached'), { code: 'session-not-running' });
}

/** 与持有写锁的会话同寿命。旧句柄的在途操作不能借用下一次 attach 的 compose。 */
export function createAutomationHost(options: Options) {
  const attached = new Map<string, ReturnType<typeof bind>>();

  function bind(id: string) {
    const compose = options.host.composeOf(id);
    const stopping = new Set<string>();
    const feeds = new Map<string, LiveSubscription>();
    let timer: ReturnType<typeof setInterval> | undefined;
    let polling = false;
    let closed = false;
    const check = () => {
      if (closed || !compose || options.host.composeOf(id) !== compose || !options.host.activeIds().includes(id)) inactive();
      return compose;
    };
    // 每条策略只保留最新检查点，否则等待穿越时会每分钟多保留一份完整状态。
    // 其余回报保留原有日志顺序，便于按审批 id 关联请求与裁决。
    let cursor = 0;
    const events: ExecutorEvent[] = [];
    const checkpoints = new Map<string, number>();
    const runtime = createAutomationRuntime({
      ...options.capital,
      marketOf: options.marketOf,
      canonicalTicker: options.canonicalTicker,
      inspect: (session) => options.host.inspect(session),
      async read() {
        const delta = await options.persistence.read(id, { fromSeq: cursor + 1 });
        for (const event of delta) {
          if (event.seq <= cursor) continue;
          cursor = event.seq;
          if (event.type === 'plugin:automation') {
            const key = (event.data as { id?: unknown } | null)?.id;
            const index = typeof key === 'string' ? checkpoints.get(key) : undefined;
            if (index !== undefined) events[index] = event;
            else {
              if (typeof key === 'string') checkpoints.set(key, events.length);
              events.push(event);
            }
          } else if (event.type === 'risk/kill-switch' || event.type.startsWith('approval/')) {
            events.push(event);
          } else if (event.type.startsWith('order/') || event.type.startsWith('action/')) {
            const row = event.data as Record<string, unknown>;
            if (String(row['clientOrderId']).startsWith('auto') || String(row['actionId']).startsWith('automation:')) events.push(event);
          }
        }
        return events;
      },
      append: (_, event) => check().append(event),
      async submit(_, call) {
        const result = await createExecutorBridge(check()).submit(call);
        if (result.ok && !closed) options.host.wake(id);
        return result;
      },
    });

    function fail(error: unknown) {
      if (!closed) options.warn(`automation update failed: ${describeError(error)}`);
    }

    function update(items: readonly AutomationView[]) {
      if (closed) return;
      const running = items.filter((item) => item.status === 'running');
      if (running.length && timer === undefined) {
        timer = setInterval(() => {
          if (polling || closed) return;
          polling = true;
          void runtime.tick(id).then(update).catch(fail).finally(() => { polling = false; });
        }, PULSE);
        timer.unref?.();
      } else if (!running.length && timer !== undefined) {
        clearInterval(timer);
        timer = undefined;
      }
      const watching = new Set<string>();
      for (const { instrument, plan } of running) {
        if (plan.kind !== 'condition') continue;
        const key = JSON.stringify([instrument.venue, instrument.market, instrument.ticker]);
        watching.add(key);
        if (feeds.has(key)) continue;
        try {
          const receive = closedMinute((close, at) => {
            if (!closed) void runtime.tick(id, { instrument, close, at }).then(update).catch(fail);
          });
          feeds.set(key, options.live().subscribe({ ...instrument, timeframe: '1', limit: 3 }, receive));
        } catch (error) {
          fail(error); // 下一拍重试订阅，不以旧价代替。
        }
      }
      for (const [key, feed] of feeds) {
        if (watching.has(key)) continue;
        feeds.delete(key);
        try { feed.stop(); } catch (error) { fail(error); }
      }
    }

    return {
      restore() { void runtime.list(id).then(update).catch(fail); },
      list: () => runtime.list(id),
      preview(input: unknown) {
        check();
        return runtime.preview(id, input);
      },
      async start(input: unknown, signal?: AbortSignal) {
        check();
        const item = await runtime.start(id, input, signal);
        update(await runtime.list(id));
        return item;
      },
      async stop(automationId: string) {
        check();
        const key = automationId.toLowerCase();
        stopping.add(key);
        try {
          const item = await runtime.stop(id, automationId);
          update(await runtime.list(id));
          return item;
        } finally {
          stopping.delete(key);
        }
      },
      // 与启停共用串行队列。等待资金复核时收到的停用请求也要生效。
      dispatch<T>(actionId: string, order: AutomationDispatchOrder, send: AutomationSend<T>) {
        check();
        const checkActive = () => {
          check();
          if (stopping.has(actionId.split(':')[1]!)) inactive();
        };
        return runtime.dispatch(id, actionId, order, (checkBeforePlace) => {
          checkActive();
          return send(async () => {
            await checkBeforePlace();
            checkActive();
          });
        });
      },
      close() {
        closed = true;
        clearInterval(timer);
        for (const feed of feeds.values()) {
          try { feed.stop(); } catch (error) { options.warn(describeError(error)); }
        }
        feeds.clear();
      },
    };
  }

  function detach(id: string) {
    attached.get(id)?.close();
    attached.delete(id);
  }
  return {
    attach(id: string) {
      detach(id);
      const binding = bind(id);
      attached.set(id, binding);
      binding.restore();
    },
    detach,
    dispose() { for (const id of attached.keys()) detach(id); },
    dispatch<T>(id: string, actionId: string, order: AutomationDispatchOrder, send: AutomationSend<T>) {
      return (attached.get(id) ?? inactive()).dispatch(actionId, order, send);
    },
    list: (id: string) => (attached.get(id) ?? bind(id)).list(),
    preview: async (id: string, input: unknown) => (attached.get(id) ?? inactive()).preview(input),
    start: async (id: string, input: unknown, signal?: AbortSignal) => (attached.get(id) ?? inactive()).start(input, signal),
    stop: async (id: string, automationId: string) => (attached.get(id) ?? inactive()).stop(automationId),
  } satisfies AutomationControl & Pick<Runtime, 'dispatch'> & { attach(id: string): void; detach(id: string): void; dispose(): void };
}
