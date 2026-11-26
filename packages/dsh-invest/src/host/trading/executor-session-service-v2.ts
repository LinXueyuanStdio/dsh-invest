import type { PendingExecutorEventV2 } from 'dsh-invest-executor';
import {
  assertExecutorV2Event,
  type ExecutorEventV2,
  type ExecutorSessionHeaderV2,
} from 'dsh-invest-executor-session-format';
import {
  createExecutorSessionV2,
  isTerminalSessionStateV2,
  openExecutorSessionV2,
  reduceExecutorSessionStateV2,
  type ExecutorSessionHandleV2,
  type ExecutorSessionStateV2,
} from 'dsh-invest-executor-session';
import {
  PersistenceError,
  type ExecutorSessionPersistenceV2,
} from 'dsh-invest-executor-session-persistence';

export interface ExecutorSessionServiceV2Options {
  readonly persistence: ExecutorSessionPersistenceV2;
  /** 只给 `append` 盖 `at`；测试靠它钉住时间戳。 */
  readonly now?: () => number;
}

/**
 * v2 service 的最小接缝：`append` 是唯一写入口，link/stop 只包事件形状与前置判断。
 *
 * 三条边界必须守住：
 *
 * 1. `seq` 与 `at` 只在这里盖。v2 的 pending 事件只带 `v`/`type`/`data`，句柄要求
 *    seq 严格连续 —— 调用方自己算 seq 就会和 `lastSeq` 分叉。
 * 2. 事件在交给句柄之前先过 `assertExecutorV2Event`。句柄内部也会校验信封，但 payload
 *    的组派发只有 format 的 guard 有；不过一次 guard 就把坏数据挡在日志之外。
 * 3. `stop` 必须是最后一条事件：link/unlink 有一条 per-session 串行链，`stoppingIds`
 *    在第一个 await 之前同步置位，所以 stop 之后开始的 link/unlink 一律 false，而在途的
 *    link/unlink 会先结算。
 */
export interface ExecutorSessionServiceV2 {
  create(header: ExecutorSessionHeaderV2): Promise<ExecutorSessionHandleV2>;
  open(sessionId: string): Promise<ExecutorSessionHandleV2 | undefined>;
  append(handle: ExecutorSessionHandleV2, event: PendingExecutorEventV2): Promise<void>;
  /** 终态返回 false；`created` 不可停（状态机只允许 created -> running）。 */
  stop(sessionId: string, reason?: string): Promise<boolean>;
  /** 已打开的 agent、终态或 session 不存在都返回 false。 */
  link(sessionId: string, agentSessionId: string): Promise<boolean>;
  /** 省略 agentSessionId = 关掉全部打开的 link；没有可关的返回 false。 */
  unlink(sessionId: string, agentSessionId?: string): Promise<boolean>;
  /** 仍然打开的 agent，按打开顺序；终态或未知 session 返回空数组。 */
  listAgents(sessionId: string): Promise<readonly string[]>;
}

interface LinkStateV2 {
  readonly state: ExecutorSessionStateV2;
  readonly agents: readonly string[];
}

function dataOf(event: ExecutorEventV2): Record<string, unknown> | undefined {
  const data = event.data;
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return undefined;
  return data as Record<string, unknown>;
}

/**
 * 按 link 事件折叠仍然打开的 agent。同名 agent 可以 closed 之后再 opened，
 * 所以 opened 只在缺席时追加、closed 只删第一个匹配。
 */
function foldAgents(events: readonly ExecutorEventV2[]): readonly string[] {
  const open: string[] = [];
  for (const event of events) {
    if (event.type !== 'link/agent-opened' && event.type !== 'link/agent-closed') continue;
    const value = dataOf(event)?.['agentSessionId'];
    if (typeof value !== 'string' || value === '') continue;
    const index = open.indexOf(value);
    if (event.type === 'link/agent-opened') {
      if (index < 0) open.push(value);
    } else if (index >= 0) {
      open.splice(index, 1);
    }
  }
  return open;
}

