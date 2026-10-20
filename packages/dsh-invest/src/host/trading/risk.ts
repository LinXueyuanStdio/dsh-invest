/**
 * 风控链：核心硬前置 + `core:limits` + 插件策略，最后按风控模式收口。
 *
 * 三个安全语义写死在这里：
 *  - 插件只能返回 allow/deny/ask，不能移除或放宽 `core:limits`；
 *  - 任一策略抛错/超时 → deny（fail closed）；
 *  - `autonomous` 下 ask 转 deny，不会偷偷升级成人审。
 *
 * @module dsh-invest/host/trading/risk
 */

import { orderPrice } from '../../shared/trading/index.ts';
import type {
  OrderIntent,
  RiskDecision,
  RiskLimits,
  RiskMode,
  RunStatus,
} from '../../shared/trading/index.ts';

/** 一次判定。 */
export interface RiskVerdict {
  readonly decision: RiskDecision;
  readonly code: string;
  readonly detail: string;
  readonly clamp?: { readonly reduceOnly?: true; readonly maxNotional?: number };
}

/** 风控看到的只读快照。 */
export interface RiskInput {
  readonly at: number;
  readonly account: {
    readonly id: string;
    readonly state: 'connected' | 'degraded' | 'unauthorized' | 'unreachable' | 'read-only';
    readonly limits: RiskLimits;
  };
  readonly run: {
    readonly id: string;
    readonly status: RunStatus;
  };
  readonly intent: OrderIntent;
  readonly exposure: {
    readonly positions: ReadonlyArray<{ readonly instrumentId: string; readonly notional: number }>;
    readonly drawdownPct: number;
    readonly consecutiveLosses: number;
  };
  readonly day: {
    readonly filledNotional: number;
    readonly acceptedOrders: number;
    readonly pnl: number;
  };
  readonly market: {
    readonly sourceState: 'ready' | 'degraded' | 'gapped';
    readonly slippageBps: number;
  };
  readonly killSwitch: boolean;
}

/** 插件策略。 */
export interface RiskPolicy {
  readonly id: string;
  readonly version?: string;
  /** 人读名字；缺省时界面退回 id。 */
  readonly label?: string;
  evaluate(input: RiskInput): RiskVerdict | Promise<RiskVerdict>;
}

/** 注册表。 */
export interface RiskRegistry {
  register(policy: RiskPolicy): () => void;
  list(): readonly RiskPolicy[];
}

/** 判定依赖。 */
export interface EvaluateRiskOptions {
  readonly policies: readonly RiskPolicy[];
  readonly input: RiskInput;
  readonly mode: RiskMode;
  readonly timeoutMs?: number;
}

const ALLOW: RiskVerdict = { decision: 'allow', code: 'ok', detail: 'within limits' };

/** 失败判定。 */
function deny(code: string, detail: string): RiskVerdict {
  return { decision: 'deny', code, detail };
}

/** 核心硬前置：不是策略，不可注册/移除。 */
function precondition(input: RiskInput): RiskVerdict | undefined {
  if (input.run.status !== 'running') return deny('run-not-running', `run is ${input.run.status}`);
  if (input.killSwitch) return deny('kill-switch', 'kill switch is latched');
  if (input.account.state !== 'connected') return deny('account-unavailable', `account is ${input.account.state}`);
  return undefined;
}

