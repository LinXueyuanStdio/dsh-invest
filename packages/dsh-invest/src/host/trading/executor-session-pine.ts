/**
 * 会话内 Pine 信号的求值器。
 *
 * 一条 feed 就是一个 `(venue, ticker, market?, timeframe)` 的实时订阅；同一 feed 上
 * 挂多个触发器的脚本。补历史与实时帧共用 `liveRegistry`，所以这里不新建上游。
 *
 * 只在**收盘** bar 上求值：流式源的 `closed`，或出现更晚的一根。第一轮补历史/priming
 * 只播种，不补发历史切换；重启/换脚本/重新 arm 都把基线推到最新 bar。
 *
 * @module dsh-invest/host/trading/executor-session-pine
 */

import type { PendingExecutorEvent } from 'dsh-invest-executor';
import type { ExecutorEvent } from 'dsh-invest-executor-session-format';
import type { ExecutorSessionHandle } from 'dsh-invest-executor-session';
import type { ScriptEngine, ScriptMarket, ScriptSession, ScriptSnapshot } from '../../shared/indicator/engine.ts';
import { canonicalTimeframe } from '../../shared/market/time.ts';
import { velaTimeframe } from '../../shared/invest/timeframe.ts';
import type { FeedBar } from '../feed/index.ts';
import type { LiveBars, LiveSubscription } from '../feed/live.ts';
import { foldTriggers, type TriggerState } from './executor-session-triggers.ts';
import { foldScripts, type SessionScript } from './executor-session-scripts.ts';
import { bindingOf, readBinding, type BindingState } from './script-binding.ts';

/** 一条 feed 的行情身份；全部是结构化字段。 */
export interface PineFeedQuery {
  readonly venue: string;
  readonly ticker: string;
  readonly market?: string;
  readonly timeframe: string;
  readonly session?: 'regular' | 'extended';
}

export interface PineSignalWatchDeps {
  /** 共享实时源；与浏览器/会话行情走同一条 `liveRegistry`。 */
  readonly live: () => Pick<LiveBars, 'subscribe'>;
  /** 补历史；走宿主行情缓存。 */
  readonly readBars: (query: PineFeedQuery, limit: number) => Promise<readonly FeedBar[]>;
  readonly engine: () => ScriptEngine | undefined;
  readonly market: (query: PineFeedQuery) => Promise<ScriptMarket>;
  /** 一次触发；宿主负责准入、落盘与投递。 */
  readonly fire: (
    executorSessionId: string,
    input: {
      readonly triggerId: string;
      readonly occurrenceKey: string;
      readonly evidence: Readonly<Record<string, unknown>>;
    },
  ) => Promise<unknown>;
  readonly journal?: (executorSessionId: string, event: PendingExecutorEvent) => Promise<void> | undefined;
  readonly watchAppend: (executorSessionId: string, listener: (event: ExecutorEvent) => void) => () => void;
  readonly warn?: (message: string) => void;
}

export interface PineSignalWatch {
  attach(handle: ExecutorSessionHandle): void;
  detach(executorSessionId: string): void;
  dispose(): void;
}

const HISTORY_BARS = 300;
const MAX_FEEDS = 64;
const RUN_TIMEOUT_MS = 5_000;

interface Running {
  session: ScriptSession;
  through: number;
  tail: FeedBar;
  output: ScriptSnapshot;
  engine: ScriptEngine;
  abort: AbortController;
}

interface Feed {
  readonly key: string;
  readonly query: PineFeedQuery;
  readonly subscription: LiveSubscription;
  readonly buffer: Map<number, FeedBar>;
  latest: number;
  seeded: boolean;
  loadingHistory: boolean;
  readonly triggers: Set<string>;
  queue: Promise<void>;
  readonly runs: Map<string, Running>;
  readonly starts: Map<string, number>;
  readonly states: Map<string, BindingState>;
  readonly disabled: Set<string>;
  generation: number;
}

interface Attached {
  readonly handle: ExecutorSessionHandle;
  readonly feeds: Map<string, Feed>;
  triggers: Map<string, TriggerState>;
  scripts: Map<string, SessionScript>;
  baselines: Map<string, number>;
  readonly warned: Set<string>;
  unsubscribe?: () => void;
  timer?: ReturnType<typeof setTimeout>;
  loading: boolean;
  pending: boolean;
  closed: boolean;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function record(value: unknown): Record<string, unknown> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null
    ? value as Record<string, unknown>
    : undefined;
}

