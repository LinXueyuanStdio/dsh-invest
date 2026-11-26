import type { ComposeExecutor, PendingExecutorEvent, PendingExecutorEventLog } from 'dsh-invest-executor';
import type { ExecutorSessionHandle, ExecutorSessionHandleLog } from 'dsh-invest-executor-session';
import { deriveExecutorSessionTitle } from 'dsh-invest-executor-session-title';
import type { ExecutorSessionHostLog, ExecutorSessionHostLogCreateFromV1Options } from './executor-session-host-log.ts';
import type { ReconcileReport, ExecutorSessionRuntime, ExecutorSessionService } from './executor-session-contract.ts';

/**
 * 让 `src/index.ts` 先换后端、后换调用点的过渡层：接口仍是旧的
 * `ExecutorSessionService`，实现整份落在 v2 host 上。
 *
 * 两处类型不是适配出来的，而是**暂时借用**，必须在 index 切到 v2 API 时一起收掉：
 *
 * - `open/create` 返回的是 v2 句柄，却被标成 v1 句柄。两者只有 `id/state/lastSeq/events`
 *   同形；`header` 与 `append` 的载荷不同。调用方目前只用到同形的那几个。
 * - `composeOf` 返回 v2 compose，被标成 v1 compose。v1 的 `append` 吃 v1 事件，
 *   经它写入 v1 事件会被 v2 payload guard 拒绝。
 */
export interface ExecutorSessionServiceLogFacadeOptions {
  readonly host: ExecutorSessionHostLog;
  readonly decideApproval?: (executorSessionId: string, actionId: string, outcome: 'approved' | 'rejected') => boolean | Promise<boolean>;
  readonly setApprovalPolicy?: (executorSessionId: string, actionId: string, policy: 'auto-reject' | 'auto-accept' | 'agent') => boolean;
  readonly reconcile?: (executorSessionId: string) => Promise<ReconcileReport>;
}

/** v1 create 的两个可选项原样转给 host；空字符串由 host 自己当缺席处理。 */
function v1CreateOptionsOf(createOptions: {
  readonly agentSessionId?: string;
  readonly strategyId?: string;
}): ExecutorSessionHostLogCreateFromV1Options {
  return {
    ...(createOptions.agentSessionId === undefined ? {} : { agentSessionId: createOptions.agentSessionId }),
    ...(createOptions.strategyId === undefined ? {} : { strategyId: createOptions.strategyId }),
  };
}

/** 已接线的宿主只会用到 `wake/onBar`；其余动作（created/opened/release…）由 host 自己调。 */
function runtimeFacade(host: ExecutorSessionHostLog): ExecutorSessionRuntime {
  const facade: Pick<ExecutorSessionRuntime, 'wake' | 'onBar'> = {
    wake: (executorSessionId) => host.runtime.wake(executorSessionId),
    onBar: (executorSessionId, bar) => host.runtime.onBar(executorSessionId, bar),
  };
  return facade as ExecutorSessionRuntime;
}

/**
 * 对账还没迁到 v2：宿主侧的 reconcile 需要 v2 的执行器端口与事件形状，那是下一个任务。
 * 先给出「什么都没查到」的空报告，让定时对账不掉进异常路径。
 */
const EMPTY_RECONCILE_REPORT: ReconcileReport = { checked: 0, drift: 0, resolved: 0, failed: 0 };

function terminalEventOf(event: PendingExecutorEvent): PendingExecutorEventLog | undefined {
  if (event.type.startsWith('plugin:')) {
    return { v: 2, type: event.type, ignorable: true, data: event.data } as PendingExecutorEventLog;
  }
  if (event.type === 'account/snapshot') {
    const data = event.data as Record<string, unknown>;
    return {
      v: 2,
      type: 'book/snapshot',
      data: {
        executorId: data['executorId'], accountId: data['accountId'], source: 'venue',
        positions: data['positions'] ?? {}, balances: data['balances'] ?? {},
      },
    } as PendingExecutorEventLog;
  }
  return undefined;
}

