/**
 * 工作区交易运行时：账户/策略存储 + 每个 Executor Session 的目录、journal、订单门、组合视图。
 *
 * 与 agent session 同进程运行；没有子进程、ctx.jobs 或 IPC。同一个工作区根只有
 * 一个 runtime，因此 Executor Session journal 只有一个写者。
 *
 * @module dsh-invest/host/trading/runtime
 */

import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import {
  parseAccount,
  parseStrategy,
  parseExecutorSession,
  slugOf,
  type OrderIntent,
  type Strategy,
  type ExecutorSessionExecution,
  type OpenOrderView,
  type PortfolioFill,
  type PortfolioView,
  buildAccountPortfolio,
  buildStrategyPortfolio,
  bookFromFills,
  type RiskLimits,
  type RiskRuleConfig,
  type RiskApprovalRequest,
  DEFAULT_RISK_RULE_CONFIG,
  type AccountState,
  type AdmissionAck,
  type PriceObservation,
  type Signal,
  type TradingAccount,
  type ExecutorSession,
  type AccountSummary,
  type EquityPoint,
  type HoldingView,
  type TriggerSpec,
  type TriggerState,
  type PaperAccountSpec,
  type ExecutorSessionSummary,
  type StrategyFiles,
  type NavPoint,
  type Allocation,
  checkAllocations,
  type NavFill,
  type NavMark,
  navSeries,
  type ProtectiveOrder,
  type ProtectiveOrderInput,
  protectiveCrossed,
  leverageFor,
  type CreateExecutorSessionExecution,
  type RestingOrder,
  ORDER_ENTRY_TYPES,
  orderEntryTypeOf,
} from '../../shared/trading/index.ts';
import type { BacktestBar, BacktestExecutorSessionResult } from '../../shared/backtest/engines.ts';
import type { EgressFetch, EgressResponse } from '../feed/egress.ts';
import { probeEgressIp, type EgressProbe } from './egress.ts';
import { createAdmissionGate, type WakeupSink } from './admission.ts';
import { createApprovalQueue, type ApprovalQueue, type StoredApproval } from './approval-queue.ts';
import type { CollectionStore } from './collection-store.ts';
import { createTradingStores, type TradingStores } from './trading-stores.ts';
import { modeOfExecutorId, createExecutorRegistry, type ExecutorRegistry, type TradingExecutor } from './executors.ts';
import { executorIdentityOf } from './executor-host.ts';
import { createFileStore, listDirsOrEmpty, type FileStore } from './file-store.ts';
import { replayFills } from './fill-replay.ts';
import { createExecutorSessionJournal, type JournalKind, type ExecutorSessionJournal } from './journal.ts';
import { listExecutorSessionFiles as listExecutorSessionFilesIn, type ExecutorSessionFile } from './session-files.ts';
import { readExecutorSessionSummary } from './session-summaries.ts';
import { createTriggerEngine } from './triggers.ts';
import { isOrderOpen, reduceOrderState, type OrderRecord } from './order-state.ts';
import { createOrderGate, type ApprovalOutcome, type OrderResult } from './order-gate.ts';
import { protectiveLimitPrice, protectiveOrderType } from '../../shared/trading/protective.ts';
import type { PositionSnapshot } from './position-ledger.ts';
import { createProtectiveOrderStore } from './protective.ts';
import { createFullAccessRule, createHumanApprovalRule, createRiskRuleRegistry, type RiskRuleRegistry } from './risk.ts';
import type { CredentialTarget, CredentialValues } from './credentials.ts';
import { ensureStrategyDocument, readStrategyDocument, strategyDirectory, strategyPath, writeStrategyDocument, type StrategyDocument } from './strategy-document.ts';
import {
  readSignalScript,
  removeSignalScript,
  writeSignalScript,
  type StrategySignalScript,
  type WriteSignalScriptInput,
} from './signal-script.ts';
import { listStrategyFiles } from './strategy-files.ts';

/**
 * 建 Executor Session 的输入。
 *
 * `execution` 是唯一的执行目标来源：回测自带 `initialCash`，实盘类带 `accountId`。
 * 不存在「账户 + 模式 + 种类」三个可以互相矛盾的平行字段。
 */
export interface CreateExecutorSessionInput {
  readonly strategyId: string;
  readonly name: string;
  readonly slug?: string;
  /** paper 可以不传 accountId：带上执行器与起始资金，runtime 生成 per-Executor Session 纸面账户。 */
  readonly execution: CreateExecutorSessionExecution;
  /** 覆盖策略/账户的默认规则;缺省依次回落。 */
  readonly riskRuleId?: string;
  /** 策略级硬上限;缺省时读策略自己的声明。 */
  readonly riskRuleConfig?: RiskRuleConfig;
  /** 这次运行实际用的数据源(只进 provenance,不参与账本)。 */
  readonly sourceId?: string;
  readonly sessionId?: string;
}

/**
 * 回测落 Executor Session 的输入。
 *
 * 引擎已经由调用方(路由)跑完:`result` 是这一次计算的**事实**,runtime 只负责
 * 把它和 Executor Session 一起原子落盘。把引擎执行留在路由里,失败时连 Executor Session 都不会建出来。
 */
export interface CreateBacktestExecutorSessionInput {
  readonly strategyId: string;
  readonly name: string;
  readonly slug?: string;
  readonly initialCash: number;
  readonly sourceId?: string;
  /** 这次回测的标的；引擎结果本身不带它，组合归因靠这个字段。 */
  readonly instrumentId?: string;
  readonly sessionId?: string;
  readonly bars: readonly BacktestBar[];
  readonly result: BacktestExecutorSessionResult;
}

/** 回测 Executor Session 的创建结果。 */
export interface BacktestExecutorSessionCreated {
  readonly executorSession: ExecutorSession;
  readonly result: BacktestExecutorSessionResult;
}

/** 一次落 Executor Session 的额外形态:起始状态与 result.json 的正文。 */
interface ExecutorSessionSeed {
  readonly status: ExecutorSession['status'];
  readonly stoppedAt?: number;
  /**
   * 缺省写空绩效(实盘 Executor Session 的起点);回测用它写引擎结果。
   * `lastTransactionSeq` 是本次 journal 里最后一条交易的 seq,写进 `lastTransactionSeq`。
   */
  readonly resultOf?: (executorSession: ExecutorSession, startingEquity: number, lastTransactionSeq: number) => Record<string, unknown>;
  /** checkpoint 之前追加的 transactions;回测用它把成交写进 journal。 */
  readonly recordTransactions?: (executorSession: ExecutorSession) => Promise<void>;
}

/** 下单输入（runtime 补 account/executorSession）。 */
export interface PlaceInput {
  readonly executorSessionId: string;
  readonly intent: OrderIntent;
  /** HTTP/UI 队列已经给出的审批结论；有值时规则不再问。 */
  readonly approval?: ApprovalOutcome;
  /** agent 回合内由规则调用的审批入口。 */
  readonly approve?: (request: RiskApprovalRequest) => Promise<ApprovalOutcome>;
  readonly dryRun?: boolean;
  readonly killSwitch?: boolean;
}

/** 运行时。 */
export interface TradingRuntime {
  readonly accounts: CollectionStore<TradingAccount>;
  readonly strategies: CollectionStore<Strategy>;
  /** 归因表（M—N）：一笔持仓拆给多个策略。不进 portfolioViews。 */
  readonly allocations: CollectionStore<Allocation>;
  readonly executors: ExecutorRegistry;
  createAccount(account: TradingAccount, baseRevision: number, credentials?: CredentialValues): Promise<{ value: TradingAccount; revision: number }>;
  createStrategy(strategy: Strategy, baseRevision: number): Promise<{ value: Strategy; revision: number }>;
  readStrategyDocument(strategyId: string): Promise<StrategyDocument>;
  writeStrategyDocument(strategyId: string, markdown: string): Promise<StrategyDocument>;
  /** 策略目录的真实清单(详情页文件表)。 */
  listStrategyFiles(strategyId: string): Promise<StrategyFiles>;
  /** 读策略的信号脚本(`signal.pine`);没有脚本时 undefined。 */
  readSignalScript(strategyId: string): Promise<StrategySignalScript | undefined>;
  /** 写策略的信号脚本与配置。 */
  writeSignalScript(strategyId: string, input: WriteSignalScriptInput): Promise<StrategySignalScript>;
  /** 删掉策略的信号脚本;返回是否真的删掉了。 */
  removeSignalScript(strategyId: string): Promise<boolean>;
  readonly riskRules: RiskRuleRegistry;
  readonly approvals: ApprovalQueue;
  createExecutorSession(input: CreateExecutorSessionInput): Promise<ExecutorSession>;
  /**
   * 把一次回测落成 Executor Session(`kind: 'backtest'`,直接 stopped)。
   *
   * 不启动、不建订单门、不派单;只写 checkpoint/result.json 与 journal 目录。
   */
  createBacktestExecutorSession(input: CreateBacktestExecutorSessionInput): Promise<BacktestExecutorSessionCreated>;
  startExecutorSession(executorSessionId: string, approval?: ApprovalOutcome, fallbackRiskRuleId?: string, operator?: string): Promise<ExecutorSession>;
  stopExecutorSession(executorSessionId: string): Promise<ExecutorSession>;
  status(executorSessionId: string): ExecutorSession;
  listExecutorSessions(): readonly ExecutorSession[];
  /** 每条 paper Executor Session 自带的内部账户（来自 checkpoint 的 execution，不读 accounts.json）。 */
  paperAccounts(): readonly TradingAccount[];
  placeOrder(input: PlaceInput): Promise<OrderResult>;
  readJournal(executorSessionId: string, kind: JournalKind, fromSeq?: number, limit?: number): Promise<{ records: Array<Record<string, unknown>>; lastSeq: number; badTail: boolean }>;
  readSnapshot(executorSessionId: string, name: 'checkpoint.json' | 'result.json'): Promise<unknown>;
  /** 旧 Executor Session 的持仓快照；迁移与详情页只读它，不改写。 */
  readPositionSnapshots(executorSessionId: string): Promise<readonly import('./position-ledger.ts').PositionSnapshot[]>;
  read(executorSessionId: string): Promise<string>;
  /** Executor Session 目录里的文件清单;只给文件名与字节数(不伪造 mtime)。 */
  listExecutorSessionFiles(executorSessionId: string): Promise<readonly ExecutorSessionFile[]>;
  /** 一次读多格 Executor Session 的列表指标；未知 id 与单格损坏的 Executor Session 不进结果（界面据此显示 `—`）。 */
  summarizeExecutorSessions(ids: readonly string[]): Promise<Record<string, ExecutorSessionSummary>>;
  recover(): Promise<void>;
  /**
   * 停掉 host 侧的账户采样定时器。
   *
   * 采样必须由宿主自己驱动，不能依赖浏览器（图表没打开时也得跑）—— 这是
   * 2026-11-04 那条「远程持仓变了而 CSV 没变」的直接修复。
   */
  dispose(): void;
  /** 账户采样循环的读数；给「自动化任务」内置分节用。 */
  samplerStatus(): {
    readonly intervalMs: number;
    readonly running: boolean;
    readonly lastSampleAt?: number;
    readonly ok?: boolean;
    readonly error?: string;
  };
  emitSignal(signal: Signal): Promise<AdmissionAck>;
  addTrigger(spec: TriggerSpec): Promise<TriggerSpec>;
  removeTrigger(id: string): Promise<boolean>;
  listTriggers(executorSessionId?: string): readonly TriggerSpec[];
  listTriggerStates(executorSessionId?: string): readonly TriggerState[];
  setKillSwitch(executorSessionId: string, latched: boolean): Promise<void>;
  updateAccount(accountId: string, patch: Partial<TradingAccount>, credentials?: CredentialValues): Promise<{ value: TradingAccount; revision: number }>;
  removeAccount(accountId: string): Promise<{ revision: number }>;
  /** 当前出口 IP(IPv4 / IPv6 各一次);走与交易请求相同的代理设置。 */
  egressIp(): Promise<EgressProbe | undefined>;
  /** 删除一个还没有 Executor Session 的策略;rollback 用,也防止把 Executor Session 变成孤儿。 */
  removeStrategy(strategyId: string, baseRevision: number): Promise<{ revision: number }>;
  testAccount(accountId: string): Promise<{ ok: true; state: AccountState } | { ok: false; code: string; message: string }>;
  readAudit(limit?: number): Promise<Array<Record<string, unknown>>>;
  attachStrategy(strategyId: string, sessionId: string): Promise<{ value: Strategy; revision: number }>;
  detachStrategy(strategyId: string): Promise<{ value: Strategy; revision: number }>;
  observePrice(input: PriceObservation): Promise<readonly AdmissionAck[]>;
  positions(accountId: string): readonly { readonly instrumentId: string; readonly qty: number; readonly avgPrice: number }[];
  accountPositions(accountId: string): Promise<readonly HoldingView[]>;
  /** 投资组合（派生视图）：account 切片 + strategy 切片。 */
  portfolioViews(): Promise<{ readonly portfolios: readonly PortfolioView[]; readonly failures: readonly { readonly id: string; readonly message: string }[] }>;
  /**
   * 策略切片的 NAV/PnL 序列（由成交 + mark 观测派生，不读组合表）。
   *
   * 只支持 strategy 切片:account 切片的净值需要场地权益的历史快照,今天没有;
   * 拿我方成交冒充账户净值会把外部活动算丢。
   */
  strategyNav(strategyId: string, options?: { readonly from?: number; readonly to?: number; readonly maxPoints?: number }): Promise<{ readonly strategyId: string; readonly points: readonly NavPoint[] }>;
  /** 整表替换归因；校验账户/策略存在与份额之和。 */
  replaceAllocations(items: readonly Allocation[], baseRevision: number): Promise<{ readonly items: readonly Allocation[]; readonly revision: number }>;
  /**
   * Executor Session 的账户权益曲线。
   *
   * 读之前先按需采样一次(同一个 Executor Session 在 `minIntervalMs` 内不重复写),所以打开
   * 页面就能看到「启动时 → 现在」两段,而不是等下一个下单动作。回测不描述账户
   * 现状:它的点来源于引擎成交重放,和账户权益不是同一个东西,这里返回空。
   */
  /**
   * Executor Session 的账户权益曲线。
   *
   * `before` 是**回填游标**:只返回比它更早的一页点数。页面先拿最新一页,再按
   * `hasMore` 一页页往前读 `position.csv`,读完才进入跟随最新点的轮询。
   */
  executorSessionEquity(executorSessionId: string, options?: {
    readonly sample?: boolean;
    readonly minIntervalMs?: number;
    readonly before?: number;
    readonly limit?: number;
  }): Promise<{ readonly executorSessionId: string; readonly points: readonly EquityPoint[]; readonly hasMore: boolean }>;
  /**
   * 账户聚合。带 `executorSessionId` 时 PnL 以那条 Executor Session 的初始资金为基线;不带时只按账户
   * 自己配置的起始现金算,读不到就报 `startingEquity` 缺失而不是编一个 10_000。
   */
  accountSummary(accountId: string, executorSessionId?: string): Promise<AccountSummary>;
  /** 账户的执行器 id;行情订阅需要它区分 spot / futures。 */
  accountExecutor(accountId: string): Promise<string | undefined>;
  /** 读一个标的的资金费率；没有指定账户时用第一个声明了该能力的账户。 */
  addProtectiveOrder(input: ProtectiveOrderInput): Promise<ProtectiveOrder>;
  listProtectiveOrders(executorSessionId?: string): readonly ProtectiveOrder[];
  cancelProtectiveOrder(id: string): Promise<boolean>;
  openOrders(executorSessionId: string): Promise<readonly OpenOrderView[]>;
  /** 与交易所同步一张挂单：只写增量成交，终态写 order-closed。 */
  syncOrder(executorSessionId: string, clientOrderId: string): Promise<OpenOrderView>;
  /** 同步这个 Executor Session 的所有非终态订单；单条失败不拖垮其余。 */
  syncExecutorSession(executorSessionId: string): Promise<{ readonly synced: number; readonly failures: readonly { readonly clientOrderId: string; readonly message: string }[] }>;
  cancelOrder(executorSessionId: string, clientOrderId: string): Promise<boolean>;
  reconcileExecutorSession(executorSessionId: string): Promise<{ ok: boolean; message?: string }>;
  resolveUnknownOrder(executorSessionId: string, clientOrderId: string): Promise<ExecutorSession>;
}

/** 构造参数。 */
interface PaperConditional {
  readonly executorSessionId: string;
  readonly clientOrderId: string;
  readonly accountId: string;
  readonly instrumentId: string;
  readonly intent: OrderIntent;
  extreme?: number;
  activated?: boolean;
}

export interface TradingRuntimeOptions {
  readonly root: string;
  readonly now?: () => number;
  /** 延迟读 agents 服务；没有时信号只落盘、不唤醒。 */
  readonly wakeup?: () => WakeupSink | undefined;
  /** 共享执行器注册表；缺省时每个 runtime 自己建一个（测试/单工作区）。 */
  readonly executors?: ExecutorRegistry;
  /** 共享的账户/策略/归因表；缺省时按 root 现建一份（测试/单运行时）。 */
  readonly stores?: TradingStores;
  /** host 侧账户采样间隔（毫秒）；缺省 60_000。0 或负数表示不采样（测试用）。 */
  readonly sampleIntervalMs?: number;
  /** 共享风控规则注册表；缺省时每个 runtime 自己建一个并注入内置规则。 */
  readonly riskRules?: RiskRuleRegistry;
  /** 出口 IP 探测用的出站面；缺省全局 `fetch`(测试可注入,生产由宿主按代理设置给)。 */
  readonly egress?: () => Promise<EgressFetch>;
  /**
   * NAV 的 mark 来源:按标的给一串 `{ at, price }`。
   *
   * 由装配侧接到行情落盘缓存(见 `host/feed/bars-cache.ts`);不注入时 NAV 只剩
   * 成交点 —— 那是**诚实的降级**,而不是拿某个假价格把曲线补齐。
   */
  readonly marks?: (instrumentId: string) => Promise<readonly { at: number; price: number }[]>;
  /**
   * 执行器工厂实例化失败的原因。`snapshotOf` 用它把 `executor-missing` 变成
   * 可读的失败说明,而不是静默回落到 paper。
   */
  readonly executorFailure?: (executorId: string) => string | undefined;
  /** 诊断出口(读 mark 失败等旁路故障);缺省静默。 */
  readonly warn?: (message: string) => void;
}

/** Executor Session 的 resume 元信息 + paper 的当前状态。 */
function checkpointOf(executorSession: ExecutorSession, lastSeq: Record<string, number>, state?: Record<string, unknown>): Record<string, unknown> {
  return {
    schemaVersion: 1,
    executorSessionId: executorSession.id,
    slug: executorSession.slug,
    name: executorSession.name,
    strategyId: executorSession.strategyId,
    execution: executorSession.execution,
    sessionId: executorSession.sessionId,
    status: executorSession.status,
    riskRuleId: executorSession.riskRuleId,
    riskRuleConfigSnapshot: executorSession.riskRuleConfigSnapshot,
    provenance: executorSession.provenance,
    killSwitch: executorSession.killSwitch === true,
    createdAt: executorSession.createdAt,
    startedAt: executorSession.startedAt,
    stoppedAt: executorSession.stoppedAt,
    ...(state === undefined ? {} : { state }),
    lastSeq,
  };
}

