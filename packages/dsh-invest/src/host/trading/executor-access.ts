import { randomUUID } from 'node:crypto';
import { FeedError } from '../feed/index.ts';
import { accountSymbol } from './executor-actions.ts';
import { marketSubscriptionId } from './executor-strategy-market.ts';
import type { ExecutorKeyStore } from './executor-keys.ts';
import {
  executorMarketQuery, strategyLink, strategyRef, strategyReport,
  type ActionCall, type ExecutorSessionApi, type ExecutorSessionView,
} from 'dsh-invest-executor-api';
import { argKeysOf, type ActionTrace } from '../actions/catalog.ts';
import type { ActionRegistry } from '../../shared/actions/registry.ts';

type Fields = Record<string, unknown>;
interface AccessRequest {
  readonly headers?: Record<string, string | string[] | undefined>;
  readonly socket?: { remoteAddress?: string; encrypted?: boolean };
}

export class ExecutorAccessError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}

export function accessFailure(error: unknown) {
  if (error instanceof ExecutorAccessError) return error;
  if (error instanceof Error && error.cause instanceof FeedError) error = error.cause;
  if (error instanceof FeedError) {
    if (error.code === 'rate-limited') return new ExecutorAccessError(429, error.code);
    if (error.code === 'upstream-error' || error.code === 'cancelled') return new ExecutorAccessError(503, error.code);
    if (error.code === 'not-covered') return new ExecutorAccessError(422, error.code);
  }
  if (error instanceof Error && 'code' in error) {
    if (error.code === 'not-implemented') return new ExecutorAccessError(422, 'unsupported');
    if (error.code === 'data-unavailable') return new ExecutorAccessError(503, error.code);
  }
  const message = error instanceof Error ? error.message : '';
  if (/^(strategy-revoked|strategy-version-conflict|strategy-already-linked|executor-mode-mismatch)$/.test(message)) {
    return new ExecutorAccessError(409, message);
  }
  if (message.includes('unsupported')) return new ExecutorAccessError(422, 'unsupported');
  return new ExecutorAccessError(400, 'invalid-executor-request');
}

export function fields(value: unknown): Fields {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ExecutorAccessError(400, 'expected-object');
  return value as Fields;
}

export interface ExecutorAccess {
  readonly executorSessionId: string;
  readonly workspace: string;
  readonly api: ExecutorSessionApi;
  readonly actions: ActionRegistry;
  readonly trace?: (entry: ActionTrace, workspace: string) => void | Promise<void>;
  readonly current: () => Promise<boolean>;
}

/** Resolve the workspace from the key, never from caller input. */
async function matchKey(request: AccessRequest, keys: ExecutorKeyStore, getOrigin: () => string | undefined) {
  const headers = request.headers ?? {};
  const authorization = headers['authorization'];
  if (typeof authorization !== 'string' || !/^Bearer [!-~]{32,512}$/.test(authorization)
    || headers['origin'] || headers['x-dsh-invest-workspace'] !== undefined || Object.keys(headers).some(key => key === 'forwarded' || key.startsWith('x-forwarded-'))) return;
  const hostOrigin = getOrigin();
  if (!hostOrigin || typeof headers['host'] !== 'string') return;
  const origin = new URL(hostOrigin);
  if (headers['host'].toLowerCase() !== origin.host) return;
  const match = () => keys.resolve(authorization.slice(7));
  if (request.socket?.encrypted === true) return origin.protocol === 'https:' ? match() : undefined;
  const local = ['127.0.0.1','::1','::ffff:127.0.0.1','::ffff:7f00:1'].includes(request.socket?.remoteAddress ?? '');
  return local && origin.protocol === 'http:' && ['127.0.0.1','localhost','[::1]'].includes(origin.hostname) ? match() : undefined;
}

