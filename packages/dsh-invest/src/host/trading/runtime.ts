/**
 * 工作区交易运行时。资产与策略归因只读执行会话投影，交易连接由执行器持有。
 *
 * @module dsh-invest/host/trading/runtime
 */

import type { ExecutorSessionView } from 'dsh-invest-executor-api';
import { marketOfKey } from '../../shared/invest/identity.ts';
import { LIVE_EXECUTOR_SESSION_ID } from '../../shared/session.ts';
import { accountAssetView, amount, strategySessionAssetView } from './executor-assets.ts';
import { resolve } from 'node:path';
import {
  parseAccount,
  parseStrategy,
  type OrderInstrumentRef,
  type OrderIntent,
  type Strategy,
  type PortfolioFill,
  type StrategyPositionFacts,
  type PortfolioView,
  portfolioViewId,
  buildStrategyPortfolio,
  bookFromFills,
  type RiskApprovalRequest,
  type AccountState,
  type TradingAccount,
  type ExecutorSession,
  type HoldingView,
  type PaperAccountSpec,
  type StrategyFiles,
  type NavPoint,
  type NavFill,
  type NavMark,
  navSeries,
  instrumentKeyOf,
} from '../../shared/trading/index.ts';
import { describeError } from '../../shared/errors.ts';
import type { EgressFetch, EgressResponse } from '../feed/egress.ts';
import { probeEgressIp, type EgressProbe } from './egress.ts';
import type { WakeupSink } from './admission.ts';
import { createApprovalQueue, type ApprovalQueue } from './approval-queue.ts';
import type { CollectionStore } from './collection-store.ts';
import { createTradingStores, type TradingStores } from './trading-stores.ts';
import { createExecutorRegistry, type ExecutorRegistry, type TradingAccountSnapshot, type TradingExecutor } from './executors.ts';
import { createFileStore, type FileStore } from './file-store.ts';
import type { ApprovalOutcome } from './order-gate.ts';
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
  /** 工作区绝对根;动作把策略文件路径拼成 agent 能直接读的绝对路径。 */
  readonly workspaceRoot: string;
  readonly accounts: CollectionStore<TradingAccount>;
  readonly strategies: CollectionStore<Strategy>;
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
  /** 释放运行时持有的资源。 */
  dispose(): void;
  updateAccount(accountId: string, patch: Partial<TradingAccount>, credentials?: CredentialValues): Promise<{ value: TradingAccount; revision: number }>;
  removeAccount(accountId: string): Promise<{ revision: number }>;
  /** 当前出口 IP(IPv4 / IPv6 各一次);走与交易请求相同的代理设置。 */
  egressIp(): Promise<EgressProbe | undefined>;
  /** 删除一个还没有 Executor Session 的策略;rollback 用,也防止把 Executor Session 变成孤儿。 */
  removeStrategy(strategyId: string, baseRevision: number): Promise<{ revision: number }>;
  testAccount(accountId: string): Promise<{ ok: true; state: AccountState } | { ok: false; code: string; message: string }>;
  attachStrategy(strategyId: string, sessionId: string): Promise<{ value: Strategy; revision: number }>;
  detachStrategy(strategyId: string): Promise<{ value: Strategy; revision: number }>;
  positions(accountId: string): readonly HoldingView[];
  /** 无参数时读取资产页的账户和会话快照；指定策略时供 strategy.status 读取成交归因。 */
  portfolioViews(strategyId?: string): Promise<{ readonly portfolios: readonly PortfolioView[]; readonly failures: readonly { readonly id: string; readonly message: string }[] }>;
  /** 组合视图的变更信号（成交 / 账户 / 策略）；返回退订。 */
  watchChanges(listener: () => void): () => void;
  /**
   * 策略切片的 NAV/PnL 序列（由成交 + mark 观测派生，不读组合表）。
   *
   * 只支持 strategy 切片:account 切片的净值需要场地权益的历史快照,今天没有;
   * 拿我方成交冒充账户净值会把外部活动算丢。
   */
  strategyNav(strategyId: string, options?: { readonly from?: number; readonly to?: number; readonly maxPoints?: number }): Promise<{ readonly strategyId: string; readonly points: readonly NavPoint[] }>;
  /** 账户的执行器 id;行情订阅需要它区分 spot / futures。 */
  accountExecutor(accountId: string): Promise<string | undefined>;
}