function feedKeyOf(query: PineFeedQuery): string {
  return [query.venue, query.ticker, query.market ?? '', query.timeframe, query.session ?? 'regular'].join('\u0000');
}

function labelOf(query: PineFeedQuery): string {
  return `pine:${query.venue}:${query.ticker}:${query.timeframe}`;
}

function runKey(script: SessionScript, params: Readonly<Record<string, unknown>>) {
  return JSON.stringify([script.scriptId, script.revision, params.inputs, params.props]);
}

function stopRun(feed: Feed, key: string) {
  const running = feed.runs.get(key);
  running?.abort.abort();
  running?.session.stop();
  feed.runs.delete(key);
}

/**
 * 造求值器。
 * @param deps - 实时源、历史、引擎、触发与诊断端口。
 * @returns 与 `executor-session-market` 同生命周期的 attach/detach 面。
 */
export function createPineSignalWatch(deps: PineSignalWatchDeps): PineSignalWatch {
  const sessions = new Map<string, Attached>();
  const warn = deps.warn ?? (() => {});

  function journal(executorSessionId: string, event: PendingExecutorEvent): void {
    if (deps.journal === undefined) return;
    try {
      void deps.journal(executorSessionId, event)?.catch((error: unknown) => {
        warn(`[pine] journal failed(${executorSessionId}):${error instanceof Error ? error.message : String(error)}`);
      });
    } catch (error) {
      warn(`[pine] journal failed(${executorSessionId}):${error instanceof Error ? error.message : String(error)}`);
    }
  }

  function degrade(attached: Attached, key: string, watchId: string, reason: string): void {
    const scoped = `${watchId}\u0000${key}`;
    if (attached.warned.has(scoped)) return;
    attached.warned.add(scoped);
    warn(`[pine] ${watchId} ${key}: ${reason}`);
    journal(attached.handle.id, {
      v: 2,
      type: 'market/watch-degraded',
      data: { watchId: watchId.slice(0, 200), mode: 'push', reason: reason.replace(/\s+/gu, ' ').slice(0, 200) },
    });
  }

  function upsert(feed: Feed, bar: FeedBar): void {
    if (!Number.isFinite(bar.time)) return;
    feed.buffer.set(bar.time, bar);
    if (bar.time > feed.latest) feed.latest = bar.time;
  }

  function history(feed: Feed, through: number, key: string): FeedBar[] {
    const start = feed.starts.get(key);
    const rows = [...feed.buffer.values()]
      .filter(b => b.time <= through && (start === undefined || b.time >= start))
      .sort((a, b) => a.time - b.time);
    if (start !== undefined || !rows.length) return rows;
    return rows.slice(-HISTORY_BARS);
  }

  async function evaluate(attached: Attached, feed: Feed, triggerId: string, through: number, prime: boolean): Promise<void> {
    const state = attached.triggers.get(triggerId);
    if (attached.closed || !feed.triggers.has(triggerId) || feed.disabled.has(triggerId)
      || !state?.armed || state.closed || state.definition?.kind !== 'market.pine') return;
    const params = state.definition.params;
    const binding = bindingOf(params.binding);
    const script = attached.scripts.get(String(params.scriptId));
    if (!script || !binding) return;
    const last = attached.baselines.get(triggerId) ?? feed.latest;
    if (prime ? through !== last : through <= last) return;
    const key = runKey(script, params);
    const generation = feed.generation;
    const valid = () => !attached.closed && generation === feed.generation && feed.triggers.has(triggerId);
    const engine = deps.engine();
    if (!engine) {
      degrade(attached, 'engine-missing', 'pine:' + triggerId, 'engine-missing');
      attached.baselines.set(triggerId, through);
      return;
    }
    let run = feed.runs.get(key);
    if (run && run.engine !== engine) { stopRun(feed, key); run = undefined; }
    const bar = feed.buffer.get(through);
    if (!bar) return;
    const controller = run?.abort ?? new AbortController();
    const timer = setTimeout(() => controller.abort(), RUN_TIMEOUT_MS);
    const signal = controller.signal;
    try {
      const advance = async (): Promise<Running> => {
        const selection = { fields: ['plots', 'alerts', 'broker'] as const, last: 2 };
        if (run) {
          if (bar.time > run.through) {
            // 补历史的最后一根可能尚未收盘，先把它同步到最终版本。
            const tail = feed.buffer.get(run.through);
            await run.session.notifyBars(tail && tail !== run.tail ? [tail, bar] : [bar], signal);
            signal.throwIfAborted();
            run.output = run.session.snapshot(selection);
            run.through = bar.time;
            run.tail = bar;
          }
          return run;
        }
        const prepared = await engine.prepare(script.body, {
          inputs: record(params.inputs), props: record(params.props),
        });
        const market = await deps.market(feed.query);
        signal.throwIfAborted();
        const bars = history(feed, bar.time, key);
        const session = await engine.execute({ prepared, market, bars, signal, mode: 'live' });
        if (signal.aborted || !valid()) { session.stop(); throw new Error('脚本订阅已变更'); }
        try {
          const output = session.snapshot({ fields: selection.fields });
          const running = { session, through: bar.time, tail: bar, output, engine, abort: controller };
          feed.starts.set(key, bars[0]!.time);
          feed.runs.set(key, running);
          return running;
        } catch (error) { session.stop(); throw error; }
      };
      let rejectTimeout!: () => void;
      const timeout = new Promise<never>((_, reject) => { rejectTimeout = () => reject(new Error('timeout')); });
      signal.addEventListener('abort', rejectTimeout, { once: true });
      try { run = await Promise.race([advance(), timeout]); }
      finally { signal.removeEventListener('abort', rejectTimeout); }
    } catch (error) {
      controller.abort();
      stopRun(feed, key);
      if (valid()) {
        degrade(attached, 'script:' + script.revision, 'pine:' + triggerId, String(error));
        attached.baselines.set(triggerId, through);
        feed.states.delete(triggerId);
      }
      return;
    } finally { clearTimeout(timer); }
    if (!valid()) return;
    const output = run.output;
    const previous = feed.states.get(triggerId) ?? {};
    if (binding.kind === 'plot') {
      const plot = output.plots.find(p => p.title === binding.name || p.key === binding.name);
      const prior = plot?.values.slice(0, -1).reverse().find((v): v is number => typeof v === 'number');
      if (prior !== undefined) previous.previous = prior;
    }
    feed.states.set(triggerId, previous);
    attached.baselines.set(triggerId, through);
    let evidence;
    try {
      evidence = readBinding(binding, output, bar.time, previous);
    } catch (error) {
      feed.disabled.add(triggerId);
      degrade(attached, 'binding:' + script.revision, 'pine:' + triggerId, String(error) + '，请重新绑定输出');
      return;
    }
    if (prime || !evidence || !valid()) return;
    await deps.fire(attached.handle.id, {
      triggerId, occurrenceKey: String(bar.time),
      evidence: {
        ...evidence, scriptId: script.scriptId, scriptRevision: script.revision, binding,
        close: bar.close, barTime: bar.time, timeframe: feed.query.timeframe,
        venue: feed.query.venue, ticker: feed.query.ticker,
        ...(feed.query.market === undefined ? {} : { market: feed.query.market }),
      },
    });
  }

  function enqueue(attached: Attached, feed: Feed, triggerId: string, through: number, prime = false): void {
    feed.queue = feed.queue
      .then(() => evaluate(attached, feed, triggerId, through, prime))
      .catch((error: unknown) => {
        warn(`[pine] evaluate failed(${attached.handle.id}/${triggerId}):${error instanceof Error ? error.message : String(error)}`);
      });
  }

  function primeFeed(attached: Attached, feed: Feed): void {
    if (attached.closed || attached.feeds.get(feed.key) !== feed) return;
    feed.seeded = true;
    for (const id of feed.triggers) {
      attached.baselines.set(id, feed.latest);
      enqueue(attached, feed, id, feed.latest, true);
    }
  }

  function onBar(attached: Attached, feed: Feed, event: { readonly bar: FeedBar; readonly closed: boolean }): void {
    if (attached.closed) return;
    const bar = event.bar;
    const prior = feed.latest;
    const newer = bar.time > prior;
    upsert(feed, bar);
    if (!feed.seeded) {
      if (!feed.loadingHistory) queueMicrotask(() => { if (!feed.seeded) primeFeed(attached, feed); });
      return;
    }
    if (!event.closed && !newer) return;
    const through = event.closed ? bar.time : prior;
    for (const triggerId of [...feed.triggers]) enqueue(attached, feed, triggerId, through);
  }

  async function seed(attached: Attached, feed: Feed): Promise<void> {
    try {
      const rows = await deps.readBars(feed.query, HISTORY_BARS);
      for (const bar of rows) if (!feed.buffer.has(bar.time)) upsert(feed, bar);
    } catch (error) {
      degrade(attached, 'history', labelOf(feed.query),
        `history-unavailable: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      feed.loadingHistory = false;
      if (!feed.seeded && feed.buffer.size) primeFeed(attached, feed);
    }
  }

  function openFeed(attached: Attached, key: string, query: PineFeedQuery): Feed | undefined {
    if (attached.feeds.size >= MAX_FEEDS) {
      degrade(attached, 'too-many-feeds', labelOf(query), 'too-many-feeds');
      return undefined;
    }
    let created: Feed | undefined;
    let subscription: LiveSubscription;
    const liveTimeframe = velaTimeframe(query.timeframe);
    if (liveTimeframe === undefined) {
      degrade(attached, 'timeframe', labelOf(query), `bad-timeframe:${query.timeframe}`);
      return undefined;
    }
    try {
      subscription = deps.live().subscribe({ ...query, timeframe: liveTimeframe }, (event) => {
        if (created !== undefined) onBar(attached, created, event);
      });
    } catch (error) {
      degrade(attached, 'feed', labelOf(query),
        `feed-unavailable: ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    }
    created = {
      key,
      query,
      subscription,
      buffer: new Map(),
      latest: 0,
      seeded: false,
      loadingHistory: true,
      triggers: new Set(),
      queue: Promise.resolve(),
      runs: new Map(), starts: new Map(), states: new Map(), disabled: new Set(), generation: 0,
    };
    attached.feeds.set(key, created);
    journal(attached.handle.id, {
      v: 2, type: 'market/watch-opened', data: { watchId: labelOf(query).slice(0, 200), mode: 'push' },
    });
    void seed(attached, created);
    return created;
  }

  function stopFeed(attached: Attached, feed: Feed, reason: string): void {
    try {
      feed.subscription.stop();
    } catch (error) {
      warn(`[pine] stop feed failed(${feed.key}):${error instanceof Error ? error.message : String(error)}`);
    }
    feed.generation++;
    for (const key of feed.runs.keys()) stopRun(feed, key);
    attached.feeds.delete(feed.key);
    journal(attached.handle.id, {
      v: 2, type: 'market/watch-closed', data: { watchId: labelOf(feed.query).slice(0, 200), reason },
    });
  }

  function reconcile(attached: Attached): void {
    if (attached.closed) return;
    const desired = new Map<string, { query: PineFeedQuery; triggerIds: string[] }>();
    for (const state of attached.triggers.values()) {
      if (!state.armed || state.closed || state.definition?.kind !== 'market.pine') continue;
      const params = state.definition.params;
      const scriptId = text(params['scriptId']);
      const venue = text(params['venue']);
      const ticker = text(params['ticker']);
      const rawTimeframe = text(params['timeframe']);
      const timeframe = rawTimeframe === undefined ? undefined : canonicalTimeframe(rawTimeframe);
      if (scriptId === undefined || venue === undefined || ticker === undefined || timeframe === undefined) continue;
      if (!attached.scripts.has(scriptId)) {
        degrade(attached, 'script-missing', `pine:${state.triggerId}`, 'script-missing');
        continue;
      }
      if (!bindingOf(params.binding)) {
        degrade(attached, 'binding', 'pine:' + state.triggerId, '缺少有效 binding，请重新绑定输出');
        continue;
      }
      const market = text(params['market']);
      const session = params['session'];
      const query: PineFeedQuery = {
        venue,
        ticker,
        ...(market === undefined ? {} : { market }),
        timeframe,
        ...(session === 'regular' || session === 'extended' ? { session } : {}),
      };
      const key = feedKeyOf(query);
      const entry = desired.get(key);
      if (entry === undefined) desired.set(key, { query, triggerIds: [state.triggerId] });
      else entry.triggerIds.push(state.triggerId);
    }
    for (const feed of [...attached.feeds.values()]) {
      if (!desired.has(feed.key)) stopFeed(attached, feed, 'reconciled');
    }
    for (const [key, entry] of desired) {
      const feed = attached.feeds.get(key) ?? openFeed(attached, key, entry.query);
      if (feed === undefined) continue;
      const wanted = new Set(entry.triggerIds);
      const activeKeys = new Set<string>();
      for (const id of wanted) {
        const params = attached.triggers.get(id)!.definition!.params;
        activeKeys.add(runKey(attached.scripts.get(String(params.scriptId))!, params));
      }
      for (const key of feed.runs.keys()) if (!activeKeys.has(key)) stopRun(feed, key);
      for (const key of feed.starts.keys()) if (!activeKeys.has(key)) feed.starts.delete(key);
      for (const triggerId of [...feed.triggers]) {
        if (!wanted.has(triggerId) || !attached.baselines.has(triggerId)) {
          feed.triggers.delete(triggerId);
          feed.states.delete(triggerId);
          feed.disabled.delete(triggerId);
        }
      }
      for (const triggerId of wanted) {
        feed.triggers.add(triggerId);
        if (!attached.baselines.has(triggerId)) {
          attached.baselines.set(triggerId, feed.latest);
          if (feed.seeded) enqueue(attached, feed, triggerId, feed.latest, true);
        }
      }
    }
  }

  async function reload(attached: Attached): Promise<void> {
    if (attached.closed) return;
    if (attached.loading) {
      attached.pending = true;
      return;
    }
    attached.loading = true;
    try {
      const events: ExecutorEvent[] = [];
      for await (const event of attached.handle.events()) events.push(event);
      attached.triggers = foldTriggers(events);
      attached.scripts = foldScripts(events);
      reconcile(attached);
    } catch (error) {
      warn(`[pine] reload failed(${attached.handle.id}):${error instanceof Error ? error.message : String(error)}`);
    } finally {
      attached.loading = false;
      if (attached.pending && !attached.closed) {
        attached.pending = false;
        schedule(attached);
      }
    }
  }

  function schedule(attached: Attached): void {
    if (attached.closed || attached.timer !== undefined) return;
    attached.timer = setTimeout(() => {
      attached.timer = undefined;
      void reload(attached);
    }, 0);
    (attached.timer as { unref?: () => void }).unref?.();
  }

  function onEvent(attached: Attached, event: ExecutorEvent): void {
    if (attached.closed) return;
    if (event.type === 'session/stopped' || event.type === 'session/failed') {
      detach(attached.handle.id);
      return;
    }
    /*
     * 只对会改变脚本/触发器状态的事件重读日志。trigger/fired、inject/* 与
     * market/watch-* 都是求值器自己写的，跟着重读会形成「写一条 → 重读 → 再写」的环。
     */
    if (event.type !== 'trigger/defined' && event.type !== 'trigger/armed'
      && event.type !== 'trigger/disarmed' && event.type !== 'trigger/rebased'
      && event.type !== 'script/written' && event.type !== 'script/removed') return;
    for (const feed of attached.feeds.values()) feed.generation++;
    const data = record(event.data);
    if (event.type === 'trigger/rebased' || event.type === 'trigger/disarmed' || event.type === 'trigger/defined') {
      const triggerId = data === undefined ? undefined : text(data['triggerId']);
      if (triggerId !== undefined) attached.baselines.delete(triggerId);
    }
    if (event.type === 'script/written' || event.type === 'script/removed') {
      const scriptId = data === undefined ? undefined : text(data['scriptId']);
      if (scriptId !== undefined) {
        for (const state of attached.triggers.values()) {
          if (state.definition?.kind === 'market.pine' && state.definition.params['scriptId'] === scriptId) {
            attached.baselines.delete(state.triggerId);
          }
        }
      }
    }
    schedule(attached);
  }

  function detach(executorSessionId: string): void {
    const attached = sessions.get(executorSessionId);
    if (attached === undefined) return;
    attached.closed = true;
    sessions.delete(executorSessionId);
    if (attached.timer !== undefined) clearTimeout(attached.timer);
    attached.timer = undefined;
    attached.unsubscribe?.();
    attached.unsubscribe = undefined;
    for (const feed of [...attached.feeds.values()]) stopFeed(attached, feed, 'detached');
    attached.baselines.clear();
  }

  return {
    attach(handle) {
      if (sessions.has(handle.id)) return;
      const attached: Attached = {
        handle,
        feeds: new Map(),
        triggers: new Map(),
        scripts: new Map(),
        baselines: new Map(),
        warned: new Set(),
        loading: false,
        pending: false,
        closed: false,
      };
      sessions.set(handle.id, attached);
      try {
        attached.unsubscribe = deps.watchAppend(handle.id, (event) => { onEvent(attached, event); });
      } catch (error) {
        warn(`[pine] watch append failed(${handle.id}):${error instanceof Error ? error.message : String(error)}`);
      }
      void reload(attached);
    },
    detach,
    dispose() {
      for (const id of [...sessions.keys()]) detach(id);
    },
  };
}
