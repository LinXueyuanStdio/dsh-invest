import type { CallStatistics, ExecutorCall, ExecutorCallPage, ExecutorCallPersistence, ExecutorCallQuery } from 'dsh-invest-executor-session-persistence';
import type { ActionTrace } from './catalog.ts';

export interface ActionTraceFilter extends ExecutorCallQuery {
  readonly statistics?: boolean;
  readonly executorSessionId: string;
}

export interface ActionTracePage {
  readonly statistics?: CallStatistics;
  readonly counts?: ExecutorCallPage['counts'];
  readonly traces: readonly (ActionTrace & { readonly seq: number })[];
  readonly nextBeforeSeq?: number;
  readonly nextAfterSeq?: number;
}

interface TraceStores {
  workspaceFor(agentSessionId: string, cwd?: string): Promise<string>;
  storeFor(workspace: string, executorSessionId?: string): Promise<ExecutorCallPersistence>;
  liveAgent(agentSessionId: string): Promise<string | undefined>;
  warn(message: string): void;
}

export function traceFilterOf(params: URLSearchParams): ActionTraceFilter | undefined {
  const executorSessionId = params.get('executorSessionId')?.trim();
  const agent = params.get('sessionId')?.trim();
  const strategy = params.get('strategySessionId')?.trim();
  const beforeSeq = params.has('beforeSeq') ? Number(params.get('beforeSeq')) : undefined;
  const afterSeq = params.has('afterSeq') ? Number(params.get('afterSeq')) : undefined;
  const search = params.get('search')?.trim();
  const action = params.get('action');
  const outcome = params.get('outcome');
  const view = params.get('view');
  const range = params.get('range') ?? 'all';
  const until = Date.now();
  const limit = Number(params.get('limit') ?? 100);
  if (!executorSessionId || /[/\\\0]|\.\./.test(executorSessionId)
    || (view !== null && view !== 'stats') || !['all', '5m', '30m'].includes(range)
    || (outcome !== null && outcome !== 'ok' && outcome !== 'rejected' && outcome !== 'failed')
    || (action !== null && (!action || action.length > 160))
    || (search && (search.includes('\0') || search.length > 512))
    || (view === 'stats' && (beforeSeq !== undefined || afterSeq !== undefined || outcome || action || params.has('search')))
    || ['search', 'action', 'outcome', 'view', 'range', 'executorSessionId', 'sessionId', 'strategySessionId', 'beforeSeq', 'afterSeq', 'limit'].some(key => params.getAll(key).length > 1)
    || (params.has('sessionId') && !agent) || (params.has('strategySessionId') && !strategy) || (agent && strategy)
    || (beforeSeq !== undefined && (!Number.isSafeInteger(beforeSeq) || beforeSeq < 1))
    || (afterSeq !== undefined && (!Number.isSafeInteger(afterSeq) || afterSeq < 1 || beforeSeq !== undefined))
    || !Number.isSafeInteger(limit) || limit < 1) return undefined;
  return {
    ...(search ? { search } : {}),
    ...(action ? { action } : {}),
    ...(outcome ? { outcome } : {}),
    ...(view === 'stats' ? { statistics: true } : {}),
    ...(range === 'all' ? {} : { since: until - (range === '5m' ? 5 : 30) * 60_000, until }),
    executorSessionId, limit: Math.min(limit, 200),
    ...(beforeSeq === undefined ? {} : { beforeSeq }),
    ...(afterSeq === undefined ? {} : { afterSeq }),
    ...(agent ? { participant: { kind: 'agent' as const, caller: agent } } : {}),
    ...(strategy ? { participant: { kind: 'strategy' as const, caller: strategy } } : {}),
  };
}

function metadata(entry: ActionTrace, kind: ExecutorCall['kind'], caller: string): ExecutorCall {
  // Whitelist persisted fields. In particular, never write tool arguments or a
  // response to the session database, even if a caller supplies extra fields.
  return {
    kind, caller, at: entry.at, action: entry.action.slice(0, 160), meta: entry.meta,
    outcome: entry.outcome, ms: entry.ms, argKeys: entry.argKeys,
    ...(entry.code ? { code: entry.code.slice(0, 120) } : {}),
    ...(entry.operation ? { operation: entry.operation } : {}),
  };
}

export function createSessionTraces(options: TraceStores) {
  async function agentOwner(agentSessionId: string, cwd?: string) {
    const workspace = await options.workspaceFor(agentSessionId, cwd);
    const local = await options.storeFor(workspace);
    const localSession = await local.executorForAgent(agentSessionId);
    const executorSessionId = localSession ?? await options.liveAgent(agentSessionId);
    if (!executorSessionId) return;
    const store = localSession ? local : await options.storeFor(workspace, executorSessionId);
    return { store, executorSessionId };
  }

  async function recordStrategy(entry: ActionTrace, workspace: string) {
    if (!entry.executorSessionId || !entry.strategySessionId) return;
    const store = await options.storeFor(workspace, entry.executorSessionId);
    await store.appendCall(entry.executorSessionId, metadata(entry, 'strategy', entry.strategySessionId));
  }

  function failed() { options.warn('Failed to append executor call metadata'); }
  return {
    // Pin ownership at dispatch, including for unlink/stop and slow tool calls.
    // Creation and linking can establish a previously absent binding.
    async beginAgent(agentSessionId?: string, cwd?: string) {
      const initial = agentSessionId ? await agentOwner(agentSessionId, cwd).catch(failed) : undefined;
      return async (entry: ActionTrace) => {
        if (!agentSessionId) return;
        const establishesLink = entry.action === 'executor.link' || entry.action === 'executor.create';
        const owner = initial ?? (establishesLink ? await agentOwner(agentSessionId, cwd).catch(failed) : undefined);
        if (!owner || (entry.executorSessionId && owner.executorSessionId !== entry.executorSessionId)) return;
        await owner.store.appendCall(owner.executorSessionId, metadata(entry, 'agent', agentSessionId)).catch(failed);
      };
    },
    strategy: (entry: ActionTrace, workspace: string) => recordStrategy(entry, workspace).catch(failed),
    async read(workspace: string, filter: ActionTraceFilter): Promise<ActionTracePage> {
      const { executorSessionId } = filter;
      const store = await options.storeFor(workspace, executorSessionId);
      if (filter.statistics) return { traces: [], statistics: await store.callStatistics(executorSessionId, filter) };
      const { calls, counts, nextBeforeSeq, nextAfterSeq } = await store.readCalls(executorSessionId, filter);
      return {
        traces: calls.map(({ kind, caller, operation, ...entry }) => ({
          ...entry, executorSessionId,
          ...(kind === 'agent' ? { sessionId: caller } : { strategySessionId: caller }),
          ...(operation ? { payload: JSON.stringify({ name: operation }) } : {}),
        })),
        counts, nextBeforeSeq, nextAfterSeq,
      };
    },
  };
}