/** 执行会话投影里组合/NAV 要用的那几块。 */
export interface ExecutorProjection {
  readonly executorSessionId: string;
  readonly title?: string;
  readonly strategyId?: string;
  readonly createdAt: number;
  readonly failed?: boolean;
  readonly executors?: ExecutorSessionView['executors'];
  readonly reconcile?: ExecutorSessionView['reconcile'];
  readonly accounts: readonly (Partial<Omit<ExecutorSessionView['accounts'][number], 'mode'>> & {
    readonly accountId: string;
    readonly executorId: string;
    readonly mode: string;
    readonly venue: string;
    readonly equity?: string | null;
    readonly initialCash?: number;
  })[];
  readonly positions: readonly {
    readonly accountId: string;
    readonly instrument: OrderInstrumentRef;
    readonly qty: string;
    readonly avg: string;
    readonly mark?: string;
    readonly notional?: string;
    readonly unrealizedPnl?: string;
    readonly liquidationPrice?: string;
    readonly margin?: string;
    readonly leverage?: number;
    readonly marginMode?: 'cross' | 'isolated';
  }[];
  readonly fills: readonly {
    readonly accountId: string;
    readonly instrument?: OrderInstrumentRef;
    readonly fillId?: string;
    readonly executorId?: string;
    readonly mode?: string;
    readonly source?: 'session' | 'external' | 'reconciled';
    readonly side?: 'buy' | 'sell';
    readonly qty: string;
    readonly price: string;
    readonly fee?: string;
    readonly time?: number;
  }[];
}

export interface TradingRuntimeOptions {
  readonly root: string;
  readonly now?: () => number;
  /** 延迟读 agents 服务；没有时信号只落盘、不唤醒。 */
  readonly wakeup?: () => WakeupSink | undefined;
  /** 共享执行器注册表；缺省时每个 runtime 自己建一个（测试/单工作区）。 */
  readonly executors?: ExecutorRegistry;
  /** 共享的账户和策略表；缺省时按 root 现建一份（测试/单运行时）。 */
  readonly stores?: TradingStores;
  /** host 侧账户采样间隔（毫秒）；缺省 60_000。0 或负数表示不采样（测试用）。 */
  readonly sampleIntervalMs?: number;
  /** 执行会话投影；组合、NAV 与账户持仓从它派生。 */
  readonly executorSessions?: () => Promise<readonly ExecutorProjection[]>;
  /** 从本地目录读取组合持仓的展示名。 */
  readonly instrumentName?: (instrument: OrderInstrumentRef) => string | undefined;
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
  readonly marks?: (instrument: OrderInstrumentRef) => Promise<readonly { at: number; price: number }[]>;
  /**
   * 执行器工厂实例化失败的原因。`snapshotOf` 用它把 `executor-missing` 变成
   * 可读的失败说明,而不是静默回落到 paper。
   */
  readonly executorFailure?: (executorId: string) => string | undefined;
  /** 诊断出口(读 mark 失败等旁路故障);缺省静默。 */
  readonly warn?: (message: string) => void;
}

/**
 * 结构化标的的运行时守卫。
 *
 * 类型上已经是 `InstrumentRef`，但旧检查点/旧事件里可能还留着展示串；
 * 组合视图宁可跳过这一条，也不能让一条旧数据把整个 portfolio 读炸。
 */
function structuredInstrumentOf(value: unknown): OrderInstrumentRef | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const row = value as Record<string, unknown>;
  const ticker = typeof row['ticker'] === 'string' ? row['ticker'] : '';
  if (ticker.trim() === '') return undefined;
  return {
    venue: typeof row['venue'] === 'string' ? row['venue'] : '',
    ticker,
    ...(typeof row['market'] === 'string' && row['market'] !== '' ? { market: row['market'] } : {}),
  };
}

