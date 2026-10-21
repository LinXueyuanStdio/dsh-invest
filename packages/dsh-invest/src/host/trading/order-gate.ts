/**
 * 订单门：Run 前置 → 风控 → 审批 → intent 落盘 → 执行器 → 成交落盘。
 *
 * 它不关心执行器是 paper 还是 testnet/live，只认 `place(intent, account)`。
 * 风控/审批拒绝写 audit，不写 transactions；只有批准的 intent 才落盘，随后才
 * 允许执行器看到它。
 *
 * @module dsh-invest/host/trading/order-gate
 */

import type {
  OrderFill,
  OrderIntent,
  OrderType,
  RestingOrder,
  RiskLimits,
  TradingAccount,
  TradingRun,
} from '../../shared/trading/index.ts';
import type { RunJournal } from './journal.ts';
import { aggregateFill, restingOrderOf, type OrderRecord } from './order-state.ts';
import { createCoreLimitsRule, evaluateRisk, type RiskInput, type RiskRule, type RiskVerdict } from './risk.ts';

/** 执行器最小面。 */
export interface OrderExecutor {
  place(intent: OrderIntent, account: TradingAccount): Promise<unknown>;
  /** 执行器声明的订单类型；缺省只有 limit。 */
  readonly orderTypes?: readonly OrderType[];
}

/** 审批结论。 */
export type ApprovalOutcome = 'allowed-once' | 'rejected' | 'unavailable';

/** 下单输入。 */
export interface PlaceOrderInput {
  readonly account: TradingAccount;
  readonly run: TradingRun;
  /**
   * 这个 Run 生效的硬上限;缺省用账户自己的。
   *
   * Run 创建时冻结了策略级上限,账户也有自己的上限 —— 执行侧拿到的是两者合并后的
   * 更严那份(见 runtime 的 effectiveLimits),而不是账户那一份。
   */
  readonly limits?: RiskLimits;
  readonly intent: OrderIntent;
  /** 预先算好的审批结论；给出时不再调用 `requestApproval`（测试/路由消费用）。 */
  readonly approval?: ApprovalOutcome;
  /**
   * 风控返回 `ask` 时才调用的人机审批。放在判定之后：插件规则也可能 ask，
   * 而判 deny 的单不该先骚扰人。
   */
  readonly requestApproval?: () => Promise<ApprovalOutcome>;
  readonly dryRun?: boolean;
  readonly killSwitch?: boolean;
  readonly exposure?: Partial<RiskInput['exposure']>;
  readonly day?: Partial<RiskInput['day']>;
  readonly market?: Partial<RiskInput['market']>;
}

/** 结果：成交、受理为挂单、或失败。 */
export type OrderResult =
  | { readonly ok: true; readonly fill: unknown; readonly duplicate: boolean; readonly dryRun?: true; readonly verdict?: RiskVerdict }
  | { readonly ok: true; readonly order: RestingOrder; readonly duplicate: boolean; readonly verdict?: RiskVerdict }
  | { readonly ok: false; readonly code: string; readonly message: string };

/** 依赖。 */
export interface OrderGateDeps {
  /** 这条 Run 选中的规则；core:limits 由订单门自己始终加在它前面。 */
  readonly rule: RiskRule;
  readonly executor: OrderExecutor;
  readonly journal: RunJournal;
  readonly timeoutMs?: number;
  readonly now?: () => number;
  /** 从 journal 重建的订单状态；同一 clientOrderId 不会二次下单。 */
  readonly orders?: ReadonlyMap<string, OrderRecord>;
}

/** 失败。 */
function failure(code: string, message: string): OrderResult {
  return { ok: false, code, message };
}

/**
 * 造一个订单门。
 * @param deps - 策略、执行器、journal。
 * @returns 订单门。
 */