export function createExecutorSessionServiceV2(
  options: ExecutorSessionServiceV2Options,
): ExecutorSessionServiceV2 {
  const handles = new Map<string, ExecutorSessionHandleV2>();
  const opening = new Map<string, Promise<ExecutorSessionHandleV2 | undefined>>();
  const stopping = new Map<string, Promise<boolean>>();
  /** 已开始的 stop：在任何 await 之前同步置位，新来的 link/unlink 立即让路。 */
  const stoppingIds = new Set<string>();
  /** 每条会话一条 link/unlink 串行链；stop 排在它后面写终态。 */
  const chains = new Map<string, Promise<void>>();
  const now = options.now ?? Date.now;

  /** 一条 append 一批：连续编号 → 全量 guard → 一次交给句柄（句柄按批原子推进 lastSeq）。 */
  const appendAll = async (
    handle: ExecutorSessionHandleV2,
    events: readonly PendingExecutorEventV2[],
  ): Promise<void> => {
    if (events.length === 0) return;
    const stamped: ExecutorEventV2[] = [];
    let seq = handle.lastSeq;
    for (const event of events) {
      seq += 1;
      stamped.push({ ...event, v: 2, seq, at: now() });
    }
    for (const event of stamped) assertExecutorV2Event(event);
    await handle.append(stamped);
  };

  const openOnce = async (sessionId: string): Promise<ExecutorSessionHandleV2 | undefined> => {
    const cached = handles.get(sessionId);
    if (cached !== undefined) return cached;
    const inFlight = opening.get(sessionId);
    if (inFlight !== undefined) return inFlight;
    const run = (async (): Promise<ExecutorSessionHandleV2 | undefined> => {
      let handle: ExecutorSessionHandleV2;
      try {
        handle = await openExecutorSessionV2({ sessionId, persistence: options.persistence });
      } catch (error) {
        if (error instanceof PersistenceError && error.code === 'not-found') return undefined;
        throw error;
      }
      handles.set(handle.id, handle);
      return handle;
    })();
    opening.set(sessionId, run);
    try {
      return await run;
    } finally {
      opening.delete(sessionId);
    }
  };

  /**
   * link 的读侧入口：状态与打开的 agent 都从同一份事件折叠。
   *
   * 读不到日志有两种情况，不能混为一谈：`not-found` 且本进程有句柄，说明会话刚 create、
   * 一条事件都还没物化（日志文件尚不存在），状态取句柄、link 为空；没有句柄就是真的未知。
   */
  const linkStateOf = async (sessionId: string): Promise<LinkStateV2 | undefined> => {
    const cached = handles.get(sessionId);
    let events: readonly ExecutorEventV2[];
    try {
      events = await options.persistence.read(sessionId);
    } catch (error) {
      if (error instanceof PersistenceError && error.code === 'not-found') {
        return cached === undefined ? undefined : { state: cached.state, agents: [] };
      }
      throw error;
    }
    return { state: reduceExecutorSessionStateV2(events), agents: foldAgents(events) };
  };

  const serialized = <T>(sessionId: string, work: () => Promise<T>): Promise<T> => {
    const previous = chains.get(sessionId) ?? Promise.resolve();
    const run = previous.then(work);
    const tail = run.then(() => undefined, () => undefined);
    chains.set(sessionId, tail);
    void tail.then(() => {
      if (chains.get(sessionId) === tail) chains.delete(sessionId);
    });
    return run;
  };

  return {
    async create(header) {
      const handle = await createExecutorSessionV2({ header, persistence: options.persistence });
      handles.set(handle.id, handle);
      return handle;
    },

    open: openOnce,

    async append(handle, event) {
      await appendAll(handle, [event]);
    },

    async stop(sessionId, reason = 'user') {
      const inFlight = stopping.get(sessionId);
      if (inFlight !== undefined) {
        await inFlight.catch(() => undefined);
        return false;
      }
      const run = (async (): Promise<boolean> => {
        // 必须在第一个 await 之前置位：之后开始的 link/unlink 立即返回 false。
        stoppingIds.add(sessionId);
        try {
          const cached = handles.get(sessionId);
          // 只为本次 stop 打开的句柄由 finally 收尾：锁不能留在本实例手里。
          const openedHere = cached === undefined;
          const handle = cached ?? await openOnce(sessionId);
          if (handle === undefined) return false;
          try {
            if (isTerminalSessionStateV2(handle.state)) return false;
            // 等在途 link/unlink 结算，否则 stopped 会排在它们前面、link 落在终态之后。
            await (chains.get(sessionId) ?? Promise.resolve()).catch(() => undefined);
            // failed 不在这里补写：failed 也是终态，日志已经结束。
            await appendAll(handle, [{
              v: 2,
              type: 'session/stopped',
              data: { reason, by: 'host' },
            }]);
            await handle.flush();
            await handle.close();
            handles.delete(sessionId);
            return true;
          } finally {
            if (openedHere) {
              await handle.close().catch(() => undefined);
              if (handles.get(sessionId) === handle) handles.delete(sessionId);
            }
          }
        } finally {
          stoppingIds.delete(sessionId);
        }
      })();
      stopping.set(sessionId, run);
      try {
        return await run;
      } finally {
        stopping.delete(sessionId);
      }
    },

    async link(sessionId, agentSessionId) {
      // 空 id 会被 payload guard 拒绝，提前退；stop 已开始时也不写。
      if (agentSessionId === '' || stoppingIds.has(sessionId)) return false;
      return serialized(sessionId, async () => {
        if (stoppingIds.has(sessionId)) return false;
        const current = await linkStateOf(sessionId);
        if (current === undefined || isTerminalSessionStateV2(current.state)) return false;
        // 已打开的 agent 不再重复写 opened：fold 是追加语义，重复会变成两条 opened 一条 closed。
        if (current.agents.includes(agentSessionId)) return false;
        const handle = await openOnce(sessionId);
        if (handle === undefined) return false;
        // open 期间可能刚好开始一次 stop：让路，不写终态之后的 link。
        if (stoppingIds.has(sessionId) || isTerminalSessionStateV2(handle.state)) return false;
        await appendAll(handle, [{
          v: 2,
          type: 'link/agent-opened',
          data: { agentSessionId, by: 'host' },
        }]);
        return true;
      });
    },

    async unlink(sessionId, agentSessionId) {
      if (agentSessionId === '' || stoppingIds.has(sessionId)) return false;
      return serialized(sessionId, async () => {
        if (stoppingIds.has(sessionId)) return false;
        const current = await linkStateOf(sessionId);
        if (current === undefined || isTerminalSessionStateV2(current.state)) return false;
        const targets = agentSessionId === undefined
          ? current.agents
          : current.agents.filter((id) => id === agentSessionId);
        if (targets.length === 0) return false;
        const handle = await openOnce(sessionId);
        if (handle === undefined) return false;
        if (stoppingIds.has(sessionId) || isTerminalSessionStateV2(handle.state)) return false;
        // `link/agent-closed` 的 agentSessionId 是必填字段：省略参数时一个 agent 一条。
        await appendAll(handle, targets.map((id): PendingExecutorEventV2 => ({
          v: 2,
          type: 'link/agent-closed',
          data: { agentSessionId: id, reason: 'user' },
        })));
        return true;
      });
    },

    async listAgents(sessionId) {
      const current = await linkStateOf(sessionId);
      return current === undefined || isTerminalSessionStateV2(current.state) ? [] : current.agents;
    },
  };
}
