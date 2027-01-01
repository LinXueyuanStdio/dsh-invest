/** 研究订阅只随 Agent 存活。交易订阅由执行会话负责记账、恢复和退订。 */
import { randomUUID } from 'node:crypto';
import type { ExecutorSessionApi } from 'dsh-invest-executor-api';
import { codedError, isActionErrorCode, type ActionRunContext, type InvestAction } from '../../shared/actions.ts';
import { marketKeyOf } from '../../shared/invest/identity.ts';
import { SESSION_EXECUTION_EVENTS_DATASET_ID, SESSION_SIGNALS_DATASET_ID } from '../../shared/invest/session.ts';
import { redactValue } from '../../shared/log.ts';
import { isKindId, type KindId } from '../../shared/mux/wire.ts';
import { validateArgs } from '../actions/args.ts';
import { recordOf, requiredText } from '../actions/inputs.ts';
import type { ActionRegistry } from '../actions/registry.ts';
import type { InvestRuntime } from '../invest/runtime.ts';
import type { MuxBroker } from '../mux/broker.ts';
import { normalizeMarketKey } from '../mux/kinds/market.ts';
import { createMuxSessionSubscriptions } from '../mux/session-subscriptions.ts';
import { isAccountStreamKind } from '../trading/executor-account-stream.ts';
import { injectionBodyOf } from '../trading/inject-delivery.ts';
import { agentDenyOf } from '../trading/wake-policy.ts';
import { assertResourceAccess, resourceParams } from './resources.ts';
import { INSTRUMENT_SCHEMA, instrumentOf } from './instrument-ref.ts';

interface SubscriptionDeps {
  runtime: Pick<InvestRuntime, 'marketOf' | 'datasetOf' | 'sceneRegistry'>;
  workspace(context: ActionRunContext): Promise<string>;
  broker(): Pick<MuxBroker, 'subscribe'> | undefined;
  agents(): unknown;
  onAgentDisposed?(listener: (event: unknown) => void): (() => void) | void;
  apiFor(context: ActionRunContext): Promise<Pick<ExecutorSessionApi, 'snapshot' | 'submit'>>;
}

const signals = SESSION_SIGNALS_DATASET_ID;
const executions = SESSION_EXECUTION_EVENTS_DATASET_ID;
const executorHint = '交易、账户、执行信号请优先用 executor.subscribe，传 executorSessionId 和订阅条件';
const accounts = ['orders', 'positions', 'balance', 'myTrades'];
const text = { type: 'string', minLength: 1 };
const scope = { executorSessionId: { ...text, description: '已通过 executor.create 或 executor.link 关联的执行会话' } };
const bars = { kind: 'bars', instrument: { venue: 'binance', market: 'spot', ticker: 'BTCUSDT' }, timeframe: '1m' };
type Fields = Record<string, unknown>;
type Topic = { kind: KindId; key: unknown };

/** 交易事件逐条投递，研究数据共用 Agent 的行情通知间隔。 */
export function rateLimitDataset(key: unknown): boolean {
  const dataset = recordOf(key)?.dataset;
  return dataset !== signals && dataset !== executions;
}

function only(input: Fields, ...fields: string[]) {
  const extra = Object.keys(input).find(name => name !== 'executorSessionId' && !fields.includes(name));
  if (extra) throw codedError('bad-args', '当前订阅不支持参数 ' + extra);
}

function topicOf(runtime: SubscriptionDeps['runtime'], input: Fields, executorSessionId?: string): Topic {
  if (input.datasetId !== undefined || input.sceneId !== undefined) {
    const scene = input.sceneId !== undefined;
    const field = scene ? 'sceneId' : 'datasetId';
    const dataset = requiredText(input, field);
    if (!scene && (dataset === signals || dataset === executions)) {
      if (!executorSessionId) throw codedError('bad-args', executorHint + '，例如 {executorSessionId, datasetId:"' + dataset + '"}');
      only(input, field, ...(dataset === executions ? ['accountId'] : []));
      const params = { sessionId: executorSessionId, ...input.accountId !== undefined && { accountId: requiredText(input, 'accountId') } };
      return { kind: 'dataset', key: { dataset, params } };
    }
    only(input, field, 'params');
    const params = resourceParams(input.params);
    assertResourceAccess(runtime, scene ? 'scene' : 'dataset', dataset, params);
    return { kind: 'dataset', key: { dataset, params, ...scene && { scene: true } } };
  }
  const kind = requiredText(input, 'kind');
  const denial = isKindId(kind) && agentDenyOf(kind, undefined);
  if (denial) throw codedError('bad-args', denial);
  if (kind === 'bars') {
    only(input, 'kind', 'instrument', 'timeframe');
    const { venue, market, ticker } = instrumentOf(input.instrument);
    const decl = runtime.marketOf(venue, market);
    if (!decl) throw codedError('bad-args', '请使用 data.search_instrument 返回的市场');
    return { kind, key: normalizeMarketKey({
      venue, symbol: ticker, family: decl.family, contract: decl.contract, timeframe: requiredText(input, 'timeframe'),
    }) };
  }
  if (kind === 'alerts') {
    only(input, 'kind', 'alertId');
    return { kind, key: input.alertId === undefined ? {} : { alertId: requiredText(input, 'alertId') } };
  }
  if (isAccountStreamKind(kind)) {
    if (!executorSessionId) throw codedError('bad-args', executorHint);
    only(input, 'kind', 'accountId');
    return { kind, key: input.accountId === undefined ? {} : { accountId: requiredText(input, 'accountId') } };
  }
  throw codedError('bad-args', '请选择 datasetId、sceneId 或支持的 kind');
}

