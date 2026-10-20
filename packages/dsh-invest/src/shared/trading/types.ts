/**
 * 交易领域共享类型。host 与 client 只共享形状，不共享实现。
 * @module dsh-invest/shared/trading/types
 */

/** 执行模式。 */
export type ExecutionMode = 'paper' | 'testnet' | 'live';

/** 风控模式。 */
export type RiskMode = 'autonomous' | 'human-approval';

/** 风险判定。 */
export type RiskDecision = 'allow' | 'deny' | 'ask';

/** Run 状态。 */
export type RunStatus = 'created' | 'running' | 'paused' | 'stopped' | 'interrupted';

/**
 * Run 的种类:实盘执行,还是一次历史回测。
 *
 * 回测 Run 没有执行器、没有订单门,`status` 落到 `stopped` 表示「已经跑完」。
 * 共享面里保持可选:旧 checkpoint / 旧 host 的 Run 没有这个字段,按 `live` 读。
 */
export type RunKind = 'live' | 'backtest';

/** 账户探活态。 */
export type AccountState = 'connected' | 'degraded' | 'unauthorized' | 'unreachable' | 'read-only';

/** 硬上限；`core:limits` 的默认配置。 */
export interface RiskLimits {
  readonly maxOrderNotional: number;
  readonly maxDailyNotional: number;
  readonly maxDailyOrders: number;
  readonly maxPositionNotional: number;
  readonly symbolAllowlist: readonly string[];
  readonly maxLeverage?: number;
  readonly reduceOnlyWhenStale: boolean;
  readonly maxDailyLoss: number;
  readonly maxDrawdownPct: number;
  readonly pauseAfterConsecutiveLosses: number;
  readonly maxSlippageBps: number;
}

/** 默认值：paper 可直接跑；live 必须在账户配置里显式收紧。 */
export const DEFAULT_RISK_LIMITS: RiskLimits = {
  maxOrderNotional: 100,
  maxDailyNotional: 1000,
  maxDailyOrders: 20,
  maxPositionNotional: 300,
  symbolAllowlist: [],
  reduceOnlyWhenStale: true,
  maxDailyLoss: 100,
  maxDrawdownPct: 10,
  pauseAfterConsecutiveLosses: 3,
  maxSlippageBps: 50,
};

/** 凭据引用：只存名字。 */
export interface CredentialRefs {
  readonly testnet?: string;
  readonly live?: string;
}

/** 执行器声明的凭据字段（由提供商协议决定）。 */
export interface CredentialField {
  readonly key: string;
  readonly label: string;
  readonly secret?: boolean;
  readonly required?: boolean;
  readonly placeholder?: string;
}