export function executorAccessFor(keys: ExecutorKeyStore, getOrigin: () => string | undefined, actions: ActionRegistry,
  apiFor: (workspace: string) => Promise<ExecutorSessionApi>, trace?: ExecutorAccess['trace']) {
  return async (request: AccessRequest): Promise<ExecutorAccess> => {
    const match = await matchKey(request, keys, getOrigin).catch(() => undefined);
    if (!match) throw new ExecutorAccessError(401, 'invalid-executor-key');
    const { workspace, executorSessionId } = match;
    return {
      workspace, executorSessionId, actions, trace, api: await apiFor(workspace),
      async current() {
        const latest = await matchKey(request, keys, getOrigin).catch(() => undefined);
        return latest?.executorSessionId === executorSessionId && latest.workspace === workspace;
      },
    };
  };
}

const composeActions = new Set(['message.send', 'subscribe', 'unsubscribe']);

export async function linkedView(access: ExecutorAccess, strategySessionId: string | undefined) {
  if (!strategySessionId) throw new ExecutorAccessError(403, 'strategy-required');
  const view = await access.api.snapshot(access.executorSessionId);
  const link = view.strategies?.find(strategy => strategy.strategySessionId === strategySessionId);
  if (!link || !['running','created'].includes(view.status) || !view.accounts.length
    || view.accounts.some(account => account.mode !== link.expectedMode)) {
    throw new ExecutorAccessError(403, 'strategy-unbound');
  }
  return view;
}

/** Only transport identity can produce a strategy actor. No dispatch to arbitrary host actions. */
export async function executorCall(access: ExecutorAccess, strategySessionId: string | undefined,
  actionName: string, input: Fields, transport: 'ws' | 'http' = 'ws') {
  const started = Date.now();
  const { api, executorSessionId } = access;
  if (input['executorSessionId'] !== executorSessionId || ['actor','agentSessionId','strategySessionId','workspace','cwd','sessionId']
    .some(field => Object.hasOwn(input, field))) throw new ExecutorAccessError(403, 'invalid-identity');
  if (actionName === 'executor.link') {
    const declaration = strategyLink(input['strategy']);
    if ((strategySessionId && strategySessionId !== declaration.strategySessionId) || !api.link) {
      throw new ExecutorAccessError(403, 'invalid-link');
    }
    if (!await api.link(executorSessionId, declaration)) throw new ExecutorAccessError(409, 'link-failed');
    await recordStrategyCall(access, declaration.strategySessionId, started, actionName, input, 'ok');
    return { ok: true, executorSessionId, strategySessionId: declaration.strategySessionId };
  }
  if (!strategySessionId) throw new ExecutorAccessError(403, 'strategy-required');
  const view = await linkedView(access, strategySessionId);
  try {
    if (transport === 'http') input = strategyReadArgs(actionName, input, view);
    const result = await dispatchStrategyCall(access, strategySessionId, actionName, input, view);
    const reply = result as { ok?: unknown; code?: unknown } | null;
    const rejected = reply?.ok === false;
    await recordStrategyCall(access, strategySessionId, started, actionName, input, rejected ? 'rejected' : 'ok',
      rejected && typeof reply.code === 'string' ? reply.code : undefined);
    return result;
  } catch (error) {
    const failure = accessFailure(error);
    await recordStrategyCall(access, strategySessionId, started, actionName, input,
      error instanceof ExecutorAccessError && failure.status < 500 ? 'rejected' : 'failed', failure.code);
    throw error;
  }
}

// Only authenticated, linked callers reach this point. Never capture message bodies,
// reports, credentials, trading parameters or response bodies in the call history.
async function recordStrategyCall(access: ExecutorAccess, strategySessionId: string, started: number,
  actionName: string, input: Fields, outcome: ActionTrace['outcome'], code?: string): Promise<void> {
  if (!access.trace) return;
  try {
    const operation = actionName === 'executor.submit' && typeof input['name'] === 'string'
      && /^[A-Za-z0-9_.:-]{1,120}$/.test(input['name']) ? input['name'] : undefined;
    await access.trace({
      at: started, ms: Date.now() - started, meta: false, outcome, strategySessionId,
      executorSessionId: access.executorSessionId, argKeys: argKeysOf(input),
      action: /^executor\.[a-z_]{1,64}$/.test(actionName) ? actionName : '(unknown)',
      ...(operation ? { operation } : {}),
      ...(code ? { code } : {}),
    }, access.workspace);
  } catch {
    // A diagnostics failure must never change the result of an already queued action.
  }
}