/** 不返回上游参数、凭据或内部工作区。 */
function describeTopic(kind: string, key: unknown): Fields {
  const value = recordOf(key) ?? {};
  if (kind === 'dataset') {
    const accountId = recordOf(value.params)?.accountId;
    return { [value.scene ? 'sceneId' : 'datasetId']: value.dataset, ...typeof accountId === 'string' && { accountId } };
  }
  if (kind === 'bars') {
    try {
      const bar = normalizeMarketKey(value);
      return { kind, instrument: { venue: bar.venue, market: marketKeyOf(bar.family, bar.contract), ticker: bar.symbol }, timeframe: bar.timeframe };
    } catch { return { kind }; }
  }
  return { kind, ...typeof value.alertId === 'string' && { alertId: value.alertId },
    ...typeof value.accountId === 'string' && { accountId: value.accountId } };
}

function agentOf(deps: SubscriptionDeps, id: string) {
  const service = deps.agents() as { get?(id: string): { followup?(input: unknown): unknown } | undefined } | undefined;
  return service?.get?.(id);
}

function researchSubscriptions(deps: SubscriptionDeps) {
  const entries = new Map<string, { sessionId: string; workspace: string; topic: Topic; abort: AbortController; open: boolean }>();
  const port = createMuxSessionSubscriptions({
    workspaceOf: sessionId => deps.workspace({ sessionId }),
    broker: { async subscribe(request) {
      const broker = deps.broker();
      if (!broker) throw codedError('data-unavailable', '订阅服务尚未就绪');
      return broker.subscribe(request);
    } },
    rateLimitDataset, agentDeny: agentDenyOf,
    async deliver(frame) {
      const { agentSessionId: sessionId, subscriptionId } = frame;
      const workspace = await deps.workspace({ sessionId });
      const entry = entries.get(subscriptionId);
      if (!entry || entry.sessionId !== sessionId || entry.workspace !== workspace) return {};
      const agent = agentOf(deps, sessionId);
      if (agent?.followup) {
        const payload = redactValue(frame.payload);
        const body = frame.kind === 'dataset'
          ? String(recordOf(frame.key)?.dataset) + '\n' + JSON.stringify(payload)?.slice(0, 4096)
          : injectionBodyOf({ ...frame, payload });
        await agent.followup({
          id: randomUUID(), role: 'user', source: { kind: 'dsh-invest.data', subscriptionId },
          content: [{ type: 'text', text: '[订阅数据 ' + subscriptionId + ']\n' + body }],
        });
      }
      return {};
    },
  });
  const off = deps.onAgentDisposed?.(event => {
    const id = recordOf(recordOf(event)?.agent)?.id;
    if (typeof id !== 'string') return;
    for (const [subscriptionId, entry] of entries) {
      if (entry.sessionId !== id) continue;
      entries.delete(subscriptionId);
      entry.abort.abort();
    }
    void port.closeAll(id);
  });
  return {
    dispose() {
      off?.();
      for (const entry of entries.values()) entry.abort.abort();
      entries.clear();
      void port.dispose();
    },
    list(sessionId: string, workspace: string) {
      return [...entries].flatMap(([subscriptionId, entry]) => entry.sessionId === sessionId && entry.workspace === workspace && entry.open
        ? [{ subscriptionId, status: 'open', ...describeTopic(entry.topic.kind, entry.topic.key) }] : []);
    },
    async open(sessionId: string, workspace: string, topic: Topic, signal?: AbortSignal) {
      if (!agentOf(deps, sessionId)?.followup) throw codedError('blocked-session', '当前 Agent 不在线，无法投递');
      const subscriptionId = 'data_' + randomUUID();
      const entry = { sessionId, workspace, topic, abort: new AbortController(), open: false };
      entries.set(subscriptionId, entry);
      const opening = signal ? AbortSignal.any([signal, entry.abort.signal]) : entry.abort.signal;
      try {
        await port.open({ agentSessionId: sessionId, subscriptionId, ...topic, signal: opening });
        opening.throwIfAborted();
        entry.open = true;
        return { subscriptionId, status: 'open' };
      } catch (error) {
        entries.delete(subscriptionId);
        await port.close({ agentSessionId: sessionId, subscriptionId });
        if (opening.aborted) throw codedError('superseded', '订阅已取消');
        throw error;
      }
    },
    async close(sessionId: string, workspace: string, subscriptionId: string) {
      const entry = entries.get(subscriptionId);
      if (!entry || entry.sessionId !== sessionId || entry.workspace !== workspace) {
        throw codedError('unknown-path', '未找到当前 Agent 的研究订阅');
      }
      entries.delete(subscriptionId);
      await port.close({ agentSessionId: sessionId, subscriptionId });
      return { subscriptionId, status: 'closed' };
    },
  };
}