/** 带超时的单策略求值。 */
async function evaluateWithTimeout(policy: RiskPolicy, input: RiskInput, timeoutMs: number): Promise<RiskVerdict> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('risk policy timeout')), timeoutMs);
  });
  try {
    return await Promise.race([Promise.resolve().then(() => policy.evaluate(input)), timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * 核心硬上限策略。所有限制都在这里；插件只能加限制。
 * @returns `core:limits` 策略。
 */
export function createCoreLimitsPolicy(): RiskPolicy {
  return {
    id: 'core:limits',
    version: '1',
    evaluate(input) {
      const { limits } = input.account;
      const { intent } = input;
      // 只减仓单必须始终能走：否则达到回撤/亏损上限后无法平仓。
      // 但它只能作用于已有仓位，不能成为绕过所有上限开新仓的后门。
      if (intent.reduceOnly === true) {
        const held = input.exposure.positions.find((position) => position.instrumentId === intent.instrumentId);
        if (held === undefined || held.notional <= 0) return deny('reduce-only-no-position', `no position in ${intent.instrumentId}`);
        return ALLOW;
      }
      const notional = intent.qty * orderPrice(intent);
      if (!limits.symbolAllowlist.includes(intent.instrumentId)) {
        return deny('symbol-not-allowed', `${intent.instrumentId} is not in the allowlist`);
      }
      if (notional > limits.maxOrderNotional) {
        return deny('max-order-notional', `${notional} > ${limits.maxOrderNotional}`);
      }
      if (input.day.filledNotional + notional > limits.maxDailyNotional) {
        return deny('max-daily-notional', `${input.day.filledNotional + notional} > ${limits.maxDailyNotional}`);
      }
      if (input.day.acceptedOrders >= limits.maxDailyOrders) {
        return deny('max-daily-orders', `${input.day.acceptedOrders} >= ${limits.maxDailyOrders}`);
      }
      const current = input.exposure.positions
        .filter((position) => position.instrumentId === intent.instrumentId)
        .reduce((sum, position) => sum + position.notional, 0);
      if (current + notional > limits.maxPositionNotional) {
        return deny('max-position-notional', `${current + notional} > ${limits.maxPositionNotional}`);
      }
      if (input.day.pnl <= -limits.maxDailyLoss) {
        return deny('max-daily-loss', `pnl ${input.day.pnl} <= -${limits.maxDailyLoss}`);
      }
      if (input.exposure.drawdownPct >= limits.maxDrawdownPct) {
        return deny('max-drawdown', `${input.exposure.drawdownPct}% >= ${limits.maxDrawdownPct}%`);
      }
      if (input.exposure.consecutiveLosses >= limits.pauseAfterConsecutiveLosses) {
        return deny('consecutive-losses', `${input.exposure.consecutiveLosses} >= ${limits.pauseAfterConsecutiveLosses}`);
      }
      if (input.market.slippageBps > limits.maxSlippageBps) {
        return deny('max-slippage', `${input.market.slippageBps}bps > ${limits.maxSlippageBps}bps`);
      }
      if (input.market.sourceState !== 'ready') {
        return deny('stale-market-data', `source is ${input.market.sourceState}; only reduceOnly is allowed`);
      }
      return ALLOW;
    },
  };
}

/**
 * 求值。
 * @param options - 策略、输入、模式与单策略超时。
 * @returns 最严判定。
 */
export async function evaluateRisk(options: EvaluateRiskOptions): Promise<RiskVerdict> {
  const hard = precondition(options.input);
  if (hard !== undefined) return hard;
  let aggregate: RiskVerdict = ALLOW;
  for (const policy of options.policies) {
    let verdict: RiskVerdict;
    try {
      verdict = await evaluateWithTimeout(policy, options.input, options.timeoutMs ?? 50);
    } catch {
      return deny('risk-policy-error', `policy ${policy.id} failed or timed out`);
    }
    if (verdict.decision === 'deny') return verdict;
    if (verdict.decision === 'ask') aggregate = verdict;
  }
  if (options.mode === 'autonomous' && aggregate.decision === 'ask') {
    return deny('risk-requires-approval', `${aggregate.code}: ${aggregate.detail}`);
  }
  return aggregate;
}

/**
 * 造一个策略注册表。
 * @returns 注册表。
 */
export function createRiskRegistry(): RiskRegistry {
  const entries = new Map<string, RiskPolicy>();
  return {
    register(policy) {
      if (policy.id.trim() === '') throw new Error('risk policy id is empty');
      if (entries.has(policy.id)) throw new Error(`risk policy ${policy.id} already registered`);
      entries.set(policy.id, policy);
      let disposed = false;
      return () => {
        if (disposed) return;
        disposed = true;
        if (entries.get(policy.id) === policy) entries.delete(policy.id);
      };
    },
    list() {
      return [...entries.values()];
    },
  };
}
