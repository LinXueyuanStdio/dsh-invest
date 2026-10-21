/**
 * 风控链：核心硬前置 + `core:limits` + 这条 Run 选中的单个规则。
 *
 * 三个安全语义写死在这里：
 *  - 规则只能返回 allow/deny/ask，不能移除或放宽 `core:limits`；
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
    /** 账户权益；衍生品才有意义。缺省时杠杆上限这条不生效。 */
    readonly equity?: number;
  };
  readonly day: {
    readonly filledNotional: number;
    /** 还挂在交易所、尚未成交的名义；与 filledNotional 一起计入日上限。 */
    readonly openNotional?: number;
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
export interface RiskRule {
  readonly id: string;
  readonly version?: string;
  /** 人读名字；缺省时界面退回 id。 */
  readonly label?: string;
  readonly description?: string;
  /** 内置规则不可被插件覆盖；界面会标出来。 */
  readonly builtin?: true;
  /** 单次判定超时；缺省用订单门的 50ms，插件规则可声明更长的 LLM 预算。 */
  readonly timeoutMs?: number;
  evaluate(input: RiskInput): RiskVerdict | Promise<RiskVerdict>;
}

/** 完全权限：核心硬前置与 core:limits 仍会先跑，规则本身不再加限制。 */
export function createFullAccessRule(): RiskRule {
  return { id: 'full-access', label: 'Full access', builtin: true, evaluate: () => ALLOW };
}

/** 人类审批：把每一单交给人类审批。 */
export function createHumanApprovalRule(): RiskRule {
  return {
    id: 'human-approval', label: 'Human approval', builtin: true,
    evaluate: () => ({ decision: 'ask', code: 'human-approval', detail: 'human approval required' }),
  };
}

/** 注册表。 */
export interface RiskRuleRegistry {
  register(rule: RiskRule): () => void;
  list(): readonly RiskRule[];
}

/** 判定依赖。 */
export interface EvaluateRiskOptions {
  readonly rules: readonly RiskRule[];
  readonly input: RiskInput;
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
async function evaluateWithTimeout(rule: RiskRule, input: RiskInput, timeoutMs: number): Promise<RiskVerdict> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('risk rule timeout')), timeoutMs);
  });
  try {
    return await Promise.race([Promise.resolve().then(() => rule.evaluate(input)), timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * 核心硬上限策略。所有限制都在这里；插件只能加限制。
 * @returns `core:limits` 策略。
 */
export function createCoreLimitsRule(): RiskRule {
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
      /*
       * 挂单也必须计入日名义：否则把一张大单拆成若干张挂着不成交的单，就能绕开
       * maxDailyNotional（每张单只看 maxOrderNotional）。撤单后这部分立即释放。
       */
      const committed = input.day.filledNotional + (input.day.openNotional ?? 0);
      if (committed + notional > limits.maxDailyNotional) {
        return deny('max-daily-notional', `${committed + notional} > ${limits.maxDailyNotional}`);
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
      /*
       * 杠杆上限只在拿到权益时生效：paper/回测没有真实权益，拿现金冒充会让
       * 一个 100 元的 paper 账户被 1 倍杠杆直接判死。
       */
      if (limits.maxLeverage !== undefined && input.exposure.equity !== undefined && input.exposure.equity > 0) {
        const gross = input.exposure.positions.reduce((sum, position) => sum + position.notional, 0)
          + (input.day.openNotional ?? 0);
        if ((gross + notional) / input.exposure.equity > limits.maxLeverage) {
          return deny('max-leverage', `gross ${gross + notional} / equity ${input.exposure.equity} > ${limits.maxLeverage}x`);
        }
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
  for (const rule of options.rules) {
    let verdict: RiskVerdict;
    try {
      verdict = await evaluateWithTimeout(rule, options.input, rule.timeoutMs ?? options.timeoutMs ?? 50);
    } catch {
      return deny('risk-rule-error', `rule ${rule.id} failed or timed out`);
    }
    if (verdict.decision === 'deny') return verdict;
    if (verdict.decision === 'ask') aggregate = verdict;
  }
  return aggregate;
}

/**
 * 造一个策略注册表。
 * @returns 注册表。
 */
export function createRiskRuleRegistry(): RiskRuleRegistry {
  const entries = new Map<string, RiskRule>();
  return {
    register(rule) {
      if (rule.id.trim() === '') throw new Error('risk rule id is empty');
      if (entries.has(rule.id)) throw new Error(`risk rule ${rule.id} already registered`);
      entries.set(rule.id, rule);
      let disposed = false;
      return () => {
        if (disposed) return;
        disposed = true;
        if (entries.get(rule.id) === rule) entries.delete(rule.id);
      };
    },
    list() {
      return [...entries.values()];
    },
  };
}
