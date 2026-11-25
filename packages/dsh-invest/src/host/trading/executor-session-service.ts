import type { ComposeExecutor, ExecutorRegistry, PendingExecutorEvent, PumpAuthorize } from 'dsh-invest-executor';
import type { ExecutorSessionHandle, ExecutorSessionState } from 'dsh-invest-executor-session';
import { createExecutorSession, openExecutorSession, reduceExecutorSessionState } from 'dsh-invest-executor-session';
import type { ExecutorSessionPersistence } from 'dsh-invest-executor-session-persistence';
import type { ComposedExecutorRef, ExecutorEvent, ExecutorSessionHeader } from 'dsh-invest-executor-session-format';
import { projectLink } from 'dsh-invest-executor-session-projection';
import type { ClockTimers } from 'dsh-invest-executor-clock';
import type { ApprovalGate, MarketObservationPort, MarketSeries, RiskGate } from 'dsh-invest-executor-loop';
import type { ExecutorSessionRecord, ExecutorSessionSource } from 'dsh-invest-executor-api';
import type { ExecutionHost, OpenedExecution } from './executor-host.ts';
import { createSessionCompose } from './executor-session-compose.ts';
import { createExecutorSessionRuntime, type ExecutorSessionRuntime, type ExecutorSessionRuntimeOptions } from './executor-session-runtime.ts';
import { reconcileExecutorSession, type ReconcileNotifyInput, type ReconcileReport } from './executor-session-reconcile.ts';
import type { ReconcilePolicyConfig } from '../../shared/trading/index.ts';
import { deriveExecutorSessionTitle, latestTitle } from 'dsh-invest-executor-session-title';

export interface ExecutorSessionServiceOptions {
  readonly persistence: ExecutorSessionPersistence;
  readonly registry: ExecutorRegistry;
  readonly market: MarketObservationPort;
  openExecution(entry: ComposedExecutorRef): OpenedExecution | Promise<OpenedExecution>;
  readonly bind?: ExecutionHost['bind'];
  readonly series?: (handle: ExecutorSessionHandle) => readonly MarketSeries[];
  readonly authorize?: PumpAuthorize;
  readonly risk?: RiskGate;
  readonly approval?: ApprovalGate;
  readonly riskFor?: (handle: ExecutorSessionHandle) => RiskGate | undefined;
  readonly approvalFor?: (handle: ExecutorSessionHandle) => ApprovalGate | undefined;
  readonly decideApproval?: (executorSessionId: string, actionId: string, outcome: 'approved' | 'rejected') => boolean | Promise<boolean>;
  readonly setApprovalPolicy?: (executorSessionId: string, actionId: string, policy: 'auto-reject' | 'auto-accept' | 'agent') => boolean;
  readonly now?: () => number;
  readonly timers?: ClockTimers;
  readonly onError?: (executorSessionId: string, error: unknown) => void;
  readonly onAttach?: (handle: ExecutorSessionHandle) => void;
  readonly onDetach?: (executorSessionId: string) => void;
  readonly onUnknownOrder?: (executorSessionId: string) => void;
  readonly createRuntime?: (options: ExecutorSessionRuntimeOptions) => ExecutorSessionRuntime;
  /** 这条执行会话选中的对账策略；由调用方从策略目录解析。 */
  readonly reconcilePolicyFor?: (executorSessionId: string) => Promise<{ readonly id?: string; readonly config?: ReconcilePolicyConfig }>;
  /** 把差异交给 agent（prompt）；返回 false 表示这次没叫醒。 */
  readonly notifyAgent?: (input: ReconcileNotifyInput) => Promise<boolean>;
  /** auto-review 的后台会话；拿不到返回 undefined，由对账方回落到绑定会话。 */
  readonly ensureReviewSession?: (executorSessionId: string) => Promise<string | undefined>;
  /** halt 策略：先停住这条会话。 */
  readonly halt?: (executorSessionId: string) => Promise<void> | void;
}