async function dispatchStrategyCall(access: ExecutorAccess, strategySessionId: string, actionName: string,
  input: Fields, view: Awaited<ReturnType<typeof linkedView>>) {
  const { api, executorSessionId } = access;
  if (actionName === 'executor.report') {
    if (!api.report) throw new ExecutorAccessError(422, 'unsupported');
    if (!strategySessionId || Object.keys(input).some(key => key !== 'executorSessionId' && key !== 'report')) {
      throw new ExecutorAccessError(400, 'invalid-report');
    }
    const participant = { kind: 'strategy', strategySessionId } as const;
    if (!await api.report(executorSessionId, participant, strategyReport(input['report']))) {
      throw new ExecutorAccessError(403, 'strategy-unbound');
    }
    return { ok: true, executorSessionId, strategySessionId };
  }
  if (actionName === 'executor.unlink') {
    const participant = strategyRef(input['strategy']);
    if (participant.strategySessionId !== strategySessionId || !api.unlink) throw new ExecutorAccessError(403, 'invalid-unlink');
    return { ok: await api.unlink(executorSessionId, participant) };
  }
  if (actionName.startsWith('executor.') && reads.has(actionName.slice(9))) {
    const action = access.actions.get(actionName);
    if (!action) throw new ExecutorAccessError(422, 'unsupported');
    const result = await action.run(input, { cwd: access.workspace });
    if (actionName === 'executor.list_actions' || actionName === 'executor.read_snapshot') {
      const visible = (entry: unknown) => {
        const action = fields(entry);
        return fields(action['target'])['kind'] !== 'compose' || composeActions.has(String(action['name']));
      };
      if (Array.isArray(result)) return result.filter(visible);
      const value = fields(result);
      if (actionName === 'executor.list_actions' && !visible(value)) throw new ExecutorAccessError(403, 'unavailable-target');
      if (Array.isArray(value['actions'])) return { ...value, actions: value['actions'].filter(visible) };
    }
    if (actionName !== 'executor.list_events') return result;
    if (input['waitMs']) {
      if (!await access.current()) throw new ExecutorAccessError(401, 'invalid-executor-key');
      await linkedView(access, strategySessionId);
    }
    const page = fields(result);
    const events = page['events'];
    if (!Array.isArray(events)) throw new ExecutorAccessError(500, 'invalid-event-page');
    return { ...page, events: events.map(entry => {
      const event = fields(entry);
      if (!['plugin:executor-message', 'plugin:strategy-market'].includes(String(event['type'])) ||
        !event['data'] || fields(event['data'])['strategySessionId'] === strategySessionId) return event;
      const { data: _private, ...metadata } = event;
      return metadata;
    }) };
  }
  const shortcut = actionName === 'executor.subscribe' || actionName === 'executor.unsubscribe';
  if (!shortcut && actionName !== 'executor.submit') throw new ExecutorAccessError(403, 'not-permitted');
  const name = shortcut ? actionName.slice(9) : input['name'];
  const target = shortcut ? { kind: 'compose' } : fields(input['target']);
  const actionId = input['actionId'] ?? randomUUID();
  if (typeof name !== 'string' || typeof actionId !== 'string' || !/^[a-zA-Z0-9_.:-]{1,160}$/.test(actionId)) {
    throw new ExecutorAccessError(400, 'invalid-action');
  }
  const listing = view.actions.find(action => action.available && action.name === name &&
    (action.target.kind === 'compose' ? target['kind'] === 'compose' && composeActions.has(name)
      : target['kind'] === 'executor' && action.target.executorId === target['executorId']
        && action.target.accountId === target['accountId'] && (target['mode'] === undefined || target['mode'] === action.mode)));
  if (!listing) throw new ExecutorAccessError(403, 'unavailable-target');
  const args = shortcut ? name === 'subscribe' ? { kind: input['kind'], key: input['key'] ?? {} }
    : { subscriptionId: input['subscriptionId'] } : fields(input['args'] ?? {});
  const call: ActionCall = {
    name, actionId, actor: 'strategy', strategySessionId, admission: 'next-step', target: listing.target, args,
    ...(typeof input['rationale'] === 'string' ? { rationale: input['rationale'] } : {}),
  };
  const receipt = await api.submit(executorSessionId, call);
  return name === 'subscribe' ? { ...receipt, subscriptionId: marketSubscriptionId(executorSessionId, actionId) } : receipt;
}

