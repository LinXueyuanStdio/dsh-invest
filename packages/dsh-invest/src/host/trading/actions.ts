/**
 * 交易动作：`account.*` / `portfolio.*` / `run.*` / `trade.*` / `risk.*`。
 *
 * 全部动作进同一个 `invest_action` 工具；人类专属动作带 `audience: 'human'`，
 * 代理不会把它们列进清单，也不会执行。运行时按调用方工作区解析，解析器由
 * `index.ts` 注入。
 *
 * @module dsh-invest/host/trading/actions
 */

import { randomUUID } from 'node:crypto';
import type { ActionRunContext } from '../../shared/actions.ts';
import type { ActionRegistry } from '../../shared/actions/registry.ts';
import {
  parseAccount,
  parsePortfolio,
  type OrderIntent,
  type RiskMode,
  type SignalKind,
  type SignalSeverity,
} from '../../shared/trading/index.ts';
import type { TradingRuntime } from './runtime.ts';

/** 运行时解析器。 */
export type RuntimeFor = (context?: ActionRunContext) => TradingRuntime | Promise<TradingRuntime>;

/** 审批入口参数。 */
type Approval = 'allowed-once' | 'rejected' | 'unavailable';

/** 宿主审批桥：入参是这次要人确认的意图，出参是订单门认的结论。 */
export type ApprovalBroker = (
  request: {
    readonly runId: string;
    readonly instrumentId: string;
    readonly side: string;
    readonly qty: number;
    readonly type?: 'limit' | 'market';
    readonly limitPrice?: number;
    readonly referencePrice?: number;
  },
  context?: ActionRunContext,
) => Promise<Approval>;

/** 注册选项。 */
export interface TradingActionOptions {
  readonly approve?: ApprovalBroker;
}

