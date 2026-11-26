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
      });
    },
  });

  add({
    name: 'executor.submit', side: 'host', title: '提交一个执行会话 action', idempotency: 'mutable', class: 'display',
    args: {
      type: 'object', required: ['executorSessionId', 'name', 'target'],
      properties: {
        executorSessionId: { type: 'string' },
        actionId: { type: 'string' },
        name: { type: 'string' },
        target: { type: 'object' },
        args: { type: 'object' },
        actor: { type: 'string' },
        admission: { type: 'string' },
        rationale: { type: 'string' },
      },
    },
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const id = text(value['executorSessionId'], 'executorSessionId');
      const target = objectOf(value['target'], 'target');
      const actor = value['actor'] === 'human' || value['actor'] === 'loop' || value['actor'] === 'automation' ? value['actor'] : 'agent';
      const admission = value['admission'] === 'immediate' || value['admission'] === 'next-turn' || value['admission'] === 'inject'
        ? value['admission']
        : 'next-step';
      const call: ActionCall = {
        actionId: typeof value['actionId'] === 'string' && value['actionId'] !== '' ? value['actionId'] : randomUUID(),
        name: text(value['name'], 'name'),
        actor,
        admission,
        target: target as ActionCall['target'],
        args: value['args'] ?? {},
        ...(typeof value['rationale'] === 'string' ? { rationale: value['rationale'] } : {}),
      };
      return (await apiFor(context)).submit(id, call);
    },
  });

  add({
    name: 'executor.link', side: 'host', title: '把执行会话链接到 agent session', idempotency: 'mutable', class: 'display',
    args: { type: 'object', required: ['executorSessionId', 'agentSessionId'], properties: { executorSessionId: { type: 'string' }, agentSessionId: { type: 'string' } } },
    run: async (args, context) => {
      const value = objectOf(args, 'args');
      const api = await apiFor(context);
      if (api.link === undefined) throw new Error('this deployment cannot link executor sessions');
      return { ok: await api.link(text(value['executorSessionId'], 'executorSessionId'), text(value['agentSessionId'], 'agentSessionId')) };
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