export function createExecutorSessionServiceLogFacade(
  options: ExecutorSessionServiceLogFacadeOptions,
): ExecutorSessionService {
  const host = options.host;
  const asV1Handle = (handle: ExecutorSessionHandleLog): ExecutorSessionHandle =>
    handle as unknown as ExecutorSessionHandle;

  const service: ExecutorSessionService = {
    async create(header, createOptions = {}) {
      // 标题事件不由这里补：v2 把「谁写标题、什么时候写」留给宿主，host.createFromV1 只
      // 落 created/started 与 header 里的 agents/strategy。index 切过来之后如果列表要标题，
      // 由那一侧决定写入点（host 或调用方），这里不重复造一份。
      return asV1Handle(await host.createFromV1(header, v1CreateOptionsOf(createOptions)));
    },

    async createTerminal(header, createOptions = {}) {
      // 终态只能从 running 走（created -> stopped 非法），而 host.createFromV1 已经写过
      // created/started；标题必须在停循环之前写：终态之后只剩 title 可写，且 compose
      // 那时已被释放，handle 也关闭了。
      const handle = await host.createFromV1(header, v1CreateOptionsOf(createOptions));
      const compose = host.composeOf(handle.id);
      if (compose === undefined) {
        throw new Error(`executor session ${handle.id} has no compose after create`);
      }
      await compose.append({
        v: 2,
        type: 'title/title',
        data: { title: createOptions.title ?? deriveExecutorSessionTitle(header) },
      });
      for (const event of createOptions.events ?? []) {
        const mapped = terminalEventOf(event);
        if (mapped !== undefined) await compose.append(mapped);
      }
      // 用 host.stop 而不是自己写 session/stopped：loop 的 scheduler/stopped 必须排在终态
      // 之前，而释放循环只有 host 有这个入口。代价是 reason 记 host 的 'user'（v2 的
      // host.stop 不接 reason），与 v1 的 'backtest' 不同；回测结果/快照事件（v1 的
      // createOptions.events）也还没有 v2 形状，一并在宿主切 v2 事件时处理。
      await host.stop(handle.id, 'backtest');
      return asV1Handle(handle);
    },

    async list() {
      return host.listV1();
    },

    async inspect(executorSessionId, lastSeq) {
      return host.inspectV1(executorSessionId, lastSeq);
    },

    async open(executorSessionId) {
      const handle = await host.open(executorSessionId);
      return handle === undefined ? undefined : asV1Handle(handle);
    },

    async stop(executorSessionId) {
      return host.stop(executorSessionId);
    },

    async close(executorSessionId) {
      await host.close(executorSessionId);
    },

    async dispose() {
      await host.dispose();
    },

    composeOf: (executorSessionId) => host.composeOf(executorSessionId) as unknown as ComposeExecutor | undefined,

    decideApproval: (executorSessionId, actionId, outcome) =>
      options.decideApproval?.(executorSessionId, actionId, outcome) ?? false,

    setApprovalPolicy: (executorSessionId, actionId, policy) =>
      options.setApprovalPolicy?.(executorSessionId, actionId, policy) ?? false,

    // TODO(v2 cutover)：v1 的 reconcileExecutorSession 只认 v1 事件，对账接到 v2 端口
    // 是下一个任务。在那之前这里诚实地说「没检查」，不假装跑过一轮。
    async reconcile(executorSessionId) {
      if (options.reconcile !== undefined) return options.reconcile(executorSessionId);
      return { ...EMPTY_RECONCILE_REPORT };
    },

    activeIds: () => host.activeIds(),

    async link(executorSessionId, agentSessionId) {
      return host.link(executorSessionId, agentSessionId);
    },

    async unlink(executorSessionId, agentSessionId) {
      return host.unlink(executorSessionId, agentSessionId);
    },

    async listAgents(executorSessionId) {
      return host.listAgents(executorSessionId);
    },

    runtime: runtimeFacade(host),

    // v1 的 size 是「本实例握着的句柄数」；v2 的宿主只知道「还挂着 clock+loop 的会话数」。
    // 过渡期取后者：它才是 activeIds 的来源，也不会把终态会话算进来。
    get size() {
      return host.size;
    },
  };
  return service;
}