/** 注册结果：撤销全部动作。 */
export function registerTradingActions(registry: ActionRegistry, runtimeFor: RuntimeFor, options: TradingActionOptions = {}): () => void {
  const disposers: Array<() => void> = [];
  const add = (
    action: Parameters<ActionRegistry['register']>[0],
  ): void => {
    disposers.push(registry.register(action));
  };
  const runtime = (context?: ActionRunContext): Promise<TradingRuntime> => Promise.resolve(runtimeFor(context));
  const operatorFailure = (rt: TradingRuntime, runId: string, context?: ActionRunContext): { ok: false; code: string; message: string } | undefined => {
    const run = rt.status(runId);
    if (run.sessionId !== '' && context?.sessionId !== run.sessionId) {
      return { ok: false, code: 'not-operator', message: 'only the operator session can change this run' };
    }
    return undefined;
  };

  add({
    name: 'account.list', side: 'host', title: '列出交易账户', args: { type: 'object' },
    idempotency: 'pure',
    run: async (_args, context) => (await runtime(context)).accounts.read(),
  });
  add({
    name: 'account.status', side: 'host', title: '读一个交易账户', idempotency: 'pure',
    args: { type: 'object', required: ['accountId'], properties: { accountId: { type: 'string' } } },
    run: async (args, context) => {
      const rt = await runtime(context);
      const snapshot = await rt.accounts.read();
      const account = snapshot.items.find((item) => item.id === (args as { accountId: string }).accountId);
      if (account === undefined) return null;
      return { ...account, summary: await rt.accountSummary(account.id), positions: await rt.accountPositions(account.id) };
    },
  });
  add({
    name: 'account.create', side: 'host', title: '创建交易账户（人类）', audience: 'human',
    idempotency: 'mutable',
    args: {
      type: 'object', required: ['id', 'label', 'executorId', 'mode', 'baseRevision'],
      properties: {
        id: { type: 'string' }, label: { type: 'string' }, executorId: { type: 'string' },
        mode: { type: 'string', enum: ['paper', 'testnet', 'live'] }, baseRevision: { type: 'number' },
        balance: { type: 'number' }, defaultRiskMode: { type: 'string', enum: ['autonomous', 'human-approval'] },
        limits: { type: 'object' },
      },
    },
    run: async (args, context) => {
      const value = args as Record<string, unknown>;
      const parsed = parseAccount(value);
      if (!parsed.ok) throw new Error(parsed.message);
      return (await runtime(context)).createAccount(parsed.value, value.baseRevision as number);
    },
  });
  add({
    name: 'portfolio.list', side: 'host', title: '列出 Portfolio', idempotency: 'pure', args: { type: 'object' },
    run: async (_args, context) => (await runtime(context)).portfolios.read(),
  });
  add({
    name: 'portfolio.status', side: 'host', title: '读一个 Portfolio', idempotency: 'pure',
    args: { type: 'object', required: ['portfolioId'], properties: { portfolioId: { type: 'string' } } },
    run: async (args, context) => {
      const rt = await runtime(context);
      const snapshot = await rt.portfolios.read();
      const portfolio = snapshot.items.find((item) => item.id === (args as { portfolioId: string }).portfolioId);
      if (portfolio === undefined) return null;
      const accounts = await rt.accounts.read();
      return { ...portfolio, accounts: accounts.items.filter((account) => portfolio.accountIds.includes(account.id)) };
    },
  });
  add({
    name: 'portfolio.create', side: 'host', title: '创建 Portfolio（人类）', audience: 'human',
    idempotency: 'mutable',
    args: {
      type: 'object', required: ['id', 'name', 'slug', 'baseRevision'],
      properties: { id: { type: 'string' }, name: { type: 'string' }, slug: { type: 'string' }, baseRevision: { type: 'number' } },
    },
    run: async (args, context) => {
      const value = args as Record<string, unknown>;
      const parsed = parsePortfolio(value);
      if (!parsed.ok) throw new Error(parsed.message);
      return (await runtime(context)).createPortfolio(parsed.value, value.baseRevision as number);
    },
  });
  add({
    name: 'run.create', side: 'host', title: '创建一个 Run',
    idempotency: 'mutable',
    args: {
      type: 'object', required: ['portfolioId', 'accountId', 'name'],
      properties: {
        portfolioId: { type: 'string' }, accountId: { type: 'string' }, name: { type: 'string' },
        slug: { type: 'string' }, riskMode: { type: 'string', enum: ['autonomous', 'human-approval'] },
      },
    },
    run: async (args, context) => {
      const value = args as { portfolioId: string; accountId: string; name: string; slug?: string; riskMode?: RiskMode };
      return (await runtime(context)).createRun({
        ...value,
        ...(context?.sessionId === undefined ? {} : { sessionId: context.sessionId }),
      });
    },
  });
  add({
    name: 'run.start', side: 'host', title: '启动一个 Run', idempotency: 'mutable',
    args: {
      type: 'object', required: ['runId'],
      properties: { runId: { type: 'string' }, approval: { type: 'string', enum: ['allowed-once', 'rejected', 'unavailable'] } },
    },
    run: async (args, context) => {
      const value = args as { runId: string; approval?: Approval };
      const rt = await runtime(context);
      const denied = operatorFailure(rt, value.runId, context);
      if (denied !== undefined) return denied;
      return rt.startRun(value.runId, value.approval);
    },
  });
  add({
    name: 'run.pause', side: 'host', title: '暂停一个 Run', idempotency: 'mutable',
    args: { type: 'object', required: ['runId'], properties: { runId: { type: 'string' } } },
    run: async (args, context) => {
      const value = args as { runId: string };
      const rt = await runtime(context);
      const denied = operatorFailure(rt, value.runId, context);
      return denied ?? rt.pauseRun(value.runId);
    },
  });
  add({
    name: 'run.stop', side: 'host', title: '停止一个 Run', idempotency: 'mutable',
    args: { type: 'object', required: ['runId'], properties: { runId: { type: 'string' } } },
    run: async (args, context) => {
      const value = args as { runId: string };
      const rt = await runtime(context);
      const denied = operatorFailure(rt, value.runId, context);
      return denied ?? rt.stopRun(value.runId);
    },
  });
  add({
    name: 'run.status', side: 'host', title: '读一个 Run', idempotency: 'pure',
    args: { type: 'object', required: ['runId'], properties: { runId: { type: 'string' } } },
    run: async (args, context) => (await runtime(context)).status((args as { runId: string }).runId),
  });
  add({
    name: 'run.list', side: 'host', title: '列出 Run', idempotency: 'pure', args: { type: 'object' },
    run: async (_args, context) => (await runtime(context)).listRuns(),
  });
  add({
    name: 'run.report', side: 'host', title: '读 Run 的 result.json', idempotency: 'pure',
    args: { type: 'object', required: ['runId'], properties: { runId: { type: 'string' } } },
    run: async (args, context) => (await runtime(context)).readSnapshot((args as { runId: string }).runId, 'result.json'),
  });
  add({
    name: 'run.logs', side: 'host', title: '读 Run 的 run.log', idempotency: 'pure',
    args: { type: 'object', required: ['runId'], properties: { runId: { type: 'string' } } },
    run: async (args, context) => (await runtime(context)).readLog((args as { runId: string }).runId),
  });
  add({
    name: 'trigger.add', side: 'host', title: '给 Run 加一条价格触发器', idempotency: 'mutable',
    args: {
      type: 'object', required: ['runId', 'instrumentId', 'kind', 'threshold'],
      properties: {
        runId: { type: 'string' }, id: { type: 'string' }, instrumentId: { type: 'string' },
        kind: { type: 'string', enum: ['price.cross', 'pct.change'] },
        threshold: { type: 'number' }, direction: { type: 'string', enum: ['above', 'below'] },
        referencePrice: { type: 'number' }, cooldownMs: { type: 'number' },
      },
    },
    run: async (args, context) => {
      const value = args as { runId: string; id?: string; instrumentId: string; kind: 'price.cross' | 'pct.change'; threshold: number; direction?: 'above' | 'below'; referencePrice?: number; cooldownMs?: number };
      const rt = await runtime(context);
      const denied = operatorFailure(rt, value.runId, context);
      if (denied !== undefined) return denied;
      return await rt.addTrigger({
        id: value.id ?? `trig_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
        runId: value.runId, instrumentId: value.instrumentId, kind: value.kind,
        threshold: value.threshold, ...(value.direction === undefined ? {} : { direction: value.direction }),
        ...(value.referencePrice === undefined ? {} : { referencePrice: value.referencePrice }),
        cooldownMs: value.cooldownMs ?? 60_000,
      });
    },
  });
  add({
    name: 'trigger.remove', side: 'host', title: '删除触发器', idempotency: 'mutable',
    args: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
    run: async (args, context) => {
      const id = (args as { id: string }).id;
      const rt = await runtime(context);
      const spec = rt.listTriggers().find((item) => item.id === id);
      if (spec !== undefined) {
        const denied = operatorFailure(rt, spec.runId, context);
        if (denied !== undefined) return denied;
      }
      return await rt.removeTrigger(id);
    },
  });
  add({
    name: 'trigger.list', side: 'host', title: '列出触发器', idempotency: 'pure',
    args: { type: 'object', properties: { runId: { type: 'string' } } },
    run: async (args, context) => (await runtime(context)).listTriggers((args as { runId?: string }).runId),
  });
  add({
    name: 'trigger.observe', side: 'host', title: '喂一次价格观察', idempotency: 'mutable',
    args: { type: 'object', required: ['instrumentId', 'price'], properties: { instrumentId: { type: 'string' }, price: { type: 'number' }, at: { type: 'number' } } },
    run: async (args, context) => {
      const value = args as { instrumentId: string; price: number; at?: number };
      return (await runtime(context)).observePrice({ instrumentId: value.instrumentId, price: value.price, at: value.at ?? Date.now() });
    },
  });
  add({
    name: 'signal.emit', side: 'host', title: '发一条信号给准入门', idempotency: 'mutable',
    args: {
      type: 'object', required: ['runId', 'instrumentId', 'kind', 'digest', 'severity'],
      properties: {
        runId: { type: 'string' }, instrumentId: { type: 'string' },
        kind: { type: 'string', enum: ['price.cross', 'pct.change', 'bar.close', 'account.risk', 'order.fill', 'order.rejected'] },
        digest: { type: 'string' }, severity: { type: 'string', enum: ['info', 'attention', 'risk'] },
        dedupeKey: { type: 'string' }, cooldownMs: { type: 'number' },
      },
    },
    run: async (args, context) => {
      const value = args as { runId: string; instrumentId: string; kind: SignalKind; digest: string; severity: SignalSeverity; dedupeKey?: string; cooldownMs?: number };
      const rt = await runtime(context);
      const denied = operatorFailure(rt, value.runId, context);
      if (denied !== undefined) return denied;
      return rt.emitSignal({
        id: `sig_${randomUUID().replaceAll('-', '').slice(0, 12)}`, runId: value.runId,
        instrumentId: value.instrumentId, kind: value.kind, at: Date.now(),
        pointer: { fromSeq: 0, toSeq: 0 }, digest: value.digest,
        dedupeKey: value.dedupeKey ?? `${value.runId}:${value.instrumentId}:${value.kind}`,
        cooldownMs: value.cooldownMs ?? 60_000, severity: value.severity,
      });
    },
  });
  add({
    name: 'trade.place', side: 'host', title: '下一张订单', idempotency: 'mutable',
    args: {
      type: 'object', required: ['runId', 'instrumentId', 'side', 'qty'],
      properties: {
        runId: { type: 'string' }, instrumentId: { type: 'string' }, side: { type: 'string', enum: ['buy', 'sell'] },
        type: { type: 'string', enum: ['limit', 'market'] },
        qty: { type: 'number' }, limitPrice: { type: 'number' }, referencePrice: { type: 'number' }, basis: { type: 'string' },
        clientOrderId: { type: 'string' }, approval: { type: 'string', enum: ['allowed-once', 'rejected', 'unavailable'] },
        dryRun: { type: 'boolean' }, reduceOnly: { type: 'boolean' },
      },
    },
    run: async (args, context) => {
      const value = args as {
        runId: string; instrumentId: string; side: 'buy' | 'sell'; qty: number;
        type?: 'limit' | 'market'; limitPrice?: number; referencePrice?: number;
        basis?: string; clientOrderId?: string; approval?: Approval; dryRun?: boolean; reduceOnly?: boolean;
      };
      const type = value.type === 'market' ? 'market' : 'limit';
      if (type === 'limit' && (typeof value.limitPrice !== 'number' || value.limitPrice <= 0)) {
        return { ok: false, code: 'bad-args', message: 'limitPrice must be positive' };
      }
      if (type === 'market' && (typeof value.referencePrice !== 'number' || value.referencePrice <= 0)) {
        return { ok: false, code: 'bad-args', message: 'referencePrice must be positive' };
      }
      const rt = await runtime(context);
      const run = rt.status(value.runId);
      if (run.sessionId !== '' && context?.sessionId !== run.sessionId) {
        return { ok: false, code: 'not-operator', message: 'only the operator session can trade this run' };
      }
      const common = {
        clientOrderId: value.clientOrderId ?? `coid_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
        runId: value.runId,
        accountId: run.accountId,
        instrumentId: value.instrumentId,
        side: value.side,
        qty: value.qty,
        basis: value.basis ?? '',
        ...(value.reduceOnly === true ? { reduceOnly: true } : {}),
      };
      const intent: OrderIntent = type === 'market'
        ? { ...common, type: 'market', referencePrice: value.referencePrice as number }
        : { ...common, type: 'limit', limitPrice: value.limitPrice as number };
      const approval = value.approval
        ?? (run.riskMode === 'human-approval'
          ? await options.approve?.({
            runId: run.id, instrumentId: value.instrumentId, side: value.side, qty: value.qty,
            type, ...(type === 'market' ? { referencePrice: value.referencePrice } : { limitPrice: value.limitPrice }),
          }, context) ?? 'unavailable'
          : 'unavailable');
      return rt.placeOrder({ runId: value.runId, intent, approval, ...(value.dryRun === undefined ? {} : { dryRun: value.dryRun }) });
    },
  });
  add({
    name: 'trade.status', side: 'host', title: '按 clientOrderId 查订单', idempotency: 'pure',
    args: { type: 'object', required: ['runId', 'clientOrderId'], properties: { runId: { type: 'string' }, clientOrderId: { type: 'string' } } },
    run: async (args, context) => {
      const value = args as { runId: string; clientOrderId: string };
      const journal = await (await runtime(context)).readJournal(value.runId, 'transactions');
      return journal.records.filter((record) => {
        const intent = record.intent as { clientOrderId?: unknown } | undefined;
        const fill = record.fill as { clientOrderId?: unknown } | undefined;
        return intent?.clientOrderId === value.clientOrderId || fill?.clientOrderId === value.clientOrderId;
      });
    },
  });
  add({
    name: 'trade.open_orders', side: 'host', title: '列出挂单', idempotency: 'pure',
    args: { type: 'object', required: ['runId'], properties: { runId: { type: 'string' } } },
    run: async (args, context) => (await runtime(context)).openOrders((args as { runId: string }).runId),
  });
  add({
    name: 'trade.history', side: 'host', title: '列出成交', idempotency: 'pure',
    args: { type: 'object', required: ['runId'], properties: { runId: { type: 'string' } } },
    run: async (args, context) => (await runtime(context)).readJournal((args as { runId: string }).runId, 'transactions'),
  });
  add({
    name: 'trade.cancel', side: 'host', title: '撤单', idempotency: 'mutable',
    args: { type: 'object', required: ['runId', 'clientOrderId'], properties: { runId: { type: 'string' }, clientOrderId: { type: 'string' } } },
    run: async (args, context) => {
      const value = args as { runId: string; clientOrderId: string };
      const rt = await runtime(context);
      const denied = operatorFailure(rt, value.runId, context);
      return denied ?? rt.cancelOrder(value.runId, value.clientOrderId);
    },
  });
  add({
    name: 'executor.list', side: 'host', title: '列出已注册执行器', idempotency: 'pure', args: { type: 'object' },
    run: async (_args, context) => (await runtime(context)).executors.list().map((executor) => executor.id),
  });
  add({
    name: 'risk.list', side: 'host', title: '列出已注册风险策略', idempotency: 'pure', args: { type: 'object' },
    run: async (_args, context) => (await runtime(context)).riskPolicies.list().map((policy) => ({ id: policy.id, ...(policy.version === undefined ? {} : { version: policy.version }) })),
  });
  add({
    name: 'risk.presets', side: 'host', title: '列出两种风控模式', idempotency: 'pure', args: { type: 'object' },
    run: async () => ['autonomous', 'human-approval'],
  });
  add({
    name: 'run.reconcile', side: 'host', title: '与执行器对账一个 Run', idempotency: 'pure',
    args: { type: 'object', required: ['runId'], properties: { runId: { type: 'string' } } },
    run: async (args, context) => {
      const value = args as { runId: string };
      const rt = await runtime(context);
      const denied = operatorFailure(rt, value.runId, context);
      return denied ?? rt.reconcileRun(value.runId);
    },
  });
  add({
    name: 'run.resume', side: 'host', title: '恢复一个 Run（人类）', audience: 'human', idempotency: 'mutable',
    args: { type: 'object', required: ['runId'], properties: { runId: { type: 'string' }, approval: { type: 'string', enum: ['allowed-once', 'rejected', 'unavailable'] } } },
    run: async (args, context) => {
      const value = args as { runId: string; approval?: Approval };
      const rt = await runtime(context);
      const denied = operatorFailure(rt, value.runId, context);
      if (denied !== undefined) return denied;
      return rt.startRun(value.runId, value.approval);
    },
  });

  return () => {
    for (const dispose of disposers) dispose();
  };
}