/** 有限数才算有值;`0` 是真实值,不能当缺失。 */
function numberOrUndefined(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** 初始 result。 */
function emptyResult(executorSession: ExecutorSession, startingEquity = 0): Record<string, unknown> {
  return {
    schemaVersion: 1,
    executorSessionId: executorSession.id,
    asOf: executorSession.createdAt,
    lastTransactionSeq: 0,
    data: { providerId: executorSession.provenance?.providerId, from: executorSession.createdAt, to: executorSession.createdAt },
    metrics: {
      startingEquity,
      equity: startingEquity,
      pnl: 0,
      returnPct: 0,
      maxDrawdownPct: 0,
      trades: 0,
      orders: 0,
      winRate: 0,
      fees: 0,
      exposurePct: 0,
    },
  };
}

/**
 * 回测结果落成 `result.json`。
 *
 * 只写引擎真的返回过的数字:没有引擎给的口径,就不写 `winRate`/`exposurePct`
 * 这类字段(界面画 `—`,而不是 0)。`fees` 是逐笔成交手续费的求和。
 * @param executorSession - 刚建出来的 Executor Session(用它的 id 与数据源)。
 * @param result - 引擎结果。
 * @param bars - 本次回测的 K 线,用来记录数据窗口。
 * @param now - 落盘时刻。
 * @param lastTransactionSeq - 已写进 journal 的最后一条交易 seq。
 * @returns `result.json` 的正文。
 */
function backtestResultOf(executorSession: ExecutorSession, result: BacktestExecutorSessionResult, bars: readonly BacktestBar[], now: number, lastTransactionSeq: number): Record<string, unknown> {
  const first = bars[0]?.time;
  const last = bars.at(-1)?.time;
  const fees = result.trades.reduce((sum, trade) => sum + (Number.isFinite(trade.fee) ? trade.fee : 0), 0);
  return {
    schemaVersion: 1,
    executorSessionId: executorSession.id,
    kind: 'backtest',
    engineId: result.engineId,
    asOf: now,
    lastTransactionSeq,
    data: {
      providerId: executorSession.provenance?.providerId,
      from: first ?? executorSession.createdAt,
      to: last ?? executorSession.createdAt,
    },
    metrics: {
      startingEquity: result.initialCash,
      equity: result.finalEquity,
      pnl: result.pnl,
      returnPct: result.pnlPct,
      maxDrawdownPct: result.maxDrawdownPct,
      // 每条成交都由一条 intent 触发:两处数字从同一批 trades 来,页签与列表才对得上。
      orders: result.trades.length,
      trades: result.trades.length,
      fees,
    },
    cost: result.cost,
  };
}

/** README 模板。回测没有账户,写它自己的模拟账本。 */
function readmeOf(executorSession: ExecutorSession): string {
  const where = executorSession.execution.kind === 'backtest'
    ? `backtest (sim:${executorSession.id})`
    : `${executorSession.execution.kind === 'paper' ? executorSession.execution.accounts.map((account) => account.accountId).join(', ') : executorSession.execution.accountId} (${executorSession.execution.kind})`;
  return `# 执行会话: ${executorSession.name}\nslug: ${executorSession.slug}   status: ${executorSession.status}   book: ${where}\nriskRuleId: ${executorSession.riskRuleId}\n\n## 先读什么\n1. checkpoint.json  —— resume 元信息 + paper 的当前状态（现金/持仓/总市值）\n2. result.json      —— 当前绩效快照\n3. position.csv     —— 持仓 + Cash 历史；权益按现货市值 / 期货保证金+浮盈恢复\n4. transaction.csv  —— 订单/成交历史（一行一单，含委托编号），最高权威\n5. events.jsonl     —— 行情/信号/准入/订单状态；用于还原“为什么”\n6. audit.jsonl      —— 这次执行会话的审计流水；与工作区级审计分开\n7. protective-orders.json / approvals.json —— 这个执行会话的止盈止损与待批单\n8. session.log          —— 人读日志；不参与恢复\n\n## 常用查看\ncolumn -s, -t < position.csv | tail -20\ncolumn -s, -t < transaction.csv | tail -20\njq -c 'select(.type=="signal")' events.jsonl | tail -5\njq '.metrics' result.json\n\n## 不变量\n- checkpoint.json 是**当前状态**（paper 的现金/持仓/总市值）；position.csv / transaction.csv 是**历史**。\n- position.csv / transaction.csv 用中文表头；transaction.csv 额外带委托编号用于定位。\n- 这个目录里的文件都属于这个执行会话：没有跨执行会话共用的 paper.json / protective-orders.json / approvals.json。\n- 不要手改 checkpoint 或 events；恢复只信 checkpoint 的当前状态 + transaction.csv 的重放 + 交易所对账。\n- 宿主重启后执行会话先 interrupted；先对账，再由人 resume。\n`;
}

/**
 * journal 里的一条成交 → 组合视图的输入。
 *
 * 只认字段齐全、数量/价格为正的记录；回测成交不带标的（引擎结果没有这个字段），
 * 因此它们进不了组合归因，而不是被塞进一个编出来的 instrumentId。
 */
function portfolioFillOf(raw: unknown): PortfolioFill | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const fill = raw as Record<string, unknown>;
  const instrumentId = fill['instrumentId'];
  const side = fill['side'];
  const qty = fill['qty'];
  const price = fill['price'];
  if (typeof instrumentId !== 'string' || instrumentId === '') return undefined;
  if (side !== 'buy' && side !== 'sell') return undefined;
  if (typeof qty !== 'number' || !Number.isFinite(qty) || qty <= 0) return undefined;
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return undefined;
  const fee = typeof fill['feeNotional'] === 'number' && Number.isFinite(fill['feeNotional']) ? fill['feeNotional'] : 0;
  return { instrumentId, side, qty, price, fee };
}

/**
 * 策略被另一个会话挂着。
 *
 * 为什么不抛裸 `Error('strategy-in-use')`:代理只保留**封闭集合里的码**,裸错误会被
 * 折成 `script-error` —— agent 读到的就成了「运行时炸了,按消息里的位置修」,而事实
 * 是「这条策略属于别的会话,要么回到那个会话,要么先问人能不能接管」。消息文本本身
 * 不写指引(那是动作层的事,它知道会话还活不活);这里只带事实:谁占着。
 */
export class StrategyInUseError extends Error {
  readonly code = 'strategy-in-use';

  /**
   * @param attachedSessionId - 现在挂着这条策略的会话。
   */
  constructor(readonly attachedSessionId: string) {
    super(`strategy-in-use: attached to session ${attachedSessionId}`);
    this.name = 'StrategyInUseError';
  }
}

/**
 * 造一个交易运行时。
 * @param options - 根目录与时钟。
 * @returns 运行时。
 */