/** 交易账户。 */
export interface TradingAccount {
  readonly id: string;
  readonly label: string;
  readonly executorId: string;
  readonly mode: ExecutionMode;
  readonly dataProviderId?: string;
  readonly credentialRef?: CredentialRefs;
  readonly limits: RiskLimits;
  readonly defaultRiskMode: RiskMode;
  readonly riskPolicyIds: readonly string[];
  readonly portfolioId?: string;
  readonly balance?: number;
  readonly state?: AccountState;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Portfolio：账户的工作集与会话挂载点。 */
export interface Portfolio {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  /** 策略说明；缺省时详情页不画说明块（不编一段假简介）。 */
  readonly description?: string;
  /** 自由标签；缺省时详情页不画标签行。 */
  readonly tags?: readonly string[];
  /** 声明的数据源；缺省时由账户推导（见 `listStrategies`）。 */
  readonly sourceIds?: readonly string[];
  /**
   * 策略级风控模式与硬上限。缺省时回落到「最新 Run / 账户」的既有口径 ——
   * 旧 Portfolio 文件没有这两个字段,读成「没写」而不是「默认自主」。
   */
  readonly riskMode?: RiskMode;
  readonly riskLimits?: RiskLimits;
  readonly accountIds: readonly string[];
  readonly activeAccountId?: string;
  readonly activeRunId?: string;
  readonly attachedSessionId?: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** 冻结的风险策略引用。 */
export interface RiskPolicyRef {
  readonly id: string;
  readonly version?: string;
  readonly configHash?: string;
}

/** 一次交易运行。 */
export interface TradingRun {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly portfolioId: string;
  readonly accountId: string;
  /** 缺省(old data / old host)按 `live` 读;`parseRun` 总是把它填成显式值。 */
  readonly kind?: RunKind;
  readonly executionMode: ExecutionMode;
  readonly sessionId: string;
  readonly status: RunStatus;
  readonly riskMode: RiskMode;
  readonly riskPolicies: readonly RiskPolicyRef[];
  readonly riskLimitsSnapshot?: RiskLimits;
  readonly dataProviderId?: string;
  /** 订单门 latch；持久化在 checkpoint，宿主重启后仍生效。 */
  readonly killSwitch?: boolean;
  readonly createdAt: number;
  readonly startedAt?: number;
  readonly stoppedAt?: number;
}

/**
 * 列表/详情页用的 Run 聚合指标。
 *
 * 全部是数字而不是可空字段：缺失的数据在 host 侧就是 0（没有推算），界面靠
 * “有没有这一行”区分“0”与“读不到”。
 */
export interface RunSummary {
  readonly runId: string;
  readonly pnl: number;
  readonly pnlPct: number;
  readonly orders: number;
  readonly trades: number;
  readonly fees: number;
  readonly durationMs: number;
}

/** 订单方向。 */
export type OrderSide = 'buy' | 'sell';

/** 订单类型。 */
export type OrderType = 'limit' | 'market';

/** 订单意图的公共字段。 */
export interface OrderIntentBase {
  readonly clientOrderId: string;
  readonly runId: string;
  readonly accountId: string;
  readonly instrumentId: string;
  readonly side: OrderSide;
  readonly qty: number;
  readonly basis: string;
  readonly reduceOnly?: boolean;
}

/** 订单意图：限价带限价，市价带参考价。 */
export type OrderIntent = OrderIntentBase & (
  | { readonly type: 'limit'; readonly limitPrice: number }
  | { readonly type: 'market'; readonly referencePrice: number }
);

/** 执行/风控使用的价格：限价取限价，市价取参考价。 */
export function orderPrice(intent: OrderIntent): number {
  return intent.type === 'limit' ? intent.limitPrice : intent.referencePrice;
}

/** 账户持仓视图（paper 与未来 testnet/live 共用形状）。 */
export interface PositionView {
  readonly instrumentId: string;
  readonly qty: number;
  readonly avgPrice: number;
  /** 最近观察价；没有行情时等于 avgPrice。 */
  readonly markPrice: number;
  readonly notional: number;
}

/** 账户聚合视图。 */
export interface AccountSummary {
  readonly cash: number;
  readonly positionsValue: number;
  readonly equity: number;
  readonly pnl: number;
  /** 当日盈亏，按 UTC 日切。 */
  readonly dayPnl: number;
}

/**
 * 策略目录里的一项。
 *
 * `kind` 是必需的:目录行的「大小」是条目数而不是字节数,界面据此换一种读法,
 * 不能靠名字以 `/` 结尾来猜。
 */
export interface StrategyFileEntry {
  readonly name: string;
  readonly kind: 'file' | 'directory';
  /** 文件字节数;目录为 0(见 `entries`)。 */
  readonly size: number;
  /** 目录直接子项数;文件没有。 */
  readonly entries?: number;
  /** 最后修改时间(epoch 毫秒);读不到时为 0。 */
  readonly updatedAt: number;
}

/** 策略目录的真实清单。 */
export interface StrategyFiles {
  /** 相对工作区的目录,例如 `strategies/btc-breakout`。 */
  readonly path: string;
  readonly files: readonly StrategyFileEntry[];
}