const readPaths = new Map([
  ['', 'read_snapshot'], ['events','list_events'], ['market','read_market'], ['order-form','read_order_form'],
  ['actions','list_actions'], ['inbox','list_inbox'], ['orders','list_orders'], ['fills','list_fills'], ['ledger','list_ledger_entries'],
]);
const reads = new Set([...readPaths.values(), 'reconcile']);
const writePaths = new Map([
  ['report','report'], ['actions','submit'], ['link','link'], ['unlink','unlink'], ['subscribe','subscribe'],
  ['unsubscribe','unsubscribe'], ['reconcile','reconcile'],
]);

// 私有 REST 的行情 query 和下单表单 ticker 不含场馆，须从已绑定的会话补齐，不能由调用方指定来源。
function strategyReadArgs(name: string, input: Fields, view: ExecutorSessionView): Fields {
  const { accountId, executorSessionId } = input;
  const market = name === 'executor.read_market' && Object.hasOwn(input, 'query');
  const form = name === 'executor.read_order_form' && Object.hasOwn(input, 'ticker');
  if (!market && !form) return input;
  const allowed = ['accountId', 'executorSessionId', market ? 'query' : 'ticker'];
  if (typeof accountId !== 'string' || Object.keys(input).some(key => !allowed.includes(key))) {
    throw new ExecutorAccessError(400, 'invalid-query');
  }
  if (typeof input.ticker === 'string') {
    return { executorSessionId, accountId, symbol: accountSymbol(view, accountId, input.ticker) };
  }
  const query = executorMarketQuery(input.query);
  if (!('ticker' in query)) return { executorSessionId, accountId, kind: query.kind };
  const { ticker, ...range } = query;
  return { executorSessionId, accountId, ...range, symbol: accountSymbol(view, accountId, ticker) };
}

export async function executorHttp(access: ExecutorAccess, method: string, relative: string,
  strategySessionId: string | undefined, body: unknown) {
  const url = new URL(relative, 'http://localhost');
  const match = /^\/executor-sessions\/([a-zA-Z0-9_-]+)(?:\/([a-z-]+))?$/.exec(url.pathname);
  if (!match || access.executorSessionId !== match[1]) throw new ExecutorAccessError(403, 'wrong-session');
  const path = match[2] ?? '';
  const operation = method === 'GET' ? readPaths.get(path) : method === 'POST' ? writePaths.get(path) : undefined;
  if (!operation) throw new ExecutorAccessError(403, 'not-permitted');
  const input: Fields = method === 'POST' ? fields(body) : Object.create(null);
  for (const [key, value] of url.searchParams) {
    const field = key === 'instrument' ? 'symbol' : key;
    if (method !== 'GET' || !/^(actionId|accountId|query|instrument|symbol|kind|timeframe|clientOrderId|orderId|scope|openOnly|from|to|cursor|limit|fromSeq|toSeq|waitMs|includeData|include|types|detail|status|name|ticker)$/.test(key)
      || Object.hasOwn(input, field)) throw new ExecutorAccessError(400, 'invalid-query');
    if (key === 'query' && operation !== 'read_market') throw new ExecutorAccessError(400, 'invalid-query');
    if (key === 'waitMs' && (operation !== 'list_events' || !/^(0|[1-9]\d{0,2}|1000)$/.test(value))) {
      throw new ExecutorAccessError(400, 'invalid-query');
    }
    input[field] = /^(query|symbol|openOnly|from|to|limit|fromSeq|toSeq|waitMs|includeData|types|include)$/.test(field)
      ? JSON.parse(value) : value;
  }
  if (Object.hasOwn(input, 'executorSessionId') && input['executorSessionId'] !== access.executorSessionId) {
    throw new ExecutorAccessError(403, 'wrong-session');
  }
  return executorCall(access, strategySessionId, 'executor.' + operation, { ...input, executorSessionId: access.executorSessionId }, 'http');
}