type Operation = 'subscribe' | 'unsubscribe' | 'list_subscriptions';
function declaration(operation: Operation, trading: boolean): Omit<InvestAction, 'run'> {
  const name = (trading ? 'executor.' : 'data.') + operation;
  const executorSessionId = 'es_1';
  const properties = trading ? scope : {};
  const required = trading ? ['executorSessionId'] : [];
  const common = {
    name, side: 'host', idempotency: 'mutable',
    errors: ['bad-args', 'blocked-session', 'data-unavailable', 'unknown-path', 'superseded'],
  } as const;
  const schema = { type: 'object', additionalProperties: false, required };
  if (operation === 'list_subscriptions') return {
    ...common, idempotency: 'pure',
    title: trading ? '列出当前 Agent 在指定执行会话内的订阅' : '列出当前 Agent 在当前工作区的研究订阅',
    args: { ...schema, properties }, examples: [trading ? { executorSessionId } : {}],
    returns: { type: 'object', required: ['subscriptions'], properties: { subscriptions: { type: 'array', items: {
      type: 'object', required: ['subscriptionId', 'status', ...required], properties: {
        subscriptionId: text, status: { enum: ['pending', 'open'] }, ...properties, ...(trading && { accountId: text }),
        kind: text, instrument: { type: 'object' }, timeframe: text, alertId: text, sceneId: text, datasetId: text,
      },
    } } } },
    links: trading ? ['executor.subscribe', 'executor.unsubscribe'] : ['data.subscribe', 'data.unsubscribe'],
  };
  const returns = trading
    ? { type: 'object', required: ['ok', 'actionId', 'status'], properties: { ok: { type: 'boolean' }, actionId: text, status: { const: 'queued' }, code: text } }
    : { type: 'object', required: ['subscriptionId', 'status'], properties: { subscriptionId: text, status: { const: operation === 'subscribe' ? 'open' : 'closed' } } };
  if (operation === 'unsubscribe') return {
    ...common, returns,
    title: trading ? '退订当前 Agent 在指定执行会话内已打开的订阅' : '退订当前 Agent 的研究订阅。执行会话请用 executor.unsubscribe',
    args: { ...schema, required: [...required, 'subscriptionId'], properties: { ...properties, subscriptionId: text } },
    examples: [trading ? { executorSessionId, subscriptionId: 'sub_1' } : { subscriptionId: 'data_1' }],
    links: trading ? ['executor.list_subscriptions', 'executor.subscribe'] : ['data.list_subscriptions', 'data.subscribe'],
  };
  return {
    ...common, returns,
    title: trading ? '订阅执行会话的信号、账户或行情。提交后用 executor.list_subscriptions 查询订阅号'
      : '当前 Agent 临时订阅研究数据。' + executorHint,
    args: {
      ...schema,
      description: '选择 datasetId、sceneId 或 kind 之一。K 线只推收线，行情和普通数据集、场景每分钟合计最多通知一次。',
      oneOf: [{ required: ['datasetId'] }, { required: ['sceneId'] }, { required: ['kind'] }],
      properties: {
        ...properties, datasetId: { ...text, description: trading ? '执行信号用 ' + signals + '，成交提示用 ' + executions : '取自 data.search_dataset' },
        sceneId: { ...text, description: '取自 data.search_scene' },
        params: { type: 'object', additionalProperties: true, description: '仅普通数据集或场景，按资源定义填写，工作区与会话由宿主绑定' },
        kind: { type: 'string', enum: ['bars', 'alerts', ...trading ? accounts : []], description: 'bars 必填 instrument、timeframe，alerts 可选 alertId' },
        instrument: INSTRUMENT_SCHEMA, timeframe: { ...text, description: 'K 线周期，例如 1m、1h、1d' }, alertId: text,
        ...trading && { accountId: { ...text, description: '筛选会话内的账户流或成交提示' } },
      },
    },
    examples: trading ? [{ executorSessionId, datasetId: signals }, { executorSessionId, kind: 'orders' }, { executorSessionId, ...bars }]
      : [bars, { kind: 'alerts' }],
    links: trading ? ['executor.list_subscriptions', 'executor.unsubscribe'] : ['data.list_subscriptions', 'data.unsubscribe', 'executor.subscribe'],
  };
}