export function createOrderGate(deps: OrderGateDeps) {
  const now = deps.now ?? (() => Date.now());
  const orders = deps.orders ?? new Map<string, OrderRecord>();
  /** 这次门实例里已经问过交易所的单：挂单/成交/未知都以它为准，覆盖 journal 快照。 */
  const outcomes = new Map<string, { fill?: OrderFill; order?: RestingOrder }>();
  const unknowns = new Set<string>();
  const resolved = new Set<string>();

  /**
   * 交易所已受理的部分成交先记成一笔 `fill`，剩下的再记成挂单 —— 这样组合只读
   * `fill` 的那条约定不用改，而挂单里也不会重复计入已成交的数量。
   */
  function fillOfResting(order: RestingOrder): OrderFill | undefined {
    if (order.filledQty <= 0 || (order.filledNotional ?? 0) <= 0) return undefined;
    return {
      clientOrderId: order.clientOrderId,
      ...(order.venueOrderId === undefined ? {} : { venueOrderId: order.venueOrderId }),
      accountId: order.accountId,
      instrumentId: order.instrumentId,
      side: order.side,
      qty: order.filledQty,
      price: order.filledNotional! / order.filledQty,
      notional: order.filledNotional!,
      ...(order.feeNotional === undefined ? {} : { feeNotional: order.feeNotional }),
      at: order.createdAt,
    };
  }

  function riskInput(input: PlaceOrderInput): RiskInput {
    return {
      at: now(),
      account: {
        id: input.account.id,
        state: input.account.state ?? 'connected',
        limits: input.limits ?? input.account.limits,
      },
      run: { id: input.run.id, status: input.run.status },
      intent: input.intent,
      exposure: {
        positions: input.exposure?.positions ?? [],
        drawdownPct: input.exposure?.drawdownPct ?? 0,
        consecutiveLosses: input.exposure?.consecutiveLosses ?? 0,
        ...(input.exposure?.equity === undefined ? {} : { equity: input.exposure.equity }),
      },
      day: {
        filledNotional: input.day?.filledNotional ?? 0,
        ...(input.day?.openNotional === undefined ? {} : { openNotional: input.day.openNotional }),
        acceptedOrders: input.day?.acceptedOrders ?? 0,
        pnl: input.day?.pnl ?? 0,
      },
      market: {
        sourceState: input.market?.sourceState ?? 'ready',
        slippageBps: input.market?.slippageBps ?? 0,
      },
      killSwitch: input.killSwitch ?? false,
    };
  }

  async function audit(type: string, input: PlaceOrderInput, verdict?: RiskVerdict): Promise<void> {
    await deps.journal.append('audit', {
      type,
      clientOrderId: input.intent.clientOrderId,
      runId: input.run.id,
      ...(verdict === undefined ? {} : { verdict }),
    });
  }

  return {
    resolveUnknown(clientOrderId: string): boolean {
      if (resolved.has(clientOrderId)) return false;
      const record = orders.get(clientOrderId);
      if (record !== undefined && (record.status === 'unknown' || record.status === 'intent')) {
        resolved.add(clientOrderId);
        unknowns.delete(clientOrderId);
        return true;
      }
      return unknowns.delete(clientOrderId);
    },

    async place(input: PlaceOrderInput): Promise<OrderResult> {
      if (input.run.status !== 'running') {
        return failure('run-not-running', `run is ${input.run.status}`);
      }
      if (input.intent.runId !== input.run.id || input.intent.accountId !== input.account.id) {
        return failure('bad-args', 'intent does not belong to this run/account');
      }
      const local = outcomes.get(input.intent.clientOrderId);
      if (local?.fill !== undefined) return { ok: true, fill: local.fill, duplicate: true };
      if (local?.order !== undefined) return { ok: true, order: local.order, duplicate: true };
      if (unknowns.has(input.intent.clientOrderId)) {
        return failure('order-unknown', 'previous attempt has no outcome; reconcile before retrying');
      }
      const previous = orders.get(input.intent.clientOrderId);
      if (previous !== undefined && !resolved.has(previous.clientOrderId)) {
        if (previous.status === 'filled') {
          return { ok: true, fill: aggregateFill(previous) ?? null, duplicate: true };
        }
        if (previous.status === 'resting' || previous.status === 'partial') {
          const order = previous.resting;
          if (order !== undefined) return { ok: true, order, duplicate: true };
        }
        if (previous.status === 'unknown' || previous.status === 'intent') {
          return failure('order-unknown', 'previous attempt has no outcome; reconcile before retrying');
        }
        // resolved 是人确认过「没成交」的单，允许用同一个 id 重下；其余终态不允许复用。
        if (previous.status !== 'resolved') return failure('order-closed', `order is ${previous.status}`);
      }

      if (input.intent.type === 'market') {
        if (input.run.execution.kind === 'live' || input.account.mode === 'live') {
          return failure('market-not-allowed-live', 'live accounts only accept limit orders');
        }
        if (!(deps.executor.orderTypes ?? ['limit']).includes('market')) {
          return failure('market-not-supported', 'executor does not advertise market orders');
        }
      }

      const verdict = await evaluateRisk({
        rules: [createCoreLimitsRule(), deps.rule],
        input: riskInput(input),
        ...(deps.timeoutMs === undefined ? {} : { timeoutMs: deps.timeoutMs }),
      });
      if (verdict.decision === 'deny') {
        await audit('risk_rejected', input, verdict);
        return failure(verdict.code, verdict.detail);
      }
      if (input.dryRun === true) {
        return { ok: true, fill: null, duplicate: false, dryRun: true, verdict };
      }
      // 规则返回 ask（human-approval 或插件的自动审查拒绝了某单）时才需要人批。
      if (verdict.decision === 'ask') {
        let approval = input.approval ?? 'unavailable';
        if (input.approval === undefined && input.requestApproval !== undefined) {
          try {
            approval = await input.requestApproval();
          } catch {
            approval = 'unavailable';
          }
        }
        if (approval !== 'allowed-once') {
          const code = approval === 'rejected' ? 'approval-rejected' : 'approval-unavailable';
          await audit('approval_rejected', input, verdict);
          return failure(code, `approval is ${approval}`);
        }
      }

      await deps.journal.append('transactions', { type: 'intent', intent: input.intent, verdict });
      let outcome: unknown;
      try {
        outcome = await deps.executor.place(input.intent, input.account);
      } catch (error) {
        const code = error instanceof Error ? error.message : 'execution-failed';
        /*
         * 网络层失败不等于交易所拒绝：请求可能已经到了交易所。把它记成 unknown，
         * 保留 clientOrderId，重启/重试时先对账，绝不自动重发。
         */
        if (/fetch failed|network|timeout|timed out|econn|etimedout|aborted|socket/i.test(code)) {
          await deps.journal.append('transactions', { type: 'order-unknown', intent: input.intent, error: code });
          unknowns.add(input.intent.clientOrderId);
          await audit('order_unknown', input, verdict);
          return failure('order-unknown', code);
        }
        await audit('order_rejected', input, verdict);
        return failure(code, code);
      }
      const resting = restingOrderOf(outcome);
      if (resting !== undefined) {
        const partial = fillOfResting(resting);
        if (partial !== undefined) await deps.journal.append('transactions', { type: 'fill', fill: partial });
        await deps.journal.append('transactions', { type: 'order-accepted', intent: input.intent, order: resting });
        await audit('order_accepted', input, verdict);
        outcomes.set(resting.clientOrderId, { order: resting });
        return { ok: true, order: resting, duplicate: false };
      }
      await deps.journal.append('transactions', { type: 'fill', fill: outcome });
      outcomes.set(input.intent.clientOrderId, { fill: outcome as OrderFill });
      return { ok: true, fill: outcome, duplicate: false };
    },
  };
}