/** FillView → 组合成交；数字或标的解析失败就丢掉这一条。 */
function projectionFillOf(
  view: ExecutorProjection,
  fill: ExecutorProjection['fills'][number],
): PortfolioFill | undefined {
  // seed_positions 写入的纸面期初仓也标为 external，只有这条会话自己的期初基线参与归因。
  const seeded = fill.mode === 'paper' && fill.source === 'external'
    && fill.fillId?.startsWith('seed:' + view.executorSessionId + ':');
  // 模拟强平由执行器合成并记作 external；只接受当前执行器与当前会话的清算成交。
  const liquidation = fill.mode === 'paper' && fill.source === 'external' && fill.executorId
    && fill.fillId?.startsWith('liq:' + fill.executorId + ':' + view.executorSessionId + ':')
    && fill.fillId.endsWith(':fill');
  if (!seeded && !liquidation && fill.source && fill.source !== 'session') return undefined;
  const instrument = projectionSymbol(view, fill);
  if (instrument === undefined || fill.side === undefined) return undefined;
  const qty = Number(fill.qty);
  const price = Number(fill.price);
  if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price <= 0) return undefined;
  const fee = fill.fee === undefined ? 0 : Number(fill.fee);
  return {
    instrument,
    side: fill.side,
    qty,
    price,
    fee: Number.isFinite(fee) ? fee : 0,
  };
}

function projectionSymbol(view: ExecutorProjection, row: { accountId: string; instrument?: OrderInstrumentRef }) {
  const instrument = structuredInstrumentOf(row.instrument);
  if (!instrument) return undefined;
  const account = view.accounts.find(a => a.accountId === row.accountId);
  const venue = instrument.venue || account?.venue || '';
  const market = instrument.market || view.executors?.find(e => e.accountId === row.accountId && e.venue === venue)?.marketType;
  return { ...instrument, venue, ...(market && { market }) };
}

type StrategyFill = PortfolioFill & { view: ExecutorProjection; accountId: string };
type StrategyLeg = { inverse: boolean; account: ExecutorProjection['accounts'][number] | undefined; qty: number };
type SnapshotRows = Map<string, ExecutorProjection['positions'][number] | null>;

function holdingKey(view: ExecutorProjection, accountId: string, key: string): string {
  return JSON.stringify([view.executorSessionId, accountId, key]);
}

/**
 * 成交决定策略持仓，快照只补合约字段。先在各会话、账户内净额，再按标的合并，
 * 避免把同名标的的外部仓位、其他策略或已平仓的历史快照算进来。
 */
function strategyPositionFacts(fills: readonly StrategyFill[], rows: SnapshotRows): Map<string, StrategyPositionFacts> {
  const sources = new Map<string, Map<string, StrategyLeg>>();
  for (const { view, accountId, instrument, qty, side } of fills) {
    const key = instrumentKeyOf(instrument);
    const id = holdingKey(view, accountId, key);
    const legs = sources.get(key) ?? new Map<string, StrategyLeg>();
    let leg = legs.get(id);
    if (!leg) {
      const market = instrument.market;
      if (!market || (market !== 'perp' && marketOfKey(market)?.family !== 'perp')) continue;
      leg = { inverse: market.startsWith('inverse-'), account: view.accounts.find(item => item.accountId === accountId), qty: 0 };
      legs.set(id, leg);
      sources.set(key, legs);
    }
    leg.qty += side === 'buy' ? qty : -qty;
  }

  const result = new Map<string, StrategyPositionFacts>();
  for (const [key, sourcesForSymbol] of sources) {
    const legs = [...sourcesForSymbol].filter(([, leg]) => leg.qty !== 0);
    if (!legs.length || legs.some(([, leg]) => Math.sign(leg.qty) !== Math.sign(legs[0]![1].qty))) continue;
    const facts = legs.map(([id, { account, qty, inverse }]): StrategyPositionFacts => {
      const row = rows.get(id);
      if (row === null) return {}; // 同一账户同一标的有多个仓位，无法唯一归属。
      const leverage = row?.leverage ?? account?.leverage;
      const marginMode = row?.marginMode ?? account?.marginMode;
      if (!row) return { leverage, marginMode };
      const held = amount(row.qty);
      if (!held || Math.sign(held) !== Math.sign(qty)) return {};
      // 账户还持有其他份额时，不能把整仓保证金或强平价归给这条策略。
      const exact = Math.abs(held - qty) <= Math.abs(qty) * 1e-10;
      const face = inverse ? amount(row.notional) : undefined;
      return {
        leverage, marginMode,
        margin: exact ? amount(row.margin) : undefined,
        liquidationPrice: exact ? amount(row.liquidationPrice) : undefined,
        inverseFace: face ? Math.abs(face * qty / held) : undefined,
      };
    });
    const first = facts[0]!;
    const total = (field: 'margin' | 'inverseFace') => facts.every(item => (item[field] ?? 0) > 0)
      ? facts.reduce((sum, item) => sum + item[field]!, 0) : undefined;
    const leverage = facts.every(item => item.leverage === first.leverage) ? first.leverage : undefined;
    const marginMode = facts.every(item => item.marginMode === first.marginMode) ? first.marginMode : undefined;
    const margin = total('margin');
    const inverseFace = total('inverseFace');
    result.set(key, {
      ...(leverage !== undefined && leverage > 0 && Number.isFinite(leverage) && { leverage }),
      ...(marginMode && { marginMode }),
      ...(margin !== undefined && { margin }),
      ...(inverseFace !== undefined && { inverseFace }),
      ...(facts.length === 1 && first.liquidationPrice && first.liquidationPrice > 0 && { liquidationPrice: first.liquidationPrice }),
    });
  }
  return result;
}

