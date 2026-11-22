import type { ActionCall } from 'dsh-invest-executor';
import type { ExecutorSessionApi } from './api.ts';
import type { ExecutorHistoryRequest } from './history.ts';
import { ExecutorApiError } from './view.ts';

export interface ExecutorRouteRequest {
  readonly method: string;
  readonly path: string;
  readonly body?: unknown;
}

export type ExecutorRouteReply =
  | { readonly ok: true; readonly status: 200; readonly body: unknown }
  | { readonly ok: true; readonly status: 200; readonly stream: AsyncIterable<string> }
  | { readonly ok: false; readonly status: 400 | 404 | 405; readonly code: string; readonly message: string };

export interface ExecutorRouteRegistrar {
  get(path: string, handler: (request: { params: Readonly<Record<string, string>> }) => Promise<unknown>): () => void;
  post(path: string, handler: (request: { params: Readonly<Record<string, string>>; body: unknown }) => Promise<unknown>): () => void;
  stream(path: string, handler: (request: { params: Readonly<Record<string, string>>; fromSeq?: number }) => AsyncIterable<string>): () => void;
}

export const EXECUTOR_SESSION_ROUTES = {
  collection: '/dsh-invest/executor-sessions',
  backtest: '/dsh-invest/executor-sessions/backtest',
  snapshot: '/dsh-invest/executor-sessions/:id',
  actions: '/dsh-invest/executor-sessions/:id/actions',
  stream: '/dsh-invest/executor-sessions/:id/stream',
  history: '/dsh-invest/executor-sessions/:id/history',
  journal: '/dsh-invest/executor-sessions/:id/journal',
} as const;

const PREFIX = '/dsh-invest/executor-sessions/';

function fail(status: 400 | 404 | 405, code: string, message: string): ExecutorRouteReply {
  return { ok: false, status, code, message };
}

function plain(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function routeOf(path: string): { id: string; kind: 'snapshot' | 'actions' | 'stream' | 'history' | 'journal'; query: string } | undefined {
  if (!path.startsWith(PREFIX)) return undefined;
  const [rest = '', query = ''] = path.slice(PREFIX.length).split('?', 2);
  const parts = rest.split('/');
  const id = parts[0];
  if (id === undefined || id === '') return undefined;
  if (parts.length === 1) return { id, kind: 'snapshot', query };
  if (parts.length === 2 && parts[1] === 'actions') return { id, kind: 'actions', query };
  if (parts.length === 2 && parts[1] === 'stream') return { id, kind: 'stream', query };
  if (parts.length === 2 && parts[1] === 'history') return { id, kind: 'history', query };
  if (parts.length === 2 && parts[1] === 'journal') return { id, kind: 'journal', query };
  return undefined;
}


function historyRequestOf(query: string): ExecutorHistoryRequest | undefined {
  const params = new URLSearchParams(query);
  const rawBefore = params.get('beforeSeq');
  if (rawBefore === null) return undefined;
  const before = Number(rawBefore);
  if (!Number.isSafeInteger(before) || before < 0) return undefined;
  const optional = (name: string, positive: boolean): number | undefined | false => {
    const raw = params.get(name);
    if (raw === null) return undefined;
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < (positive ? 1 : 0)) return false;
    return value;
  };
  const minEvents = optional('minEvents', true);
  const minTurns = optional('minTurns', true);
  const maxEvents = optional('maxEvents', true);
  const throughSeq = optional('throughSeq', false);
  if (minEvents === false || minTurns === false || maxEvents === false || throughSeq === false) return undefined;
  if (minEvents !== undefined && minEvents > (maxEvents ?? 500)) return undefined;
  return {
    beforeSeq: before,
    ...(throughSeq === undefined ? {} : { throughSeq }),
    ...(minEvents === undefined ? {} : { minEvents }),
    ...(minTurns === undefined ? {} : { minTurns }),
    ...(maxEvents === undefined ? {} : { maxEvents }),
  };
}

function fromSeqOf(query: string): number | undefined {
  const raw = new URLSearchParams(query).get('fromSeq');
  if (raw === null) return undefined;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0) return undefined;
  return value;
}