export function registerDataSubscriptionActions(registry: ActionRegistry, deps: SubscriptionDeps): () => void {
  const research = researchSubscriptions(deps);
  const stops = [research.dispose];
  let disposed = false;
  const dispose = () => {
    disposed = true;
    for (const stop of stops.splice(0).reverse()) stop();
  };
  function register(operation: Operation, trading: boolean) {
    const info = declaration(operation, trading);
    stops.push(registry.register({
      ...info,
      async run(args, context = {}) {
        const check = () => {
          if (disposed || context.signal?.aborted) throw codedError('superseded', '订阅操作已取消');
        };
        check();
        const input = recordOf(args);
        const invalid = validateArgs(info.args, args, info.name);
        if (!input || invalid) {
          const hint = operation === 'subscribe' ? executorHint : '执行会话请用 executor.unsubscribe';
          throw codedError('bad-args', (invalid ?? '参数必须是对象') + (!trading && operation !== 'list_subscriptions' ? '。' + hint : ''));
        }
        const sessionId = context.sessionId?.trim();
        if (!sessionId) throw codedError('blocked-session', '订阅需要当前 Agent 会话');
        const id = trading ? requiredText(input, 'executorSessionId') : undefined;
        const subscriptionId = operation === 'unsubscribe' ? requiredText(input, 'subscriptionId') : undefined;
        const topic = operation === 'subscribe' ? topicOf(deps.runtime, input, id) : undefined;
        try {
          if (!id) {
            const workspace = await deps.workspace(context);
            check();
            if (!workspace) throw codedError('blocked-session', '无法确认订阅工作区');
            if (subscriptionId) return await research.close(sessionId, workspace, subscriptionId);
            if (!topic) return { subscriptions: research.list(sessionId, workspace) };
            if (workspace !== await deps.workspace({ sessionId })) throw codedError('blocked-session', 'Agent 工作区与调用工作区不一致');
            check();
            return await research.open(sessionId, workspace, topic, context.signal);
          }
          const api = await deps.apiFor(context);
          check();
          const view = await api.snapshot(id);
          check();
          if (view.executorSessionId !== id || view.link.status !== 'linked' || !view.link.sessionIds?.includes(sessionId)) {
            throw codedError('blocked-session', '请先用 executor.link 将当前 Agent 关联到该执行会话');
          }
          const owned = view.subscriptions.filter(row => row.agentSessionId === sessionId && row.status !== 'closed');
          if (operation === 'list_subscriptions') {
            return { subscriptions: owned.map(row => ({
              executorSessionId: id, subscriptionId: row.subscriptionId, status: row.status, ...describeTopic(row.kind, row.key),
            })) };
          }
          if (subscriptionId && !owned.some(row => row.subscriptionId === subscriptionId && row.status === 'open')) {
            throw codedError('unknown-path', '未找到当前 Agent 已打开的执行会话订阅');
          }
          const accountId = input.accountId !== undefined ? requiredText(input, 'accountId') : undefined;
          if (accountId && !view.accounts.some(account => account.accountId === accountId)) {
            throw codedError('bad-args', '该账户不属于指定执行会话');
          }
          return await api.submit(id, {
            actionId: randomUUID(), name: operation, actor: 'agent', admission: 'next-step',
            target: { kind: 'compose' }, args: topic ?? { subscriptionId }, agentSessionId: sessionId,
          });
        } catch (error) {
          check();
          if (isActionErrorCode(recordOf(error)?.code)) throw error;
          throw codedError('data-unavailable', '订阅服务暂不可用，请检查数据源或执行会话');
        }
      },
    }));
  }
  try {
    for (const trading of [false, true]) {
      register('subscribe', trading);
      register('unsubscribe', trading);
      register('list_subscriptions', trading);
    }
    return dispose;
  } catch (error) {
    dispose();
    throw error;
  }
}