export interface ExecutorSessionService {
  create(header: ExecutorSessionHeader, options?: { readonly agentSessionId?: string; readonly strategyId?: string }): Promise<ExecutorSessionHandle>;
  /**
   * 只写日志、不 attach 的终态会话（回测结果）。header 里的执行器只是身份占位，
   * 不参与 compose；调用方必须给出已结束的事件（至少 session/stopped）。
   */
  createTerminal(header: ExecutorSessionHeader, options?: {
    readonly agentSessionId?: string;
    readonly strategyId?: string;
    readonly title?: string;
    readonly events?: readonly PendingExecutorEvent[];
  }): Promise<ExecutorSessionHandle>;
  list(): Promise<readonly import('dsh-invest-executor-session-persistence').ExecutorSessionSummary[]>;
  /**
   * 只读列表用：不 attach、不写日志。
   *
   * 给了 `lastSeq` 时按 `(id, lastSeq)` 缓存结果：列表每 5 秒扫所有会话，
   * 日志没动就不必再读 events/header，也不必重新 fold。
   */
  inspect(
    executorSessionId: string,
    lastSeq?: number,
  ): Promise<{ readonly title?: string; readonly status: ReturnType<typeof reduceExecutorSessionState>; readonly strategyId?: string }>;
  open(executorSessionId: string): Promise<ExecutorSessionHandle | undefined>;
  close(executorSessionId: string): Promise<void>;
  /** 插件卸载/重挂时释放所有句柄与 session.lock；返回后旧实例不再写日志。 */
  dispose(): Promise<void>;
  composeOf(executorSessionId: string): ComposeExecutor | undefined;
  decideApproval(executorSessionId: string, actionId: string, outcome: 'approved' | 'rejected'): boolean | Promise<boolean>;
  setApprovalPolicy(executorSessionId: string, actionId: string, policy: 'auto-reject' | 'auto-accept' | 'agent'): boolean;
  /** 终态：先停 runtime/行情订阅，再写 `session/stopped`；之后不再接收写入。 */
  stop(executorSessionId: string): Promise<boolean>;
  reconcile(executorSessionId: string): Promise<ReconcileReport>;
  /** 当前已 attach 且状态为 running 的会话；定时对账只扫这些。 */
  activeIds(): readonly string[];
  link(executorSessionId: string, agentSessionId: string): Promise<boolean>;
  /** 省略 agentSessionId = 解除全部；没有打开的 link 时返回 false。 */
  unlink(executorSessionId: string, agentSessionId?: string): Promise<boolean>;
  /** 仍然打开的 agent session，按 link 顺序。 */
  listAgents(executorSessionId: string): Promise<readonly string[]>;
  readonly runtime: ExecutorSessionRuntime;
  readonly size: number;
}

