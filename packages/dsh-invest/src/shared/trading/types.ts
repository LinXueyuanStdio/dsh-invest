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
 * 一次运行的执行目标。
 *
 * 回测**没有账户**：它的账本是 Run 自己的模拟账本，起始资金是 `initialCash`。
 * 只有 paper/testnet/live 才落在一个真实的资金边界上。
 */
export type RunExecution =
  | { readonly kind: 'backtest'; readonly initialCash: number; readonly engineId?: string }
  | { readonly kind: ExecutionMode; readonly accountId: string };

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

/**
 * 交易账户：资金与权限的边界。
 *
 * 它属于外部世界（券商/交易所）那一侧的事实，所以**不携带数据源**、**不反向引用
 * 策略或 Run**。账户与策略之间没有边：一次 Run 才把两者绑在一起。
 */
export interface TradingAccount {
  readonly id: string;
  readonly label: string;
  readonly executorId: string;
  readonly mode: ExecutionMode;
  readonly credentialRef?: CredentialRefs;
  readonly limits: RiskLimits;
  readonly defaultRiskMode: RiskMode;
  readonly riskPolicyIds: readonly string[];
  readonly balance?: number;
  readonly state?: AccountState;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** 策略：可版本化的决策者，不知道自己会在哪种执行里跑。 */
export interface Strategy {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  /** 策略说明；缺省时详情页不画说明块（不编一段假简介）。 */
  readonly description?: string;
  /** 自由标签；缺省时详情页不画标签行。 */
  readonly tags?: readonly string[];
  /** 这个策略消费哪些数据源；缺省时由它的 Run 推导。 */
  readonly sourceIds?: readonly string[];
  /**
   * 策略级风控模式与硬上限。缺省时回落到 Run / 账户的既有口径 ——
   * 缺省读成「没写」，而不是「默认自主」。
   */
  readonly riskMode?: RiskMode;
  readonly riskLimits?: RiskLimits;
  /**
   * 额外启用的插件风控策略 id。`core:limits` 是隐式基线，不写在这里；
   * Run 创建时解析成 refs，启动时再解析成当前注册表里的策略。
   */
  readonly riskPolicyIds?: readonly string[];
  /** 挂到哪个 agent 会话；这是工作区绑定，不是账户或 Run 的所有权。 */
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

/** Run 的执行方式；回测是 `backtest`。 */
export function executionModeOf(run: TradingRun): ExecutionMode | 'backtest' {
  return run.execution.kind;
}

/**
 * 一批 Run 涉及哪些账户（回测不占账户）。
 *
 * 这是「策略用过哪些账户」的唯一答案：账户不是策略的属性，从 Run 反查才是视图。
 * @param runs - 候选 Run。
 * @param strategyId - 只算这个策略的 Run；缺省算全部。
 * @returns 去重并按字典序排列的账户 id。
 */
export function accountIdsOfRuns(runs: readonly TradingRun[], strategyId?: string): string[] {
  const ids = new Set<string>();
  for (const run of runs) {
    if (strategyId !== undefined && run.strategyId !== strategyId) continue;
    const id = accountIdOfRun(run);
    if (id !== undefined) ids.add(id);
  }
  return [...ids].sort();
}

/** 实盘类 Run 的账户 id；回测没有账户。 */
export function accountIdOfRun(run: TradingRun): string | undefined {
  return run.execution.kind === 'backtest' ? undefined : run.execution.accountId;
}

/** 一次交易运行。 */
export interface TradingRun {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly strategyId: string;
  readonly execution: RunExecution;
  readonly sessionId: string;
  readonly status: RunStatus;
  readonly riskMode: RiskMode;
  readonly riskPolicies: readonly RiskPolicyRef[];
  readonly riskLimitsSnapshot?: RiskLimits;
  /**
   * 数据来源快照（provender id）。只用于「这次看的是哪个源」，不参与任何账本计算。
   */
  readonly provenance?: { readonly providerId?: string };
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

/**
 * 账户持仓视图：**适配器的输出**，不是组合行。
 *
 * 场所（paper 账本或执行器快照）用这个形状交付持仓；组合行是
 * {@link PortfolioPosition}（多一列权重与敞口口径）。两者不要互相替代 ——
 * 组合的唯一形状只有一份。
 */
export interface HoldingView {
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