/** 唯一 HTTP 形状；只把 request 翻成 API 调用，不复制业务逻辑。 */
export function createExecutorSessionRoutes(
  api: ExecutorSessionApi,
  options: { newActionId?: () => string } = {},
): (request: ExecutorRouteRequest) => Promise<ExecutorRouteReply> {
  return async (request) => {
    const pathname = request.path.split('?', 2)[0] ?? request.path;
    if (pathname === EXECUTOR_SESSION_ROUTES.backtest) {
      if (request.method !== 'POST') return fail(405, 'method-not-allowed', request.method);
      if (api.createBacktest === undefined) return fail(405, 'method-not-allowed', request.method);
      const body = request.body;
      if (!plain(body) || typeof body['name'] !== 'string' || typeof body['engineId'] !== 'string') {
        return fail(400, 'bad-body', 'name and engineId are required');
      }
      if (typeof body['initialCash'] !== 'number' || typeof body['finalEquity'] !== 'number') {
        return fail(400, 'bad-body', 'initialCash and finalEquity are required');
      }
      try {
        return { ok: true, status: 200, body: await api.createBacktest(body as never) };
      } catch (error) {
        if (error instanceof ExecutorApiError) return fail(error.code === 'not-found' ? 404 : 400, error.code, error.message);
        throw error;
      }
    }
    if (pathname === EXECUTOR_SESSION_ROUTES.collection) {
      if (request.method === 'GET') {
        if (api.list === undefined) return fail(405, 'method-not-allowed', request.method);
        return { ok: true, status: 200, body: await api.list() };
      }
      if (request.method === 'POST') {
        if (api.create === undefined) return fail(405, 'method-not-allowed', request.method);
        const body = request.body;
        if (!plain(body) || !plain(body['header'])) return fail(400, 'bad-body', 'header is required');
        if (body['agentSessionId'] !== undefined && typeof body['agentSessionId'] !== 'string') {
          return fail(400, 'bad-body', 'agentSessionId must be a string');
        }
        if (body['strategyId'] !== undefined && typeof body['strategyId'] !== 'string') {
          return fail(400, 'bad-body', 'strategyId must be a string');
        }
        try {
          return {
            ok: true,
            status: 200,
            body: await api.create({
              header: body['header'] as never,
              ...(typeof body['agentSessionId'] === 'string' ? { agentSessionId: body['agentSessionId'] } : {}),
              ...(typeof body['strategyId'] === 'string' ? { strategyId: body['strategyId'] } : {}),
            }),
          };
        } catch (error) {
          if (error instanceof ExecutorApiError) return fail(error.code === 'not-found' ? 404 : 400, error.code, error.message);
          throw error;
        }
      }
      return fail(405, 'method-not-allowed', request.method);
    }
    const route = routeOf(request.path);
    if (route === undefined) return fail(404, 'unknown-route', request.path);
    const expected = route.kind === 'actions' ? 'POST' : 'GET';
    if (request.method !== expected) return fail(405, 'method-not-allowed', request.method);
    if (route.kind === 'history') {
      const history = historyRequestOf(route.query);
      if (history === undefined) return fail(400, 'bad-history-query', 'beforeSeq is required and limits must be positive integers');
      try {
        return { ok: true, status: 200, body: await api.history(route.id, history) };
      } catch (error) {
        if (error instanceof ExecutorApiError) return fail(error.code === 'not-found' ? 404 : 400, error.code, error.message);
        throw error;
      }
    }
    if (route.kind === 'snapshot') {
      try {
        return { ok: true, status: 200, body: await api.snapshot(route.id) };
      } catch (error) {
        if (error instanceof ExecutorApiError) return fail(error.code === 'not-found' ? 404 : 400, error.code, error.message);
        throw error;
      }
    }
    if (route.kind === 'stream' || route.kind === 'journal') {
      const fromSeq = fromSeqOf(route.query);
      if (fromSeq === undefined && new URLSearchParams(route.query).has('fromSeq')) {
        return fail(400, 'bad-from-seq', 'fromSeq must be a non-negative integer');
      }
      try {
        return {
          ok: true,
          status: 200,
          stream: toSseFrames<unknown>(route.kind === 'journal'
            ? api.journal(route.id, fromSeq)
            : api.eventStream(route.id, fromSeq)),
        };
      } catch (error) {
        if (error instanceof ExecutorApiError) return fail(error.code === 'not-found' ? 404 : 400, error.code, error.message);
        throw error;
      }
    }

    const body = request.body;
    if (!plain(body) || !('target' in body)) return fail(400, 'missing-target', 'target is required');
    if (typeof body['name'] !== 'string' || body['name'] === '' || !plain(body['target'])) {
      return fail(400, 'bad-body', 'name and target are required');
    }
    const actionId = typeof body['actionId'] === 'string' && body['actionId'] !== ''
      ? body['actionId']
      : options.newActionId?.();
    if (actionId === undefined) return fail(400, 'missing-action-id', 'actionId or a generator is required');
    const call: ActionCall = {
      actionId,
      name: body['name'],
      actor: body['actor'] === 'agent' || body['actor'] === 'loop' || body['actor'] === 'automation' ? body['actor'] : 'human',
      admission: body['admission'] === 'immediate' || body['admission'] === 'next-turn' || body['admission'] === 'inject'
        ? body['admission']
        : 'next-step',
      target: body['target'] as ActionCall['target'],
      args: body['args'] ?? {},
      ...(typeof body['rationale'] === 'string' ? { rationale: body['rationale'] } : {}),
    };
    try {
      return { ok: true, status: 200, body: await api.submit(route.id, call) };
    } catch (error) {
      if (error instanceof ExecutorApiError) return fail(error.code === 'not-found' ? 404 : 400, error.code, error.message);
      throw error;
    }
  };
}

