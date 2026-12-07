/**
 * 新执行会话的 agent 面：把 Bridge 暴露成 `invest_action` 动作。
 *
 * 这些动作和界面走**同一条** `ExecutorSessionApi`：列表、创建、清单、inbox、提交
 * 都是同一份 view / bridge。命名用 `executor.*` 是为了与旧 `session.*`（legacy
 * runtime）区分；旧写入面退役后 `executor.*` 会接替 `session.*`。
 *
 * @module dsh-invest/host/trading/executor-actions
 */

import { randomUUID } from 'node:crypto';
import type { ActionCall } from 'dsh-invest-executor';
import type { ExecutorSessionApi } from 'dsh-invest-executor-api';
import type { ActionRegistry } from '../../shared/actions/registry.ts';
import type { ActionRunContext } from '../../shared/actions.ts';
import { executorSessionViewOf } from './reveal.ts';

export type ExecutorApiFor = (context?: ActionRunContext) => Promise<ExecutorSessionApi>;

function text(value: unknown, key: string): string {
  if (typeof value !== 'string' || value === '') throw new Error(`${key} is required`);
  return value;
}

function objectOf(value: unknown, key: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${key} must be an object`);
  return value as Record<string, unknown>;
}

/** 注册 `executor.*` 动作；返回 disposer。 */
export function registerExecutorBridgeActions(registry: ActionRegistry, apiFor: ExecutorApiFor): () => void {
  const disposers: Array<() => void> = [];
  disposers.push(registry.describe(
    'executor',
    '执行会话:executor.*;create/link 后先用 snapshot 读状态,submit 提交的是执行会话里的 action,不是直接下单;subscribe/unsubscribe 一步开/关会话订阅(kind=alerts 收预警)。',
  ));
  const add = (action: Parameters<ActionRegistry['register']>[0]): void => {
    disposers.push(registry.register(action));
  };

  add({
    name: 'executor.sessions', side: 'host', title: '列出新的执行会话', idempotency: 'pure', args: { type: 'object' },
    run: async (_args, context) => (await apiFor(context)).list?.() ?? [],
  });

  add({
    name: 'executor.snapshot', side: 'host', title: '读执行会话的完整视图', idempotency: 'pure',
    args: { type: 'object', required: ['executorSessionId'], properties: { executorSessionId: { type: 'string' } } },
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      return (await apiFor(context)).snapshot(text(value['executorSessionId'], 'executorSessionId'));
    },
  });

  add({
    name: 'executor.actions', side: 'host', title: '列出执行会话里的 action', idempotency: 'pure',
    args: { type: 'object', required: ['executorSessionId'], properties: { executorSessionId: { type: 'string' } } },
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const id = text(value['executorSessionId'], 'executorSessionId');
      return (await (await apiFor(context)).snapshot(id)).actions;
    },
  });

  add({
    name: 'executor.inbox', side: 'host', title: '列出执行会话的待处理 action', idempotency: 'pure',
    args: { type: 'object', required: ['executorSessionId'], properties: { executorSessionId: { type: 'string' }, status: { type: 'string' } } },
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const id = text(value['executorSessionId'], 'executorSessionId');
      const status = value['status'] === undefined ? 'pending' : text(value['status'], 'status');
      return (await (await apiFor(context)).snapshot(id)).inbox.filter((item) => item.status === status);
    },
  });

  add({
    name: 'executor.create', side: 'host', title: '创建一个新的执行会话', idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', required: ['accounts'],
      properties: {
        accounts: { type: 'array' },
        sessionId: { type: 'string' },
        timezone: { type: 'string' },
        scheduler: { type: 'object' },
        riskMode: { type: 'string' },
        agentSessionId: { type: 'string' },
        strategyId: { type: 'string' },
        purpose: { type: 'string' },
      },
    },
    // 建完就把整页摆到用户眼前:刚创建的会话正是他要看的东西。
    reveal: executorSessionViewOf,
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const api = await apiFor(context);
      if (api.create === undefined) throw new Error('this deployment cannot create executor sessions');
      if (!Array.isArray(value['accounts'])) throw new Error('accounts is required');
      const agentSessionId = typeof value['agentSessionId'] === 'string' && value['agentSessionId'] !== ''
        ? value['agentSessionId']
        : context?.sessionId;
      return api.create({
        accounts: value['accounts'] as never,
        ...(typeof value['sessionId'] === 'string' && value['sessionId'] !== '' ? { sessionId: value['sessionId'] } : {}),
        ...(typeof value['timezone'] === 'string' ? { timezone: value['timezone'] } : {}),
        ...(value['scheduler'] === undefined ? {} : { scheduler: value['scheduler'] as never }),
        ...(typeof value['riskMode'] === 'string' ? { riskMode: value['riskMode'] } : {}),
        ...(agentSessionId === undefined || agentSessionId === '' ? {} : { agentSessionId }),
        ...(typeof value['strategyId'] === 'string' && value['strategyId'] !== '' ? { strategyId: value['strategyId'] } : {}),
        ...(value['purpose'] === 'live' || value['purpose'] === 'strategy' ? { purpose: value['purpose'] } : {}),
      });
    },
  });

  add({
    name: 'executor.submit', side: 'host', title: '提交一个执行会话 action', idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', required: ['executorSessionId', 'name', 'target'],
      properties: {
        executorSessionId: { type: 'string', description: '执行会话 id，例如 es_xxx；先用 executor.create 或 executor.sessions 拿。' },
        actionId: { type: 'string', description: '幂等键；省略时由宿主生成。' },
        name: { type: 'string', description: '要提交的 action 名；用 executor.actions 列出这条会话能用的名字。' },
        target: {
          type: 'object',
          description: '执行体；用 executor.actions 里同名 action 的 target 原样抄。',
          required: ['kind'],
          properties: {
            kind: { type: 'string', enum: ['executor', 'compose'], description: 'executor=账户动作，compose=会话动作（订阅/触发器）' },
            executorId: { type: 'string', description: 'kind=executor 时必填，例如 paper:binance:linear-usdt。' },
            accountId: { type: 'string', description: 'kind=executor 时必填，例如 paper:paper-binance-linear-usdt-20261207f。' },
            pluginId: { type: 'string' },
            mode: { type: 'string' },
            kindLabel: { type: 'string' },
          },
        },
        args: { type: 'object', description: '被提交 action 自己的参数；形状看 executor.actions 里那条 action 的 inputSchema。' },
        actor: { type: 'string', enum: ['agent', 'human', 'loop', 'automation'] },
        agentSessionId: { type: 'string' },
        admission: { type: 'string', enum: ['next-step', 'immediate', 'next-turn', 'inject'] },
        rationale: { type: 'string' },
      },
    },
    examples: [{
      executorSessionId: 'es_xxx',
      name: 'order.place',
      target: {
        kind: 'executor', executorId: 'paper:binance:linear-usdt',
        accountId: 'paper:paper-binance-linear-usdt-20261207f', pluginId: 'binance', mode: 'paper', kindLabel: 'perp',
      },
      args: {
        instrument: { venue: 'binance', ticker: 'NVDAUSDT', market: 'linear-usdt' },
        side: 'buy', type: 'limit', qty: '0.5', price: '130',
      },
    }],
    returns: {
      type: 'object',
      description: '受理回执；真正成交与否看 executor.snapshot 的 positions / orders',
      properties: {
        ok: { type: 'boolean' },
        actionId: { type: 'string' },
        status: { type: 'string', enum: ['queued', 'accepted', 'rejected'] },
      },
    },
    errors: ['bad-args', 'action-unknown', 'blocked-session', 'unknown-path', 'timeout'],
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const id = text(value['executorSessionId'], 'executorSessionId');
      const target = objectOf(value['target'], 'target');
      const actor = value['actor'] === 'human' || value['actor'] === 'loop' || value['actor'] === 'automation' ? value['actor'] : 'agent';
      const admission = value['admission'] === 'immediate' || value['admission'] === 'next-turn' || value['admission'] === 'inject'
        ? value['admission']
        : 'next-step';
      /*
       * agent 动作必须能归属到一个 agent session（compose 与日志闸门都按它判绑定）。
       * 调用方就是当前会话，所以默认取 context.sessionId；显式给的值优先。
       */
      const explicitAgent = value['agentSessionId'];
      const agentSessionId = typeof explicitAgent === 'string' && explicitAgent !== ''
        ? explicitAgent
        : context?.sessionId;
      if (actor === 'agent' && (agentSessionId === undefined || agentSessionId === '')) {
        throw new Error('agentSessionId is required for actor agent');
      }
      const call: ActionCall = {
        actionId: typeof value['actionId'] === 'string' && value['actionId'] !== '' ? value['actionId'] : randomUUID(),
        name: text(value['name'], 'name'),
        actor,
        admission,
        target: target as ActionCall['target'],
        args: value['args'] ?? {},
        ...(agentSessionId === undefined || agentSessionId === '' ? {} : { agentSessionId }),
        ...(typeof value['rationale'] === 'string' ? { rationale: value['rationale'] } : {}),
      };
      return (await apiFor(context)).submit(id, call);
    },
  });

  add({
    name: 'executor.subscribe', side: 'host', title: '订阅执行会话数据', idempotency: 'mutable',
    args: {
      type: 'object', required: ['executorSessionId', 'kind'],
      properties: {
        executorSessionId: { type: 'string' },
        kind: { type: 'string', minLength: 1, description: '订阅 kind，例如 alerts / bars / quotes' },
        key: { type: 'object', description: 'kind 的结构化 key；alerts 用 { alertId? }' },
        agentSessionId: { type: 'string' },
      },
    },
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const id = text(value['executorSessionId'], 'executorSessionId');
      const kind = text(value['kind'], 'kind');
      const explicit = value['agentSessionId'];
      const agentSessionId = typeof explicit === 'string' && explicit !== '' ? explicit : context?.sessionId;
      if (agentSessionId === undefined || agentSessionId === '') {
        throw new Error('agentSessionId is required: this caller has no session id');
      }
      const call: ActionCall = {
        actionId: randomUUID(),
        name: 'subscribe',
        actor: 'agent',
        admission: 'next-step',
        target: { kind: 'compose' },
        args: { kind, key: value['key'] ?? {} },
        agentSessionId,
      };
      return (await apiFor(context)).submit(id, call);
    },
  });

  add({
    name: 'executor.unsubscribe', side: 'host', title: '退订执行会话数据', idempotency: 'mutable',
    args: {
      type: 'object', required: ['executorSessionId', 'subscriptionId'],
      properties: {
        executorSessionId: { type: 'string' },
        subscriptionId: { type: 'string', minLength: 1 },
        agentSessionId: { type: 'string' },
      },
    },
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const id = text(value['executorSessionId'], 'executorSessionId');
      const subscriptionId = text(value['subscriptionId'], 'subscriptionId');
      const explicit = value['agentSessionId'];
      const agentSessionId = typeof explicit === 'string' && explicit !== '' ? explicit : context?.sessionId;
      if (agentSessionId === undefined || agentSessionId === '') {
        throw new Error('agentSessionId is required: this caller has no session id');
      }
      const call: ActionCall = {
        actionId: randomUUID(),
        name: 'unsubscribe',
        actor: 'agent',
        admission: 'next-step',
        target: { kind: 'compose' },
        args: { subscriptionId },
        agentSessionId,
      };
      return (await apiFor(context)).submit(id, call);
    },
  });

  add({
    name: 'executor.link', side: 'host', title: '把执行会话链接到 agent session', idempotency: 'mutable', class: 'display',
    args: { type: 'object', required: ['executorSessionId'], properties: { executorSessionId: { type: 'string' }, agentSessionId: { type: 'string' } } },
    // 连上之后把这一页摆到用户眼前（与 create 同一条 reveal）：标题末尾的连接状态就在那儿。
    reveal: executorSessionViewOf,
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const api = await apiFor(context);
      if (api.link === undefined) throw new Error('this deployment cannot link executor sessions');
      const executorSessionId = text(value['executorSessionId'], 'executorSessionId');
      /*
       * 省略 agentSessionId = 连到**当前会话**：agent 刚创建的会话本来就该归它，
       * 而让它自己回答「我的 session id 是多少」既多余又容易填错。显式给了就照给的办
       * （人可能在替另一个会话连接）。
       */
      const explicit = value['agentSessionId'];
      const agentSessionId = typeof explicit === 'string' && explicit !== '' ? explicit : context?.sessionId;
      if (agentSessionId === undefined || agentSessionId === '') {
        throw new Error('agentSessionId is required: this caller has no session id');
      }
      if (await api.link(executorSessionId, agentSessionId)) return { ok: true, executorSessionId };
      /*
       * 「已经连着」和「连不上」共用 API 的 false（link 不重复写 opened）。对 agent 来说
       * 前者不是失败 —— create 之后顺手再 link 一次是常见路径，回 false 会让它以为没连上
       * 而反复重试。读一次视图把这两者分开；读不到就照实说 false。
       */
      const current = await api.snapshot(executorSessionId).catch(() => undefined);
      const link = current?.link;
      const already = link?.status === 'linked' && (link.sessionIds ?? []).includes(agentSessionId);
      return already
        ? { ok: true, executorSessionId, alreadyLinked: true, ...(current?.title === undefined || current.title === '' ? {} : { title: current.title }) }
        : { ok: false, executorSessionId };
    },
  });

  add({
    name: 'executor.unlink', side: 'host', title: '解除执行会话的 agent link', idempotency: 'mutable', class: 'display',
    args: { type: 'object', required: ['executorSessionId'], properties: { executorSessionId: { type: 'string' }, agentSessionId: { type: 'string' } } },
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const api = await apiFor(context);
      if (api.unlink === undefined) throw new Error('this deployment cannot unlink executor sessions');
      const id = text(value['executorSessionId'], 'executorSessionId');
      // 不给 agentSessionId = 解除全部，与旧动作一致。
      const agentSessionId = typeof value['agentSessionId'] === 'string' && value['agentSessionId'] !== '' ? value['agentSessionId'] : undefined;
      return { ok: agentSessionId === undefined ? await api.unlink(id) : await api.unlink(id, agentSessionId) };
    },
  });

  add({
    name: 'executor.reconcile', side: 'host', title: '与 venue 对账一个执行会话', idempotency: 'pure', class: 'display',
    args: { type: 'object', required: ['executorSessionId'], properties: { executorSessionId: { type: 'string' } } },
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const id = text(value['executorSessionId'], 'executorSessionId');
      const api = await apiFor(context);
      if (api.reconcile === undefined) throw new Error('this deployment cannot reconcile executor sessions');
      return api.reconcile(id);
    },
  });

  add({
    name: 'executor.stop', side: 'host', title: '停止一个执行会话', idempotency: 'mutable', class: 'display',
    args: { type: 'object', required: ['executorSessionId'], properties: { executorSessionId: { type: 'string' } } },
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const id = text(value['executorSessionId'], 'executorSessionId');
      const api = await apiFor(context);
      if (api.stop === undefined) throw new Error('this deployment cannot stop executor sessions');
      return { ok: await api.stop(id) };
    },
  });

  return () => {
    for (const dispose of disposers.splice(0).reverse()) dispose();
  };
}