export function createTradingRuntime(options: TradingRuntimeOptions): TradingRuntime {
  const now = options.now ?? (() => Date.now());
  const root = options.root;
  const store: FileStore = createFileStore({ root });
  const { accounts, strategies, allocations } = options.stores ?? createTradingStores({ root });
  /*
   * 待审批属于某条 Executor Session，`approvals.json` 落在那个 Executor Session 的目录里；队列本身仍是
   * 工作区级的（inbox 要跨 Executor Session 列出「现在有什么等人处理」）。
   */
  const approvals = createApprovalQueue({
    now,
    onEvent: (event) => {
      /*
       * 审批事件是队列同步回调；落盘是旁路，失败不能反过来影响审批本身。
       * 测试/宿主退出时 Executor Session 目录可能已经被删，这里必须吞掉，否则就是一个
       * unhandled rejection。
       */
      void auditExecutorSession(event.executorSessionId, event).catch(() => undefined);
      void saveApprovals(event.executorSessionId).catch(() => undefined);
    },
  });

  async function saveApprovals(executorSessionId: string): Promise<void> {
    const executorSession = executorSessions.get(executorSessionId);
    if (executorSession === undefined) return;
    const entries = approvals.snapshot().filter((entry) => entry.executorSessionId === executorSessionId);
    await store.replace(`${pathOf(executorSession)}/approvals.json`, `${JSON.stringify({ schemaVersion: 1, entries }, null, 2)}\n`);
  }
  const riskRules = options.riskRules ?? createRiskRuleRegistry();
  const warn = options.warn ?? (() => { /* 没有诊断出口时静默 */ });
  // 先收窄:`strategyNav` 的同名形参(options = 区间/降采样选项)会遮住构造参数。
  const marksSource = options.marks;
  const executorFailureOf = options.executorFailure;
  if (!riskRules.list().some((rule) => rule.id === 'full-access')) riskRules.register(createFullAccessRule());
  if (!riskRules.list().some((rule) => rule.id === 'human-approval')) riskRules.register(createHumanApprovalRule());
  const executors = options.executors ?? createExecutorRegistry();
  /*
   * 核心**不注册任何兜底执行器**：paper 也必须由 provider 的执行器工厂注册。
   * 没有 provider 执行器时，这个市场就是没有模拟盘，而不是拿现货数学冒充。
   */
  const triggers = createTriggerEngine();
  const protective = createProtectiveOrderStore();
  const protectivePrevious = new Map<string, number>();
  /*
   * 只留**当前** mark(权益、持仓估值、保护单要它);历史观测不再在这里落盘 ——
   * 它属于行情缓存(SQLite 行存),NAV 从那里取。
   */
  const marks = new Map<string, number>();
  const killSwitches = new Set<string>();
  const admission = createAdmissionGate({
    sink: {
      status: (sessionId) => options.wakeup?.()?.status(sessionId),
      deliver: async (sessionId, route, signal) => options.wakeup?.()?.deliver(sessionId, route, signal) ?? false,
    },
    now,
  });
  const executorSessions = new Map<string, ExecutorSession>();
  /**
   * 账本归执行器持有的 paper Executor Session → 执行器。
   *
   * 核心只在两件事上用它：`save` 时把执行器的 `readState` 写进 checkpoint，
   * 恢复时把 checkpoint 的状态交回 `restoreState`。核心不解释状态内容。
   */
  const paperExecutors = new Map<string, TradingExecutor>();
  const journals = new Map<string, ExecutorSessionJournal>();
  const gates = new Map<string, ReturnType<typeof createOrderGate>>();
  /** paper 条件单：价格 tick 由宿主本地触发，paper 执行器只负责最终成交。 */
  const paperConditionals = new Map<string, Map<string, PaperConditional>>();
  const PAPER_CONDITIONAL_TYPES: ReadonlySet<string> = new Set(['stop-limit', 'stop-market', 'take-profit-limit', 'take-profit-market', 'trailing-stop']);
  const paths = new Map<string, string>();
  /*
   * 已预留、还没落盘的 slug(按 strategyId 分组)。`createExecutorSessionWith` 在第一个 await
   * 之前就把 slug 订下来:只查 `executorSessions` 的话,两个并发请求会都读到"还没有这个执行会话",
   * 随后用同一个目录互相覆盖。
   */
  const pendingSlugs = new Map<string, Set<string>>();
  let recovered = false;

  /**
   * 同步预留一个 slug;返回释放函数(失败路径也必须调)。
   * @param strategyId - Strategy id。
   * @param slug - 本次要用的 Executor Session slug。
   * @returns 释放预留。
   */
  function reserveSlug(strategyId: string, slug: string): () => void {
    let pending = pendingSlugs.get(strategyId);
    if (pending === undefined) {
      pending = new Set();
      pendingSlugs.set(strategyId, pending);
    }
    if (pending.has(slug)) throw new Error('slug-taken');
    pending.add(slug);
    return () => {
      pending.delete(slug);
      if (pending.size === 0) pendingSlugs.delete(strategyId);
    };
  }

  function errorCodeOf(error: unknown): string | undefined {
    if (typeof error !== 'object' || error === null) return undefined;
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }

  /** 标的 id 的 venue 前缀：`tencent:000001` → `tencent`。 */
  function instrumentVenueOf(instrumentId: string): string | undefined {
    const at = instrumentId.indexOf(':');
    if (at <= 0) return undefined;
    return instrumentId.slice(0, at).toLowerCase();
  }

  /** `BINANCE:BTCUSDT` 与 `BTC/USDT` 视为同一标的。 */
  function sameInstrument(left: string, right: string): boolean {
    const key = (value: string): string => (value.includes(':') ? value.slice(value.indexOf(':') + 1) : value)
      .replace(/[^a-z0-9]/gi, '').toUpperCase();
    return key(left) === key(right);
  }

  /*
   * Executor Session 目录在**策略目录之下**(输入 54):`strategies/<slug>/sessions/<executorSession>`。不是与
   * `strategies/` 平级的 `sessions/<strategy>/<executorSession>` —— 页面上的路径字符串都按这一条。
   */
  function sessionDirOf(strategySlug: string, executorSessionSlug: string): string {
    return `strategies/${strategySlug}/sessions/${executorSessionSlug}`;
  }

  function pathOf(executorSession: ExecutorSession): string {
    /*
     * strategyId 就是 slug(见 createStrategy 的约定);兜底只在 paths 丢失时用,
     * 例如恢复半途失败。真值仍然优先读 paths。
     */
    return paths.get(executorSession.id) ?? sessionDirOf(executorSession.strategyId, executorSession.slug);
  }

  function journalOf(executorSession: ExecutorSession): ExecutorSessionJournal {
    const existing = journals.get(executorSession.id);
    if (existing !== undefined) return existing;
    const journal = createExecutorSessionJournal({
      store,
      executorSessionId: executorSession.id,
      dir: pathOf(executorSession),
      now,
      ...(executorSession.execution.kind === 'backtest' ? {} : { accountId: accountIdOf(executorSession) }),
    });
    journals.set(executorSession.id, journal);
    return journal;
  }

  function replace(executorSession: ExecutorSession, status: ExecutorSession['status'], extra: Partial<ExecutorSession> = {}): ExecutorSession {
    return { ...executorSession, status, ...extra };
  }

  async function save(executorSession: ExecutorSession, lastSeq?: Record<string, number>): Promise<void> {
    const journal = journalOf(executorSession);
    const seqs = lastSeq ?? {
      events: await journal.lastSeq('events'),
      transactions: await journal.lastSeq('transactions'),
      positions: await journal.lastSeq('positions'),
      audit: await journal.lastSeq('audit'),
    };
    await journal.replaceSnapshot('checkpoint.json', checkpointOf(executorSession, seqs, paperStateOf(executorSession)));
  }

  async function saveTriggers(executorSession: ExecutorSession): Promise<void> {
    await store.replace(`${pathOf(executorSession)}/triggers.json`, `${JSON.stringify({ schemaVersion: 1, triggers: triggers.list(executorSession.id), states: triggers.states(executorSession.id) }, null, 2)}\n`);
  }

  let protectiveSave: Promise<void> = Promise.resolve();

  /** 串行写**一条 Executor Session** 的保护单快照；文件在该 Executor Session 自己的目录里。 */
  function saveProtective(executorSessionId: string): Promise<void> {
    const executorSession = executorSessions.get(executorSessionId);
    if (executorSession === undefined) return protectiveSave;
    const orders = protective.list(executorSessionId);
    protectiveSave = protectiveSave.catch(() => undefined).then(() => store.replace(
      `${pathOf(executorSession)}/protective-orders.json`,
      `${JSON.stringify({ schemaVersion: 1, orders }, null, 2)}\n`,
    ));
    return protectiveSave;
  }

  /**
   * 一张成交把某标的的持仓打成 0 之后,撤掉这条 Executor Session 在该标的上还挂着的保护单。
   *
   * 不撤的代价不是"留下一个没人用的对象":下一次开仓时那条旧止盈/止损还在,价格
   * 一碰就会把**新**仓位平掉。这次它撞上的是空仓(reduce-only-no-position),只是
   * 时机凑巧 —— 如果它在新仓建立之后触发,就是一次毫无理由的平仓。
   *
   * 读不到持仓时**不撤**:撤错保护单比多留一条更危险。
   */
  async function cancelProtectivesWhenFlat(
    executorSession: ExecutorSession,
    account: TradingAccount,
    instrumentId: string,
  ): Promise<void> {
    let held: number;
    try {
      const positions = await positionsOfAccount(account);
      held = positions
        .filter((position) => sameInstrument(position.instrumentId, instrumentId))
        .reduce((sum, position) => sum + Math.abs(position.qty), 0);
    } catch (error) {
      warn(`检查保护单时读持仓失败(${instrumentId}):${String(error)}`);
      return;
    }
    if (held > 0) return;
    const stale = protective.list().filter((order) => order.executorSessionId === executorSession.id
      && order.status === 'armed'
      && sameInstrument(order.instrumentId, instrumentId));
    if (stale.length === 0) return;
    for (const order of stale) {
      if (!protective.cancel(order.id)) continue;
      await auditExecutorSession(executorSession.id, { type: 'protective.cancelled', id: order.id, reason: 'position-closed' });
    }
    await saveProtective(executorSession.id);
  }

  /** 读 result.json 里已经定下来的初始资金;旧/坏文件返回 undefined。 */
  async function recordedStartingEquity(executorSession: ExecutorSession): Promise<number | undefined> {
    try {
      const snapshot = await journalOf(executorSession).readSnapshot('result.json');
      const metrics = typeof snapshot === 'object' && snapshot !== null && !Array.isArray(snapshot)
        ? (snapshot as Record<string, unknown>)['metrics']
        : undefined;
      const value = typeof metrics === 'object' && metrics !== null && !Array.isArray(metrics)
        ? (metrics as Record<string, unknown>)['startingEquity']
        : undefined;
      return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * 这条 Executor Session 的初始资金。
   *
   * - paper:账户上配置的起始现金(没有就沿用 10_000 的纸面默认值);
   * - testnet/live:**启动时账户里真实有的权益**;读不到才退回账户配置的 balance;
   * - backtest:用户在启动器里填的 `initialCash`。
   *
   * 这里刻意不读 `account.balance ?? 10_000` 一把梭:live 账户没有纸面余额,
   * 那样算出来的 PnL 会以凭空出现的 10_000 为基线。
   */
  async function startingEquityFor(executorSession: ExecutorSession, account: TradingAccount): Promise<number> {
    if (executorSession.execution.kind === 'backtest') return executorSession.execution.initialCash;
    if (executorSession.execution.kind === 'paper') {
      const spec = paperAccountsOfExecutorSession(executorSession).find((item) => item.accountId === account.id);
      if (spec !== undefined) return spec.initialCash;
      return account.balance !== undefined && Number.isFinite(account.balance) && account.balance >= 0
        ? account.balance
        : 10_000;
    }
    try {
      const snapshot = await snapshotOf(account);
      const positionsValue = snapshot.positions.reduce((sum, position) => sum + position.notional, 0);
      const equity = snapshot.equity ?? snapshot.cash + positionsValue;
      if (Number.isFinite(equity) && equity >= 0) return equity;
    } catch {
      // 真实权益读不到时退回账户配置值;两者都没有就明说 0,不编 10_000。
    }
    return account.balance !== undefined && Number.isFinite(account.balance) && account.balance >= 0
      ? account.balance
      : 0;
  }

  /** Executor Session 级初始资金：多市场 paper 是所有子账户起始现金之和。 */
  async function executorSessionStartingEquity(executorSession: ExecutorSession, account: TradingAccount): Promise<number> {
    if (executorSession.execution.kind === 'paper') {
      const specs = paperAccountsOfExecutorSession(executorSession);
      if (specs.length > 0) return specs.reduce((sum, spec) => sum + spec.initialCash, 0);
    }
    return await startingEquityFor(executorSession, account);
  }

  async function refreshResult(executorSession: ExecutorSession, account: TradingAccount): Promise<void> {
    const journal = journalOf(executorSession);
    const transactions = await journal.read('transactions');
    const fills = transactions.records.filter((record) => record.type === 'fill');
    // 页签计数读 metrics:journal 只取最近 20 条,不能拿窗口长度冒充总数。
    const orders = transactions.records.filter((record) => record.type === 'intent').length;
    const fees = fills.reduce((sum, record) => {
      const fill = record['fill'] as Record<string, unknown> | undefined;
      return sum + (typeof fill?.['feeNotional'] === 'number' ? fill['feeNotional'] : 0);
    }, 0);
    const sessionAccounts = executorSession.execution.kind === 'paper' ? await accountsOfExecutorSession(executorSession) : [account];
    const snapshots = await Promise.all((sessionAccounts.length > 0 ? sessionAccounts : [account]).map((current) => snapshotOf(current, executorSession)));
    const cash = snapshots.reduce((sum, snapshot) => sum + snapshot.cash, 0);
    const cost = snapshots.reduce((sum, snapshot) => sum + snapshot.positions.reduce((inner, position) => inner + Math.abs(position.notional), 0), 0);
    // 期货/永续的仓位是敞口:权益由执行器给,不能拿现货口径相加。
    const equity = snapshots.reduce((sum, snapshot) => sum + (snapshot.equity ?? snapshot.cash + snapshot.positions.reduce((inner, position) => inner + position.notional, 0)), 0);
    const positions = new Map<string, { instrumentId: string; qty: number; avgPrice: number; markPrice: number; notional: number; leverage?: number }>();
    for (const snapshot of snapshots) {
      for (const position of snapshot.positions) {
        const existing = positions.get(position.instrumentId);
        if (existing === undefined) {
          positions.set(position.instrumentId, { ...position });
          continue;
        }
        const qty = existing.qty + position.qty;
        const notional = existing.notional + position.notional;
        positions.set(position.instrumentId, {
          instrumentId: position.instrumentId,
          qty,
          avgPrice: qty === 0 ? existing.avgPrice : (Math.abs(existing.qty) * existing.avgPrice + Math.abs(position.qty) * position.avgPrice) / (Math.abs(existing.qty) + Math.abs(position.qty)),
          markPrice: position.markPrice,
          notional,
          ...(existing.leverage === undefined && position.leverage === undefined ? {} : { leverage: Math.max(existing.leverage ?? 1, position.leverage ?? 1) }),
        });
      }
    }
    const accountSnapshot = { cash, positions: [...positions.values()], equity };
    const stats = await accountStats(account, executorSession);
    /*
     * 初始资金在创建/启动时已经定下来。这里重读它而不是每次重算 —— 账户在 Executor Session
     * 期间可能入金/出金,重算会让同一个 PnL 的基线随时间漂移。
     */
    const startingEquity = await recordedStartingEquity(executorSession) ?? await executorSessionStartingEquity(executorSession, account);
    const pnl = equity - startingEquity;
    await journal.replaceSnapshot('result.json', {
      schemaVersion: 1, executorSessionId: executorSession.id, asOf: now(), lastTransactionSeq: transactions.lastSeq,
      data: { providerId: executorSession.provenance?.providerId, from: executorSession.createdAt, to: now() },
      metrics: {
        startingEquity, equity, pnl,
        returnPct: startingEquity === 0 ? 0 : (pnl / startingEquity) * 100,
        maxDrawdownPct: stats.drawdownPct, trades: fills.length,
        orders,
        winRate: stats.wins + stats.losses === 0 ? 0 : (stats.wins / (stats.wins + stats.losses)) * 100,
        fees,
        exposurePct: equity === 0 ? 0 : (cost / equity) * 100,
      },
    });
    /*
     * position.csv 是持仓历史:每次采样写一行每个持仓 + 一行 Cash,不写聚合权益。
     * 曲线读的时候用 cash + 数量 × 当时价格恢复,所以权益不是另一份会漂移的事实。
     */
    await journal.snapshotPositions({
      at: now(),
      cash,
      equity,
      positions: accountSnapshot.positions,
    });
    /*
     * checkpoint 的 state 跟着这次采样走：现金/持仓是当前事实，markPrice 是刚用过
     * 的价格。行情 tick 只更新这一块，不动 transaction.csv / position.csv 的历史。
     */
    if (executorSession.execution.kind === 'paper') await save(executorSession);
  }

  interface FillRow {
    readonly instrumentId: string;
    readonly side: 'buy' | 'sell';
    readonly qty: number;
    readonly price: number;
    readonly notional: number;
    readonly at: number;
  }

  interface AccountStats {
    readonly drawdownPct: number;
    readonly consecutiveLosses: number;
    readonly filledNotional: number;
    readonly acceptedOrders: number;
    readonly pnl: number;
    readonly wins: number;
    readonly losses: number;
  }

  interface AccountSnapshot {
    readonly cash: number;
    readonly positions: readonly HoldingView[];
    /** 衍生品账户的权益;缺省时按 `cash + Σ notional` 汇总(现货口径)。 */
    readonly equity?: number;
  }

  /** provider 的凭据地址：受管账户与它派生自的连接共用一把钥匙。 */
  function credentialTargetOf(account: TradingAccount): CredentialTarget {
    return {
      id: account.id,
      mode: account.mode,
      ...(account.connectionId === undefined ? {} : { connectionId: account.connectionId }),
    };
  }

  /**
   * 把一次写入委托给执行器的凭据面。
   *
   * 核心不存密钥：`executor.credentials` 是 provider 唯一读写自己凭据的地方。
   * 执行器没有声明它时跳过 —— 交易所派生账户的密钥已经由连接适配器保存，
   * 手工账户的执行器如果真的需要 Key，会在下一次 probe/place 时明确报缺凭据，
   * 而不是在保存时静默吞掉一个「成功」。
   */
  async function writeAccountCredentials(account: TradingAccount, values: CredentialValues | undefined): Promise<void> {
    if (values === undefined || Object.keys(values).length === 0) return;
    const executor = executors.get(account.executorId);
    if (executor?.credentials === undefined) return;
    await executor.credentials.write(credentialTargetOf(account), values);
  }

  /**
   * 账户快照。
   *
   * 传入 `explicit` 时读那条 Executor Session 的 paper 账本（`refreshResult` 用），否则读账户
   * 当前账本（活动 Executor Session，全部停止时是最近一条）。没有任何 Executor Session 的 paper 账户就是
   * 「起始资金 + 空仓」。
   */
  async function snapshotOf(account: TradingAccount, explicit?: ExecutorSession): Promise<AccountSnapshot> {
    const executor = executors.get(account.executorId);
    /*
     * 执行器自己按 Executor Session 记账时（paper），点名了哪条 Executor Session 就问它哪一条：
     * `snapshot` 只答「账户当前状态」，拿它去填历史 Executor Session 的 result.json 会把另一条
     * Executor Session 的权益写进这一条。没有点名时按账户当前 Executor Session 问 —— 这与 `paperExecutorSessionOf` 的
     * 口径一致，也避免「新 Executor Session 还没下过单，风控读到上一条 Executor Session 的权益」。
     */
    const paperExecutorSession = explicit?.execution.kind === 'paper'
      ? explicit
      : account.mode === 'paper' ? paperExecutorSessionOf(account.id) : undefined;
    if (executor?.snapshotExecutorSession !== undefined && paperExecutorSession !== undefined) {
      return await executor.snapshotExecutorSession(account, paperExecutorSession.id);
    }
    if (executor?.snapshot !== undefined) return await executor.snapshot(account);
    /*
     * paper 用本地账本是对的;testnet/live 缺执行器时**绝不能**回落到 paper ——
     * 那会用 10_000 的纸面默认值冒充真实权益,而界面上看不出任何异常。
     * 失败必须抛出去,让账户页 / 组合 / 风控都停在「读不到」而不是「看起来正常」。
     */
    if (executor === undefined) {
      const reason = executorFailureOf?.(account.executorId);
      throw new Error(reason === undefined ? 'executor-missing' : `executor-missing: ${reason}`);
    }
    throw new Error(`snapshot-unavailable: executor ${account.executorId} has no snapshot`);
  }

  async function positionsOfAccount(account: TradingAccount): Promise<readonly HoldingView[]> {
    return (await snapshotOf(account)).positions;
  }

  async function accountStats(account: TradingAccount, executorSession?: ExecutorSession): Promise<AccountStats> {
    const start = new Date(now());
    start.setUTCHours(0, 0, 0, 0);
    const since = start.getTime();
    const fills: FillRow[] = [];
    let filledNotional = 0;
    let acceptedOrders = 0;
    for (const executorSession of executorSessions.values()) {
      // 回测成交不是账户事实:算进当日成交额/订单数会白白吃掉 live 的风控额度,
      // 算进持仓更会让 paper 账户凭空多出一笔仓位。回测也没有账户,自然不进这里。
      if (!accountIdsOf(executorSession).includes(account.id)) continue;
      const transactions = await journalOf(executorSession).read('transactions');
      for (const record of transactions.records) {
        const at = typeof record['at'] === 'number' ? record['at'] : 0;
        if (record['type'] === 'intent' && at >= since && (record['intent'] as Record<string, unknown> | undefined)?.['accountId'] === account.id) acceptedOrders += 1;
        if (record['type'] !== 'fill') continue;
        const fill = record['fill'] as Record<string, unknown> | undefined;
        if (fill === undefined || (fill['side'] !== 'buy' && fill['side'] !== 'sell')) continue;
        if (fill['accountId'] !== account.id) continue;
        if (typeof fill['instrumentId'] !== 'string' || typeof fill['qty'] !== 'number'
          || typeof fill['price'] !== 'number' || typeof fill['notional'] !== 'number') continue;
        const row: FillRow = {
          instrumentId: fill['instrumentId'],
          side: fill['side'],
          qty: fill['qty'],
          price: fill['price'],
          notional: fill['notional'],
          at,
        };
        fills.push(row);
        if (at >= since) filledNotional += row.notional;
      }
    }
    fills.sort((a, b) => a.at - b.at);
    /*
     * 重放的初始资金**必须**是真实起始权益，不能用 `account.balance ?? 10_000`。
     *
     * live 账户在 accounts.json 里没有 `balance` 字段（只有 leverage / marginMode），
     * 所以那个 fallback 会给出纸面 10,000。于是 `maxDrawdownPct` 的基数是 10,000：
     * 2026-11-05 实测该账户真实本金约 12 USDT，全程亏 −2.07 = **−17%**，
     * 而按 10,000 算只有 **−0.02%** —— 这道门差 1000 倍，永远不可能触发。
     *
     * 与第 712 行那条注释同一个坑：作者在 `refreshResult` 修了，这里漏了。
     */
    const initialCash = executorSession !== undefined && executorSession.execution.kind === 'paper'
      ? await startingEquityFor(executorSession, account)
      : executorSession === undefined ? (account.balance ?? 10_000) : await recordedStartingEquity(executorSession) ?? (account.balance ?? 10_000);
    const replay = replayFills(fills, initialCash, since, marks);
    return {
      drawdownPct: replay.drawdownPct,
      consecutiveLosses: replay.consecutiveLosses,
      filledNotional,
      acceptedOrders,
      pnl: replay.pnl,
      wins: replay.wins,
      losses: replay.losses,
    };
  }

  /**
   * 这个 Executor Session 生效的规则配置:创建时冻结的快照;旧数据没有快照时用默认配置。
   * 硬上限只在规则配置里，不再从账户合并。
   * @param executorSession - Executor Session(带创建时的快照)。
   * @returns 规则配置。
   */
  function riskConfigOf(executorSession: ExecutorSession): RiskRuleConfig {
    return executorSession.riskRuleConfigSnapshot ?? DEFAULT_RISK_RULE_CONFIG;
  }

  async function riskSnapshot(executorSession: ExecutorSession, account: TradingAccount): Promise<{ exposure: { positions: Array<{ instrumentId: string; notional: number }>; drawdownPct: number; consecutiveLosses: number; equity: number }; day: { filledNotional: number; openNotional: number; acceptedOrders: number; pnl: number } }> {
    // 风控必须读**这条 Executor Session** 的账本；账户当前 Executor Session 可能已经是下一条了。
    const accountSnapshot = await snapshotOf(account, executorSession);
    const positions = accountSnapshot.positions.map((position) => ({ instrumentId: position.instrumentId, notional: position.notional }));
    const positionsValue = accountSnapshot.positions.reduce((sum, position) => sum + position.notional, 0);
    // 与 accountSummary 同一个口径：衍生品用执行器给的权益，现货用现金 + 持仓。
    const equity = accountSnapshot.equity ?? accountSnapshot.cash + positionsValue;
    // 必须传 executorSession:否则重放基数会退化为纸面 10,000,回撤门失效（见 accountStats 的注释）。
    const stats = await accountStats(account, executorSession);
    /*
     * 挂单占用的名义也要算进当日上限。按**剩余数量 × 限价**计：部分成交的部分已经
     * 在 filledNotional 里，重复计入会让用户以为额度用完了。
     */
    let openNotional = 0;
    for (const record of (await orderStateOf(executorSession)).values()) {
      if (!isOrderOpen(record) || record.status === 'intent' || record.resting === undefined) continue;
      openNotional += Math.max(0, record.qty - record.filledQty) * record.resting.price;
    }
    return {
      exposure: { positions, drawdownPct: stats.drawdownPct, consecutiveLosses: stats.consecutiveLosses, equity },
      day: { filledNotional: stats.filledNotional, openNotional, acceptedOrders: stats.acceptedOrders, pnl: stats.pnl },
    };
  }

  /** 从 journal 重建这个 Executor Session 的订单表。 */
  async function orderStateOf(executorSession: ExecutorSession): Promise<Map<string, OrderRecord>> {
    const transactions = await journalOf(executorSession).read('transactions');
    return reduceOrderState(transactions.records);
  }

  /** 本地订单记录 → 挂单表一行。 */
  function viewOfRecord(record: OrderRecord): OpenOrderView {
    const order = record.resting;
    return {
      clientOrderId: record.clientOrderId,
      ...(record.instrumentId === undefined ? {} : { instrumentId: record.instrumentId }),
      ...(record.side === undefined ? {} : { side: record.side }),
      ...(record.qty === 0 ? {} : { qty: record.qty }),
      ...(order === undefined ? {} : { price: order.price }),
      filledQty: record.filledQty,
      status: record.status === 'resting' || record.status === 'intent' ? 'open'
        : record.status === 'resolved' ? 'canceled' : record.status,
      ...(record.venueOrderId === undefined ? {} : { venueOrderId: record.venueOrderId }),
    };
  }

  /** 交易所的挂单行 → 同一个视图；字段拼写按现货/永续的常见形状宽松读取。 */
  function venueOrderViewOf(raw: unknown): OpenOrderView | undefined {
    const row = typeof raw === 'object' && raw !== null ? raw as Record<string, unknown> : {};
    const clientOrderId = typeof row['clientOrderId'] === 'string'
      ? row['clientOrderId']
      : typeof row['id'] === 'string' ? row['id'] : undefined;
    if (clientOrderId === undefined || clientOrderId === '') return undefined;
    const numeric = (key: string): number | undefined => {
      const value = row[key];
      if (typeof value === 'number' && Number.isFinite(value)) return value;
      if (typeof value === 'string' && value.trim() !== '') {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : undefined;
      }
      return undefined;
    };
    const side = row['side'] === 'buy' || row['side'] === 'BUY' ? 'buy'
      : row['side'] === 'sell' || row['side'] === 'SELL' ? 'sell' : undefined;
    const qty = numeric('origQty') ?? numeric('qty');
    const price = numeric('price');
    const filledQty = numeric('executedQty') ?? numeric('filledQty') ?? 0;
    const venueOrderId = row['orderId'];
    return {
      clientOrderId,
      ...(side === undefined ? {} : { side }),
      ...(qty === undefined ? {} : { qty }),
      ...(price === undefined ? {} : { price }),
      filledQty,
      status: 'venue',
      ...(typeof venueOrderId === 'string' ? { venueOrderId } : typeof venueOrderId === 'number' ? { venueOrderId: String(venueOrderId) } : {}),
    };
  }

  /** 与交易所同步一张挂单；只把**增量**写成 `fill`。 */
  async function syncRecord(executorSession: ExecutorSession, record: OrderRecord): Promise<{ view: OpenOrderView; queried: boolean }> {
    const order = record.resting;
    if (order === undefined) throw new Error('order-not-resting');
    const accountId = order.accountId ?? accountIdOf(executorSession);
    if (accountId === undefined) throw new Error('session-backtest');
    const account = await accountById(accountId);
    if (account === undefined) throw new Error('account-not-found');
    const executor = executors.get(account.executorId);
    if (executor?.orderStatus === undefined) return { view: viewOfRecord(record), queried: false };
    const status = await executor.orderStatus(account, order);
    const journal = journalOf(executorSession);
    const deltaQty = status.filledQty - record.filledQty;
    const deltaNotional = status.filledNotional - record.filledNotional;
    if (deltaQty > 0) {
      if (deltaNotional <= 0) throw new Error('order-fill-unpriced');
      const feeDelta = status.feeNotional === undefined ? 0 : status.feeNotional - record.feeNotional;
      await journal.append('transactions', {
        type: 'fill',
        fill: {
          clientOrderId: record.clientOrderId,
          ...(status.venueOrderId === undefined ? {} : { venueOrderId: status.venueOrderId }),
          accountId: account.id,
          instrumentId: order.instrumentId,
          side: order.side,
          qty: deltaQty,
          price: deltaNotional / deltaQty,
          notional: deltaNotional,
          ...(feeDelta > 0 ? { feeNotional: feeDelta } : {}),
          at: now(),
        },
      });
    }
    const filledQty = Math.max(record.filledQty, status.filledQty);
    /*
     * 交易所可能还报 PARTIALLY_FILLED，但数量已经到齐 —— 以数量为准，否则本地永远
     * 停在 partial，下一次同步会以为还有余额。
     */
    const terminal = record.qty > 0 && filledQty >= record.qty ? 'filled' : status.status;
    if (terminal === 'filled' || terminal === 'canceled' || terminal === 'expired' || terminal === 'rejected') {
      await journal.append('transactions', { type: 'order-closed', clientOrderId: record.clientOrderId, resolution: terminal });
      /*
       * 保护单成交/失效后，**本地那条保护单记录也要跟着走**。
       *
       * 2026-11-05 05:48 实测：CL 的交易所侧止损成交、仓位平掉、
       * `trade.open_orders` 也空了 —— 而 `protective.list` 仍然报 "armed"。
       * 那张单在交易所上早就不存在了。**本地看不出来的不一致，正是 11-01 那个
       * 幽灵挂单的同一类问题**，只是这次发生在保护单上。
       *
       * 判据用 clientOrderId：保护单下单时把这个 id 同时用作本地与交易所的
       * 委托编号（见 `venueClientOrderId`），所以能一对一找到。
       */
      for (const order of protective.list(executorSession.id)) {
        if (order.clientOrderId !== record.clientOrderId) continue;
        if (order.status !== 'armed' && order.status !== 'triggered') continue;
        // 保护单的状态集合只有 armed / triggered / cancelled / failed —— 成交记作 triggered。
        protective.mark(order.id, terminal === 'filled' ? 'triggered' : 'cancelled', {});
      }
      await saveProtective(executorSession.id);
    }
    return {
      queried: true,
      view: {
        clientOrderId: record.clientOrderId,
        instrumentId: order.instrumentId,
        side: order.side,
        qty: record.qty,
        price: order.price,
        filledQty,
        status: terminal,
        ...(status.venueOrderId === undefined ? {} : { venueOrderId: status.venueOrderId }),
      },
    };
  }

  /**
   * 交易所是否**明确**答"这张单不存在"。
   *
   * 只认 `-2013`（Order does not exist）与它的原话。**不要**把网络错误、
   * 限流、`-1021` 时间戳、认证失败算进来 —— 那些是"没问到"，不是"没有"。
   */
  function isOrderAbsent(message: string): boolean {
    return message.includes('-2013') || /order does not exist/i.test(message);
  }

  /** paper Executor Session 的账户列表。 */
  function paperAccountsOfExecutorSession(executorSession: ExecutorSession): readonly PaperAccountSpec[] {
    return executorSession.execution.kind === 'paper' ? executorSession.execution.accounts : [];
  }

  /** 实盘类 Executor Session 的主账户 id；多市场 paper 取第一个。 */
  function accountIdOf(executorSession: ExecutorSession): string | undefined {
    if (executorSession.execution.kind === 'backtest') return undefined;
    if (executorSession.execution.kind === 'paper') {
      return executorSession.execution.accounts[0]?.accountId;
    }
    return executorSession.execution.accountId;
  }

  function accountIdsOf(executorSession: ExecutorSession): readonly string[] {
    if (executorSession.execution.kind === 'backtest') return [];
    if (executorSession.execution.kind === 'paper') return executorSession.execution.accounts.map((account) => account.accountId);
    return [executorSession.execution.accountId];
  }

  /**
   * paper Executor Session 自带账户：执行器、起始资金、杠杆随 Executor Session 落盘，**不写 accounts.json**。
   * 多市场时每个 spec 一本账。
   */
  function paperAccountOfSpec(executorSession: ExecutorSession, spec: PaperAccountSpec): TradingAccount {
    return {
      id: spec.accountId,
      label: spec.label ?? executorSession.name,
      executorId: spec.executorId,
      mode: 'paper',
      balance: spec.initialCash,
      defaultRiskRuleId: executorSession.riskRuleId,
      createdAt: executorSession.createdAt,
      updatedAt: executorSession.createdAt,
      ...(spec.leverage === undefined ? {} : { leverage: spec.leverage }),
    };
  }

  function paperAccountOfExecutorSession(executorSession: ExecutorSession, accountId?: string): TradingAccount | undefined {
    const specs = paperAccountsOfExecutorSession(executorSession);
    const spec = accountId === undefined ? specs[0] : specs.find((item) => item.accountId === accountId);
    return spec === undefined ? undefined : paperAccountOfSpec(executorSession, spec);
  }

  async function accountById(accountId: string): Promise<TradingAccount | undefined> {
    for (const executorSession of executorSessions.values()) {
      const synthesized = paperAccountOfExecutorSession(executorSession, accountId);
      if (synthesized !== undefined) return synthesized;
    }
    return (await accounts.read()).items.find((item) => item.id === accountId);
  }

  /** 一条 Executor Session 的全部当前账户（paper 多本账；实盘只有一本）。 */
  async function accountsOfExecutorSession(executorSession: ExecutorSession): Promise<readonly TradingAccount[]> {
    if (executorSession.execution.kind === 'backtest') return [];
    if (executorSession.execution.kind === 'paper') {
      return paperAccountsOfExecutorSession(executorSession).map((spec) => paperAccountOfSpec(executorSession, spec));
    }
    const account = await accountById(executorSession.execution.accountId);
    return account === undefined ? [] : [account];
  }

  function executorSessionOrThrow(executorSessionId: string): ExecutorSession {
    const executorSession = executorSessions.get(executorSessionId);
    if (executorSession === undefined) throw new Error('session-not-found');
    return executorSession;
  }

  /**
   * Executor Session 级审计：写进这条 Executor Session 自己的 `audit.jsonl`。
   *
   * 工作区级 `audit.jsonl` 只留账户/策略/密钥这类不属于任何 Executor Session 的事件；
   * `readAudit` 读取时把两边合起来，所以 inbox 仍是一份完整轨迹。
   */
  function auditExecutorSession(executorSessionId: string, record: Record<string, unknown>): Promise<void> {
    const executorSession = executorSessions.get(executorSessionId);
    if (executorSession === undefined) return Promise.resolve();
    return journalOf(executorSession).append('audit', record).then(() => undefined);
  }

  /**
   * 一个 paper 账户的「当前账本」：优先未停止的 Executor Session，都停了就用最近创建的那条。
   *
   * paper 账本按 Executor Session 存，而账户页/组合读的是账户现状。同一账户一次只能有一条
   * 未停止的 Executor Session（`session-active` 约束），它就是活动账本；全部停止后仍显示最后一条，
   * 是为了让「停掉之后还持着仓」在删账户/看组合时依然可见。
   */
  function paperExecutorSessionOf(accountId: string): ExecutorSession | undefined {
    let latest: ExecutorSession | undefined;
    for (const executorSession of executorSessions.values()) {
      if (executorSession.execution.kind !== 'paper') continue;
      if (!accountIdsOf(executorSession).includes(accountId)) continue;
      if (executorSession.status !== 'stopped') return executorSession;
      if (latest === undefined || executorSession.createdAt > latest.createdAt) latest = executorSession;
    }
    return latest;
  }

  /**
   * paper 账户的账本是否由执行器自己持有。
   *
   * 实现 `snapshot` 的 paper 执行器（插件提供的模拟盘）把现金/持仓/资金费留在
   * 自己那边；核心那张按 Executor Session 记的内存纸面账只服务没有执行器状态的旧路径。
   * 两者并存会让 checkpoint 里出现一份和账户页不一致的「另一本账」。
   */
  function paperExecutorOf(account: TradingAccount | undefined): TradingExecutor | undefined {
    if (account === undefined || account.mode !== 'paper') return undefined;
    const executor = executors.get(account.executorId);
    return executor?.readState !== undefined || executor?.snapshot !== undefined ? executor : undefined;
  }

  /**
   * paper Executor Session 的当前状态，写进 checkpoint.json。
   *
   * `state` 是**现在**（现金 / 持仓 / 总市值 / 权益），CSV 里是**历史**。markPrice
   * 取最近一次行情观测；没有观测时退回开仓均价 —— 重启后账户页不必先等行情才能
   * 画出持仓。非 paper Executor Session 返回 undefined：外部账户的状态只能问交易所。
   */
  function paperStateOf(executorSession: ExecutorSession): Record<string, unknown> | undefined {
    /*
     * 账本归执行器持有时，核心只负责把它的不透明状态写进 Executor Session 目录的
     * checkpoint.json —— 现金/持仓/资金费游标都在执行器算，核心不解释。
     */
    const specs = paperAccountsOfExecutorSession(executorSession);
    if (specs.length > 0) {
      const accounts: Array<{ accountId: string; state: Record<string, unknown> }> = [];
      for (const spec of specs) {
        const owner = paperExecutors.get(spec.accountId);
        const state = owner?.readState?.(executorSession.id);
        if (state === undefined) continue;
        const record = typeof state === 'object' && state !== null && !Array.isArray(state)
          ? state as Record<string, unknown>
          : { value: state };
        accounts.push({ accountId: spec.accountId, state: record });
      }
      if (accounts.length > 0) return { accounts, asOf: now() };
    }
    return undefined;
  }

  /**
   * 建一条 Executor Session 的公共落盘路径：实体 + journal 目录 + README + result.json + checkpoint。
   *
   * 执行目标是 tagged union：回测没有账户、不占执行器，所以它可以在任何实盘 Executor Session
   * 运行期间再跑；paper/testnet/live 要求账户存在，且同一账户一次只能有一条未停止
   * 的 Executor Session（单账本约束，见 18 §8，不是领域规则）。
   */
  async function createExecutorSessionWith(input: CreateExecutorSessionInput, seed: ExecutorSessionSeed): Promise<ExecutorSession> {
    const requested = input.execution;
    const executorSessionId = `es_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    /*
     * slug 必须在第一个 await 之前订下来：先读 accounts/strategies 再查重，两个并发
     * 请求会同时通过检查，然后写同一个目录。预留失败要释放，否则一次校验失败会
     * 把这个 slug 永久占住。
     */
    const slug = input.slug ?? slugOf(input.name);
    const releaseSlug = reserveSlug(input.strategyId, slug);
    /*
     * 落盘是分步的（appendix journal → result → checkpoint）。中途失败时整个目录都要
     * 清掉：否则下一次同名创建会读到上一轮残留的 transactions，绩效和成交数就对不上了。
     */
    let executorSessionDir: string | undefined;
    try {
      const strategySnapshot = await strategies.read();
      const strategy = strategySnapshot.items.find((item) => item.id === input.strategyId);
      if (strategy === undefined) throw new Error('strategy-not-found');
      /*
       * paper 没有全局账户：每条 Executor Session 就地生成自己的纸面账户（`paper:<executorSessionId>`），
       * 账户列表按 mode 过滤掉它。testnet/live 仍然绑定既有账户。
       */
      let execution: ExecutorSessionExecution;
      let account: TradingAccount | undefined;
      if (requested.kind === 'paper' && !('accountId' in requested)) {
        const paperRequest = requested as {
          accounts?: readonly { accountId?: string; executorId: string; initialCash: number; leverage?: number }[];
          executorId?: string;
          initialCash?: number;
          leverage?: number;
        };
        const inputs = paperRequest.accounts
          ?? (paperRequest.executorId === undefined || paperRequest.initialCash === undefined
            ? []
            : [{ executorId: paperRequest.executorId, initialCash: paperRequest.initialCash, ...(paperRequest.leverage === undefined ? {} : { leverage: paperRequest.leverage }) }]);
        if (inputs.length === 0) throw new Error('accounts-required');
        const defaultRiskRuleId = input.riskRuleId ?? strategy.riskRuleId ?? 'full-access';
        const createdAt = now();
        const seen = new Set<string>();
        const specs: PaperAccountSpec[] = [];
        for (const [index, item] of inputs.entries()) {
          const candidate = executors.get(item.executorId);
          if (candidate === undefined) throw new Error(`executor-missing: ${item.executorId}`);
          if (!candidate.modes.includes('paper')) throw new Error(`mode-unsupported: ${item.executorId}`);
          if (seen.has(item.executorId)) throw new Error(`duplicate-paper-executor: ${item.executorId}`);
          seen.add(item.executorId);
          const base = item.executorId.split(':').slice(2).join('-') || String(index + 1);
          let suffix = base;
          let n = 2;
          while (seen.has(`id:${suffix}`)) suffix = `${base}-${n++}`;
          seen.add(`id:${suffix}`);
          specs.push({
            accountId: item.accountId ?? `paper:${executorSessionId}:${suffix}`,
            executorId: item.executorId,
            initialCash: item.initialCash,
            ...(item.leverage === undefined ? {} : { leverage: item.leverage }),
            label: `${input.name} · ${suffix}`,
          });
        }
        execution = { kind: 'paper', accounts: specs };
        const primary = specs[0]!;
        account = {
          id: primary.accountId,
          label: input.name,
          executorId: primary.executorId,
          mode: 'paper',
          balance: primary.initialCash,
          defaultRiskRuleId,
          createdAt,
          updatedAt: createdAt,
          ...(primary.leverage === undefined ? {} : { leverage: primary.leverage }),
        };
      } else {
        const target = requested as ExecutorSessionExecution;
        execution = target;
        if (target.kind === 'paper') throw new Error('paper-requires-accounts');
        account = target.kind === 'backtest' ? undefined : await accountById(target.accountId);
      }
      if (execution.kind !== 'backtest' && account === undefined) throw new Error('account-not-found');
      /*
       * 执行目标的 kind 必须与账户模式一致：否则「live 的 Executor Session」可以挂在一个 paper
       * 账户上，而启动/订单门读 execution.kind、执行器读 account.mode，两边会各说各话。
       */
      if (account !== undefined && execution.kind !== account.mode) throw new Error('mode-mismatch');
      if (account !== undefined) {
        for (const executorSession of executorSessions.values()) {
          if (accountIdOf(executorSession) === account.id && executorSession.status !== 'stopped') throw new Error('session-active');
        }
      }
      for (const executorSession of executorSessions.values()) {
        if (executorSession.strategyId === strategy.id && executorSession.slug === slug) throw new Error('slug-taken');
      }
      /*
       * 风控规则的优先级：调用方显式 → **策略自己的配置** → 账户默认。
       *
       * 策略那一档不能省：用户把策略配成 human-approval 之后，建 Executor Session 若不显式带
       * riskRuleId 就会落回账户默认，可能一声不响地绕过人类审批。
       */
      const riskRuleId = input.riskRuleId ?? strategy.riskRuleId ?? account?.defaultRiskRuleId ?? 'human-approval';
      if (!riskRules.list().some((rule) => rule.id === riskRuleId)) throw new Error('risk-rule-missing');
      const riskRuleConfig = input.riskRuleConfig ?? strategy.riskRuleConfig ?? DEFAULT_RISK_RULE_CONFIG;
      const providerId = input.sourceId ?? strategy.sourceIds?.[0];
      const parsed = parseExecutorSession({
        id: executorSessionId,
        slug,
        name: input.name,
        strategyId: strategy.id,
        execution,
        sessionId: input.sessionId ?? '',
        status: seed.status,
        riskRuleId,
        // 快照是创建时生效的那一份：硬上限和审批配置都冻结在这里，不再从账户合并。
        riskRuleConfigSnapshot: riskRuleConfig,
        createdAt: now(),
        ...(seed.stoppedAt === undefined ? {} : { stoppedAt: seed.stoppedAt }),
        ...(providerId === undefined ? {} : { provenance: { providerId } }),
      });
      if (!parsed.ok) throw new Error(parsed.message);
      const executorSession = parsed.value;
      executorSessionDir = sessionDirOf(strategy.slug, executorSession.slug);
      paths.set(executorSession.id, executorSessionDir);
      const journal = journalOf(executorSession);
      await journal.initialize();
      // journal 先写：result 与 checkpoint 一旦可见，里面的绩效和成交数就必须已经对得上。
      if (seed.recordTransactions !== undefined) await seed.recordTransactions(executorSession);
      const lastTransactionSeq = await journal.lastSeq('transactions');
      /*
       * 创建时就先把「这次 Executor Session 的初始资金」定下来:live/testnet 读账户真实权益,
       * paper 用配置的起始现金,回测用启动器里填的 initialCash。启动时还会再确认
       * 一次(见 startExecutorSession)—— 创建与真正开始之间账户余额可能已经变了。
       */
      const paperSpecs = execution.kind === 'paper' ? paperAccountsOfExecutorSession(executorSession) : [];
      const startingEquity = execution.kind === 'backtest'
        ? execution.initialCash
        : execution.kind === 'paper' && paperSpecs.length > 0
          ? paperSpecs.reduce((sum, spec) => sum + spec.initialCash, 0)
          : account === undefined ? 0 : await startingEquityFor(executorSession, account);
      await journal.replaceSnapshot('result.json', seed.resultOf === undefined ? emptyResult(executorSession, startingEquity) : seed.resultOf(executorSession, startingEquity, lastTransactionSeq));
      await store.replace(`${pathOf(executorSession)}/README.md`, readmeOf(executorSession));
      // paper 的每个市场账户各自一本账；执行器自己持有时核心不再建第二本。
      let paperOwnerCount = 0;
      if (execution.kind === 'paper' && paperSpecs.length === 0 && account !== undefined) {
        const owner = paperExecutorOf(account);
        if (owner !== undefined) {
          paperOwnerCount += 1;
          paperExecutors.set(account.id, owner);
          if (owner.snapshotExecutorSession !== undefined) await owner.snapshotExecutorSession(account, executorSession.id).catch(() => undefined);
        }
      }
      if (execution.kind === 'paper') {
        for (const spec of paperSpecs) {
          const target = paperAccountOfSpec(executorSession, spec);
          const owner = paperExecutorOf(target);
          if (owner === undefined) continue;
          paperOwnerCount += 1;
          paperExecutors.set(target.id, owner);
          if (owner.snapshotExecutorSession !== undefined) await owner.snapshotExecutorSession(target, executorSession.id).catch(() => undefined);
        }
      }
      await journal.append('audit', { type: 'session.created', executorSessionId: executorSession.id, book: account?.id ?? `sim:${executorSession.id}` });
      await journal.log(`session.created executorSession=${executorSession.id} book=${account?.id ?? `sim:${executorSession.id}`}`);
      // checkpoint 的 lastSeq 必须是真的 seq：它同时是「恢复时从哪继续」的依据。
      await save(executorSession, {
        events: await journal.lastSeq('events'),
        transactions: lastTransactionSeq,
        positions: await journal.lastSeq('positions'),
        audit: await journal.lastSeq('audit'),
      });
      executorSessions.set(executorSession.id, executorSession);
      return executorSession;
    } catch (error) {
      // 清理是旁路：删不掉也不能掩盖原始失败。
      if (executorSessionId !== undefined) {
        paths.delete(executorSessionId);
        journals.delete(executorSessionId);
        // paper 的内存账本也一起撤掉；目录已删，不能留下一条没有 Executor Session 的账。
        for (const key of [...paperExecutors.keys()]) if (key.startsWith(`paper:${executorSessionId}`)) paperExecutors.delete(key);
      }
      if (executorSessionDir !== undefined) {
        // 清理是旁路：目录可能已经不在，删不掉也不能掩盖原始失败。
        await store.removeTree(executorSessionDir).catch(() => undefined);
      }
      throw error;
    } finally {
      releaseSlug();
    }
  }

  /*
   * ── host 侧账户采样 ────────────────────────────────────────────────
   *
   * `position.csv` / `result.json` 的唯一生产者是 `refreshResult`。从前它只由
   * 行情 tick（`observePrice`，进而 market-watch 或浏览器推送）驱动 ——
   * 于是**没人推行情的时候台账就不动**。
   *
   * 2026-11-04 实测：交易所报 cash 12.089，`position.csv` 记 10.410，
   * 而 agent 口头报的 8.400 是更早一次采样的残影。**三份数都不一致，
   * 谁都没错，只是没人去写。**
   *
   * 所以采样改由宿主自己定时驱动：不看浏览器、不看行情订阅、不看图表是否打开。
   * 间隔取 60s：这是给台账用的，不是为了画曲线，秒级没有意义。
   */
  let sampler: ReturnType<typeof setInterval> | undefined;
  let samplerIntervalMs = 0;
  let samplerRunning = false;
  let samplerLastAt: number | undefined;
  let samplerLastOk: boolean | undefined;
  let samplerLastError: string | undefined;
  async function sampleAccounts(): Promise<void> {
    let failures = 0;
    let firstError: string | undefined;
    try {
      for (const executorSession of executorSessions.values()) {
        if (executorSession.status !== 'running') continue;
        const accountId = accountIdOf(executorSession);
        if (accountId === undefined) continue;
        const account = await accountById(accountId);
        if (account === undefined) continue;
        try {
          await refreshResult(executorSession, account);
        } catch (error) {
          failures += 1;
          firstError ??= error instanceof Error ? error.message : String(error);
          warn(`定时采样 ${executorSession.id} 失败:${String(error)}`);
        }
      }
    } catch (error) {
      failures += 1;
      firstError ??= error instanceof Error ? error.message : String(error);
      warn(`定时采样失败:${String(error)}`);
    } finally {
      samplerLastAt = now();
      samplerLastOk = failures === 0;
      samplerLastError = firstError;
    }
  }
  /*
   * ── 账户私有推送 ────────────────────────────────────────────────────
   *
   * 定时采样（上面那个）只能**定期**发现变化；用户数据流是**推**的 ——
   * 别人在远程下的单、交易所侧的止损触发、入金出金，都会立刻到。
   *
   * 收到事件后我们不试图在推送里解析成交明细，只做一件事：**去拉一次最新状态**。
   * 那保证 `transaction.csv` 仍是唯一权威，不会多出第二份订单账本。
   */
  const accountWatchers = new Map<string, () => void>();
  function stopWatch(accountId: string): void {
    const stop = accountWatchers.get(accountId);
    if (stop === undefined) return;
    accountWatchers.delete(accountId);
    try { stop(); } catch { /* 已经断了 */ }
  }
  async function watchAccount(account: TradingAccount): Promise<void> {
    if (accountWatchers.has(account.id)) return;
    const executor = executors.get(account.executorId);
    if (executor?.watch === undefined) return;
    try {
      const stop = executor.watch(account, (event) => {
        void (async () => {
          /*
           * 事件只当「有东西变了」的信号：拉最新状态、写台账、按需同步那一张单。
           * 顺序很重要 —— 先写台账（这样 `position.csv` 立刻反映交易所），
           * 再同步订单（它可能再写一条 fill）。反过来会让台账短暂落后于成交。
           */
          for (const executorSession of executorSessions.values()) {
            if (executorSession.status !== 'running' || accountIdOf(executorSession) !== account.id) continue;
            try {
              await refreshResult(executorSession, account);
            } catch (error) {
              warn(`推送后采样 ${executorSession.id} 失败:${String(error)}`);
            }
            if (event.kind !== 'order' || event.clientOrderId === undefined) continue;
            try {
              await syncRecord(executorSession, (await orderStateOf(executorSession)).get(event.clientOrderId)!)
                .then(async (result) => {
                  if (result.queried) await refreshResult(executorSession, account);
                });
            } catch {
              /* 这张单不属于这条 Executor Session，或交易所还没认它 —— 下一轮采样会覆盖 */
            }
          }
        })();
      });
      if (accountWatchers.has(account.id)) {
        // 并发进入：保留先注册的那个。
        try { stop(); } catch { /* 忽略 */ }
        return;
      }
      accountWatchers.set(account.id, stop);
    } catch {
      /* 订阅失败不该挡住对账：采样仍在跑。 */
    }
  }

  function startSampler(): void {
    /*
     * 采样是"定期发现"，推送是"立刻知道" —— 两者互相独立，不能同开同关。
     *
     * （我第一版把订阅写在 `if (!(interval > 0)) return;` 之后，于是
     * `sampleIntervalMs: 0` 连推送一起关掉了 —— 测试当场抓到。）
     */
    void (async () => {
      try {
        const snapshot = await accounts.read();
        for (const account of snapshot.items) {
          if (account.mode === 'paper') continue;
          await watchAccount(account);
        }
      } catch (error) {
        warn(`订阅账户推送失败:${String(error)}`);
      }
    })();
    const interval = options.sampleIntervalMs ?? 60_000;
    if (!(interval > 0)) return;
    samplerIntervalMs = interval;
    samplerRunning = true;
    // 先立刻采一次：重启后第一件事就是让台账追上交易所。
    void sampleAccounts();
    sampler = setInterval(() => { void sampleAccounts(); }, interval);
    /*
     * 别让这个定时器把 Node 进程钉住（测试与 CLI 都会受益）。
     * 只在真的 Node Timeout 上调用：vitest 的假定时器对象没有 unref，
     * 而 `?.()` 挡不住"存在但是坏的"那种实现 —— 所以显式判类型再调。
     */
    try {
      const handle = sampler as unknown as { unref?: () => void };
      if (typeof handle.unref === 'function') handle.unref();
    } catch {
      /* 假定时器：跳过 unref，调度照常。 */
    }
  }

  /**
   * paper 条件单的触发判定。
   *
   * 交易所侧条件单由交易所托管；paper 没有交易所，只能由宿主按行情 tick 判断。
   * 这里刻意只实现 stop / take-profit / trailing 三种触发语义，成交仍交给 provider
   * 的 paper 执行器（现金、持仓、手续费都在它那里算）。
   */
  function paperConditionalTriggered(state: PaperConditional, price: number): boolean {
    const intent = state.intent;
    if (intent.trailingStop !== undefined) {
      const activation = intent.trailingStop.activationPrice;
      if (activation !== undefined && state.activated !== true) {
        const reaches = intent.side === 'sell' ? price >= activation : price <= activation;
        if (!reaches) return false;
        state.activated = true;
      }
      const extreme = state.extreme;
      if (extreme === undefined) return false;
      if (intent.side === 'sell') {
        state.extreme = Math.max(extreme, price);
        return price <= state.extreme * (1 - intent.trailingStop.percent / 100);
      }
      state.extreme = Math.min(extreme, price);
      return price >= state.extreme * (1 + intent.trailingStop.percent / 100);
    }
    const trigger = intent.stopPrice;
    if (trigger === undefined) return false;
    const takeProfit = intent.stopKind === 'take-profit';
    return intent.side === 'buy'
      ? (takeProfit ? price <= trigger : price >= trigger)
      : (takeProfit ? price >= trigger : price <= trigger);
  }

  function paperConditionalMap(executorSessionId: string): Map<string, PaperConditional> {
    let map = paperConditionals.get(executorSessionId);
    if (map === undefined) {
      map = new Map();
      paperConditionals.set(executorSessionId, map);
    }
    return map;
  }

  /** paper 条件单在 gate/executor 适配器里的受理形状；不成交，只登记触发。 */
  function paperConditionalResting(intent: OrderIntent, account: TradingAccount): RestingOrder | undefined {
    if (account.mode !== 'paper') return undefined;
    const entryType = orderEntryTypeOf(intent);
    if (!PAPER_CONDITIONAL_TYPES.has(entryType)) return undefined;
    const resting: RestingOrder = {
      resting: true,
      clientOrderId: intent.clientOrderId,
      accountId: intent.accountId,
      instrumentId: intent.instrumentId,
      side: intent.side,
      type: intent.type,
      entryType: entryType as RestingOrder['entryType'],
      qty: intent.qty,
      price: intent.type === 'limit' ? intent.limitPrice : (intent.stopPrice ?? (intent.trailingStop?.activationPrice ?? intent.referencePrice)),
      ...(intent.stopPrice === undefined ? {} : { triggerPrice: intent.stopPrice }),
      ...(intent.timeInForce === undefined ? {} : { timeInForce: intent.timeInForce }),
      ...(intent.postOnly === true ? { postOnly: true } : {}),
      ...(intent.trailingStop === undefined ? {} : { trailingStop: intent.trailingStop }),
      filledQty: 0,
      createdAt: now(),
    };
    paperConditionalMap(intent.executorSessionId).set(intent.clientOrderId, {
      executorSessionId: intent.executorSessionId,
      clientOrderId: intent.clientOrderId,
      accountId: intent.accountId,
      instrumentId: intent.instrumentId,
      intent,
      ...(intent.trailingStop === undefined ? {} : {
        extreme: intent.trailingStop.activationPrice ?? (intent.type === 'market' ? intent.referencePrice : undefined),
        activated: intent.trailingStop.activationPrice === undefined,
      }),
    });
    return resting;
  }

  function paperConditionalCancel(executorSessionId: string, clientOrderId: string): boolean {
    const map = paperConditionals.get(executorSessionId);
    return map?.delete(clientOrderId) === true;
  }

  /** 重启后从 journal 的 open 条件单恢复触发表。 */
  async function hydratePaperConditionals(executorSession: ExecutorSession): Promise<void> {
    if (executorSession.execution.kind !== 'paper') return;
    const records = reduceOrderState((await journalOf(executorSession).read('transactions')).records);
    const map = paperConditionalMap(executorSession.id);
    for (const record of records.values()) {
      if (record.status !== 'resting' && record.status !== 'partial') continue;
      const order = record.resting;
      if (order?.entryType === undefined || !PAPER_CONDITIONAL_TYPES.has(order.entryType)) continue;
      const intent = record.intent;
      if (intent === undefined || intent.type === undefined) continue;
      map.set(record.clientOrderId, {
        executorSessionId: executorSession.id,
        clientOrderId: record.clientOrderId,
        accountId: record.accountId ?? intent.accountId,
        instrumentId: record.instrumentId ?? intent.instrumentId,
        intent,
        extreme: intent.trailingStop === undefined
          ? undefined
          : (intent.trailingStop.activationPrice ?? (intent.type === 'market' ? intent.referencePrice : undefined)),
        activated: intent.trailingStop?.activationPrice === undefined ? true : false,
      });
    }
  }

  /** 行情 tick 驱动 paper 条件单；成交仍由 provider 的 paper 执行器落账。 */
  async function triggerPaperConditionals(input: PriceObservation): Promise<void> {
    for (const [executorSessionId, map] of paperConditionals) {
      const executorSession = executorSessions.get(executorSessionId);
      if (executorSession === undefined || executorSession.status !== 'running') continue;
      for (const state of [...map.values()]) {
        if (!sameInstrument(state.instrumentId, input.instrumentId)) continue;
        if (!paperConditionalTriggered(state, input.price)) continue;
        map.delete(state.clientOrderId);
        const account = await accountById(state.accountId);
        const executor = account === undefined ? undefined : executors.get(account.executorId);
        if (account === undefined || executor === undefined) continue;
        if (killSwitches.has(executorSession.id) || executorSession.killSwitch === true) {
          await journalOf(executorSession).append('transactions', {
            type: 'order-closed', clientOrderId: state.clientOrderId, resolution: 'rejected',
          });
          await auditExecutorSession(executorSession.id, { type: 'paper.conditional.kill-switch', clientOrderId: state.clientOrderId });
          continue;
        }
        const intent = state.intent;
        const plain: OrderIntent = intent.type === 'limit'
          ? {
            clientOrderId: intent.clientOrderId, executorSessionId: intent.executorSessionId, accountId: intent.accountId,
            instrumentId: intent.instrumentId, side: intent.side, qty: intent.qty, basis: intent.basis,
            type: 'limit', limitPrice: intent.limitPrice,
            ...(intent.reduceOnly === true ? { reduceOnly: true } : {}),
            ...(intent.leverage === undefined ? {} : { leverage: intent.leverage }),
          }
          : {
            clientOrderId: intent.clientOrderId, executorSessionId: intent.executorSessionId, accountId: intent.accountId,
            instrumentId: intent.instrumentId, side: intent.side, qty: intent.qty, basis: intent.basis,
            type: 'market', referencePrice: input.price,
            ...(intent.reduceOnly === true ? { reduceOnly: true } : {}),
            ...(intent.leverage === undefined ? {} : { leverage: intent.leverage }),
          };
        try {
          const raw = await executor.place(plain, account);
          const row = typeof raw === 'object' && raw !== null ? raw as Record<string, unknown> : {};
          if (row['resting'] === true) throw new Error('paper-conditional-not-filled');
          const qty = typeof row['qty'] === 'number' && Number.isFinite(row['qty']) ? row['qty'] : 0;
          const price = typeof row['price'] === 'number' && Number.isFinite(row['price']) ? row['price'] : 0;
          if (qty <= 0 || price <= 0) throw new Error('paper-conditional-not-filled');
          const at = input.at ?? now();
          const venueOrderId = typeof row['venueOrderId'] === 'string' ? row['venueOrderId'] : undefined;
          await journalOf(executorSession).append('transactions', {
            type: 'fill',
            fill: {
              clientOrderId: state.clientOrderId,
              accountId: account.id,
              instrumentId: intent.instrumentId,
              side: intent.side,
              qty,
              price,
              notional: typeof row['notional'] === 'number' ? row['notional'] : qty * price,
              ...(typeof row['feeNotional'] === 'number' ? { feeNotional: row['feeNotional'] } : {}),
              ...(venueOrderId === undefined ? {} : { venueOrderId }),
              at,
            },
          });
          // 新会话页读 JSONL 事件，而不是 legacy transactions；两边都写，避免挂单一直停在 ack。
          await journalOf(executorSession).append('events', {
            v: 2, type: 'order/filled',
            data: {
              clientOrderId: state.clientOrderId,
              orderId: venueOrderId ?? state.clientOrderId,
              ...(venueOrderId === undefined ? {} : { venueOrderId }),
              executorId: account.executorId,
              accountId: account.id,
              mode: 'paper',
              qty,
              price,
              filledQty: qty,
              instrument: intent.instrumentId,
              side: intent.side,
              orderType: orderEntryTypeOf(intent),
            },
          });
          await journalOf(executorSession).append('events', {
            v: 2, type: 'fill/fill',
            data: {
              fillId: `${state.clientOrderId}:${String(at)}`,
              orderId: venueOrderId ?? state.clientOrderId,
              executorId: account.executorId,
              accountId: account.id,
              mode: 'paper',
              qty,
              price,
              fee: typeof row['feeNotional'] === 'number' ? row['feeNotional'] : 0,
              source: 'session',
            },
          });
          await auditExecutorSession(executorSession.id, {
            type: 'paper.conditional.triggered', clientOrderId: state.clientOrderId, price: input.price,
          });
          await save(executorSession);
        } catch (error) {
          await journalOf(executorSession).append('transactions', {
            type: 'order-closed', clientOrderId: state.clientOrderId, resolution: 'rejected',
          });
          await auditExecutorSession(executorSession.id, {
            type: 'paper.conditional.failed', clientOrderId: state.clientOrderId,
            message: error instanceof Error ? error.message : String(error),
          });
          await save(executorSession);
        }
      }
    }
  }

  return {
    accounts,
    strategies,
    allocations,
    executors,

    async createAccount(account, baseRevision, credentials) {
      const result = await accounts.create(account, baseRevision);
      if (credentials !== undefined) {
        await writeAccountCredentials(result.value, credentials);
        await store.append('audit.jsonl', `${JSON.stringify({ type: 'account.credentials-updated', accountId: account.id, fields: Object.keys(credentials), at: now() })}\n`);
      }
      await store.append('audit.jsonl', `${JSON.stringify({ type: 'account.created', accountId: account.id, at: now() })}\n`);
      return result;
    },

    async createStrategy(strategy, baseRevision) {
      // 不允许把一条永远启动不了的规则引用落盘;插件可能在之后被卸载,
      // 那是 createExecutorSession/startExecutorSession 的第二次校验要回答的问题。
      if (strategy.riskRuleId !== undefined && !riskRules.list().some((rule) => rule.id === strategy.riskRuleId)) {
        throw new Error('risk-rule-missing');
      }
      const result = await strategies.create(strategy, baseRevision);
      try {
        await ensureStrategyDocument(store, result.value);
      } catch (error) {
        /*
         * 实体已经落盘,但策略目录建不出来(磁盘只读、路径被占成目录…)。此时调用方
         * 拿不到 created 的 revision,没法自己回滚,所以补偿必须发生在 host 里:
         * 删掉刚建的 Strategy,再把原始错误抛回去。补偿失败也不掩盖原始错误。
         */
        try {
          await strategies.remove(strategy.id, result.revision);
        } catch {
          // 已被并发删除/变成 stale:原始错误才是调用方需要看到的那个。
        }
        throw error;
      }
      // 审计是旁路:写不进去不该把一次成功的创建变成失败(同 approval 队列的做法)。
      try {
        await store.append('audit.jsonl', `${JSON.stringify({ type: 'strategy.created', strategyId: strategy.id, at: now() })}\n`);
      } catch {
        // 审计落盘失败不影响已经成立的 create。
      }
      return result;
    },
    riskRules,
    approvals,

    async removeStrategy(strategyId, baseRevision) {
      const snapshot = await strategies.read();
      const current = snapshot.items.find((item) => item.id === strategyId);
      if (current === undefined) throw new Error('strategy-not-found');
      // 与 collection store 同序:先报 stale,再报「还有 Executor Session」这种语义冲突。
      if (snapshot.revision !== baseRevision) throw new Error('stale-revision');
      for (const executorSession of executorSessions.values()) {
        if (executorSession.strategyId === strategyId) throw new Error('strategy-has-sessions');
      }
      const result = await strategies.remove(strategyId, baseRevision);
      /*
       * 创建 Strategy 时 ensureStrategyDocument 已经落了一份默认文档。实体删掉了
       * 却把文件留着,下一次同 slug 创建就会读到上一份正文。删文件失败不回滚删除:
       * 实体已经不在,报错只会让调用方以为删除失败。
       */
      for (const path of [strategyPath(current), `${strategyDirectory(current)}/signal.pine`, `${strategyDirectory(current)}/signal.json`]) {
        try {
          await store.remove(path);
        } catch {
          // 目录/文件可能还不存在;这里不阻止实体删除。
        }
      }
      // 删除已经成功;审计写不进去不能让调用方以为回滚失败(M2)。
      try {
        await store.append('audit.jsonl', `${JSON.stringify({ type: 'strategy.removed', strategyId, at: now() })}\n`);
      } catch {
        // 审计是旁路,不影响删除结果。
      }
      return result;
    },

    async readStrategyDocument(strategyId) {
      const snapshot = await strategies.read();
      const strategy = snapshot.items.find((item) => item.id === strategyId);
      if (strategy === undefined) throw new Error('strategy-not-found');
      return readStrategyDocument(store, strategy);
    },

    async writeStrategyDocument(strategyId, markdown) {
      const snapshot = await strategies.read();
      const strategy = snapshot.items.find((item) => item.id === strategyId);
      if (strategy === undefined) throw new Error('strategy-not-found');
      return writeStrategyDocument(store, strategy, markdown);
    },

    async listStrategyFiles(strategyId) {
      const snapshot = await strategies.read();
      const strategy = snapshot.items.find((item) => item.id === strategyId);
      if (strategy === undefined) throw new Error('strategy-not-found');
      return listStrategyFiles(store, strategy);
    },

    async readSignalScript(strategyId) {
      const snapshot = await strategies.read();
      const strategy = snapshot.items.find((item) => item.id === strategyId);
      if (strategy === undefined) throw new Error('strategy-not-found');
      return readSignalScript(store, strategy);
    },

    async writeSignalScript(strategyId, input) {
      const snapshot = await strategies.read();
      const strategy = snapshot.items.find((item) => item.id === strategyId);
      if (strategy === undefined) throw new Error('strategy-not-found');
      const written = await writeSignalScript(store, strategy, input);
      try {
        await store.append('audit.jsonl', `${JSON.stringify({ type: 'strategy.signal.set', strategyId, at: now() })}\n`);
      } catch {
        // 审计是旁路:脚本已经写成功,不该因为审计失败而回滚。
      }
      return written;
    },

    async removeSignalScript(strategyId) {
      const snapshot = await strategies.read();
      const strategy = snapshot.items.find((item) => item.id === strategyId);
      if (strategy === undefined) throw new Error('strategy-not-found');
      return removeSignalScript(store, strategy);
    },

    async createExecutorSession(input) {
      return await createExecutorSessionWith(input, { status: 'created' });
    },

    async createBacktestExecutorSession(input) {
      const { bars, result, ...base } = input;
      const at = now();
      const executorSession = await createExecutorSessionWith({
        ...base,
        execution: { kind: 'backtest', initialCash: input.initialCash, engineId: result.engineId },
      }, {
        status: 'stopped',
        stoppedAt: at,
        // 结果和 Executor Session 一起落盘：先建后写会让「Executor Session 已存在但没有绩效」成为一个可见状态。
        resultOf: (created, _startingEquity, lastTransactionSeq) => backtestResultOf(created, result, bars, at, lastTransactionSeq),
        /*
         * `result.json` 的 trades 只是聚合数字；Executor Session 页的 Trades/History 页签、策略列表
         * 与详情的成交数读的都是 transactions journal。把同一批成交也写进去，四处
         * 才是同一个答案。引擎结果不带订单 id，所以 clientOrderId 由序号决定；价格、
         * 数量、价格与费用逐字来自结果；`notional = qty × price` 是这两个字段的算术，
         * 不是推算。标的不编：只有调用方声明了 `instrumentId` 才写。
         *
         * 账本归属是 `sim:<executorSessionId>`：回测没有账户，这些成交永远不属于任何真实账户。
         */
        recordTransactions: async (created) => {
          const book = `sim:${created.id}`;
          for (const [index, trade] of result.trades.entries()) {
            const clientOrderId = `bt_${index + 1}`;
            await journalOf(created).append('transactions', {
              type: 'intent',
              backtest: true,
              intent: {
                clientOrderId,
                executorSessionId: created.id,
                accountId: book,
                side: trade.side,
                qty: trade.qty,
                basis: `backtest:${result.engineId}`,
                type: 'limit',
                limitPrice: trade.price,
                // 页签时刻优先读嵌套的 at：journal 顶层的 at 是落盘时刻，不是 K 线时刻。
                at: trade.time,
              },
            });
            await journalOf(created).append('transactions', {
              type: 'fill',
              backtest: true,
              fill: {
                clientOrderId,
                executorSessionId: created.id,
                accountId: book,
                // 引擎结果不带标的：只有调用方声明了 instrumentId 才写进去，不自造一个。
                ...(input.instrumentId === undefined ? {} : { instrumentId: input.instrumentId }),
                side: trade.side,
                qty: trade.qty,
                price: trade.price,
                notional: trade.qty * trade.price,
                feeNotional: trade.fee,
                at: trade.time,
              },
            });
          }
        },
      });
      return { executorSession, result };
    },

    async startExecutorSession(executorSessionId, approval, fallbackRiskRuleId, operator) {
      const executorSession = executorSessionOrThrow(executorSessionId);
      if (executorSession.status !== 'created') throw new Error('session-not-startable');
      const execution = executorSession.execution;
      if (execution.kind === 'backtest') throw new Error('session-backtest');
      const startRule = riskRules.list().find((rule) => rule.id === executorSession.riskRuleId);
      if (execution.kind === 'live' && startRule?.requiresHuman === false) {
        if (approval === undefined || approval === 'rejected') throw new Error('approval-rejected');
        if (approval === 'unavailable') throw new Error('approval-unavailable');
      }
      const sessionAccounts = await accountsOfExecutorSession(executorSession);
      const account = sessionAccounts[0];
      if (account === undefined) throw new Error('account-not-found');
      for (const current of sessionAccounts) {
        const executor = executors.get(current.executorId);
        if (executor === undefined) throw new Error('executor-missing');
        const idMode = modeOfExecutorId(executor.id);
        if (idMode !== undefined && idMode !== current.mode) throw new Error('mode-unsupported');
        if (!executor.modes.includes(current.mode)) throw new Error('mode-unsupported');
        if (current.mode !== 'paper' && executor.reconcile !== undefined) {
          const reconciled = await executor.reconcile(current);
          if (!reconciled.ok) throw new Error(`reconcile-failed: ${reconciled.message ?? 'venue mismatch'}`);
        }
      }
      const orderTypes = [...new Set(sessionAccounts.flatMap((current) => {
        const executor = executors.get(current.executorId);
        return executor?.orderTypes ?? (['limit'] as const);
      }))];
      const orderEntryTypes = [...new Set([
        ...sessionAccounts.flatMap((current) => {
          const executor = executors.get(current.executorId);
          const types = executor?.orderTypes ?? (['limit'] as const);
          return executor?.orderEntryTypes ?? [
            ...types,
            ...(types.includes('limit') ? ['stop-limit', 'take-profit-limit'] as const : []),
          ];
        }),
        ...(sessionAccounts.some((current) => current.mode === 'paper') ? ORDER_ENTRY_TYPES : []),
      ])];
      const timeInForces = [...new Set(sessionAccounts.flatMap((current) => {
        const executor = executors.get(current.executorId);
        return executor?.timeInForces ?? (['GTC'] as const);
      }))];
      const postOnly = sessionAccounts.length > 0 && sessionAccounts.every((current) => executors.get(current.executorId)?.postOnly === true);
      const boundExecutor = {
        orderTypes,
        orderEntryTypes,
        timeInForces,
        ...(postOnly ? { postOnly: true } : {}),
        place: async (intent: OrderIntent, target: TradingAccount) => {
          const resting = paperConditionalResting(intent, target);
          if (resting !== undefined) return resting;
          const executor = executors.get(target.executorId);
          if (executor === undefined) throw new Error('executor-missing');
          return await executor.place(intent, target);
        },
        cancel: async (_target: TradingAccount, clientOrderId: string) => paperConditionalCancel(executorSession.id, clientOrderId),
      };
      /*
       * 先解析再改状态:规则被卸载时,Executor Session 必须停在 created/paused。
       * 只有用户显式传来 fallback(界面弹窗确认降级)才改写 executorSession 的规则。
       */
      let rule = riskRules.list().find((item) => item.id === executorSession.riskRuleId);
      let fallback: string | undefined;
      if (rule === undefined && fallbackRiskRuleId !== undefined) {
        rule = riskRules.list().find((item) => item.id === fallbackRiskRuleId);
        if (rule === undefined) throw new Error('risk-rule-missing');
        fallback = fallbackRiskRuleId;
      }
      if (rule === undefined) throw new Error('risk-rule-missing');
      if (fallback !== undefined) {
        await auditExecutorSession(executorSession.id, { type: 'session.risk-rule-fallback', from: executorSession.riskRuleId, to: fallback });
      }
      /*
       * 谁发起 resume/start,谁就是操作者:进程重启后原来的会话 id 不再存在,
       * 不重新绑定的话这条 Executor Session 会永远停在「只有那个已消失的会话能操作」。
       */
      const next = replace(executorSession, 'running', {
        startedAt: executorSession.startedAt ?? now(),
        ...(fallback === undefined ? {} : { riskRuleId: fallback }),
        ...(operator === undefined || operator === '' ? {} : { sessionId: operator }),
      });
      executorSessions.set(next.id, next);
      const journal = journalOf(next);
      /*
       * 首次启动时重新确认初始资金:创建 Executor Session 与真正开始之间账户可能已入金/出金。
       * resume 不动它 —— 中途改基线会让同一段 PnL 前后不可比。
       */
      if (executorSession.status === 'created') {
        const startingEquity = await executorSessionStartingEquity(next, account);
        await journal.replaceSnapshot('result.json', emptyResult(next, startingEquity));
        /*
         * 创建 Executor Session 与真正开始之间账户可能已入金/出金：paper 的内存账本按重新
         * 确认过的本金重置一次（此时还没有任何成交）。账本归执行器持有时不重置：
         * 它的状态在插件那边，重置点由执行器自己决定。
         */
      }
      // checkpoint 要写重置后的 paper 状态，所以放在 created 分支之后。
      await save(next);
      const transactions = await journal.read('transactions');
      const orders = reduceOrderState(transactions.records);
      gates.set(next.id, createOrderGate({ rule, executor: boundExecutor, journal, now, orders }));
      await journalOf(next).log(`session.started executorSession=${next.id}`);
      await auditExecutorSession(next.id, { type: 'session.started' });
      return next;
    },

    async stopExecutorSession(executorSessionId) {
      const executorSession = executorSessionOrThrow(executorSessionId);
      /*
       * `created` 也接受：它会一直占着账户（createExecutorSession 的 session-active 检查
       * 按「未 stopped」判），不给它停止入口就等于把账户锁死。
       */
      if (executorSession.status !== 'running' && executorSession.status !== 'created') throw new Error('session-not-running');
      const next = replace(executorSession, 'stopped', { stoppedAt: now() });
      executorSessions.set(next.id, next);
      gates.delete(next.id);
      await save(next);
      await journalOf(next).log(`session.stopped executorSession=${next.id}`);
      await auditExecutorSession(next.id, { type: 'session.stopped' });
      return next;
    },

    async resolveUnknownOrder(executorSessionId, clientOrderId) {
      const executorSession = executorSessionOrThrow(executorSessionId);
      const gate = gates.get(executorSession.id);
      if (gate === undefined) throw new Error('session-not-running');
      if (!gate.resolveUnknown(clientOrderId)) throw new Error('unknown-not-found');
      const journal = journalOf(executorSession);
      await journal.append('transactions', { type: 'order-resolved', clientOrderId, resolution: 'not-filled' });
      await journal.append('audit', { type: 'order_resolved', clientOrderId, executorSessionId: executorSession.id });
      await auditExecutorSession(executorSession.id, { type: 'order.resolved', clientOrderId });
      return executorSession;
    },

    status(executorSessionId) {
      return executorSessionOrThrow(executorSessionId);
    },

    listExecutorSessions() {
      return [...executorSessions.values()];
    },

    paperAccounts() {
      const list: TradingAccount[] = [];
      for (const executorSession of executorSessions.values()) {
        for (const spec of paperAccountsOfExecutorSession(executorSession)) list.push(paperAccountOfSpec(executorSession, spec));
      }
      return list;
    },

    async placeOrder(input) {
      const executorSession = executorSessionOrThrow(input.executorSessionId);
      const gate = gates.get(executorSession.id);
      if (gate === undefined) return { ok: false, code: 'session-not-running', message: 'executor session is not running' };
      const strategySnapshot = await strategies.read();
      const strategy = strategySnapshot.items.find((item) => item.id === executorSession.strategyId);
      if (strategy === undefined) return { ok: false, code: 'strategy-not-found', message: 'strategy missing' };
      if (executorSession.sessionId !== '' && strategy.attachedSessionId !== executorSession.sessionId) {
        return { ok: false, code: 'strategy-unattached', message: 'attach the strategy to this session first' };
      }
      const execution = executorSession.execution;
      if (execution.kind === 'backtest') return { ok: false, code: 'session-backtest', message: 'backtest executor session does not trade' };
      if (!accountIdsOf(executorSession).includes(input.intent.accountId)) {
        return { ok: false, code: 'bad-args', message: 'intent account does not belong to this executor session' };
      }
      const account = await accountById(input.intent.accountId);
      if (account === undefined) return { ok: false, code: 'account-not-found', message: 'account missing' };
      const risk = await riskSnapshot(executorSession, account);
      /*
       * 杠杆在这里定：账户上的是**建议值**，策略的逐标的设置优先，再被策略自己的
       * maxLeverage 压住。执行器只负责最后一步（收敛到交易所该标的的档位）。
       */
      const resolvedLeverage = input.intent.leverage
        ?? leverageFor(strategy, input.intent.instrumentId, account.leverage);
      const intent = {
        ...input.intent,
        ...(resolvedLeverage === undefined ? {} : { leverage: resolvedLeverage }),
      };
      const gateInput = {
        account,
        executorSession,
        config: riskConfigOf(executorSession),
        intent,
        riskContext: {
          ...(input.approval === undefined ? {} : { approval: input.approval }),
          ...(input.approve === undefined ? {} : { approve: input.approve }),
        },
        exposure: risk.exposure,
        day: risk.day,
        ...(input.dryRun === undefined ? {} : { dryRun: input.dryRun }),
        killSwitch: killSwitches.has(executorSession.id) || executorSession.killSwitch === true || input.killSwitch === true,
      };
      const result = await gate.place(gateInput);
      if (input.dryRun !== true && result.ok) {
        // paper 的当前状态写回 checkpoint；CSV 只记历史。
        if (executorSession.execution.kind === 'paper') await save(executorSession);
        // 平掉最后一手之后,这条 Executor Session 还挂着的保护单已经没有保护对象了。
        await cancelProtectivesWhenFlat(executorSession, account, input.intent.instrumentId);
        /*
         * 只有真的成交才发 `order.fill`：`ok` 还包含「受理为挂单」(`order` 字段、
         * filledQty 0)。把挂单当成交叫醒人，下一条消息就会让 agent 去查一个不存在
         * 的持仓，然后再纠正一次 —— 一次下单换来两条自相矛盾的通知。
         */
        const filledQty = 'order' in result
          ? (result.order.filledQty ?? 0)
          : Number((result.fill as { filledQty?: number; qty?: number } | null)?.filledQty
            ?? (result.fill as { qty?: number } | null)?.qty
            ?? 0);
        if ('fill' in result || filledQty > 0) {
          await this.emitSignal({
            id: `sig_${randomUUID().replaceAll('-', '').slice(0, 12)}`, executorSessionId: executorSession.id,
            instrumentId: input.intent.instrumentId, kind: 'order.fill', at: now(),
            pointer: { fromSeq: 0, toSeq: 0 }, digest: `fill ${input.intent.clientOrderId}`,
            dedupeKey: `fill:${input.intent.clientOrderId}`, cooldownMs: 0, severity: 'attention',
          });
        }
      }
      if (input.dryRun !== true) await refreshResult(executorSession, account);
      if (input.dryRun !== true && !result.ok && result.code !== 'session-not-running') {
        await this.emitSignal({
          id: `sig_${randomUUID().replaceAll('-', '').slice(0, 12)}`, executorSessionId: executorSession.id,
          instrumentId: input.intent.instrumentId, kind: 'order.rejected', at: now(),
          pointer: { fromSeq: 0, toSeq: 0 }, digest: `rejected ${input.intent.clientOrderId}: ${result.code}`,
          /*
           * 按「原因」而不是按订单去重：一次故障（杠杆不对、模式不对、白名单没开）
           * 会让每一张重试单都失败，按 coid 去重等于每条都叫醒一次 —— 人看到的是
           * 一串一模一样的通知。同一个标的同一个码在窗口内只吵一次。
           */
          dedupeKey: `rejected:${executorSession.id}:${input.intent.instrumentId}:${result.code}`,
          cooldownMs: 120_000, severity: 'attention',
        });
      }
      return result;
    },

    readJournal(executorSessionId, kind, fromSeq, limit) {
      return journalOf(executorSessionOrThrow(executorSessionId)).read(kind, fromSeq, limit);
    },

    readSnapshot(executorSessionId, name) {
      return journalOf(executorSessionOrThrow(executorSessionId)).readSnapshot(name);
    },
    readPositionSnapshots(executorSessionId) {
      return journalOf(executorSessionOrThrow(executorSessionId)).readPositionSnapshots();
    },

    async read(executorSessionId) {
      return store.readText(`${pathOf(executorSessionOrThrow(executorSessionId))}/session.log`);
    },

    async listExecutorSessionFiles(executorSessionId) {
      return listExecutorSessionFilesIn({ store, dir: pathOf(executorSessionOrThrow(executorSessionId)) });
    },

    async summarizeExecutorSessions(ids) {
      const summaries: Record<string, ExecutorSessionSummary> = {};
      for (const id of ids) {
        const executorSession = executorSessions.get(id);
        if (executorSession === undefined) continue;
        const journal = journalOf(executorSession);
        const summary = await readExecutorSessionSummary({
          executorSession,
          now: now(),
          readResult: () => journal.readSnapshot('result.json'),
          readTransactions: async () => (await journal.read('transactions')).records,
        });
        if (summary !== undefined) summaries[executorSession.id] = summary;
      }
      return summaries;
    },

    async addTrigger(spec) {
      const executorSession = executorSessionOrThrow(spec.executorSessionId);
      const added = triggers.add(spec);
      await saveTriggers(executorSession);
      await auditExecutorSession(executorSession.id, { type: 'trigger.added', triggerId: added.id });
      return added;
    },

    async removeTrigger(id) {
      const spec = triggers.list().find((item) => item.id === id);
      const removed = triggers.remove(id);
      if (removed && spec !== undefined) {
        const executorSession = executorSessionOrThrow(spec.executorSessionId);
        await saveTriggers(executorSession);
        await auditExecutorSession(executorSession.id, { type: 'trigger.removed', triggerId: id });
      }
      return removed;
    },

    listTriggers(executorSessionId) {
      return triggers.list(executorSessionId);
    },

    listTriggerStates(executorSessionId) {
      return triggers.states(executorSessionId);
    },

    async updateAccount(accountId, patch, credentials) {
      const snapshot = await accounts.read();
      const current = await accountById(accountId);
      if (current === undefined) throw new Error('account-not-found');
      /*
       * paper 账户只由 Executor Session 创建时生成：普通账户不能改成 paper，也不能挂 paper
       * 执行器（那会造出一个「全局 paper 账户」）；per-Executor Session 账户也不允许被外部
       * 编辑——它属于那条 Executor Session，改了会让 checkpoint 与账户对不上。
       */
      if (current.mode === 'paper' && current.id.startsWith('paper:')) throw new Error('paper-account-internal');
      const wantsPaper = patch.mode === 'paper'
        || (typeof patch.executorId === 'string' && patch.executorId.startsWith('paper:'));
      if (wantsPaper) throw new Error('paper-account-removed');
      const parsed = parseAccount({ ...current, ...patch });
      if (!parsed.ok) throw new Error(`bad-args: ${parsed.message}`);
      const result = await accounts.update(accountId, patch, snapshot.revision);
      if (credentials !== undefined) {
        await writeAccountCredentials(result.value, credentials);
        await store.append('audit.jsonl', `${JSON.stringify({ type: 'account.credentials-updated', accountId, fields: Object.keys(credentials), at: now() })}\n`);
      }
      await store.append('audit.jsonl', `${JSON.stringify({ type: 'account.updated', accountId, fields: Object.keys(patch), at: now() })}\n`);
      return result;
    },

    async testAccount(accountId) {
      const snapshot = await accounts.read();
      const current = snapshot.items.find((item) => item.id === accountId);
      if (current === undefined) return { ok: false, code: 'account-not-found', message: 'account missing' };
      const executor = executors.get(current.executorId);
      if (executor === undefined) return { ok: false, code: 'executor-missing', message: `executor ${current.executorId} is not registered` };
      if (!executor.modes.includes(current.mode)) return { ok: false, code: 'mode-unsupported', message: `executor ${current.executorId} does not support ${current.mode}` };
      if (executor.probe === undefined) return { ok: false, code: 'probe-unsupported', message: `executor ${current.executorId} has no probe` };
      try {
        const result = await executor.probe(current);
        await accounts.update(accountId, { state: result.state }, snapshot.revision);
        await store.append('audit.jsonl', `${JSON.stringify({ type: 'account.tested', accountId, state: result.state, at: now() })}\n`);
        // degrade/read-only 的原因要跟结果一起回界面,否则用户只看到状态词。
        return { ok: true, state: result.state, ...(result.message === undefined ? {} : { message: result.message }) };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { ok: false, code: 'probe-failed', message };
      }
    },

    async removeAccount(accountId) {
      const snapshot = await accounts.read();
      const current = await accountById(accountId);
      if (current === undefined) throw new Error('account-not-found');
      // per-Executor Session 纸面账户是 Executor Session 的一部分：删账户会把它名下的 Executor Session 变成孤儿。
      if (current.mode === 'paper' && current.id.startsWith('paper:')) throw new Error('paper-account-internal');
      if ([...executorSessions.values()].some((executorSession) => accountIdOf(executorSession) === accountId && executorSession.status !== 'stopped')) {
        throw new Error('session-active');
      }
      let openPositions: readonly HoldingView[] = [];
      let unverified = false;
      try {
        openPositions = await positionsOfAccount(current);
      } catch {
        /*
         * 密钥坏了/交易所不可达时也不能把账户锁死在本地:用户需要能删掉一个
         * 配错的账户。删除只影响本地配置,交易所仓位不会消失;审计里记下这次
         * 删除是未经核对的。
         */
        unverified = true;
      }
      if (openPositions.length > 0) throw new Error('position-open');
      const result = await accounts.remove(accountId, snapshot.revision);
      // 账户没了，私有流也不该继续重连/续期；这是执行面按实例的生命周期。
      stopWatch(accountId);
      /*
       * 受管账户与它派生自的连接共用一条凭据记录：单删一张卡不能把连接还在用的
       * Key 删掉（连接移除时由适配器统一删）。手工账户才是「删账户 = 删凭据」。
       */
      if (current.connectionId === undefined) {
        try {
          await executors.get(current.executorId)?.credentials?.remove(credentialTargetOf(current));
        } catch (error) {
          // 账户已经从本地删掉；凭据删不掉只该留一行可读的告警，不能把账号「删一半」。
          warn(`删除账户 ${accountId} 的凭据失败:${String(error)}`);
        }
      }
      /*
       * 只清内存里的 paper 账本；Executor Session 目录里的 checkpoint 与 CSV 是历史，不跟着
       * 账户删。账户可以重建，但一次已发生的 Executor Session 不该被抹掉。
       */
      await store.append('audit.jsonl', `${JSON.stringify({ type: 'account.removed', accountId, unverified, at: now() })}\n`);
      return result;
    },

    async egressIp() {
      const fetchImpl: EgressFetch = options.egress === undefined
        ? (url, init) => fetch(url, init) as unknown as Promise<EgressResponse>
        : await options.egress();
      return await probeEgressIp(fetchImpl);
    },

    async readAudit(limit = 100) {
      /*
       * 审计分两级落盘：Executor Session 事件在各 Executor Session 的 `audit.jsonl`，工作区事件（账户/策略/
       * 密钥）在工作区根那一份。inbox 要的是一份完整轨迹，所以读的时候合并；
       * 单条 Executor Session 的审计坏了只丢它，不把整份轨迹变成空。
       */
      const entries: Array<Record<string, unknown>> = [];
      try {
        const text = await store.readText('audit.jsonl');
        for (const line of text.split('\n')) {
          if (line.trim() === '') continue;
          try {
            const value: unknown = JSON.parse(line);
            if (typeof value === 'object' && value !== null) entries.push(value as Record<string, unknown>);
          } catch {
            // 坏行只丢这一行；审计文件本来就是「只追加」的，没有整体失败的必要。
          }
        }
      } catch {
        // 没有工作区级审计不是错误：新工作区第一次打开时它还不存在。
      }
      for (const executorSession of executorSessions.values()) {
        try {
          entries.push(...(await journalOf(executorSession).read('audit')).records);
        } catch {
          // 单条 Executor Session 的审计不可读只丢它。
        }
      }
      const atOf = (entry: Record<string, unknown>): number =>
        typeof entry['at'] === 'number' && Number.isFinite(entry['at']) ? entry['at'] : 0;
      entries.sort((left, right) => atOf(left) - atOf(right));
      return limit <= 0 ? [] : entries.slice(-limit);
    },

    async attachStrategy(strategyId, sessionId) {
      const snapshot = await strategies.read();
      const current = snapshot.items.find((item) => item.id === strategyId);
      if (current === undefined) throw new Error('strategy-not-found');
      if (current.attachedSessionId !== undefined && current.attachedSessionId !== sessionId) {
        throw new StrategyInUseError(current.attachedSessionId);
      }
      const parsed = parseStrategy({ ...current, attachedSessionId: sessionId });
      if (!parsed.ok) throw new Error(`bad-args: ${parsed.message}`);
      const result = await strategies.update(strategyId, { attachedSessionId: sessionId }, snapshot.revision);
      await store.append('audit.jsonl', `${JSON.stringify({ type: 'strategy.attached', strategyId, sessionId, at: now() })}\n`);
      return result;
    },

    async detachStrategy(strategyId) {
      const snapshot = await strategies.read();
      const current = snapshot.items.find((item) => item.id === strategyId);
      if (current === undefined) throw new Error('strategy-not-found');
      const result = await strategies.update(strategyId, { attachedSessionId: undefined }, snapshot.revision);
      await store.append('audit.jsonl', `${JSON.stringify({ type: 'strategy.detached', strategyId, at: now() })}\n`);
      return result;
    },

    async setKillSwitch(executorSessionId, latched) {
      const executorSession = executorSessionOrThrow(executorSessionId);
      if (latched) killSwitches.add(executorSession.id);
      else killSwitches.delete(executorSession.id);
      const next = { ...executorSession, killSwitch: latched };
      executorSessions.set(executorSession.id, next);
      await save(next);
      await journalOf(executorSession).append('audit', { type: 'session.kill_switch', latched });
      await journalOf(executorSession).log(`kill_switch latched=${String(latched)}`);
    },

    async observePrice(input) {
      marks.set(input.instrumentId, input.price);
      const acks: AdmissionAck[] = [];
      if (Number.isFinite(input.price) && input.price > 0) {
        /*
         * 不再要求「先有一个 previous 才能判断」。
         *
         * 旧口径下第一笔报价只用来建基线、不参与判断 —— 于是「挂上保护单之后
         * WS 就断了」这种情形会让保护单一直等一个永远不来的穿越。2026-11-03 的
         * SOXL 多单正是这样静默失效的。现在每一笔报价都会就地对一遍触发价。
         */
        protectivePrevious.set(input.instrumentId, input.price);
        {
          for (const order of protective.list().filter((item) => item.status === 'armed' && sameInstrument(item.instrumentId, input.instrumentId))) {
            if (!protectiveCrossed(order, input.price)) continue;
            const current = protective.get(order.id);
            if (current === undefined || current.status !== 'armed') continue;
            const activeExecutorSession = executorSessions.get(order.executorSessionId);
            if (activeExecutorSession === undefined || activeExecutorSession.status !== 'running') continue;
            protective.mark(order.id, 'triggered', { triggeredAt: input.at });
            protective.cancelGroup(order.ocoGroup ?? '', order.id);
            await saveProtective(order.executorSessionId);
            /*
             * 交易所侧已经挂着真条件单时，**平仓由它做**。
             *
             * 本地再下一张同 `clientOrderId` 的平仓单只会在账本里撞成重复单，
             * 而交易所那张本来就更可靠（不依赖我们的进程与网络）。这里只记状态，
             * 真实成交由 `trade.sync` 按交易所回报对齐。
             */
            if (order.venueArmed === true) {
              await auditExecutorSession(order.executorSessionId, { type: 'protective.deferred-to-venue', id: order.id });
              continue;
            }
            let failureCode: string | undefined;
            try {
              const protectiveAccount = (await accounts.read()).items.find((item) => item.id === order.accountId);
              const live = protectiveAccount?.mode === 'live';
              const common = {
                clientOrderId: order.clientOrderId,
                executorSessionId: order.executorSessionId,
                accountId: order.accountId,
                instrumentId: order.instrumentId,
                side: order.side,
                qty: order.qty,
                basis: 'protective',
                reduceOnly: true,
              };
              const result = await this.placeOrder({
                executorSessionId: order.executorSessionId,
                approval: 'unavailable',
                intent: live && protectiveAccount !== undefined
                  ? { ...common, type: 'limit', limitPrice: protectiveLimitPrice(input.price, order.side, riskConfigOf(activeExecutorSession).limits.maxSlippageBps) }
                  : { ...common, type: 'market', referencePrice: input.price },
              });
              if (!result.ok) failureCode = result.code;
            } catch (error) {
              failureCode = error instanceof Error ? error.message : 'protective-failed';
            }
            if (failureCode === undefined) {
              await auditExecutorSession(order.executorSessionId, { type: 'protective.triggered', id: order.id });
            } else {
              protective.mark(order.id, 'failed', { failureCode });
              await auditExecutorSession(order.executorSessionId, { type: 'protective.failed', id: order.id, code: failureCode });
            }
            await saveProtective(order.executorSessionId);
          }
        }
        await triggerPaperConditionals(input);
      }
      const affected = new Set<string>();
      for (const signal of triggers.observe(input)) {
        if (signal.executorSessionId !== undefined) affected.add(signal.executorSessionId);
        const executorSession = executorSessions.get(signal.executorSessionId ?? '');
        if (executorSession?.status !== 'running') continue;
        acks.push(await this.emitSignal(signal));
      }
      for (const executorSessionId of affected) {
        const executorSession = executorSessions.get(executorSessionId);
        if (executorSession !== undefined) await saveTriggers(executorSession);
      }
      for (const executorSession of executorSessions.values()) {
        if (executorSession.status !== 'running') continue;
        const accountId = accountIdOf(executorSession);
        const account = accountId === undefined ? undefined : await accountById(accountId);
        if (account !== undefined) await refreshResult(executorSession, account);
      }
      return acks;
    },

    async emitSignal(signal) {
      const executorSession = signal.executorSessionId === undefined ? undefined : executorSessions.get(signal.executorSessionId);
      let storedSignal = signal;
      if (executorSession !== undefined) {
        const seq = await journalOf(executorSession).lastSeq('events');
        storedSignal = { ...signal, pointer: { fromSeq: seq, toSeq: seq } };
        await journalOf(executorSession).append('events', { type: 'signal', signal: storedSignal });
      }
      let sessionId = executorSession?.sessionId;
      if (executorSession !== undefined && executorSession.sessionId !== '') {
        const strategiesSnapshot = await strategies.read();
        const strategy = strategiesSnapshot.items.find((item) => item.id === executorSession.strategyId);
        if (strategy?.attachedSessionId !== executorSession.sessionId) sessionId = undefined;
      }
      const ack = await admission.admit(signal, sessionId === undefined || sessionId === '' ? {} : { sessionId });
      if (executorSession !== undefined) {
        await journalOf(executorSession).append('audit', { type: 'admission', signalId: signal.id, ack });
      }
      return ack;
    },

    async recover() {
      if (recovered) return;
      recovered = true;
      /*
       * paper / protective / approvals 都是 **Executor Session 自己的状态**，文件在各自的 Executor Session
       * 目录里；扫描 Executor Session 目录时一份份读回来。工作区根不再有这几份文件。
       */
      const protectiveOrders: ProtectiveOrder[] = [];
      const approvalEntries: StoredApproval[] = [];
      const executorSessionDirs: { dir: string; strategySlug: string; executorSessionSlug: string }[] = [];
      for (const strategySlug of await listDirsOrEmpty(store, 'strategies')) {
        const executorSessionSlugs = await listDirsOrEmpty(store, `strategies/${strategySlug}/sessions`);
        for (const executorSessionSlug of executorSessionSlugs) executorSessionDirs.push({ dir: sessionDirOf(strategySlug, executorSessionSlug), strategySlug, executorSessionSlug });
      }
      for (const entry of executorSessionDirs) {
        const dir = entry.dir;
        let text: string;
        try {
          text = await store.readText(`${dir}/checkpoint.json`);
        } catch (error) {
          if (errorCodeOf(error) === 'ENOENT') continue;
          throw error;
        }
        let raw: unknown;
        try {
          raw = JSON.parse(text);
        } catch {
          throw new Error('session-corrupt');
        }
        /*
         * 策略拆分之前写下的 Executor Session 没有 strategyId:目录名里还有 slug,策略也还在的话
         * 就按 slug 补回去。策略已经删掉的孤儿目录则**跳过**——一条无主数据不该让
         * 整个工作区的交易面起不来(而且它的 Executor Session 也没有可挂靠的策略)。
         */
        const rawRecord = typeof raw === 'object' && raw !== null ? raw as Record<string, unknown> : undefined;
        // 非对象是坏数据:交给 parseExecutorSession 报 session-corrupt,不按「孤儿」跳过。
        if (rawRecord !== undefined) {
          const declared = rawRecord['strategyId'];
          const strategyOfSlug = (await strategies.read()).items.find((item) => item.slug === entry.strategySlug);
          const strategyId = typeof declared === 'string' && declared !== '' ? declared : strategyOfSlug?.id;
          if (strategyId === undefined) {
            warn(`跳过没有策略的执行会话:${dir}`);
            continue;
          }
          raw = { ...rawRecord, strategyId, id: rawRecord['executorSessionId'] ?? rawRecord['id'] };
        }
        const normalized = raw;
        const parsed = parseExecutorSession(normalized);
        if (!parsed.ok) throw new Error(`session-corrupt: ${parsed.message}`);
        let executorSession = parsed.value;
        paths.set(executorSession.id, dir);
        if (executorSession.killSwitch === true) killSwitches.add(executorSession.id);
        /*
         * paper 的**当前**状态在 checkpoint.json 的 `state` 里；CSV 是历史。
         * 旧 checkpoint 没有 state 时退回从 transaction.csv 重放（一次性补齐）。
         */
        if (executorSession.execution.kind === 'paper') {
          const state = rawRecord?.['state'];
          const stateAccounts = typeof state === 'object' && state !== null && Array.isArray((state as { accounts?: unknown }).accounts)
            ? (state as { accounts: Array<Record<string, unknown>> }).accounts
            : [];
          for (const spec of paperAccountsOfExecutorSession(executorSession)) {
            const paperAccount = paperAccountOfSpec(executorSession, spec);
            const paperOwner = paperExecutorOf(paperAccount);
            if (paperOwner === undefined) throw new Error(`executor-missing: ${paperAccount.executorId}`);
            paperExecutors.set(paperAccount.id, paperOwner);
            const entry = stateAccounts.find((item) => item['accountId'] === paperAccount.id)?.['state'];
            if (entry !== undefined && paperOwner.restoreState !== undefined) {
              try {
                paperOwner.restoreState(executorSession.id, entry);
              } catch (error) {
                throw new Error(`paper-corrupt: ${error instanceof Error ? error.message : String(error)}`);
              }
            }
          }
        }
        const journal = journalOf(executorSession);
        if (executorSession.status === 'running') {
          // 操作者会话属于进程生命周期:重启后它已经不在了,清掉它并自动接回门。
          executorSession = { ...executorSession, sessionId: '' };
          const lastSeq = (raw as { lastSeq?: Record<string, number> }).lastSeq ?? {};
          await journal.replaceSnapshot('checkpoint.json', checkpointOf(executorSession, lastSeq, paperStateOf(executorSession)));
          /*
           * 运行中的会话要在启动恢复里重新装门：规矩是「重启后 running 自动恢复」，
           * 而不是让人再 start 一次。规则缺失时不装门（下单会被判 session-not-running），
           * 但会话状态仍是日志事实，不在这里改写。
           */
          const rule = riskRules.list().find((item) => item.id === executorSession.riskRuleId);
          const sessionAccounts = await accountsOfExecutorSession(executorSession);
          if (rule !== undefined && sessionAccounts.length > 0) {
            const orderTypes = [...new Set(sessionAccounts.flatMap((current) => {
              const executor = executors.get(current.executorId);
              return executor?.orderTypes ?? (['limit'] as const);
            }))];
            const orderEntryTypes = [...new Set([
              ...sessionAccounts.flatMap((current) => {
                const executor = executors.get(current.executorId);
                const types = executor?.orderTypes ?? (['limit'] as const);
                return executor?.orderEntryTypes ?? [
                  ...types,
                  ...(types.includes('limit') ? ['stop-limit', 'take-profit-limit'] as const : []),
                ];
              }),
              ...(sessionAccounts.some((current) => current.mode === 'paper') ? ORDER_ENTRY_TYPES : []),
            ])];
            const timeInForces = [...new Set(sessionAccounts.flatMap((current) => {
              const executor = executors.get(current.executorId);
              return executor?.timeInForces ?? (['GTC'] as const);
            }))];
            const postOnly = sessionAccounts.length > 0 && sessionAccounts.every((current) => executors.get(current.executorId)?.postOnly === true);
            const bound = {
              orderTypes,
              orderEntryTypes,
              timeInForces,
              ...(postOnly ? { postOnly: true } : {}),
              place: async (intent: OrderIntent, target: TradingAccount) => {
                const resting = paperConditionalResting(intent, target);
                if (resting !== undefined) return resting;
                const executor = executors.get(target.executorId);
                if (executor === undefined) throw new Error('executor-missing');
                return await executor.place(intent, target);
              },
              cancel: async (_target: TradingAccount, clientOrderId: string) => paperConditionalCancel(executorSession.id, clientOrderId),
            };
            const transactions = await journal.read('transactions');
            gates.set(executorSession.id, createOrderGate({
              rule, executor: bound, journal, now,
              orders: reduceOrderState(transactions.records),
            }));
            await hydratePaperConditionals(executorSession);
          }
        }
        executorSessions.set(executorSession.id, executorSession);
        /*
         * Executor Session 自己的状态。文件不存在是正常的（还没挂保护单 / 没有待审批）；
         * 坏文件明确报错，与之前工作区级那份同一判据。
         */
        try {
          const protectiveText = await store.readText(`${dir}/protective-orders.json`);
          const protectiveDoc = JSON.parse(protectiveText) as { schemaVersion?: unknown; orders?: unknown };
          if (protectiveDoc.schemaVersion !== 1 || !Array.isArray(protectiveDoc.orders)) {
            throw new Error('protective snapshot corrupt');
          }
          protectiveOrders.push(...(protectiveDoc.orders as ProtectiveOrder[]));
        } catch (error) {
          if (errorCodeOf(error) !== 'ENOENT') {
            throw new Error(`protective-corrupt: ${error instanceof Error ? error.message : String(error)}`);
          }
        }
        try {
          const approvalText = await store.readText(`${dir}/approvals.json`);
          const approvalDoc = JSON.parse(approvalText) as { entries?: unknown };
          if (Array.isArray(approvalDoc.entries)) approvalEntries.push(...(approvalDoc.entries as StoredApproval[]));
        } catch {
          // 没有/损坏的审批快照不阻止 Executor Session 恢复。
        }
        try {
          const triggerText = await store.readText(`${dir}/triggers.json`);
          const triggerDoc = JSON.parse(triggerText) as { schemaVersion?: unknown; triggers?: unknown; states?: unknown };
          if (triggerDoc.schemaVersion !== 1 || !Array.isArray(triggerDoc.triggers)) throw new Error('triggers corrupt');
          for (const spec of triggerDoc.triggers) {
            try { triggers.add(spec as TriggerSpec); } catch (error) { throw new Error(`triggers corrupt: ${error instanceof Error ? error.message : String(error)}`); }
          }
          if (triggerDoc.states !== undefined) {
            if (!Array.isArray(triggerDoc.states)) throw new Error('triggers corrupt');
            try { triggers.restoreStates(triggerDoc.states as never); } catch (error) { throw new Error(`triggers corrupt: ${error instanceof Error ? error.message : String(error)}`); }
          }
        } catch (error) {
          if (errorCodeOf(error) !== 'ENOENT') throw error;
        }
      }
      /*
       * 保护单与审批队列在内存里仍是工作区级（inbox 跨 Executor Session），落盘却按 Executor Session 切开：
       * 先把所有 Executor Session 的条目收齐再一次性装载。id 冲突说明两个 Executor Session 目录撞了，
       * 属于损坏而不是「后一份覆盖前一份」。
       */
      if (protectiveOrders.length > 0) {
        try {
          protective.restore(protectiveOrders);
        } catch (error) {
          throw new Error(`protective-corrupt: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      if (approvalEntries.length > 0) approvals.restore(approvalEntries);
      /*
       * 采样器在 recovery 之后启动：此时 executorSessions / accounts 都已就位，
       * 第一次采样就能把台账拉回与交易所一致。
       */
      startSampler();
    },

    positions(accountId) {
      const executorSession = paperExecutorSessionOf(accountId);
      if (executorSession === undefined) return [];
      const owner = paperExecutors.get(accountId);
      if (owner?.readState !== undefined) {
        const state = owner.readState(executorSession.id);
        const positions = typeof state === 'object' && state !== null && Array.isArray((state as { positions?: unknown }).positions)
          ? (state as { positions: Array<Record<string, unknown>> }).positions
          : [];
        return positions.flatMap((position) => (
          typeof position['instrumentId'] === 'string' && typeof position['qty'] === 'number' && typeof position['avgPrice'] === 'number'
            ? [{ instrumentId: position['instrumentId'], qty: position['qty'], avgPrice: position['avgPrice'] }]
            : []
        ));
      }
      return [];
    },

    async addProtectiveOrder(input) {
      const executorSession = executorSessionOrThrow(input.executorSessionId);
      if (executorSession.status !== 'running') throw new Error('protective-session-not-running');
      const accountId = accountIdOf(executorSession);
      if (accountId === undefined) throw new Error('protective-backtest');
      const account = await accountById(accountId);
      if (account === undefined) throw new Error('account-not-found');
      const executor = executors.get(account.executorId);
      if (executor === undefined || !executor.modes.includes(account.mode)) throw new Error('protective-mode-unsupported');
      /*
       * live 走限价保护单（D-25 不允许 live 市价），paper/testnet 仍用市价立即成交。
       * 因此两边要检查的能力不同，不能共用一个 protective-market-unsupported。
       */
      if (protectiveOrderType(account.mode, executor.orderTypes) === undefined) {
        throw new Error(account.mode === 'live' ? 'protective-limit-unsupported' : 'protective-market-unsupported');
      }
      if (!Number.isFinite(input.qty) || input.qty <= 0 || !Number.isFinite(input.triggerPrice) || input.triggerPrice <= 0) {
        throw new Error('protective-invalid');
      }
      const positions = await positionsOfAccount(account);
      const held = positions.find((position) => position.instrumentId === input.instrumentId);
      if (held === undefined || held.qty === 0) throw new Error('protective-position-required');
      const side = input.side ?? 'sell';
      /*
       * 方向必须与持仓一致：多头的止损是卖，空头的止损是买。方向写反不是「保护小了」，
       * 而是会在触发时**加倍开仓**（空头本来 -qty，再加一张买单就变平+反向）。
       */
      if ((side === 'sell' && held.qty < 0) || (side === 'buy' && held.qty > 0)) {
        throw new Error('protective-side-mismatch');
      }
      if (input.qty > Math.abs(held.qty)) throw new Error('protective-qty-exceeds-position');
      const id = `prot_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
      const order: ProtectiveOrder = {
        id,
        executorSessionId: executorSession.id,
        accountId: account.id,
        instrumentId: input.instrumentId,
        side,
        qty: input.qty,
        triggerPrice: input.triggerPrice,
        direction: input.direction,
        ...(input.ocoGroup === undefined ? {} : { ocoGroup: input.ocoGroup }),
        clientOrderId: `prot_${randomUUID().replaceAll('-', '').slice(0, 16)}`,
        createdAt: now(),
        status: 'armed',
      };
      const stored = protective.add(order);
      await saveProtective(order.executorSessionId);
      /*
       * 本地记录先落地，再去交易所挂一张真的条件单。
       *
       * 顺序不能反：先挂交易所再写本地的话，本地写失败就会在交易所留下一张
       * **没人认领**的止损单 —— 它会在某个时刻自己平掉仓位，而账本里没有任何
       * 东西解释这件事。反过来最坏是「只有本地兜底」，那和改动前一样。
       */
      /*
       * 交易所侧再挂一张**真**条件单。保护单原来只在 `observePrice` 收到价格时
       * 才动手，所以 agent 的进程或网络一断，止损就没人盯（2026-11-03 实测代理
       * 断了 9 次、累计 12 小时）。挂在币安的那张与 agent 是否活着无关。
       *
       * 只有 live 才挂：paper/testnet 没有真正的交易所侧。挂不上**不是**错误 ——
       * 本地兜底仍然有效，但必须记下 `venueArmed: false`，让「有没有真保护」
       * 可被看见，而不是静默地以为已经挂好了。
       */
      let venue: { venueArmed: boolean; venueClientOrderId?: string; failureCode?: string } | undefined;
      if (account.mode === 'live') {
        try {
          const result = await this.placeOrder({
            executorSessionId: order.executorSessionId,
            approval: 'unavailable',
            intent: {
              clientOrderId: order.clientOrderId,
              executorSessionId: order.executorSessionId,
              accountId: order.accountId,
              instrumentId: order.instrumentId,
              side: order.side,
              qty: order.qty,
              basis: 'protective',
              reduceOnly: true,
              type: 'limit',
              /* 触发价是这张条件单的基准：价格到 triggerPrice 才进撮合。 */
              limitPrice: protectiveLimitPrice(order.triggerPrice, order.side, riskConfigOf(executorSession).limits.maxSlippageBps),
              stopPrice: order.triggerPrice,
            },
          });
          venue = result.ok
            ? { venueArmed: true, venueClientOrderId: order.clientOrderId }
            : { venueArmed: false, failureCode: result.code };
        } catch (error) {
          venue = { venueArmed: false, failureCode: error instanceof Error ? error.message : 'protective-venue-failed' };
        }
      }
      if (venue !== undefined) {
        protective.mark(order.id, 'armed', venue);
        await saveProtective(order.executorSessionId);
      }
      await auditExecutorSession(stored.executorSessionId, {
        type: 'protective.armed',
        id: stored.id,
        venueArmed: venue?.venueArmed === true,
        ...(venue?.failureCode === undefined ? {} : { venueFailure: venue.failureCode }),
      });
      return protective.get(order.id) ?? stored;
    },

    listProtectiveOrders(executorSessionId) {
      return protective.list(executorSessionId);
    },

    async cancelProtectiveOrder(id) {
      const order = protective.get(id);
      const cancelled = protective.cancel(id);
      if (!cancelled || order === undefined) return false;
      await saveProtective(order.executorSessionId);
      /*
       * 交易所那张条件单必须一起撤：只撤本地记录的话，它会在触发价上自己平掉
       * 仓位 —— 而账本里已经没有任何东西能解释这笔平仓。
       */
      let venueCanceled: boolean | undefined;
      if (order?.venueArmed === true && order.venueClientOrderId !== undefined) {
        try {
          const account = (await accounts.read()).items.find((item) => item.id === order.accountId);
          const executor = account === undefined ? undefined : executors.get(account.executorId);
          if (account !== undefined && executor?.cancel !== undefined) {
            venueCanceled = await executor.cancel(account, order.venueClientOrderId);
          }
        } catch {
          /* 撤不掉要让本地照常结束，但必须留痕 —— 这是一张可能还在的止损单。 */
          venueCanceled = false;
        }
      }
      await auditExecutorSession(order.executorSessionId, {
        type: 'protective.cancelled',
        id,
        ...(venueCanceled === undefined ? {} : { venueCanceled }),
      });
      return true;
    },

    async openOrders(executorSessionId) {
      const executorSession = executorSessionOrThrow(executorSessionId);
      const accountId = accountIdOf(executorSession);
      const local: OpenOrderView[] = [];
      for (const record of (await orderStateOf(executorSession)).values()) {
        if (!isOrderOpen(record) || record.status === 'intent') continue;
        local.push(viewOfRecord(record));
      }
      if (accountId === undefined) return local;
      const snapshot = await accounts.read();
      const account = await accountById(accountId);
      if (account === undefined) return local;
      const executor = executors.get(account.executorId);
      if (executor?.openOrders === undefined) return local;
      let venue: readonly unknown[];
      try {
        venue = await executor.openOrders(account);
      } catch {
        /*
         * 读不到交易所时本地账本照常给出，但**每一行都标 `stale`**。
         *
         * 从前这里是静默返回本地 —— 于是一张交易所根本没有的单，看起来和真挂着的单
         * 一模一样。`coid_543f5c4a34e5`（11-01 那次 -4120 硬拒留下的）就是这样在
         * 挂单表里活了三天：同步每次都报 `-2013 Order does not exist`，而挂单表
         * 每次都照样把它列出来。**未经核对的读数必须自己说出来。**
         */
        return local.map((view) => ({ ...view, stale: true }));
      }
      /*
       * 实盘/测试网以**交易所为准**：本地记录只有交易所也列出来才算挂着。
       *
       * 顺序反过来（先铺本地、再用交易所补）会让本地账本成为事实源 —— 那对 paper
       * 是对的，因为 paper 的交易所就是本地账本；但对 live/testnet 是错的，
       * 交易所没有的单，事实就是「它不在那里」。
       */
      const onVenue = new Set<string>();
      for (const row of venue) {
        const view = venueOrderViewOf(row);
        if (view !== undefined) onVenue.add(view.clientOrderId);
      }
      const views: OpenOrderView[] = [];
      const seen = new Set<string>();
      /*
       * 先在本地里挑出**交易所也认**的那些 —— 用本地那一行，因为它的
       * `instrumentId`/`side`/`qty` 比交易所的裸行更完整。交易所没列出来的本地单
       * 不进结果：事实是「它不在那里」。
       */
      for (const view of local) {
        if (!onVenue.has(view.clientOrderId) || seen.has(view.clientOrderId)) continue;
        views.push(view);
        seen.add(view.clientOrderId);
      }
      // 再补上只在交易所侧看到的（可能是别的系统下的单），不认领它。
      for (const row of venue) {
        const view = venueOrderViewOf(row);
        if (view === undefined || seen.has(view.clientOrderId)) continue;
        views.push(view);
        seen.add(view.clientOrderId);
      }
      return views;
    },

    async syncOrder(executorSessionId, clientOrderId) {
      const executorSession = executorSessionOrThrow(executorSessionId);
      const record = (await orderStateOf(executorSession)).get(clientOrderId);
      if (record === undefined) throw new Error('order-not-found');
      if (!isOrderOpen(record)) return viewOfRecord(record);
      return (await syncRecord(executorSession, record)).view;
    },

    async syncExecutorSession(executorSessionId) {
      const executorSession = executorSessionOrThrow(executorSessionId);
      const failures: Array<{ clientOrderId: string; message: string }> = [];
      let synced = 0;
      for (const record of (await orderStateOf(executorSession)).values()) {
        if (!isOrderOpen(record) || record.status === 'intent' || record.resting === undefined) continue;
        try {
          const result = await syncRecord(executorSession, record);
          if (result.queried) synced += 1;
        } catch (error) {
          const message = error instanceof Error ? error.message : 'sync failed';
          /*
           * 交易所**明确**答"这张单不存在"时，本地记录必须终止，不能只记一笔失败。
           *
           * 只记失败的话它永远停在 resting：挂单表一直报它（`coid_543f5c4a34e5` 活了
           * 三天），`riskSnapshot` 也一直把它的名义占在当日额度里。
           *
           * 判据必须窄到只有"不存在"这一类答复 —— 网络错误、限流、认证失败都可能是
           * 暂时的，把那些也当成"不存在"会把一张真挂着的单悄悄从账上抹掉。
           */
          if (isOrderAbsent(message)) {
            await journalOf(executorSession).append('transactions', {
              type: 'order-closed',
              clientOrderId: record.clientOrderId,
              resolution: 'rejected',
            });
            await auditExecutorSession(executorSession.id, { type: 'order.absent-at-venue', clientOrderId: record.clientOrderId, message });
            continue;
          }
          failures.push({ clientOrderId: record.clientOrderId, message });
        }
      }
      return { synced, failures };
    },

    async cancelOrder(executorSessionId, clientOrderId) {
      const executorSession = executorSessionOrThrow(executorSessionId);
      const accountId = accountIdOf(executorSession);
      if (accountId === undefined) return false;
      const snapshot = await accounts.read();
      const account = await accountById(accountId);
      if (account === undefined) return false;
      const pendingConditional = paperConditionals.get(executorSessionId)?.get(clientOrderId);
      if (pendingConditional !== undefined) {
        paperConditionals.get(executorSessionId)?.delete(clientOrderId);
        await journalOf(executorSession).append('transactions', { type: 'order-closed', clientOrderId, resolution: 'canceled' });
        await auditExecutorSession(executorSession.id, { type: 'paper.conditional.canceled', clientOrderId });
        return true;
      }
      const executor = executors.get(account.executorId);
      const cancelled = executor?.cancel === undefined ? false : await executor.cancel(account, clientOrderId);
      if (!cancelled) return false;
      const journal = journalOf(executorSession);
      await journal.append('transactions', { type: 'order-closed', clientOrderId, resolution: 'canceled' });
      await journal.append('audit', { type: 'order_canceled', clientOrderId });
      await auditExecutorSession(executorSession.id, { type: 'order.canceled', clientOrderId });
      return true;
    },

    async reconcileExecutorSession(executorSessionId) {
      const executorSession = executorSessionOrThrow(executorSessionId);
      const accountId = accountIdOf(executorSession);
      if (accountId === undefined) return { ok: true };
      const snapshot = await accounts.read();
      const account = await accountById(accountId);
      if (account === undefined) return { ok: false, message: 'account missing' };
      const executor = executors.get(account.executorId);
      const result = executor?.reconcile === undefined ? { ok: true } : await executor.reconcile(account);
      /*
       * 对账必须把**远程当前状态**落进 `position.csv`。
       *
       * 从前这里只写一行 audit 就返回：`position.csv` 唯一的生产者是 `refreshResult`，
       * 而它由行情 tick（`observePrice`）驱动。行情没在推的时候（浏览器没开、
       * market-watch 没订到标的），台账就会一直停在最后一次成交那一刻 ——
       * 2026-11-04 实测：交易所报 cash 12.089 / CSV 记 10.410 / 而我口头报的 8.400
       * 是更早一次采样的残影。**三份数都不一致，谁都没错，只是没人去写。**
       *
       * 所以对账顺手采一次：远程怎么变，台账就记一条。读失败不改变对账结论 ——
       * 采样是记录，不是判定。
       */
      try {
        await refreshResult(executorSession, account);
      } catch (error) {
        warn(`对账后采样 ${executorSession.id} 失败:${String(error)}`);
      }
      await auditExecutorSession(executorSession.id, { type: 'session.reconciled', ok: result.ok });
      return result;
    },

    async portfolioViews() {
      const at = now();
      const [accountsSnapshot, strategiesSnapshot] = await Promise.all([accounts.read(), strategies.read()]);
      const failures: Array<{ id: string; message: string }> = [];
      const priceMap = new Map(marks);
      const fillsOf = (records: readonly Record<string, unknown>[], keep: (book: unknown) => boolean): PortfolioFill[] => {
        const result: PortfolioFill[] = [];
        for (const record of records) {
          if (record['type'] !== 'fill') continue;
          const fill = portfolioFillOf(record['fill']);
          if (fill === undefined) continue;
          const book = (record['fill'] as Record<string, unknown>)['accountId'];
          if (!keep(book)) continue;
          result.push(fill);
        }
        return result;
      };
      const byAccount = new Map<string, PortfolioFill[]>();
      const byStrategy = new Map<string, PortfolioFill[]>();
      for (const executorSession of executorSessions.values()) {
        let records: readonly Record<string, unknown>[];
        try {
          records = (await journalOf(executorSession).read('transactions')).records;
        } catch (error) {
          failures.push({ id: `executorSession:${executorSession.id}`, message: error instanceof Error ? error.message : String(error) });
          continue;
        }
        const accountId = accountIdOf(executorSession);
        if (accountId !== undefined) {
          const list = byAccount.get(accountId) ?? [];
          list.push(...fillsOf(records, (book) => book === accountId));
          byAccount.set(accountId, list);
        }
        const list = byStrategy.get(executorSession.strategyId) ?? [];
        list.push(...fillsOf(records, () => true));
        byStrategy.set(executorSession.strategyId, list);
      }
      const accountViews: PortfolioView[] = [];
      for (const account of accountsSnapshot.items) {
        // paper 账户是 Executor Session 的内部账，不作为可管理的账户切片出现在组合里。
        if (account.mode === 'paper') continue;
        let snapshot: AccountSnapshot;
        try {
          snapshot = await snapshotOf(account);
        } catch (error) {
          failures.push({ id: `acct:${account.id}`, message: error instanceof Error ? error.message : String(error) });
          continue;
        }
        for (const position of snapshot.positions) priceMap.set(position.instrumentId, position.markPrice);
        const { book, realizedPnl } = bookFromFills(byAccount.get(account.id) ?? []);
        // 现货口径的权益 = 现金 + Σ 名义；衍生品由执行器给 equity，不能相加。
        const positionsValue = snapshot.positions.reduce((sum, position) => sum + position.notional, 0);
        /*
         * provider 的持仓卡按 (pluginId, kind) 选型；这两段与执行会话 header 里的
         * 身份同源，不能由浏览器从 executorId 再拆一遍。
         */
        const identity = executorIdentityOf(executors, account.executorId);
        const trading = executors.get(account.executorId);
        const executor = identity === undefined ? undefined : {
          executorId: account.executorId,
          pluginId: identity.venue,
          kind: identity.kind,
          venue: identity.venue,
          mode: account.mode,
          ...(trading?.marketType === undefined ? {} : { marketType: trading.marketType }),
          ...(trading?.settleCurrency === undefined ? {} : { currency: trading.settleCurrency }),
        };
        accountViews.push(buildAccountPortfolio({
          accountId: account.id,
          label: account.label,
          asOf: at,
          cash: snapshot.cash,
          equity: snapshot.equity ?? snapshot.cash + positionsValue,
          positions: snapshot.positions,
          realizedPnl,
          // 场所快照 vs 我方成交派生：差额显式给出来，不取其一。
          ours: book,
          ...(executor === undefined ? {} : { executor }),
        }));
      }
      const strategyViews = strategiesSnapshot.items.map((strategy) => buildStrategyPortfolio({
        strategyId: strategy.id,
        label: strategy.name,
        asOf: at,
        fills: byStrategy.get(strategy.id) ?? [],
        marks: priceMap,
      }));
      const portfolios = [...accountViews, ...strategyViews].sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
      return { portfolios, failures };
    },

    async replaceAllocations(items, baseRevision) {
      const [accountsSnapshot, strategiesSnapshot] = await Promise.all([accounts.read(), strategies.read()]);
      const checked = checkAllocations(items, {
        accountIds: accountsSnapshot.items.map((item) => item.id),
        strategyIds: strategiesSnapshot.items.map((item) => item.id),
      });
      if (!checked.ok) throw new Error(checked.message);
      return await allocations.replaceAll(checked.allocations, baseRevision);
    },

    async strategyNav(strategyId, options = {}) {
      const strategiesSnapshot = await strategies.read();
      if (!strategiesSnapshot.items.some((item) => item.id === strategyId)) throw new Error('strategy-not-found');
      const fills: NavFill[] = [];
      for (const executorSession of executorSessions.values()) {
        if (executorSession.strategyId !== strategyId) continue;
        let records: readonly Record<string, unknown>[];
        try {
          records = (await journalOf(executorSession).read('transactions')).records;
        } catch {
          // 单条 Executor Session 的账本坏了只丢它:整条序列不该因为一条坏 journal 变成空的。
          continue;
        }
        for (const record of records) {
          if (record['type'] !== 'fill') continue;
          const fill = portfolioFillOf(record['fill']);
          const at = typeof record['at'] === 'number' && Number.isFinite(record['at']) ? record['at'] : undefined;
          if (fill === undefined || at === undefined) continue;
          fills.push({ ...fill, at });
        }
      }
      /*
       * mark 来自行情落盘缓存(按标的的一组收盘价),不是这里落盘的观测流水:
       * 历史在 `.dsh/invest/cache/bars.sqlite` 里,和 K 线是同一份事实。
       *
       * 读失败只让这一段曲线缺席(NAV 仍有成交点);**不折成空数据**去冒充
       * "这段时间没有行情" —— 那会让曲线看起来像价格原地不动。
       */
      const marks: NavMark[] = [];
      const source = marksSource;
      if (source !== undefined) {
        const instrumentIds = new Set(fills.map((fill) => fill.instrumentId));
        for (const instrumentId of instrumentIds) {
          let points: readonly { at: number; price: number }[] = [];
          try {
            points = await source(instrumentId);
          } catch (error) {
            warn(`读 ${instrumentId} 的 mark 失败:${String(error)}`);
            continue;
          }
          for (const point of points) {
            if (!Number.isFinite(point.at) || !Number.isFinite(point.price) || point.price <= 0) continue;
            marks.push({ at: point.at, instrumentId, price: point.price });
          }
        }
      }
      return { strategyId, points: navSeries(fills, marks, options) };
    },


    async executorSessionEquity(executorSessionId, options = {}) {
      const executorSession = executorSessionOrThrow(executorSessionId);
      // 回测没有账户,也没有「账户市值」这回事;空序列比拿模拟账本冒充账户更诚实。
      if (executorSession.execution.kind === 'backtest') return { executorSessionId, points: [], hasMore: false };
      const accountId = accountIdOf(executorSession);
      if (accountId === undefined) throw new Error('account-not-found');
      const account = await accountById(accountId);
      if (account === undefined) throw new Error('account-not-found');
      const journal = journalOf(executorSession);
      /*
       * position.csv 只存持仓与 cash。权益在这里用「数量 × 当时价格」恢复:
       * 价格优先取行情缓存的历史序列,取不到才退回快照里记录的 mark —— 快照
       * 里的价格是写入那一刻的估算,不是曲线的事实源。
       */
      const priceSeries = new Map<string, readonly { at: number; price: number }[]>();
      const priceAt = async (instrumentId: string, at: number, fallback: number): Promise<number> => {
        if (marksSource !== undefined) {
          let series = priceSeries.get(instrumentId);
          if (series === undefined) {
            try {
              series = [...await marksSource(instrumentId)].sort((left, right) => left.at - right.at);
            } catch (error) {
              warn(`读 ${instrumentId} 的历史价格失败,回退快照价:${String(error)}`);
              series = [];
            }
            priceSeries.set(instrumentId, series);
          }
          for (let index = series.length - 1; index >= 0; index -= 1) {
            const point = series[index]!;
            if (point.at <= at && Number.isFinite(point.price)) return point.price;
          }
        }
        return Number.isFinite(fallback) ? fallback : 0;
      };
      /*
       * 记住这次读到的快照：下面算「当前点」还要用最后一帧，别为同一份 CSV
       * 再读一遍（每读一次都是整文件解析）。
       */
      let lastSnapshots: readonly PositionSnapshot[] = [];
      const readPoints = async (): Promise<EquityPoint[]> => {
        const snapshots = await journal.readPositionSnapshots();
        lastSnapshots = snapshots;
        const points: EquityPoint[] = [];
        for (const snapshot of snapshots) {
          let positionsValue = 0;
          for (const position of snapshot.positions) {
            const fallback = Number.isFinite(position.markPrice) ? position.markPrice : position.avgPrice;
            const price = await priceAt(position.instrumentId, snapshot.at, fallback);
            const value = position.qty * price;
            const pnl = (price - position.avgPrice) * position.qty;
            const leverage = position.leverage;
            const margin = position.margin ?? (leverage !== undefined && leverage > 0 ? Math.abs(value) / leverage : undefined);
            // 期货 cash 是钱包余额(已含保证金):权益只加浮盈;现货才加市值。
            positionsValue += margin === undefined ? value : margin + pnl;
          }
          points.push({
            at: snapshot.at,
            cash: snapshot.cash,
            positionsValue,
            equity: snapshot.cash + positionsValue,
          });
        }
        return points.sort((left, right) => left.at - right.at);
      };
      let points = await readPoints();
      /*
       * 页面每 5 秒读一次;默认 2 秒内不重复采样,避免一次打开写两三条重复点。
       * 采样失败不回滚已有曲线:读不到「现在」时,过去那段仍然是事实。
       */
      /*
       * 这个间隔决定**多久向交易所打一次账户接口**（`refreshResult`），是这条链上
       * 最贵的一步。曲线是给人看的趋势，秒级分辨率没有意义：2 秒时一个开着的
       * 页面每天要打四万多次账户接口。留 30 秒，够画出一条会动的线。
       */
      const minInterval = options.minIntervalMs ?? 30_000;
      const lastAt = points.at(-1)?.at ?? 0;
      const backfilling = typeof options.before === 'number' && Number.isFinite(options.before);
      // 回填请求只读历史,不顺手采样:否则每翻一页都会多写一个「现在」的点。
      if (!backfilling && options.sample !== false && (lastAt === 0 || now() - lastAt >= minInterval)) {
        try {
          await refreshResult(executorSession, account);
          points = await readPoints();
        } catch (error) {
          warn(`采样 ${executorSession.id} 的账户权益失败:${String(error)}`);
        }
      }
      /*
       * 行情每秒都在变,但 position.csv 只在仓位变化时写。最新一段持仓必须用
       * **行情 + 台账里的持仓**再算一个当前点,否则曲线会停在最后一次写盘的价格。
       */
      if (options.sample !== false && points.length > 0) {
        const latestAt = points[points.length - 1]!.at;
        const liveAt = executorSession.status === 'stopped' ? (executorSession.stoppedAt ?? latestAt) : now();
        if (liveAt > latestAt) {
          const latestSnapshot = lastSnapshots[lastSnapshots.length - 1];
          if (latestSnapshot !== undefined) {
            let positionsValue = 0;
            for (const position of latestSnapshot.positions) {
              const fallback = Number.isFinite(position.markPrice) ? position.markPrice : position.avgPrice;
              const price = await priceAt(position.instrumentId, liveAt, fallback);
              const value = position.qty * price;
              const pnl = (price - position.avgPrice) * position.qty;
              const leverage = position.leverage;
              const margin = position.margin ?? (leverage !== undefined && leverage > 0 ? Math.abs(value) / leverage : undefined);
              positionsValue += margin === undefined ? value : margin + pnl;
            }
            points.push({
              at: liveAt,
              cash: latestSnapshot.cash,
              positionsValue,
              equity: latestSnapshot.cash + positionsValue,
              // 客户端据此把上一帧的合成点替换掉，而不是每轮再追加一个。
              live: true,
            });
          }
        }
      }
      const startAt = executorSession.startedAt ?? executorSession.createdAt;
      if (points.length === 0 || points[0]!.at > startAt) {
        const startingEquity = await recordedStartingEquity(executorSession) ?? await executorSessionStartingEquity(executorSession, account);
        points.unshift({ at: startAt, equity: startingEquity, cash: startingEquity, positionsValue: 0 });
      }
      /*
       * position.csv 会跳过「账本完全没变」的重复采样;整段只有一个点时补一个
       * 当前时刻的派生点,让平盘也有一条可读的线。分页请求不补,避免一页变两页。
       */
      if (points.length === 1 && options.before === undefined && (options.limit === undefined || options.limit > 1) && !backfilling) {
        const currentAt = executorSession.stoppedAt ?? now();
        points.push({ ...points[0]!, at: Math.max(currentAt, points[0]!.at + 1), live: true });
      }
      /*
       * 回填:页面先拿最新一页,再按 `before` 一页页往前读 position.csv。
       * 每次只读一页,不在一个响应里塞五千个点 —— 长 Executor Session 的曲线因此先出现
       * 「最近一段」,历史在后台补齐,而不是等所有文件读完才画。
       */
      const limit = Math.max(1, Math.min(options.limit ?? 5_000, 5_000));
      const before = typeof options.before === 'number' && Number.isFinite(options.before) ? options.before : undefined;
      const older = before === undefined ? points : points.filter((point) => point.at < before);
      const page = older.slice(-limit);
      return { executorSessionId, points: page, hasMore: older.length > page.length };
    },

    async accountExecutor(accountId) {
      return (await accountById(accountId))?.executorId;
    },

    async accountSummary(accountId, executorSessionId) {
      const account = await accountById(accountId);
      if (account === undefined) throw new Error('account-not-found');
      // 指定了 Executor Session 就看那条 Executor Session 的账本；paper 的现金/持仓按 Executor Session 存。
      const executorSession = executorSessionId === undefined ? undefined : executorSessions.get(executorSessionId);
      /*
       * 现金/持仓/权益只从组合构建器取一份:账户汇总与 `/portfolios` 各算一次的话,
       * 迟早会出现「页头权益」与「组合权益」对不上,而没人能说哪个对。
       */
      const accountSnapshot = await snapshotOf(account, executorSession?.execution.kind === 'paper' ? executorSession : undefined);
      const positionsValue = accountSnapshot.positions.reduce((sum, position) => sum + position.notional, 0);
      // 期货/永续的仓位是敞口:权益由执行器给,不能拿现货口径相加。
      const equity = accountSnapshot.equity ?? accountSnapshot.cash + positionsValue;
      const view = buildAccountPortfolio({
        accountId: account.id,
        label: account.label,
        asOf: now(),
        cash: accountSnapshot.cash,
        equity,
        positions: accountSnapshot.positions,
        realizedPnl: 0,
      });
      // 与风控同源:有 executorSession 就用它冻结的初始资金,没有才退回账户配置。
      const stats = await accountStats(account, executorSession);
      /*
       * 带 executorSessionId 时用那条 Executor Session 冻结的初始资金做 PnL 基线;不带时只有账户自己配置的
       * 起始现金可作基线。两者都没有就不编 10_000 —— live 账户的真实权益就是它的
       * 当前权益,PnL 只能报 0,`startingEquity` 留空让界面画 `—`。
       */
      let startingEquity = executorSession === undefined
        ? undefined
        : executorSession.execution.kind === 'paper'
          ? await startingEquityFor(executorSession, account)
          : accountIdOf(executorSession) !== account.id
            ? undefined
            : await recordedStartingEquity(executorSession);
      if (startingEquity === undefined) {
        startingEquity = account.balance !== undefined && Number.isFinite(account.balance) && account.balance >= 0
          ? account.balance
          : account.mode === 'paper' ? 10_000 : undefined;
      }
      const renderedEquity = view.equity ?? equity;
      const baseline = startingEquity ?? renderedEquity;
      return {
        cash: view.cash ?? 0,
        positionsValue,
        equity: renderedEquity,
        pnl: renderedEquity - baseline,
        dayPnl: stats.pnl,
        ...(startingEquity === undefined ? {} : { startingEquity }),
      };
    },

    async accountPositions(accountId) {
      const snapshot = await accounts.read();
      const account = await accountById(accountId);
      if (account === undefined) throw new Error('account-not-found');
      return await positionsOfAccount(account);
    },

    samplerStatus: () => ({
      intervalMs: samplerIntervalMs,
      running: samplerRunning,
      ...(samplerLastAt === undefined ? {} : { lastSampleAt: samplerLastAt }),
      ...(samplerLastOk === undefined ? {} : { ok: samplerLastOk }),
      ...(samplerLastError === undefined ? {} : { error: samplerLastError }),
    }),

    dispose() {
      for (const accountId of [...accountWatchers.keys()]) stopWatch(accountId);
      samplerRunning = false;
      if (sampler === undefined) return;
      clearInterval(sampler);
      sampler = undefined;
    },
  };
}