/** strategy.status 的跨会话成交归因，与资产页的会话持仓分开。 */
function attributedStrategyView(
  strategy: Strategy, sessions: readonly ExecutorProjection[], projections: readonly ExecutorProjection[], at: number,
): PortfolioView {
  const prices = new Map<string, { at: number; price: number }>();
  const snapshotRows: SnapshotRows = new Map();
  for (const view of projections) {
    for (const row of view.positions) {
      const instrument = projectionSymbol(view, row);
      if (!instrument) continue;
      const key = instrumentKeyOf(instrument);
      if (view.strategyId !== undefined) {
        const id = holdingKey(view, row.accountId, key);
        snapshotRows.set(id, snapshotRows.has(id) ? null : row);
      }
      const price = amount(row.mark);
      if (price === undefined || price <= 0) continue;
      const time = view.accounts.find(a => a.accountId === row.accountId)?.observedAt ?? view.createdAt;
      if ((prices.get(key)?.at ?? -Infinity) < time) prices.set(key, { at: time, price });
    }
  }
  const priceMap = new Map(Array.from(prices, ([key, item]) => [key, item.price]));
  const fills = sessions.flatMap(view => view.fills.flatMap(raw => {
    const fill = projectionFillOf(view, raw);
    return fill ? [{ ...fill, view, accountId: raw.accountId, at: raw.time ?? view.createdAt }] : [];
  })).sort((a, b) => a.at - b.at);
  return buildStrategyPortfolio({
    strategyId: strategy.id, label: strategy.name, asOf: at, fills, marks: priceMap,
    positionFacts: strategyPositionFacts(fills, snapshotRows),
  });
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
  const { accounts, strategies } = options.stores ?? createTradingStores({ root });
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

  /** 通知组合订阅者；单个监听器抛错不阻断写路径。 */
  function notifyPortfolioChange(): void {
    for (const listener of [...portfolioListeners]) {
      try {
        listener();
      } catch (error) {
        warn(`组合变更通知失败:${describeError(error)}`);
      }
    }
  }

  // 先收窄:`strategyNav` 的同名形参(options = 区间/降采样选项)会遮住构造参数。
  const marksSource = options.marks;
  const executorFailureOf = options.executorFailure;
  if (!riskRules.list().some((rule) => rule.id === 'full-access')) riskRules.register(createFullAccessRule());
  if (!riskRules.list().some((rule) => rule.id === 'human-approval')) riskRules.register(createHumanApprovalRule());
  // 核心不注册兜底执行器，paper 也由 provider 的执行器工厂注册。
  const executors = options.executors ?? createExecutorRegistry();
  /** 组合视图的变更监听；账户/策略写入与成交 append 都在这里汇合。 */
  const portfolioListeners = new Set<() => void>();
  const executorSessions = new Map<string, ExecutorSession>();
  /** paper 的持仓从执行器账本读取。 */
  const paperExecutors = new Map<string, TradingExecutor>();
  const paths = new Map<string, string>();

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
  async function snapshotOf(account: TradingAccount, explicit?: ExecutorSession): Promise<TradingAccountSnapshot> {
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

  return {
    workspaceRoot: root,
    accounts,
    strategies,
    executors,

    async createAccount(account, baseRevision, credentials) {
      const result = await accounts.create(account, baseRevision);
      if (credentials !== undefined) {
        await writeAccountCredentials(result.value, credentials);
      }
      notifyPortfolioChange();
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
      notifyPortfolioChange();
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
      notifyPortfolioChange();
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
      const listing = await listStrategyFiles(store, strategy);
      return { ...listing, absolutePath: resolve(root, listing.path) };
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
      return await writeSignalScript(store, strategy, input);
    },

    async removeSignalScript(strategyId) {
      const snapshot = await strategies.read();
      const strategy = snapshot.items.find((item) => item.id === strategyId);
      if (strategy === undefined) throw new Error('strategy-not-found');
      return removeSignalScript(store, strategy);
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
      await executors.get(current.executorId)?.credentials?.validateUpdate?.(current, parsed.value, credentials);
      const result = await accounts.update(accountId, patch, snapshot.revision);
      if (credentials !== undefined) {
        await writeAccountCredentials(result.value, credentials);
      }
      notifyPortfolioChange();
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
      try {
        openPositions = await positionsOfAccount(current);
      } catch {
        /*
         * 密钥坏了/交易所不可达时也不能把账户锁死在本地:用户需要能删掉一个
         * 配错的账户。删除只影响本地配置,交易所仓位不会消失。
         */
      }
      if (openPositions.length > 0) throw new Error('position-open');
      const result = await accounts.remove(accountId, snapshot.revision);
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
      notifyPortfolioChange();
      return result;
    },

    async egressIp() {
      const fetchImpl: EgressFetch = options.egress === undefined
        ? (url, init) => fetch(url, init) as unknown as Promise<EgressResponse>
        : await options.egress();
      return await probeEgressIp(fetchImpl);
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
      return await strategies.update(strategyId, { attachedSessionId: sessionId }, snapshot.revision);
    },

    async detachStrategy(strategyId) {
      const snapshot = await strategies.read();
      const current = snapshot.items.find((item) => item.id === strategyId);
      if (current === undefined) throw new Error('strategy-not-found');
      return await strategies.update(strategyId, { attachedSessionId: undefined }, snapshot.revision);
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
        return positions.flatMap((position) => {
          const instrument = position['instrument'];
          const qty = position['qty'];
          const avgPrice = position['avgPrice'];
          if (typeof instrument !== 'object' || instrument === null || typeof qty !== 'number' || typeof avgPrice !== 'number') return [];
          const row = instrument as { venue?: unknown; ticker?: unknown; market?: unknown };
          if (typeof row.venue !== 'string' || typeof row.ticker !== 'string') return [];
          const markPrice = typeof position['markPrice'] === 'number' ? position['markPrice'] : avgPrice;
          const notional = typeof position['notional'] === 'number' ? position['notional'] : qty * markPrice;
          return [{ instrument: { venue: row.venue, ticker: row.ticker, ...(typeof row.market === 'string' ? { market: row.market } : {}) }, qty, avgPrice, markPrice, notional }];
        });
      }
      return [];
    },

    async portfolioViews(strategyId) {
      const at = now();
      const [configured, definitions, projections] = await Promise.all([
        strategyId === undefined ? accounts.read().then(snapshot => snapshot.items) : [],
        strategies.read(), options.executorSessions?.() ?? [],
      ]);
      const failures: Array<{ id: string; message: string }> = [];
      const accountViews: PortfolioView[] = [];
      for (const config of configured) {
        if (config.mode === 'paper') continue;
        // 实盘只认常驻会话。测试账户在多个会话出现时只取最近一次观测，不能重复相加。
        const latest = projections.flatMap(view => {
          if ((config.mode === 'live') !== (view.executorSessionId === LIVE_EXECUTOR_SESSION_ID)) return [];
          const account = view.accounts.find(a => a.accountId === config.id &&
            a.executorId === config.executorId && a.mode === config.mode);
          return account ? [{ view, account, time: account.observedAt ?? view.createdAt }] : [];
        }).sort((a, b) => b.time - a.time)[0];
        const asset = latest && accountAssetView(latest.view, latest.account, config, latest.time, () => {
          // 部分执行器只报告权益。缺少已实现盈亏时，界面只统计该账户本会话记录的成交。
          const fills = latest.view.fills.flatMap(raw => {
            if (raw.accountId !== config.id) return [];
            const fill = projectionFillOf(latest.view, raw);
            return fill ? [fill] : [];
          });
          return bookFromFills(fills).realizedPnl;
        });
        if (asset) accountViews.push(asset);
        else failures.push({ id: 'acct:' + config.id, message: latest ? '执行会话持仓或估值不完整' : '缺少执行会话账户快照' });
      }

      const portfolios = accountViews.sort((a, b) => a.id.localeCompare(b.id));
      for (const strategy of [...definitions.items].sort((a, b) => a.id.localeCompare(b.id))) {
        if (strategyId !== undefined && strategyId !== strategy.id) continue;
        const sessions = projections.filter(view => view.strategyId === strategy.id);
        if (strategyId !== undefined) {
          if (sessions.some(view => view.failed)) {
            failures.push({ id: 'strat:' + strategy.id, message: '策略执行会话快照不可用' });
          } else {
            portfolios.push(attributedStrategyView(strategy, sessions, projections, at));
          }
          continue;
        }
        const scope = { kind: 'strategy', strategyId: strategy.id } as const;
        if (!sessions.length) {
          portfolios.push({
            id: portfolioViewId(scope), scope, label: strategy.name, asOf: at, positions: [],
            exposure: { net: 0, gross: 0 }, realizedPnl: 0, unrealizedPnl: 0,
          });
        }
        sessions.sort((a, b) => b.createdAt - a.createdAt || a.executorSessionId.localeCompare(b.executorSessionId));
        for (const session of sessions) {
          const asset = strategySessionAssetView(session, strategy.name);
          if (asset) portfolios.push(asset);
          else failures.push({
            id: portfolioViewId({ ...scope, executorSessionId: session.executorSessionId }),
            message: '策略执行会话持仓快照不可用',
          });
        }
      }
      const { instrumentName } = options;
      if (strategyId !== undefined || instrumentName === undefined) return { portfolios, failures };
      // 在估值和对账完成后补名称，不将目录字段写回账本或改变持仓的市场。
      const named = portfolios.map((view) => ({
        ...view,
        positions: view.positions.map((position) => {
          const { instrument } = position;
          const market = instrument.market ?? view.executor?.marketType;
          try {
            const name = instrumentName(market === undefined ? instrument : { ...instrument, market })?.trim();
            if (!name || name === instrument.ticker) return position;
            return { ...position, instrument: { ...instrument, name } };
          } catch {
            // 目录不可用时仍交付完整的持仓和估值。
            return position;
          }
        }),
      }));
      return { portfolios: named, failures };
    },

    watchChanges(listener) {
      portfolioListeners.add(listener);
      return () => { portfolioListeners.delete(listener); };
    },

    async strategyNav(strategyId, navOptions = {}) {
      const strategiesSnapshot = await strategies.read();
      if (!strategiesSnapshot.items.some((item) => item.id === strategyId)) throw new Error('strategy-not-found');
      const fills: NavFill[] = [];
      const projections = await options.executorSessions?.() ?? [];
      for (const projection of projections) {
        if (projection.strategyId !== strategyId) continue;
        if (projection.failed) throw new Error('strategy-session-unavailable');
        for (const raw of projection.fills) {
          const fill = projectionFillOf(projection, raw);
          if (fill === undefined || raw.time === undefined || !Number.isFinite(raw.time)) continue;
          fills.push({ ...fill, at: raw.time });
        }
      }
      /*
       * mark 来自行情落盘缓存(按标的的一组收盘价),不是这里落盘的观测流水:
       * 历史在 `.dsh/invest/cache/bars.sqlite` 里,和 K 线是同一份事实。
       *
       * 读失败只让这一段曲线缺席(NAV 仍有成交点);**不折成空数据**去冒充
       * '这段时间没有行情' —— 那会让曲线看起来像价格原地不动。
       */
      const marks: NavMark[] = [];
      const source = marksSource;
      if (source !== undefined) {
        const instruments = new Map(fills.map((fill) => [instrumentKeyOf(fill.instrument), fill.instrument]));
        for (const [key, instrument] of instruments) {
          let points: readonly { at: number; price: number }[] = [];
          try {
            points = await source(instrument);
          } catch (error) {
            warn(`读 ${key} 的 mark 失败:${String(error)}`);
            continue;
          }
          for (const point of points) {
            if (!Number.isFinite(point.at) || !Number.isFinite(point.price) || point.price <= 0) continue;
            marks.push({ at: point.at, instrument, price: point.price });
          }
        }
      }
      return { strategyId, points: navSeries(fills, marks, navOptions) };
    },

    async accountExecutor(accountId) {
      return (await accountById(accountId))?.executorId;
    },

    dispose() {},
  };
}