export function createExecutorSessionService(options: ExecutorSessionServiceOptions): ExecutorSessionService {
  const handles = new Map<string, ExecutorSessionHandle>();
  const composes = new Map<string, ComposeExecutor>();
  const opening = new Map<string, Promise<ExecutorSessionHandle | undefined>>();
  /** 并发 stop 只让第一个执行；后来的等它结束并返回 false。 */
  const stopping = new Map<string, Promise<boolean>>();
  /** 列表 inspect 的结果缓存，仅在调用方给了 lastSeq 时启用。 */
  const inspected = new Map<string, {
    readonly lastSeq: number;
    readonly result: { readonly title?: string; readonly status: ReturnType<typeof reduceExecutorSessionState>; readonly strategyId?: string };
  }>();
  const composeOf = (id: string): ComposeExecutor | undefined => composes.get(id);
  const now = options.now ?? Date.now;
  /** 有 compose 就走同一条 append 链（seq 由它分配）；没有 writer 时退回 handle。 */
  const appendEvent = async (handle: ExecutorSessionHandle, event: PendingExecutorEvent): Promise<void> => {
    const compose = composeOf(handle.id);
    if (compose !== undefined) { await compose.append(event); return; }
    await handle.append([{ ...event, seq: handle.lastSeq + 1, time: now() }]);
  };
  /**
   * link 的读侧入口：先读日志再决定要不要 open，避免为一次注定被拒的 link/unlink
   * 把 stopped/failed 的会话重新 attach 起来。终态与打开的 agent 都从同一份事件折叠。
   */
  const linkStateOf = async (executorSessionId: string): Promise<{
    readonly status: ExecutorSessionState;
    readonly agents: readonly string[];
  } | undefined> => {
    let events: readonly ExecutorEvent[];
    try {
      events = await options.persistence.read(executorSessionId);
    } catch (error) {
      if ((error as { readonly code?: unknown }).code !== 'not-found') throw error;
      return undefined;
    }
    return {
      status: reduceExecutorSessionState(events),
      agents: projectLink(events).links.filter((link) => link.status !== 'unlinked').map((link) => link.sessionId),
    };
  };
  const terminal = (status: ExecutorSessionState): boolean => status === 'stopped' || status === 'failed';
  /**
   * 每条会话一条 link/unlink 串行链。stop 要等它排空再写终态；link/unlink 在链内
   * 复查 stoppingIds —— 否则 stopped 与 link 的 append 会按各自时序交错。
   */
  const linkChains = new Map<string, Promise<void>>();
  /** 已开始的 stop：在任何 await 之前同步置位，在途与新来的 link/unlink 都让路。 */
  const stoppingIds = new Set<string>();
  const serialized = <T>(executorSessionId: string, work: () => Promise<T>): Promise<T> => {
    const previous = linkChains.get(executorSessionId) ?? Promise.resolve();
    const run = previous.then(() => work());
    const tail = run.then(() => undefined, () => undefined);
    linkChains.set(executorSessionId, tail);
    void tail.then(() => {
      if (linkChains.get(executorSessionId) === tail) linkChains.delete(executorSessionId);
    });
    return run;
  };
  /**
   * 首帧账户/持仓快照：新会话没有旧 journal 可迁移，KPI 与持仓页只能从事件流来。
   * 执行器不提供 snapshot 时跳过（不编造 0 权益）。
   */
  const appendInitialSnapshots = async (handle: ExecutorSessionHandle): Promise<void> => {
    for (const entry of handle.header.compose.executors) {
      let opened;
      try { opened = await options.openExecution(entry); } catch { continue; }
      if (typeof opened.trading.snapshot !== 'function') continue;
      let snapshot;
      try { snapshot = await opened.trading.snapshot(opened.tradingAccount); } catch { continue; }
      if (snapshot === undefined) continue;
      const currency = (opened.trading as { readonly settleCurrency?: string }).settleCurrency ?? 'USDT';
      const equity = snapshot.equity ?? snapshot.cash;
      await appendEvent(handle, {
        type: 'account/snapshot',
        data: {
          executorId: entry.executorId, accountId: entry.accountId, mode: entry.mode,
          venue: entry.venue, currency, balances: {}, cash: snapshot.cash, equity,
        },
      });
      for (const position of snapshot.positions) {
        await appendEvent(handle, {
          type: 'position/snapshot',
          data: {
            executorId: entry.executorId, accountId: entry.accountId, mode: entry.mode,
            instrument: position.instrumentId, qty: position.qty, avg: position.avgPrice,
          },
        });
      }
    }
  };
  const runtime = (options.createRuntime ?? createExecutorSessionRuntime)({
    composeOf: async (handle, seed) => {
      const existing = composes.get(handle.id);
      if (existing !== undefined) return existing;
      const compose = await createSessionCompose({
        registry: options.registry.fork(),
        handle,
        restore: seed.pending,
        restoreStates: seed.executorStates,
        openExecution: options.openExecution,
        ...(options.bind === undefined ? {} : { bind: options.bind }),
        ...(options.now === undefined ? {} : { now: options.now }),
      });
      composes.set(handle.id, compose);
      return compose;
    },
    market: options.market,
    ...(options.series === undefined ? {} : { series: options.series }),
    ...(options.authorize === undefined ? {} : { authorize: options.authorize }),
    ...(options.risk === undefined ? {} : { risk: options.risk }),
    ...(options.approval === undefined ? {} : { approval: options.approval }),
    ...(options.riskFor === undefined ? {} : { riskFor: options.riskFor }),
    ...(options.approvalFor === undefined ? {} : { approvalFor: options.approvalFor }),
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.timers === undefined ? {} : { timers: options.timers }),
    ...(options.onError === undefined ? {} : { onError: options.onError }),
    ...(options.onAttach === undefined ? {} : { onAttach: options.onAttach }),
    ...(options.onDetach === undefined ? {} : { onDetach: options.onDetach }),
    ...(options.onUnknownOrder === undefined ? {} : { onUnknownOrder: options.onUnknownOrder }),
  });

  const service: ExecutorSessionService = {
    async create(header, createOptions = {}) {
      const handle = await createExecutorSession({ header, persistence: options.persistence });
      handles.set(handle.id, handle);
      try {
        if (createOptions.agentSessionId !== undefined && createOptions.agentSessionId !== '') {
          await appendEvent(handle, { type: 'link/agent', data: { sessionId: createOptions.agentSessionId } });
        }
        // 标题是 log-only 事件：不从文件名/旧目录猜，创建时写一次确定性标题。
        await appendEvent(handle, {
          type: 'title/title',
          data: { text: deriveExecutorSessionTitle(handle.header), source: 'auto' },
        });
        if (createOptions.strategyId !== undefined && createOptions.strategyId !== '') {
          // 策略归属不进 header（设计：strategy 是 agent 上下文），用 ignoreable 插件记录承载。
          await appendEvent(handle, {
            type: 'plugin:executor-session/strategy',
            ignorable: true,
            data: { strategyId: createOptions.strategyId },
          });
        }
        await runtime.created(handle);
        // 创建即运行：状态事件要在 loop 起来之后写，attach 失败时不会留下假 running。
        await appendEvent(handle, { type: 'session/running', data: { status: 'running' } });
        await appendInitialSnapshots(handle);
        return handle;
      } catch (error) {
        handles.delete(handle.id);
        await handle.close().catch(() => undefined);
        throw error;
      }
    },
    async createTerminal(header, createOptions = {}) {
      const handle = await createExecutorSession({ header, persistence: options.persistence });
      handles.set(handle.id, handle);
      try {
        if (createOptions.agentSessionId !== undefined && createOptions.agentSessionId !== '') {
          await appendEvent(handle, { type: 'link/agent', data: { sessionId: createOptions.agentSessionId } });
        }
        await appendEvent(handle, {
          type: 'title/title',
          data: { text: createOptions.title ?? deriveExecutorSessionTitle(handle.header), source: createOptions.title === undefined ? 'auto' : 'human' },
        });
        if (createOptions.strategyId !== undefined && createOptions.strategyId !== '') {
          await appendEvent(handle, {
            type: 'plugin:executor-session/strategy',
            ignorable: true,
            data: { strategyId: createOptions.strategyId },
          });
        }
        for (const event of createOptions.events ?? []) await appendEvent(handle, event);
        const last = handle.events;
        // 没显式收尾就补一条；终态会话不能让 reduce 停在 running。
        let stopped = false;
        for await (const event of last({ fromSeq: 1 })) {
          if (event.type === 'session/stopped' || event.type === 'session/interrupted' || event.type === 'session/failed') stopped = true;
        }
        if (!stopped) await appendEvent(handle, { type: 'session/stopped', data: { reason: 'backtest' } });
        return handle;
      } catch (error) {
        handles.delete(handle.id);
        await handle.close().catch(() => undefined);
        throw error;
      }
    },
    async list() {
      return options.persistence.list();
    },
    async inspect(executorSessionId, lastSeq) {
      if (lastSeq !== undefined) {
        const cached = inspected.get(executorSessionId);
        if (cached !== undefined && cached.lastSeq === lastSeq) return cached.result;
      }
      const events = await options.persistence.read(executorSessionId);
      const header = await options.persistence.readHeader?.(executorSessionId).catch(() => undefined);
      const title = latestTitle(events)?.text;
      let strategyId: string | undefined;
      let sessionId: string | undefined;
      let startedAt: number | undefined;
      for (const event of events) {
        if (event.type === 'session/running' && startedAt === undefined) startedAt = event.time;
        const data = event.data !== null && typeof event.data === 'object' && !Array.isArray(event.data)
          ? event.data as Record<string, unknown>
          : undefined;
        if (data === undefined) continue;
        if (event.type === 'plugin:executor-session/strategy' && typeof data['strategyId'] === 'string' && data['strategyId'] !== '') {
          strategyId = data['strategyId'];
        }
        if (event.type === 'link/agent') {
          const value = data['sessionId'];
          sessionId = typeof value === 'string' && value !== '' ? value : undefined;
        }
      }
      const executor = header?.compose.executors[0];
      const result = {
        ...(title === undefined || title === '' ? {} : { title }),
        ...(strategyId === undefined ? {} : { strategyId }),
        ...(sessionId === undefined ? {} : { sessionId }),
        ...(startedAt === undefined ? {} : { startedAt }),
        ...(executor?.mode === undefined ? {} : { mode: executor.mode }),
        ...(header?.risk.mode === undefined ? {} : { riskRuleId: header.risk.mode }),
        status: reduceExecutorSessionState(events),
      };
      if (lastSeq !== undefined) {
        inspected.set(executorSessionId, { lastSeq, result });
        while (inspected.size > 256) {
          const oldest = inspected.keys().next().value;
          if (oldest === undefined) break;
          inspected.delete(oldest);
        }
      }
      return result;
    },
    async open(executorSessionId) {
      const existing = handles.get(executorSessionId);
      if (existing !== undefined) return existing;
      const inFlight = opening.get(executorSessionId);
      if (inFlight !== undefined) return inFlight;
      const run = (async () => {
        let handle: ExecutorSessionHandle | undefined;
        try {
          handle = await openExecutorSession({ executorSessionId, persistence: options.persistence });
        } catch (error) {
          if ((error as { code?: unknown }).code === 'not-found') return undefined;
          throw error;
        }
        handles.set(handle.id, handle);
        try {
          await runtime.opened(handle);
          return handle;
        } catch (error) {
          handles.delete(handle.id);
          await composes.get(handle.id)?.close().catch(() => undefined);
          composes.delete(handle.id);
          for (const entry of handle.header.compose.executors) options.registry.release(entry.executorId);
          await handle.close().catch(() => undefined);
          throw error;
        }
      })();
      opening.set(executorSessionId, run);
      try { return await run; } finally { opening.delete(executorSessionId); }
    },
    async stop(executorSessionId) {
      const inFlight = stopping.get(executorSessionId);
      if (inFlight !== undefined) {
        await inFlight.catch(() => undefined);
        return false;
      }
      const handle = handles.get(executorSessionId);
      if (handle === undefined) return false;
      // failed 也是终态：不再改写已结束的日志。
      if (handle.state === 'stopped' || handle.state === 'failed') return false;
      // 必须在第一个 await 之前置位：之后开始的 link/unlink 立即返回 false。
      stoppingIds.add(executorSessionId);
      const run = (async () => {
        try {
          // 等在途 link/unlink 结算，否则 stopped 会排在它们前面、link 落在终态之后。
          await (linkChains.get(executorSessionId) ?? Promise.resolve()).catch(() => undefined);
          // 先停 loop 与行情订阅（release 触发 onDetach），在途写入都落在 stopped 之前。
          await runtime.release(executorSessionId);
          // stopped 之后不能再写 link 事件：还开着的 link 必须在它之前一次性关掉。
          const open = await linkStateOf(executorSessionId);
          if (open !== undefined && open.agents.length > 0) {
            await appendEvent(handle, { type: 'link/unlinked', data: { reason: 'stopped' } });
          }
          await appendEvent(handle, { type: 'session/stopped', data: { reason: 'user' } });
          await composes.get(executorSessionId)?.close().catch(() => undefined);
          composes.delete(executorSessionId);
          for (const entry of handle.header.compose.executors) options.registry.release(entry.executorId);
          handles.delete(executorSessionId);
          await handle.close();
          return true;
        } finally {
          stoppingIds.delete(executorSessionId);
        }
      })();
      stopping.set(executorSessionId, run);
      try { return await run; } finally { stopping.delete(executorSessionId); }
    },
    async close(executorSessionId) {
      const handle = handles.get(executorSessionId);
      if (handle === undefined) return;
      handles.delete(executorSessionId);
      await runtime.release(executorSessionId);
      await composes.get(executorSessionId)?.close();
      composes.delete(executorSessionId);
      for (const entry of handle.header.compose.executors) options.registry.release(entry.executorId);
      await handle.close();
    },
    async dispose() {
      // 先冻结新 open：清空 handles 之后 service.open 仍可能把会话重新加载回来，
      // 所以用 opening/stopping/link 链里的在途任务一起等；重挂时最怕旧实例还握着 session.lock。
      const ids = new Set([...handles.keys(), ...composes.keys(), ...opening.keys(), ...stopping.keys(), ...linkChains.keys()]);
      await Promise.allSettled([...opening.values()]);
      await Promise.allSettled([...stopping.values()]);
      await Promise.allSettled([...linkChains.values()]);
      await Promise.allSettled([...ids].map(async (id) => {
        await service.close(id).catch(() => undefined);
        await composes.get(id)?.close().catch(() => undefined);
        composes.delete(id);
      }));
      handles.clear();
      opening.clear();
      stopping.clear();
      linkChains.clear();
      stoppingIds.clear();
      inspected.clear();
    },
    activeIds() {
      return [...handles.entries()]
        .filter(([, handle]) => handle.state === 'running')
        .map(([id]) => id);
    },
    async reconcile(executorSessionId) {
      const handle = await service.open(executorSessionId);
      const compose = composeOf(executorSessionId);
      if (handle === undefined || compose === undefined) return { checked: 0, drift: 0, resolved: 0, failed: 0 };
      const policy = options.reconcilePolicyFor === undefined
        ? undefined
        : await options.reconcilePolicyFor(executorSessionId).catch(() => undefined);
      return reconcileExecutorSession({
        handle,
        openExecution: options.openExecution,
        append: (event) => compose.append(event),
        ...(options.now === undefined ? {} : { now: options.now }),
        ...(policy === undefined ? {} : { policy }),
        ...(options.notifyAgent === undefined ? {} : { notifyAgent: options.notifyAgent }),
        ...(options.ensureReviewSession === undefined ? {} : { ensureReviewSession: options.ensureReviewSession }),
        ...(options.halt === undefined ? {} : { halt: options.halt }),
      });
    },
    async link(executorSessionId, agentSessionId) {
      if (agentSessionId === '' || stoppingIds.has(executorSessionId)) return false;
      return serialized(executorSessionId, async () => {
        if (stoppingIds.has(executorSessionId)) return false;
        const current = await linkStateOf(executorSessionId);
        if (current === undefined || terminal(current.status)) return false;
        // 已打开的 agent 不重复写 link/agent：N 个会话各自一行，没有覆盖语义。
        if (current.agents.includes(agentSessionId)) return false;
        const handle = await service.open(executorSessionId);
        if (handle === undefined) return false;
        // open 期间可能刚好开始一次 stop：让路，不写终态之后的 link。
        if (stoppingIds.has(executorSessionId)) return false;
        const latest = await linkStateOf(executorSessionId);
        if (latest === undefined || terminal(latest.status) || terminal(handle.state)) return false;
        if (latest.agents.includes(agentSessionId)) return false;
        if (stoppingIds.has(executorSessionId)) return false;
        await appendEvent(handle, { type: 'link/agent', data: { sessionId: agentSessionId } });
        return true;
      });
    },
    async unlink(executorSessionId, agentSessionId) {
      if (stoppingIds.has(executorSessionId)) return false;
      return serialized(executorSessionId, async () => {
        if (stoppingIds.has(executorSessionId)) return false;
        const current = await linkStateOf(executorSessionId);
        if (current === undefined || terminal(current.status)) return false;
        if (agentSessionId === undefined ? current.agents.length === 0 : !current.agents.includes(agentSessionId)) return false;
        const handle = await service.open(executorSessionId);
        if (handle === undefined) return false;
        if (stoppingIds.has(executorSessionId)) return false;
        const latest = await linkStateOf(executorSessionId);
        if (latest === undefined || terminal(latest.status) || terminal(handle.state)) return false;
        if (agentSessionId === undefined ? latest.agents.length === 0 : !latest.agents.includes(agentSessionId)) return false;
        if (stoppingIds.has(executorSessionId)) return false;
        await appendEvent(handle, {
          type: 'link/unlinked',
          data: { ...(agentSessionId === undefined ? {} : { sessionId: agentSessionId }), reason: 'user' },
        });
        return true;
      });
    },
    async listAgents(executorSessionId) {
      const current = await linkStateOf(executorSessionId);
      return current === undefined || terminal(current.status) ? [] : current.agents;
    },
    composeOf: (id) => composes.get(id),
    async decideApproval(executorSessionId, actionId, outcome) {
      if (await options.decideApproval?.(executorSessionId, actionId, outcome) === true) return true;
      // The cached handle and compose can predate an external JSONL append
      // (seed/another writer), leaving lastSeq stale. Close the runtime and
      // append through the persistence seam with the actual file tail.
      await service.close(executorSessionId);
      const events = await options.persistence.read(executorSessionId);
      const last = events.at(-1)?.seq ?? 0;
      const writer = await options.persistence.open(executorSessionId);
      try {
        await writer.append([{
          type: 'action/result',
          data: {
            status: outcome === 'approved' ? 'accepted' : 'rejected',
            actionId,
            approval: { outcome, decisionSource: 'human', decidedBy: 'user', policy: 'human-approval', deadline: 0, decidedAt: now() },
          },
          seq: last + 1,
          time: now(),
        }]);
        await writer.flush();
      } finally {
        await writer.close();
      }
      return true;
    },
    setApprovalPolicy: (executorSessionId, actionId, policy) => options.setApprovalPolicy?.(executorSessionId, actionId, policy) ?? false,
    runtime,
    get size() { return handles.size; },
  };
  return service;
}

export function executorSessionRecordOf(handle: ExecutorSessionHandle): ExecutorSessionRecord {
  return {
    id: handle.id,
    header: handle.header,
    events: (options) => handle.events(options),
    lastSeq: () => handle.lastSeq,
  };
}

export function createExecutorSessionSource(options: {
  open(executorSessionId: string): Promise<ExecutorSessionHandle | undefined>;
}): ExecutorSessionSource {
  return { get: async (id) => { const handle = await options.open(id); return handle === undefined ? undefined : executorSessionRecordOf(handle); } };
}
