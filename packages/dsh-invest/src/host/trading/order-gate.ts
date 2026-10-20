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
  OrderIntent,
  OrderType,
  RiskLimits,
  RiskMode,
  TradingAccount,
  TradingRun,
} from '../../shared/trading/index.ts';
import type { RunJournal } from './journal.ts';
import { evaluateRisk, type RiskInput, type RiskPolicy, type RiskVerdict } from './risk.ts';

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
  readonly approval: ApprovalOutcome;
  readonly dryRun?: boolean;
  readonly killSwitch?: boolean;
  readonly exposure?: Partial<RiskInput['exposure']>;
  readonly day?: Partial<RiskInput['day']>;
  readonly market?: Partial<RiskInput['market']>;
}

/** 结果。 */
export type OrderResult =
  | { readonly ok: true; readonly fill: unknown; readonly duplicate: boolean; readonly dryRun?: true; readonly verdict?: RiskVerdict }
  | { readonly ok: false; readonly code: string; readonly message: string };

/** 依赖。 */
export interface OrderGateDeps {
  readonly policies: readonly RiskPolicy[];
  readonly executor: OrderExecutor;
  readonly journal: RunJournal;
  readonly timeoutMs?: number;
  readonly now?: () => number;
  /** 重启后从 journal 恢复的已成交订单。 */
  readonly seen?: ReadonlyArray<{ readonly clientOrderId: string; readonly fill: unknown }>;
  /** 重启后仍处于 unknown 的订单；重试前必须先对账。 */
  readonly unknowns?: readonly string[];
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
  const seen = new Map<string, unknown>();
  for (const item of deps.seen ?? []) seen.set(item.clientOrderId, item.fill);
  const unknowns = new Set(deps.unknowns ?? []);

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
      },
      day: {
        filledNotional: input.day?.filledNotional ?? 0,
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
      return unknowns.delete(clientOrderId);
    },

    async place(input: PlaceOrderInput): Promise<OrderResult> {
      if (input.run.status !== 'running') {
        return failure('run-not-running', `run is ${input.run.status}`);
      }
      if (input.intent.runId !== input.run.id || input.intent.accountId !== input.account.id) {
        return failure('bad-args', 'intent does not belong to this run/account');
      }
      if (unknowns.has(input.intent.clientOrderId)) return failure('order-unknown', 'previous attempt is unknown; reconcile before retrying');
      const duplicate = seen.get(input.intent.clientOrderId);
      if (duplicate !== undefined) return { ok: true, fill: duplicate, duplicate: true };

      if (input.intent.type === 'market') {
        if (input.run.execution.kind === 'live' || input.account.mode === 'live') {
          return failure('market-not-allowed-live', 'live accounts only accept limit orders');
        }
        if (!(deps.executor.orderTypes ?? ['limit']).includes('market')) {
          return failure('market-not-supported', 'executor does not advertise market orders');
        }
      }

      const verdict = await evaluateRisk({
        policies: deps.policies,
        input: riskInput(input),
        mode: input.run.riskMode as RiskMode,
        ...(deps.timeoutMs === undefined ? {} : { timeoutMs: deps.timeoutMs }),
      });
      if (verdict.decision === 'deny') {
        await audit('risk_rejected', input, verdict);
        return failure(verdict.code, verdict.detail);
      }
      if (input.dryRun === true) {
        return { ok: true, fill: null, duplicate: false, dryRun: true, verdict };
      }
      if (input.run.riskMode === 'human-approval' && input.approval !== 'allowed-once') {
        const code = input.approval === 'rejected' ? 'approval-rejected' : 'approval-unavailable';
        await audit('approval_rejected', input, verdict);
        return failure(code, `approval is ${input.approval}`);
      }

      await deps.journal.append('transactions', { type: 'intent', intent: input.intent, verdict });
      let fill: unknown;
      try {
        fill = await deps.executor.place(input.intent, input.account);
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
      await deps.journal.append('transactions', { type: 'fill', fill });
      seen.set(input.intent.clientOrderId, fill);
      return { ok: true, fill, duplicate: false };
    },
  };
}