export function registerExecutorSessionRoutes(registrar: ExecutorRouteRegistrar, api: ExecutorSessionApi): () => void {
  const disposeList = registrar.get(EXECUTOR_SESSION_ROUTES.collection, async () => api.list?.() ?? []);
  const disposeCreate = registrar.post(EXECUTOR_SESSION_ROUTES.collection, async ({ body }) => {
    const routes = createExecutorSessionRoutes(api, { newActionId: () => crypto.randomUUID() });
    const reply = await routes({ method: 'POST', path: EXECUTOR_SESSION_ROUTES.collection, body });
    return reply.ok && 'body' in reply ? reply.body : reply;
  });
  const disposeBacktest = registrar.post(EXECUTOR_SESSION_ROUTES.backtest, async ({ body }) => {
    const routes = createExecutorSessionRoutes(api, { newActionId: () => crypto.randomUUID() });
    const reply = await routes({ method: 'POST', path: EXECUTOR_SESSION_ROUTES.backtest, body });
    return reply.ok && 'body' in reply ? reply.body : reply;
  });
  const disposeSnapshot = registrar.get(EXECUTOR_SESSION_ROUTES.snapshot, async ({ params }) => api.snapshot(params['id'] ?? ''));
  const disposeActions = registrar.post(EXECUTOR_SESSION_ROUTES.actions, async ({ params, body }) => {
    const routes = createExecutorSessionRoutes(api, { newActionId: () => crypto.randomUUID() });
    const reply = await routes({ method: 'POST', path: `/dsh-invest/executor-sessions/${params['id'] ?? ''}/actions`, body });
    return reply.ok && 'body' in reply ? reply.body : reply;
  });
  const disposeStream = registrar.stream(EXECUTOR_SESSION_ROUTES.stream, ({ params, fromSeq }) =>
    toSseFrames<unknown>(api.eventStream(params['id'] ?? '', fromSeq)));
  return () => {
    disposeList();
    disposeCreate();
    disposeBacktest();
    disposeSnapshot();
    disposeActions();
    disposeStream();
  };
}

export async function* toSseFrames<T>(events: AsyncIterable<T>): AsyncIterable<string> {
  for await (const event of events) {
    const seq = typeof event === 'object' && event !== null && 'seq' in event ? (event as { seq: number }).seq : '';
    yield `id: ${String(seq)}\ndata: ${JSON.stringify(event)}\n\n`;
  }
}
