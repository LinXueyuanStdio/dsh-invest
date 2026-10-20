/**
 * 工作区交易运行时：账户/Portfolio 存储 + 每个 Run 的目录、journal、订单门。
 *
 * 与 agent session 同进程运行；没有子进程、ctx.jobs 或 IPC。同一个工作区根只有
 * 一个 runtime，因此 Run journal 只有一个写者。
 *
 * @module dsh-invest/host/trading/runtime
 */

import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import {
  parseAccount,
  parsePortfolio,
  parseRun,
  slugOf,
  stricterLimits,
  type OrderIntent,
  type Portfolio,
  type RiskLimits,
  type AccountState,
  type AdmissionAck,
  type RiskMode,
  type PriceObservation,
  type Signal,
  type TradingAccount,
  type TradingRun,
  type AccountSummary,
  type PositionView,
  type TriggerSpec,
  type TriggerState,
  type RunSummary,
  type ProtectiveOrder,
  type ProtectiveOrderInput,
  protectiveCrossed,
} from '../../shared/trading/index.ts';
import type { BacktestBar, BacktestRunResult } from '../../shared/backtest/engines.ts';
import { createAdmissionGate, type WakeupSink } from './admission.ts';
import { createApprovalQueue, type ApprovalQueue, type StoredApproval } from './approval-queue.ts';
import { createCollectionStore, type CollectionStore } from './collection-store.ts';
import { createExecutorRegistry, type ExecutorRegistry } from './executors.ts';
import { createFileStore, type FileStore } from './file-store.ts';
import { createRunJournal, type JournalKind, type RunJournal } from './journal.ts';
import { listRunFiles as listRunFilesIn, type RunFile } from './run-files.ts';
import { readRunSummary } from './run-summaries.ts';
import { createTriggerEngine } from './triggers.ts';
import { createOrderGate, type ApprovalOutcome, type OrderResult } from './order-gate.ts';
import { createPaperExecutor, type PaperAccountSnapshot, type PaperExecutor, type PaperFill, type PaperPosition } from './paper.ts';
import { createProtectiveOrderStore } from './protective.ts';
import { createCoreLimitsPolicy, createRiskRegistry, type RiskRegistry } from './risk.ts';
import { createSecretStore, type SecretStore, type SecretValues } from './secret-store.ts';
import { ensureStrategyDocument, readStrategyDocument, strategyPath, writeStrategyDocument, type StrategyDocument } from './strategy-document.ts';

/** 建 Run 的输入。 */
export interface CreateRunInput {
  readonly portfolioId: string;
  readonly accountId: string;
  readonly name: string;
  readonly slug?: string;
  /** 缺省 `live`:旧的调用方不需要知道回测。 */
  readonly kind?: TradingRun['kind'];
  readonly riskMode?: RiskMode;
  /** 策略级硬上限;缺省时用账户限额。 */
  readonly riskLimits?: RiskLimits;
  readonly dataProviderId?: string;
  readonly sessionId?: string;
}

/**
 * 回测落 Run 的输入。
 *
 * 引擎已经由调用方(路由)跑完:`result` 是这一次计算的**事实**,runtime 只负责
 * 把它和 Run 一起原子落盘。把引擎执行留在路由里,失败时连 Run 都不会建出来。
 */
export interface CreateBacktestRunInput extends CreateRunInput {
  readonly bars: readonly BacktestBar[];
  readonly result: BacktestRunResult;
}

/** 回测 Run 的创建结果。 */
export interface BacktestRunCreated {
  readonly run: TradingRun;
  readonly result: BacktestRunResult;
}

/** 一次落 Run 的额外形态:起始状态与 result.json 的正文。 */
interface RunSeed {
  readonly status: TradingRun['status'];
  readonly stoppedAt?: number;
  /**
   * 缺省写空绩效(实盘 Run 的起点);回测用它写引擎结果。
   * `lastTransactionSeq` 是本次 journal 里最后一条交易的 seq,写进 `lastTransactionSeq`。
   */
  readonly resultOf?: (run: TradingRun, startingEquity: number, lastTransactionSeq: number) => Record<string, unknown>;
  /** checkpoint 之前追加的 transactions;回测用它把成交写进 journal。 */
  readonly recordTransactions?: (run: TradingRun) => Promise<void>;
}

/** 下单输入（runtime 补 account/run）。 */
export interface PlaceInput {
  readonly runId: string;
  readonly intent: OrderIntent;
  readonly approval: ApprovalOutcome;
  readonly dryRun?: boolean;
  readonly killSwitch?: boolean;
}

/** 运行时。 */
export interface TradingRuntime {
  readonly accounts: CollectionStore<TradingAccount>;
  readonly portfolios: CollectionStore<Portfolio>;
  readonly executors: ExecutorRegistry;
  createAccount(account: TradingAccount, baseRevision: number, credentials?: SecretValues): Promise<{ value: TradingAccount; revision: number }>;
  createPortfolio(portfolio: Portfolio, baseRevision: number): Promise<{ value: Portfolio; revision: number }>;
  readStrategyDocument(portfolioId: string): Promise<StrategyDocument>;
  writeStrategyDocument(portfolioId: string, markdown: string): Promise<StrategyDocument>;
  readonly riskPolicies: RiskRegistry;
  readonly approvals: ApprovalQueue;
  createRun(input: CreateRunInput): Promise<TradingRun>;
  /**
   * 把一次回测落成 Run(`kind: 'backtest'`,直接 stopped)。
   *
   * 不启动、不建订单门、不派单;只写 checkpoint/result.json 与 journal 目录。
   */
  createBacktestRun(input: CreateBacktestRunInput): Promise<BacktestRunCreated>;
  startRun(runId: string, approval?: ApprovalOutcome): Promise<TradingRun>;
  pauseRun(runId: string): Promise<TradingRun>;
  stopRun(runId: string): Promise<TradingRun>;
  status(runId: string): TradingRun;
  listRuns(): readonly TradingRun[];
  placeOrder(input: PlaceInput): Promise<OrderResult>;
  readJournal(runId: string, kind: JournalKind, fromSeq?: number, limit?: number): Promise<{ records: Array<Record<string, unknown>>; lastSeq: number; badTail: boolean }>;
  readSnapshot(runId: string, name: 'checkpoint.json' | 'result.json'): Promise<unknown>;
  readLog(runId: string): Promise<string>;
  /** Run 目录里的文件清单;只给文件名与字节数(不伪造 mtime)。 */
  listRunFiles(runId: string): Promise<readonly RunFile[]>;
  /** 一次读多格 Run 的列表指标；未知 id 与单格损坏的 Run 不进结果（界面据此显示 `—`）。 */
  summarizeRuns(ids: readonly string[]): Promise<Record<string, RunSummary>>;
  recover(): Promise<void>;
  emitSignal(signal: Signal): Promise<AdmissionAck>;
  addTrigger(spec: TriggerSpec): Promise<TriggerSpec>;
  removeTrigger(id: string): Promise<boolean>;
  listTriggers(runId?: string): readonly TriggerSpec[];
  listTriggerStates(runId?: string): readonly TriggerState[];
  setKillSwitch(runId: string, latched: boolean): Promise<void>;
  updateAccount(accountId: string, patch: Partial<TradingAccount>, credentials?: SecretValues): Promise<{ value: TradingAccount; revision: number }>;
  removeAccount(accountId: string): Promise<{ revision: number }>;
  /** 删除一个还没有 Run 的 Portfolio;rollback 用,也防止把 Run 变成孤儿。 */
  removePortfolio(portfolioId: string, baseRevision: number): Promise<{ revision: number }>;
  testAccount(accountId: string): Promise<{ ok: true; state: AccountState } | { ok: false; code: string; message: string }>;
  addAccountToPortfolio(portfolioId: string, accountId: string): Promise<{ value: Portfolio; revision: number }>;
  removeAccountFromPortfolio(portfolioId: string, accountId: string): Promise<{ value: Portfolio; revision: number }>;
  readAudit(limit?: number): Promise<Array<Record<string, unknown>>>;
  setActiveAccount(portfolioId: string, accountId: string): Promise<{ value: Portfolio; revision: number }>;
  attachPortfolio(portfolioId: string, sessionId: string): Promise<{ value: Portfolio; revision: number }>;
  detachPortfolio(portfolioId: string): Promise<{ value: Portfolio; revision: number }>;
  observePrice(input: PriceObservation): Promise<readonly AdmissionAck[]>;
  positions(accountId: string): readonly PaperPosition[];
  accountPositions(accountId: string): Promise<readonly PositionView[]>;
  accountSummary(accountId: string): Promise<AccountSummary>;
  addProtectiveOrder(input: ProtectiveOrderInput): Promise<ProtectiveOrder>;
  listProtectiveOrders(runId?: string): readonly ProtectiveOrder[];
  cancelProtectiveOrder(id: string): Promise<boolean>;
  openOrders(runId: string): Promise<readonly unknown[]>;
  cancelOrder(runId: string, clientOrderId: string): Promise<boolean>;
  reconcileRun(runId: string): Promise<{ ok: boolean; message?: string }>;
  resolveUnknownOrder(runId: string, clientOrderId: string): Promise<TradingRun>;
}

/** 构造参数。 */
export interface TradingRuntimeOptions {
  readonly root: string;
  readonly now?: () => number;
  /** 延迟读 agents 服务；没有时信号只落盘、不唤醒。 */
  readonly wakeup?: () => WakeupSink | undefined;
  /** 共享执行器注册表；缺省时每个 runtime 自己建一个（测试/单工作区）。 */
  readonly executors?: ExecutorRegistry;
  /** 共享风控注册表；缺省时每个 runtime 自己建一个并注入 core:limits。 */
  readonly riskPolicies?: RiskRegistry;
}

/** Run 的 resume 元信息。 */
function checkpointOf(run: TradingRun, lastSeq: Record<string, number>): Record<string, unknown> {
  return {
    schemaVersion: 1,
    runId: run.id,
    slug: run.slug,
    name: run.name,
    portfolioId: run.portfolioId,
    accountId: run.accountId,
    kind: run.kind ?? 'live',
    executionMode: run.executionMode,
    sessionId: run.sessionId,
    status: run.status,
    riskMode: run.riskMode,
    riskPolicies: run.riskPolicies,
    riskLimitsSnapshot: run.riskLimitsSnapshot,
    dataProviderId: run.dataProviderId,
    killSwitch: run.killSwitch === true,
    createdAt: run.createdAt,
    startedAt: run.startedAt,
    stoppedAt: run.stoppedAt,
    lastSeq,
  };
}

/** 初始 result。 */
function emptyResult(run: TradingRun, startingEquity = 0): Record<string, unknown> {
  return {
    schemaVersion: 1,
    runId: run.id,
    asOf: run.createdAt,
    lastTransactionSeq: 0,
    data: { providerId: run.dataProviderId, from: run.createdAt, to: run.createdAt },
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
 * @param run - 刚建出来的 Run(用它的 id 与数据源)。
 * @param result - 引擎结果。
 * @param bars - 本次回测的 K 线,用来记录数据窗口。
 * @param now - 落盘时刻。
 * @param lastTransactionSeq - 已写进 journal 的最后一条交易 seq。
 * @returns `result.json` 的正文。
 */
function backtestResultOf(run: TradingRun, result: BacktestRunResult, bars: readonly BacktestBar[], now: number, lastTransactionSeq: number): Record<string, unknown> {
  const first = bars[0]?.time;
  const last = bars.at(-1)?.time;
  const fees = result.trades.reduce((sum, trade) => sum + (Number.isFinite(trade.fee) ? trade.fee : 0), 0);
  return {
    schemaVersion: 1,
    runId: run.id,
    kind: 'backtest',
    engineId: result.engineId,
    asOf: now,
    lastTransactionSeq,
    data: {
      providerId: run.dataProviderId,
      from: first ?? run.createdAt,
      to: last ?? run.createdAt,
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

/** README 模板。 */
function readmeOf(run: TradingRun): string {
  return `# Run: ${run.name}\nslug: ${run.slug}   status: ${run.status}   account: ${run.accountId} (${run.executionMode})\nriskMode: ${run.riskMode}\n\n## 先读什么\n1. checkpoint.json  —— 只放 resume 元信息，不是状态快照\n2. result.json      —— 当前绩效快照；历史在 positions.jsonl\n3. transactions.jsonl —— 资金/订单事实，最高权威\n4. events.jsonl     —— 行情/信号/准入/订单状态；用于还原“为什么”\n5. run.log          —— 人读日志；不参与恢复\n\n## 常用 jq\njq -c 'select(.type=="fill")' transactions.jsonl | tail -5\njq -c 'select(.type=="signal")' events.jsonl | tail -5\njq '.metrics' result.json\n\n## 不变量\n- 不要手改 .jsonl 或 checkpoint；只追加、不重排。\n- 恢复只信 transactions.jsonl 的重放 + 交易所对账。\n- 宿主重启后 Run 先 interrupted；先对账，再由人 resume。\n`;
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
  const secrets: SecretStore = createSecretStore(store, root);
  const accounts = createCollectionStore({
    file: join(root, 'accounts.json'),
    key: 'accounts',
    parse: parseAccount,
    idOf: (account) => account.id,
  });
  const portfolios = createCollectionStore({
    file: join(root, 'portfolios.json'),
    key: 'portfolios',
    parse: parsePortfolio,
    idOf: (portfolio) => portfolio.id,
  });
  const paper: PaperExecutor = createPaperExecutor({ now });
  const approvals = createApprovalQueue({
    now,
    onEvent: (event) => {
      void store.append('audit.jsonl', `${JSON.stringify({ ...event, at: now() })}\n`).catch(() => undefined);
      void saveApprovals().catch(() => undefined);
    },
  });

  async function saveApprovals(): Promise<void> {
    await store.replace('approvals.json', `${JSON.stringify({ schemaVersion: 1, entries: approvals.snapshot() }, null, 2)}\n`);
  }
  const riskPolicies = options.riskPolicies ?? createRiskRegistry();
  if (!riskPolicies.list().some((policy) => policy.id === 'core:limits')) {
    riskPolicies.register(createCoreLimitsPolicy());
  }
  const executors = options.executors ?? createExecutorRegistry();
  if (executors.get('paper') === undefined) {
    executors.register({
      id: 'paper',
      modes: ['paper'],
      orderTypes: ['limit', 'market'],
      place: (intent, account) => paper.place(intent, account),
      probe: async () => ({ state: 'connected' }),
    });
  }
  const triggers = createTriggerEngine();
  const protective = createProtectiveOrderStore();
  const protectivePrevious = new Map<string, number>();
  const marks = new Map<string, number>();
  const killSwitches = new Set<string>();
  const admission = createAdmissionGate({
    sink: {
      status: (sessionId) => options.wakeup?.()?.status(sessionId),
      deliver: async (sessionId, route, signal) => options.wakeup?.()?.deliver(sessionId, route, signal) ?? false,
    },
    now,
  });
  const runs = new Map<string, TradingRun>();
  const journals = new Map<string, RunJournal>();
  const gates = new Map<string, ReturnType<typeof createOrderGate>>();
  const paths = new Map<string, string>();
  /*
   * 已预留、还没落盘的 slug(按 portfolioId 分组)。`createRunWith` 在第一个 await
   * 之前就把 slug 订下来:只查 `runs` 的话,两个并发请求会都读到"还没有这条 Run",
   * 随后用同一个目录互相覆盖。
   */
  const pendingSlugs = new Map<string, Set<string>>();
  let recovered = false;

  /**
   * 同步预留一个 slug;返回释放函数(失败路径也必须调)。
   * @param portfolioId - Portfolio id。
   * @param slug - 本次要用的 Run slug。
   * @returns 释放预留。
   */
  function reserveSlug(portfolioId: string, slug: string): () => void {
    let pending = pendingSlugs.get(portfolioId);
    if (pending === undefined) {
      pending = new Set();
      pendingSlugs.set(portfolioId, pending);
    }
    if (pending.has(slug)) throw new Error('slug-taken');
    pending.add(slug);
    return () => {
      pending.delete(slug);
      if (pending.size === 0) pendingSlugs.delete(portfolioId);
    };
  }

  function errorCodeOf(error: unknown): string | undefined {
    if (typeof error !== 'object' || error === null) return undefined;
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }

  /** `BINANCE:BTCUSDT` 与 `BTC/USDT` 视为同一标的。 */
  function sameInstrument(left: string, right: string): boolean {
    const key = (value: string): string => (value.includes(':') ? value.slice(value.indexOf(':') + 1) : value)
      .replace(/[^a-z0-9]/gi, '').toUpperCase();
    return key(left) === key(right);
  }

  /*
   * Run 目录在**策略目录之下**(输入 54):`strategies/<slug>/runs/<run>`。不是与
   * `strategies/` 平级的 `runs/<strategy>/<run>` —— 页面上的路径字符串都按这一条。
   */
  function runDirOf(portfolioSlug: string, runSlug: string): string {
    return `strategies/${portfolioSlug}/runs/${runSlug}`;
  }

  function pathOf(run: TradingRun): string {
    /*
     * portfolioId 就是 slug(见 createPortfolio 的约定);兜底只在 paths 丢失时用,
     * 例如恢复半途失败。真值仍然优先读 paths。
     */
    return paths.get(run.id) ?? runDirOf(run.portfolioId, run.slug);
  }

  function journalOf(run: TradingRun): RunJournal {
    const existing = journals.get(run.id);
    if (existing !== undefined) return existing;
    const journal = createRunJournal({ store, runId: run.id, dir: pathOf(run), now });
    journals.set(run.id, journal);
    return journal;
  }

  function replace(run: TradingRun, status: TradingRun['status'], extra: Partial<TradingRun> = {}): TradingRun {
    return { ...run, status, ...extra };
  }

  async function save(run: TradingRun, lastSeq: Record<string, number> = {}): Promise<void> {
    await journalOf(run).replaceSnapshot('checkpoint.json', checkpointOf(run, lastSeq));
  }

  async function saveTriggers(run: TradingRun): Promise<void> {
    await store.replace(`${pathOf(run)}/triggers.json`, `${JSON.stringify({ schemaVersion: 1, triggers: triggers.list(run.id), states: triggers.states(run.id) }, null, 2)}\n`);
  }

  async function savePaper(): Promise<void> {
    await store.replace('paper.json', `${JSON.stringify(paper.snapshot(), null, 2)}\n`);
  }

  let protectiveSave: Promise<void> = Promise.resolve();

  /** 串行写保护单快照,避免两次并发 add 互相覆盖。 */
  function saveProtective(): Promise<void> {
    protectiveSave = protectiveSave.catch(() => undefined).then(() => store.replace(
      'protective-orders.json',
      `${JSON.stringify({ schemaVersion: 1, orders: protective.snapshot() }, null, 2)}\n`,
    ));
    return protectiveSave;
  }

  async function refreshResult(run: TradingRun, account: TradingAccount): Promise<void> {
    const journal = journalOf(run);
    const transactions = await journal.read('transactions');
    const fills = transactions.records.filter((record) => record.type === 'fill');
    // 页签计数读 metrics:journal 只取最近 20 条,不能拿窗口长度冒充总数。
    const orders = transactions.records.filter((record) => record.type === 'intent').length;
    const fees = fills.reduce((sum, record) => {
      const fill = record['fill'] as Record<string, unknown> | undefined;
      return sum + (typeof fill?.['feeNotional'] === 'number' ? fill['feeNotional'] : 0);
    }, 0);
    const accountSnapshot = await snapshotOf(account);
    const cost = accountSnapshot.positions.reduce((sum, position) => sum + position.notional, 0);
    const cash = accountSnapshot.cash;
    const equity = cash + cost;
    const stats = await accountStats(account);
    const startingEquity = account.balance ?? 10_000;
    const pnl = equity - startingEquity;
    await journal.replaceSnapshot('result.json', {
      schemaVersion: 1, runId: run.id, asOf: now(), lastTransactionSeq: transactions.lastSeq,
      data: { providerId: run.dataProviderId, from: run.createdAt, to: now() },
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
    readonly positions: readonly PositionView[];
    /** 衍生品账户的权益;缺省时按 `cash + Σ notional` 汇总(现货口径)。 */
    readonly equity?: number;
  }

  async function credentialsOf(account: TradingAccount): Promise<SecretValues | undefined> {
    return await secrets.get(account.id, account.mode);
  }

  async function snapshotOf(account: TradingAccount): Promise<AccountSnapshot> {
    const executor = executors.get(account.executorId);
    if (executor?.snapshot !== undefined) return await executor.snapshot(account, await credentialsOf(account));
    const positions = paper.positions(account.id).map((position) => {
      const markPrice = marks.get(position.instrumentId) ?? position.avgPrice;
      return { ...position, markPrice, notional: position.qty * markPrice };
    });
    return { cash: paper.cash(account.id, account.balance ?? 10_000), positions };
  }

  async function positionsOfAccount(account: TradingAccount): Promise<readonly PositionView[]> {
    return (await snapshotOf(account)).positions;
  }

  async function accountStats(account: TradingAccount): Promise<AccountStats> {
    const start = new Date(now());
    start.setUTCHours(0, 0, 0, 0);
    const since = start.getTime();
    const fills: FillRow[] = [];
    let filledNotional = 0;
    let acceptedOrders = 0;
    for (const run of runs.values()) {
      if (run.accountId !== account.id) continue;
      /*
       * 回测成交不是账户事实:算进当日成交额/订单数会白白吃掉 live 的风控额度,
       * 算进持仓更会让 paper 账户凭空多出一笔仓位。
       */
      if (run.kind === 'backtest') continue;
      const transactions = await journalOf(run).read('transactions');
      for (const record of transactions.records) {
        const at = typeof record['at'] === 'number' ? record['at'] : 0;
        if (record['type'] === 'intent' && at >= since) acceptedOrders += 1;
        if (record['type'] !== 'fill') continue;
        const fill = record['fill'] as Record<string, unknown> | undefined;
        if (fill === undefined || (fill['side'] !== 'buy' && fill['side'] !== 'sell')) continue;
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
    let cash = account.balance ?? 10_000;
    const open = new Map<string, { qty: number; avgPrice: number }>();
    const last = new Map<string, number>();
    let peak = cash;
    let dayStartEquity = cash;
    let maxDrawdownPct = 0;
    let consecutiveLosses = 0;
    let wins = 0;
    let losses = 0;
    for (const fill of fills) {
      const current = open.get(fill.instrumentId);
      if (fill.side === 'buy') {
        cash -= fill.notional;
        const qty = (current?.qty ?? 0) + fill.qty;
        const avgPrice = current === undefined
          ? fill.price
          : (current.qty * current.avgPrice + fill.notional) / qty;
        open.set(fill.instrumentId, { qty, avgPrice });
      } else {
        cash += fill.notional;
        if (current !== undefined && current.qty >= fill.qty) {
          const realized = (fill.price - current.avgPrice) * fill.qty;
          consecutiveLosses = realized < 0 ? consecutiveLosses + 1 : 0;
          if (realized > 0) wins += 1;
          if (realized < 0) losses += 1;
          const qty = current.qty - fill.qty;
          if (qty === 0) open.delete(fill.instrumentId);
          else open.set(fill.instrumentId, { ...current, qty });
        }
      }
      last.set(fill.instrumentId, fill.price);
      let value = 0;
      for (const [instrumentId, position] of open) {
        value += position.qty * (last.get(instrumentId) ?? position.avgPrice);
      }
      const equity = cash + value;
      if (fill.at < since) dayStartEquity = equity;
      peak = Math.max(peak, equity);
      if (peak > 0) maxDrawdownPct = Math.max(maxDrawdownPct, ((peak - equity) / peak) * 100);
    }
    let currentValue = 0;
    for (const [instrumentId, position] of open) {
      currentValue += position.qty * (marks.get(instrumentId) ?? last.get(instrumentId) ?? position.avgPrice);
    }
    const equity = cash + currentValue;
    peak = Math.max(peak, equity);
    if (peak > 0) maxDrawdownPct = Math.max(maxDrawdownPct, ((peak - equity) / peak) * 100);
    return {
      drawdownPct: maxDrawdownPct,
      consecutiveLosses,
      filledNotional,
      acceptedOrders,
      pnl: equity - dayStartEquity,
      wins,
      losses,
    };
  }

  /**
   * 这个 Run 真正生效的硬上限:策略级快照与账户上限里更严的那份。
   *
   * 快照在 Run 创建时冻结(向导第 ④ 步),账户上限则可能后来被收紧;只认快照会绕过
   * 账户的收紧,只认账户又会让向导里设的上限形同虚设。两份都留着,取 min。
   *
   * 白名单的空数组在两边的含义不同:策略级空 = 「不额外限制」(向导的文案),所以直接
   * 沿用账户那份;账户白名单空 = 「谁也不许」,交集自然为空。
   * @param run - Run(带创建时的快照)。
   * @param account - 当前账户。
   * @returns 生效上限。
   */
  function effectiveLimits(run: TradingRun, account: TradingAccount): RiskLimits {
    const snapshot = run.riskLimitsSnapshot;
    // 旧 checkpoint 没有快照:那一份就是账户自己的上限,合并结果也是它。
    const strategy = snapshot === undefined
      ? account.limits
      : snapshot.symbolAllowlist.length === 0
        // 策略白名单空 = 「不额外限制」,沿用账户那份;空账户白名单仍是「谁也不许」。
        ? { ...snapshot, symbolAllowlist: account.limits.symbolAllowlist }
        : snapshot;
    return stricterLimits(account.limits, strategy);
  }

  async function riskSnapshot(run: TradingRun, account: TradingAccount): Promise<{ exposure: { positions: Array<{ instrumentId: string; notional: number }>; drawdownPct: number; consecutiveLosses: number }; day: { filledNotional: number; acceptedOrders: number; pnl: number } }> {
    const positions = (await positionsOfAccount(account)).map((position) => ({ instrumentId: position.instrumentId, notional: position.notional }));
    const stats = await accountStats(account);
    return {
      exposure: { positions, drawdownPct: stats.drawdownPct, consecutiveLosses: stats.consecutiveLosses },
      day: { filledNotional: stats.filledNotional, acceptedOrders: stats.acceptedOrders, pnl: stats.pnl },
    };
  }

  function runOrThrow(runId: string): TradingRun {
    const run = runs.get(runId);
    if (run === undefined) throw new Error('run-not-found');
    return run;
  }

  async function rebuildPaperFromJournals(): Promise<void> {
      const accountsSnapshot = await accounts.read();
      const byAccount = new Map<string, { cash: number; positions: Map<string, { qty: number; avgPrice: number }>; fills: PaperFill[] }>();
      for (const account of accountsSnapshot.items) {
        byAccount.set(account.id, { cash: account.balance ?? 10_000, positions: new Map(), fills: [] });
      }
      const fills: PaperFill[] = [];
      for (const run of runs.values()) {
        // 回测成交只属于结果文件,不能重放成 paper 账户的真实持仓。
        if (run.kind === 'backtest') continue;
        const transactions = await journalOf(run).read('transactions');
        for (const record of transactions.records) {
          if (record['type'] !== 'fill') continue;
          const fill = record['fill'] as Record<string, unknown> | undefined;
          if (fill === undefined || typeof fill['accountId'] !== 'string' || typeof fill['instrumentId'] !== 'string'
            || (fill['side'] !== 'buy' && fill['side'] !== 'sell') || typeof fill['qty'] !== 'number'
            || typeof fill['price'] !== 'number' || typeof fill['notional'] !== 'number' || typeof fill['at'] !== 'number'
            || typeof fill['clientOrderId'] !== 'string') continue;
          fills.push(fill as unknown as PaperFill);
        }
      }
      fills.sort((a, b) => a.at - b.at);
      for (const fill of fills) {
        const account = byAccount.get(fill.accountId);
        if (account === undefined) continue;
        account.fills.push(fill);
        const current = account.positions.get(fill.instrumentId);
        if (fill.side === 'buy') {
          account.cash -= fill.notional;
          const qty = (current?.qty ?? 0) + fill.qty;
          const avgPrice = current === undefined ? fill.price : (current.qty * current.avgPrice + fill.notional) / qty;
          account.positions.set(fill.instrumentId, { qty, avgPrice });
        } else {
          account.cash += fill.notional;
          if (current !== undefined) {
            const qty = current.qty - fill.qty;
            if (qty <= 0) account.positions.delete(fill.instrumentId);
            else account.positions.set(fill.instrumentId, { ...current, qty });
          }
        }
      }
      const rebuilt: PaperAccountSnapshot[] = [...byAccount.entries()].map(([accountId, account]) => ({
        accountId,
        cash: account.cash,
        positions: [...account.positions.entries()].map(([instrumentId, position]) => ({ instrumentId, ...position })),
        fills: account.fills,
      }));
      paper.restore({ schemaVersion: 1, accounts: rebuilt });
      await savePaper();
  }

  /**
   * 建一条 Run 的公共落盘路径:实体 + journal 目录 + README + result.json + checkpoint。
   *
   * 只有 `live` 检查「同一账户已有未停止的 Run」:回测不占执行器,可以在实盘 Run
   * 运行期间再跑一条。slug 冲突对两种 kind 都成立(同一 Portfolio 里目录同名)。
   */
  async function createRunWith(input: CreateRunInput, seed: RunSeed): Promise<TradingRun> {
    const kind = input.kind ?? 'live';
    /*
     * slug 必须在第一个 await 之前订下来:先读 accounts/portfolios 再查重,两个并发
     * 请求会同时通过检查,然后写同一个目录。预留失败要释放,否则一次校验失败会
     * 把这个 slug 永久占住。
     */
    const slug = input.slug ?? slugOf(input.name);
    const releaseSlug = reserveSlug(input.portfolioId, slug);
    /*
     * 落盘是分步的(appendix journal → result → checkpoint)。中途失败时整个目录都要
     * 清掉:否则下一次同名创建会读到上一轮残留的 transactions,绩效和成交数就对不上了。
     */
    let runDir: string | undefined;
    let runId: string | undefined;
    try {
      const [accountSnapshot, portfolioSnapshot] = await Promise.all([accounts.read(), portfolios.read()]);
      const account = accountSnapshot.items.find((item) => item.id === input.accountId);
      if (account === undefined) throw new Error('account-not-found');
      const portfolio = portfolioSnapshot.items.find((item) => item.id === input.portfolioId);
      if (portfolio === undefined) throw new Error('portfolio-not-found');
      if (!portfolio.accountIds.includes(account.id)) throw new Error('account-not-in-portfolio');
      if (kind === 'live') {
        for (const run of runs.values()) {
          if (run.accountId === account.id && run.status !== 'stopped') throw new Error('run-active');
        }
      }
      for (const run of runs.values()) {
        if (run.portfolioId === portfolio.id && run.slug === slug) throw new Error('slug-taken');
      }
      const riskMode = input.riskMode ?? account.defaultRiskMode;
      const parsed = parseRun({
        id: `run_${randomUUID().replaceAll('-', '').slice(0, 12)}`,
        slug,
        name: input.name,
        portfolioId: portfolio.id,
        accountId: account.id,
        kind,
        executionMode: account.mode,
        sessionId: input.sessionId ?? '',
        status: seed.status,
        riskMode,
        riskPolicies: [{ id: 'core:limits', version: '1' }],
        // 策略级硬上限优先:向导里写的是「这个策略」的限额,不是账户的默认值。
        riskLimitsSnapshot: input.riskLimits ?? account.limits,
        createdAt: now(),
        ...(seed.stoppedAt === undefined ? {} : { stoppedAt: seed.stoppedAt }),
        ...(input.dataProviderId === undefined ? {} : { dataProviderId: input.dataProviderId }),
      });
      if (!parsed.ok) throw new Error(parsed.message);
      const run = parsed.value;
      runId = run.id;
      runDir = runDirOf(portfolio.slug, run.slug);
      paths.set(run.id, runDir);
      const journal = journalOf(run);
      for (const name of ['events', 'transactions', 'positions', 'audit'] as const) {
        await store.append(`${pathOf(run)}/${name}.jsonl`, '');
      }
      // journal 先写:result 与 checkpoint 一旦可见,里面的绩效和成交数就必须已经对得上。
      if (seed.recordTransactions !== undefined) await seed.recordTransactions(run);
      const lastTransactionSeq = await journal.lastSeq('transactions');
      const startingEquity = account.balance ?? 10_000;
      await journal.replaceSnapshot('result.json', seed.resultOf === undefined ? emptyResult(run, startingEquity) : seed.resultOf(run, startingEquity, lastTransactionSeq));
      await store.replace(`${pathOf(run)}/README.md`, readmeOf(run));
      await journal.append('audit', { type: 'run.created', runId: run.id, accountId: account.id });
      await journal.log(`run.created run=${run.id} account=${account.id}`);
      // checkpoint 的 lastSeq 必须是真的 seq:它同时是「恢复时从哪继续」的依据。
      await save(run, {
        events: await journal.lastSeq('events'),
        transactions: lastTransactionSeq,
        positions: await journal.lastSeq('positions'),
        audit: await journal.lastSeq('audit'),
      });
      runs.set(run.id, run);
      return run;
    } catch (error) {
      // 清理是旁路:删不掉也不能掩盖原始失败。
      if (runId !== undefined) {
        paths.delete(runId);
        journals.delete(runId);
      }
      if (runDir !== undefined) {
        // 清理是旁路:目录可能已经不在,删不掉也不能掩盖原始失败。
        await store.removeTree(runDir).catch(() => undefined);
      }
      throw error;
    } finally {
      releaseSlug();
    }
  }

  return {
    accounts,
    portfolios,
    executors,

    async createAccount(account, baseRevision, credentials) {
      const result = await accounts.create(account, baseRevision);
      if (credentials !== undefined) {
        await secrets.set(account.id, account.mode, credentials);
        await store.append('audit.jsonl', `${JSON.stringify({ type: 'account.credentials-updated', accountId: account.id, fields: Object.keys(credentials), at: now() })}\n`);
      }
      await store.append('audit.jsonl', `${JSON.stringify({ type: 'account.created', accountId: account.id, at: now() })}\n`);
      return result;
    },

    async createPortfolio(portfolio, baseRevision) {
      const result = await portfolios.create(portfolio, baseRevision);
      try {
        await ensureStrategyDocument(store, result.value);
      } catch (error) {
        /*
         * 实体已经落盘,但策略目录建不出来(磁盘只读、路径被占成目录…)。此时调用方
         * 拿不到 created 的 revision,没法自己回滚,所以补偿必须发生在 host 里:
         * 删掉刚建的 Portfolio,再把原始错误抛回去。补偿失败也不掩盖原始错误。
         */
        try {
          await portfolios.remove(portfolio.id, result.revision);
        } catch {
          // 已被并发删除/变成 stale:原始错误才是调用方需要看到的那个。
        }
        throw error;
      }
      // 审计是旁路:写不进去不该把一次成功的创建变成失败(同 approval 队列的做法)。
      try {
        await store.append('audit.jsonl', `${JSON.stringify({ type: 'portfolio.created', portfolioId: portfolio.id, at: now() })}\n`);
      } catch {
        // 审计落盘失败不影响已经成立的 create。
      }
      return result;
    },
    riskPolicies,
    approvals,

    async removePortfolio(portfolioId, baseRevision) {
      const snapshot = await portfolios.read();
      const current = snapshot.items.find((item) => item.id === portfolioId);
      if (current === undefined) throw new Error('portfolio-not-found');
      // 与 collection store 同序:先报 stale,再报「还有 Run」这种语义冲突。
      if (snapshot.revision !== baseRevision) throw new Error('stale-revision');
      for (const run of runs.values()) {
        if (run.portfolioId === portfolioId) throw new Error('portfolio-has-runs');
      }
      const result = await portfolios.remove(portfolioId, baseRevision);
      /*
       * 创建 Portfolio 时 ensureStrategyDocument 已经落了一份默认文档。实体删掉了
       * 却把文件留着,下一次同 slug 创建就会读到上一份正文。删文件失败不回滚删除:
       * 实体已经不在,报错只会让调用方以为删除失败。
       */
      try {
        await store.remove(strategyPath(current));
      } catch {
        // 目录/文件可能还不存在;这里不阻止实体删除。
      }
      // 删除已经成功;审计写不进去不能让调用方以为回滚失败(M2)。
      try {
        await store.append('audit.jsonl', `${JSON.stringify({ type: 'portfolio.removed', portfolioId, at: now() })}\n`);
      } catch {
        // 审计是旁路,不影响删除结果。
      }
      return result;
    },

    async readStrategyDocument(portfolioId) {
      const snapshot = await portfolios.read();
      const portfolio = snapshot.items.find((item) => item.id === portfolioId);
      if (portfolio === undefined) throw new Error('portfolio-not-found');
      return readStrategyDocument(store, portfolio);
    },

    async writeStrategyDocument(portfolioId, markdown) {
      const snapshot = await portfolios.read();
      const portfolio = snapshot.items.find((item) => item.id === portfolioId);
      if (portfolio === undefined) throw new Error('portfolio-not-found');
      return writeStrategyDocument(store, portfolio, markdown);
    },

    async createRun(input) {
      return await createRunWith(input, { status: 'created' });
    },

    async createBacktestRun(input) {
      const { bars, result, ...base } = input;
      const at = now();
      const run = await createRunWith({ ...base, kind: 'backtest' }, {
        status: 'stopped',
        stoppedAt: at,
        // 结果和 Run 一起落盘:先建后写会让「Run 已存在但没有绩效」成为一个可见状态。
        resultOf: (created, _startingEquity, lastTransactionSeq) => backtestResultOf(created, result, bars, at, lastTransactionSeq),
        /*
         * `result.json` 的 trades 只是聚合数字;Run 页的 Trades/History 页签、策略列表
         * 与详情的成交数读的都是 transactions journal。把同一批成交也写进去,四处
         * 才是同一个答案。引擎结果不带订单 id,所以 clientOrderId 由序号决定;价格、
         * 数量与费用逐字来自结果,不补不存在字段(notional/instrument 都不编)。
         */
        recordTransactions: async (created) => {
          for (const [index, trade] of result.trades.entries()) {
            const clientOrderId = `bt_${index + 1}`;
            await journalOf(created).append('transactions', {
              type: 'intent',
              backtest: true,
              intent: {
                clientOrderId,
                runId: created.id,
                accountId: created.accountId,
                side: trade.side,
                qty: trade.qty,
                basis: `backtest:${result.engineId}`,
                type: 'limit',
                limitPrice: trade.price,
                // 页签时刻优先读嵌套的 at:journal 顶层的 at 是落盘时刻,不是 K 线时刻。
                at: trade.time,
              },
            });
            await journalOf(created).append('transactions', {
              type: 'fill',
              backtest: true,
              fill: {
                clientOrderId,
                runId: created.id,
                accountId: created.accountId,
                side: trade.side,
                qty: trade.qty,
                price: trade.price,
                feeNotional: trade.fee,
                at: trade.time,
              },
            });
          }
        },
      });
      return { run, result };
    },

    async startRun(runId, approval) {
      const run = runOrThrow(runId);
      if (run.status !== 'created' && run.status !== 'paused' && run.status !== 'interrupted') {
        throw new Error('run-not-startable');
      }
      if (run.executionMode === 'live' && run.riskMode === 'autonomous') {
        if (approval === undefined || approval === 'rejected') throw new Error('approval-rejected');
        if (approval === 'unavailable') throw new Error('approval-unavailable');
      }
      const accountSnapshot = await accounts.read();
      const account = accountSnapshot.items.find((item) => item.id === run.accountId);
      if (account === undefined) throw new Error('account-not-found');
      const executor = executors.get(account.executorId);
      if (executor === undefined) throw new Error('executor-missing');
      if (!executor.modes.includes(account.mode)) throw new Error('mode-unsupported');
      if (account.mode !== 'paper' && executor.reconcile !== undefined) {
        const reconciled = await executor.reconcile(account, await credentialsOf(account));
        if (!reconciled.ok) throw new Error(`reconcile-failed: ${reconciled.message ?? 'venue mismatch'}`);
      }
      const boundExecutor = {
        orderTypes: executor.orderTypes ?? (['limit'] as const),
        place: async (intent: OrderIntent, target: TradingAccount) => executor.place(intent, target, await credentialsOf(target)),
      };
      const next = replace(run, 'running', { startedAt: run.startedAt ?? now() });
      runs.set(next.id, next);
      await save(next);
      const journal = journalOf(next);
      const transactions = await journal.read('transactions');
      const seen = transactions.records
        .filter((record) => record['type'] === 'fill')
        .map((record) => {
          const fill = record['fill'];
          if (typeof fill !== 'object' || fill === null) return undefined;
          const clientOrderId = (fill as { clientOrderId?: unknown }).clientOrderId;
          return typeof clientOrderId === 'string' ? { clientOrderId, fill } : undefined;
        })
        .filter((item): item is { clientOrderId: string; fill: object } => item !== undefined);
      const unknowns = transactions.records
        .filter((record) => record['type'] === 'order-unknown')
        .map((record) => {
          const intentRecord = record['intent'];
          if (typeof intentRecord !== 'object' || intentRecord === null) return undefined;
          const clientOrderId = (intentRecord as { clientOrderId?: unknown }).clientOrderId;
          return typeof clientOrderId === 'string' ? clientOrderId : undefined;
        })
        .filter((item): item is string => item !== undefined);
      const resolved = new Set(transactions.records
        .filter((record) => record['type'] === 'order-resolved')
        .map((record) => typeof record['clientOrderId'] === 'string' ? record['clientOrderId'] : undefined)
        .filter((item): item is string => item !== undefined));
      gates.set(next.id, createOrderGate({ policies: riskPolicies.list(), executor: boundExecutor, journal, now, seen, unknowns: unknowns.filter((id) => !resolved.has(id)) }));
      await journalOf(next).log(`run.started run=${next.id}`);
      await store.append('audit.jsonl', `${JSON.stringify({ type: run.status === 'paused' ? 'run.resumed' : 'run.started', runId: next.id, at: now() })}\n`);
      return next;
    },

    async pauseRun(runId) {
      const run = runOrThrow(runId);
      if (run.status !== 'running') throw new Error('run-not-running');
      const next = replace(run, 'paused');
      runs.set(next.id, next);
      await save(next);
      await journalOf(next).log(`run.paused run=${next.id}`);
      await store.append('audit.jsonl', `${JSON.stringify({ type: 'run.paused', runId: next.id, at: now() })}\n`);
      return next;
    },

    async stopRun(runId) {
      const run = runOrThrow(runId);
      /*
       * `created` 也接受:一条建出来但没启动成功的 Run 会一直占着账户(createRun 的
       * run-active 检查按「未 stopped」判),不给它停止入口就等于把账户锁死。
       */
      if (run.status !== 'running' && run.status !== 'paused' && run.status !== 'created') throw new Error('run-not-running');
      const next = replace(run, 'stopped', { stoppedAt: now() });
      runs.set(next.id, next);
      gates.delete(next.id);
      await save(next);
      await journalOf(next).log(`run.stopped run=${next.id}`);
      await store.append('audit.jsonl', `${JSON.stringify({ type: 'run.stopped', runId: next.id, at: now() })}\n`);
      return next;
    },

    async resolveUnknownOrder(runId, clientOrderId) {
      const run = runOrThrow(runId);
      const gate = gates.get(run.id);
      if (gate === undefined) throw new Error('run-not-running');
      if (!gate.resolveUnknown(clientOrderId)) throw new Error('unknown-not-found');
      const journal = journalOf(run);
      await journal.append('transactions', { type: 'order-resolved', clientOrderId, resolution: 'not-filled' });
      await journal.append('audit', { type: 'order_resolved', clientOrderId, runId: run.id });
      await store.append('audit.jsonl', `${JSON.stringify({ type: 'order.resolved', runId: run.id, clientOrderId, at: now() })}\n`);
      return run;
    },

    status(runId) {
      return runOrThrow(runId);
    },

    listRuns() {
      return [...runs.values()];
    },

    async placeOrder(input) {
      const run = runOrThrow(input.runId);
      const gate = gates.get(run.id);
      if (gate === undefined) return { ok: false, code: 'run-not-running', message: 'run is not running' };
      const portfolioSnapshot = await portfolios.read();
      const portfolio = portfolioSnapshot.items.find((item) => item.id === run.portfolioId);
      if (portfolio === undefined) return { ok: false, code: 'portfolio-not-found', message: 'portfolio missing' };
      if (run.sessionId !== '' && portfolio.attachedSessionId !== run.sessionId) {
        return { ok: false, code: 'portfolio-unattached', message: 'attach the portfolio to this session first' };
      }
      const snapshot = await accounts.read();
      const account = snapshot.items.find((item) => item.id === run.accountId);
      if (account === undefined) return { ok: false, code: 'account-not-found', message: 'account missing' };
      const risk = await riskSnapshot(run, account);
      const result = await gate.place({
        account,
        run,
        limits: effectiveLimits(run, account),
        intent: input.intent,
        approval: input.approval,
        exposure: risk.exposure,
        day: risk.day,
        ...(input.dryRun === undefined ? {} : { dryRun: input.dryRun }),
        killSwitch: killSwitches.has(run.id) || run.killSwitch === true || input.killSwitch === true,
      });
      if (input.dryRun !== true && result.ok) {
        await savePaper();
        await this.emitSignal({
          id: `sig_${randomUUID().replaceAll('-', '').slice(0, 12)}`, runId: run.id,
          instrumentId: input.intent.instrumentId, kind: 'order.fill', at: now(),
          pointer: { fromSeq: 0, toSeq: 0 }, digest: `fill ${input.intent.clientOrderId}`,
          dedupeKey: `fill:${input.intent.clientOrderId}`, cooldownMs: 0, severity: 'attention',
        });
      }
      if (input.dryRun !== true) await refreshResult(run, account);
      if (input.dryRun !== true && !result.ok && result.code !== 'run-not-running') {
        await this.emitSignal({
          id: `sig_${randomUUID().replaceAll('-', '').slice(0, 12)}`, runId: run.id,
          instrumentId: input.intent.instrumentId, kind: 'order.rejected', at: now(),
          pointer: { fromSeq: 0, toSeq: 0 }, digest: `rejected ${input.intent.clientOrderId}: ${result.code}`,
          dedupeKey: `rejected:${input.intent.clientOrderId}`, cooldownMs: 0, severity: 'attention',
        });
      }
      return result;
    },

    readJournal(runId, kind, fromSeq, limit) {
      return journalOf(runOrThrow(runId)).read(kind, fromSeq, limit);
    },

    readSnapshot(runId, name) {
      return journalOf(runOrThrow(runId)).readSnapshot(name);
    },

    async readLog(runId) {
      return store.readText(`${pathOf(runOrThrow(runId))}/run.log`);
    },

    async listRunFiles(runId) {
      return listRunFilesIn({ store, dir: pathOf(runOrThrow(runId)) });
    },

    async summarizeRuns(ids) {
      const summaries: Record<string, RunSummary> = {};
      for (const id of ids) {
        const run = runs.get(id);
        if (run === undefined) continue;
        const journal = journalOf(run);
        const summary = await readRunSummary({
          run,
          now: now(),
          readResult: () => journal.readSnapshot('result.json'),
          readTransactions: async () => (await journal.read('transactions')).records,
        });
        if (summary !== undefined) summaries[run.id] = summary;
      }
      return summaries;
    },

    async addTrigger(spec) {
      const run = runOrThrow(spec.runId);
      const added = triggers.add(spec);
      await saveTriggers(run);
      await store.append('audit.jsonl', `${JSON.stringify({ type: 'trigger.added', runId: run.id, triggerId: added.id, at: now() })}\n`);
      return added;
    },

    async removeTrigger(id) {
      const spec = triggers.list().find((item) => item.id === id);
      const removed = triggers.remove(id);
      if (removed && spec !== undefined) {
        const run = runOrThrow(spec.runId);
        await saveTriggers(run);
        await store.append('audit.jsonl', `${JSON.stringify({ type: 'trigger.removed', runId: run.id, triggerId: id, at: now() })}\n`);
      }
      return removed;
    },

    listTriggers(runId) {
      return triggers.list(runId);
    },

    listTriggerStates(runId) {
      return triggers.states(runId);
    },

    async updateAccount(accountId, patch, credentials) {
      const snapshot = await accounts.read();
      const current = snapshot.items.find((item) => item.id === accountId);
      if (current === undefined) throw new Error('account-not-found');
      const parsed = parseAccount({ ...current, ...patch });
      if (!parsed.ok) throw new Error(`bad-args: ${parsed.message}`);
      const result = await accounts.update(accountId, patch, snapshot.revision);
      if (credentials !== undefined) {
        await secrets.set(accountId, result.value.mode, credentials);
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
        const result = await executor.probe(current, await credentialsOf(current));
        await accounts.update(accountId, { state: result.state }, snapshot.revision);
        await store.append('audit.jsonl', `${JSON.stringify({ type: 'account.tested', accountId, state: result.state, at: now() })}\n`);
        return { ok: true, state: result.state };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { ok: false, code: 'probe-failed', message };
      }
    },

    async removeAccount(accountId) {
      const snapshot = await accounts.read();
      const current = snapshot.items.find((item) => item.id === accountId);
      if (current === undefined) throw new Error('account-not-found');
      if ([...runs.values()].some((run) => run.accountId === accountId && run.status !== 'stopped')) {
        throw new Error('run-active');
      }
      let openPositions: readonly PositionView[] = [];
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
      const portfoliosSnapshot = await portfolios.read();
      for (const portfolio of portfoliosSnapshot.items) {
        if (!portfolio.accountIds.includes(accountId)) continue;
        await this.removeAccountFromPortfolio(portfolio.id, accountId);
      }
      const result = await accounts.remove(accountId, snapshot.revision);
      await secrets.remove(accountId);
      paper.forget(accountId);
      await savePaper();
      await store.append('audit.jsonl', `${JSON.stringify({ type: 'account.removed', accountId, unverified, at: now() })}\n`);
      return result;
    },

    async addAccountToPortfolio(portfolioId, accountId) {
      const snapshot = await portfolios.read();
      const current = snapshot.items.find((item) => item.id === portfolioId);
      if (current === undefined) throw new Error('portfolio-not-found');
      const accountsSnapshot = await accounts.read();
      if (!accountsSnapshot.items.some((account) => account.id === accountId)) throw new Error('account-not-found');
      if (current.accountIds.includes(accountId)) return { value: current, revision: snapshot.revision };
      const result = await portfolios.update(portfolioId, {
        accountIds: [...current.accountIds, accountId],
        ...(current.activeAccountId === undefined ? { activeAccountId: accountId } : {}),
      }, snapshot.revision);
      await store.append('audit.jsonl', `${JSON.stringify({ type: 'portfolio.account.added', portfolioId, accountId, at: now() })}\n`);
      return result;
    },

    async removeAccountFromPortfolio(portfolioId, accountId) {
      const snapshot = await portfolios.read();
      const current = snapshot.items.find((item) => item.id === portfolioId);
      if (current === undefined) throw new Error('portfolio-not-found');
      const accountIds = current.accountIds.filter((id) => id !== accountId);
      const parsed = parsePortfolio({
        ...current, accountIds,
        ...(current.activeAccountId === accountId ? { activeAccountId: undefined } : {}),
      });
      if (!parsed.ok) throw new Error(`bad-args: ${parsed.message}`);
      const result = await portfolios.update(portfolioId, {
        accountIds,
        ...(current.activeAccountId === accountId ? { activeAccountId: undefined } : {}),
      }, snapshot.revision);
      await store.append('audit.jsonl', `${JSON.stringify({ type: 'portfolio.account.removed', portfolioId, accountId, at: now() })}\n`);
      return result;
    },

    async readAudit(limit = 100) {
      let text: string;
      try {
        text = await store.readText('audit.jsonl');
      } catch {
        return [];
      }
      return text.split('\n').filter((line) => line.trim() !== '').slice(-limit).flatMap((line) => {
        try {
          const value: unknown = JSON.parse(line);
          return typeof value === 'object' && value !== null ? [value as Record<string, unknown>] : [];
        } catch {
          return [];
        }
      });
    },

    async setActiveAccount(portfolioId, accountId) {
      const snapshot = await portfolios.read();
      const current = snapshot.items.find((item) => item.id === portfolioId);
      if (current === undefined) throw new Error('portfolio-not-found');
      if (!current.accountIds.includes(accountId)) throw new Error('account-not-in-portfolio');
      const result = await portfolios.update(portfolioId, { activeAccountId: accountId }, snapshot.revision);
      await store.append('audit.jsonl', `${JSON.stringify({ type: 'portfolio.active', portfolioId, accountId, at: now() })}\n`);
      return result;
    },

    async attachPortfolio(portfolioId, sessionId) {
      const snapshot = await portfolios.read();
      const current = snapshot.items.find((item) => item.id === portfolioId);
      if (current === undefined) throw new Error('portfolio-not-found');
      if (current.attachedSessionId !== undefined && current.attachedSessionId !== sessionId) {
        throw new Error('portfolio-in-use');
      }
      const parsed = parsePortfolio({ ...current, attachedSessionId: sessionId });
      if (!parsed.ok) throw new Error(`bad-args: ${parsed.message}`);
      const result = await portfolios.update(portfolioId, { attachedSessionId: sessionId }, snapshot.revision);
      await store.append('audit.jsonl', `${JSON.stringify({ type: 'portfolio.attached', portfolioId, sessionId, at: now() })}\n`);
      return result;
    },

    async detachPortfolio(portfolioId) {
      const snapshot = await portfolios.read();
      const current = snapshot.items.find((item) => item.id === portfolioId);
      if (current === undefined) throw new Error('portfolio-not-found');
      const result = await portfolios.update(portfolioId, { attachedSessionId: undefined }, snapshot.revision);
      await store.append('audit.jsonl', `${JSON.stringify({ type: 'portfolio.detached', portfolioId, at: now() })}\n`);
      return result;
    },

    async setKillSwitch(runId, latched) {
      const run = runOrThrow(runId);
      if (latched) killSwitches.add(run.id);
      else killSwitches.delete(run.id);
      const next = { ...run, killSwitch: latched };
      runs.set(run.id, next);
      await save(next);
      await journalOf(run).append('audit', { type: 'kill_switch', latched });
      await store.append('audit.jsonl', `${JSON.stringify({ type: 'run.kill_switch', runId: run.id, latched, at: now() })}\n`);
      await journalOf(run).log(`kill_switch latched=${String(latched)}`);
    },

    async observePrice(input) {
      marks.set(input.instrumentId, input.price);
      const acks: AdmissionAck[] = [];
      const previous = protectivePrevious.get(input.instrumentId);
      if (Number.isFinite(input.price) && input.price > 0) {
        protectivePrevious.set(input.instrumentId, input.price);
        if (previous !== undefined) {
          for (const order of protective.list().filter((item) => item.status === 'armed' && sameInstrument(item.instrumentId, input.instrumentId))) {
            if (!protectiveCrossed(order, previous, input.price)) continue;
            const current = protective.get(order.id);
            if (current === undefined || current.status !== 'armed') continue;
            const activeRun = runs.get(order.runId);
            if (activeRun === undefined || activeRun.status !== 'running') continue;
            protective.mark(order.id, 'triggered', { triggeredAt: input.at });
            protective.cancelGroup(order.ocoGroup ?? '', order.id);
            await saveProtective();
            let failureCode: string | undefined;
            try {
              const result = await this.placeOrder({
                runId: order.runId,
                approval: 'unavailable',
                intent: {
                  clientOrderId: order.clientOrderId,
                  runId: order.runId,
                  accountId: order.accountId,
                  instrumentId: order.instrumentId,
                  side: 'sell',
                  type: 'market',
                  qty: order.qty,
                  referencePrice: input.price,
                  basis: 'protective',
                  reduceOnly: true,
                },
              });
              if (!result.ok) failureCode = result.code;
            } catch (error) {
              failureCode = error instanceof Error ? error.message : 'protective-failed';
            }
            if (failureCode === undefined) {
              await store.append('audit.jsonl', `${JSON.stringify({ type: 'protective.triggered', id: order.id, runId: order.runId, at: now() })}\n`);
            } else {
              protective.mark(order.id, 'failed', { failureCode });
              await store.append('audit.jsonl', `${JSON.stringify({ type: 'protective.failed', id: order.id, runId: order.runId, code: failureCode, at: now() })}\n`);
            }
            await saveProtective();
          }
        }
      }
      const affected = new Set<string>();
      for (const signal of triggers.observe(input)) {
        if (signal.runId !== undefined) affected.add(signal.runId);
        const run = runs.get(signal.runId ?? '');
        if (run?.status !== 'running') continue;
        acks.push(await this.emitSignal(signal));
      }
      for (const runId of affected) {
        const run = runs.get(runId);
        if (run !== undefined) await saveTriggers(run);
      }
      const accountSnapshot = await accounts.read();
      for (const run of runs.values()) {
        if (run.status !== 'running') continue;
        const account = accountSnapshot.items.find((item) => item.id === run.accountId);
        if (account !== undefined) await refreshResult(run, account);
      }
      return acks;
    },

    async emitSignal(signal) {
      const run = signal.runId === undefined ? undefined : runs.get(signal.runId);
      let storedSignal = signal;
      if (run !== undefined) {
        const seq = await journalOf(run).lastSeq('events');
        storedSignal = { ...signal, pointer: { fromSeq: seq, toSeq: seq } };
        await journalOf(run).append('events', { type: 'signal', signal: storedSignal });
      }
      let sessionId = run?.sessionId;
      if (run !== undefined && run.sessionId !== '') {
        const portfoliosSnapshot = await portfolios.read();
        const portfolio = portfoliosSnapshot.items.find((item) => item.id === run.portfolioId);
        if (portfolio?.attachedSessionId !== run.sessionId) sessionId = undefined;
      }
      const ack = await admission.admit(signal, sessionId === undefined || sessionId === '' ? {} : { sessionId });
      if (run !== undefined) {
        await journalOf(run).append('audit', { type: 'admission', signalId: signal.id, ack });
      }
      return ack;
    },

    async recover() {
      if (recovered) return;
      recovered = true;
      let paperMissing = false;
      try {
        const paperText = await store.readText('paper.json');
        try {
          paper.restore(JSON.parse(paperText));
        } catch (error) {
          throw new Error(`paper-corrupt: ${error instanceof Error ? error.message : String(error)}`);
        }
      } catch (error) {
        if (errorCodeOf(error) !== 'ENOENT') throw error;
        paperMissing = true;
      }
      try {
        const text = await store.readText('approvals.json');
        const parsed = JSON.parse(text) as { entries?: unknown };
        if (Array.isArray(parsed.entries)) approvals.restore(parsed.entries as StoredApproval[]);
      } catch {
        // 没有/损坏的审批快照不阻止 Run 恢复。
      }
      try {
        const text = await store.readText('protective-orders.json');
        const parsed = JSON.parse(text) as { schemaVersion?: unknown; orders?: unknown };
        if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.orders)) throw new Error('protective snapshot corrupt');
        protective.restore(parsed.orders as ProtectiveOrder[]);
      } catch (error) {
        if (errorCodeOf(error) !== 'ENOENT') {
          throw new Error(`protective-corrupt: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      /*
       * Run 目录在策略目录之下。旧版本把 Run 放在与 `strategies/` 平级的
       * `runs/<strategy>/<run>`;那些数据不能丢,所以扫到就**搬到新位置**,
       * 之后再按同一套路径读。搬迁以「新位置有没有 checkpoint」为完成判据:
       * 半途失败时旧目录还在,下次启动会重搬,不会留下一条读不到的 Run。
       */
      const runDirs: { dir: string; portfolioSlug: string; runSlug: string }[] = [];
      try {
        for (const portfolioSlug of await store.dirs('strategies')) {
          let runSlugs: string[] = [];
          try {
            runSlugs = await store.dirs(`strategies/${portfolioSlug}/runs`);
          } catch (error) {
            if (errorCodeOf(error) !== 'ENOENT') throw error;
          }
          for (const runSlug of runSlugs) runDirs.push({ dir: runDirOf(portfolioSlug, runSlug), portfolioSlug, runSlug });
        }
      } catch (error) {
        if (errorCodeOf(error) !== 'ENOENT') throw error;
      }
      try {
        for (const portfolioSlug of await store.dirs('runs')) {
          let runSlugs: string[] = [];
          try {
            runSlugs = await store.dirs(`runs/${portfolioSlug}`);
          } catch (error) {
            if (errorCodeOf(error) !== 'ENOENT') throw error;
          }
          for (const runSlug of runSlugs) {
            const target = runDirOf(portfolioSlug, runSlug);
            let migrated = false;
            try {
              await store.readText(`${target}/checkpoint.json`);
              migrated = true;
            } catch (error) {
              if (errorCodeOf(error) !== 'ENOENT') throw error;
            }
            if (!migrated) {
              const legacy = `runs/${portfolioSlug}/${runSlug}`;
              for (const name of await store.list(legacy)) {
                await store.replace(`${target}/${name}`, await store.read(`${legacy}/${name}`));
              }
              await store.removeTree(legacy).catch(() => undefined);
            }
            if (!runDirs.some((entry) => entry.dir === target)) runDirs.push({ dir: target, portfolioSlug, runSlug });
          }
        }
      } catch (error) {
        if (errorCodeOf(error) !== 'ENOENT') throw error;
      }
      for (const entry of runDirs) {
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
          throw new Error('run-corrupt');
        }
        const normalized = typeof raw === 'object' && raw !== null
          ? { ...(raw as Record<string, unknown>), id: (raw as { runId?: unknown }).runId ?? (raw as { id?: unknown }).id }
          : raw;
        const parsed = parseRun(normalized);
        if (!parsed.ok) throw new Error(`run-corrupt: ${parsed.message}`);
        let run = parsed.value;
        paths.set(run.id, dir);
        if (run.killSwitch === true) killSwitches.add(run.id);
        const journal = journalOf(run);
        if (run.status === 'running') {
          run = { ...run, status: 'interrupted' };
          const lastSeq = (raw as { lastSeq?: Record<string, number> }).lastSeq ?? {};
          await journal.replaceSnapshot('checkpoint.json', checkpointOf(run, lastSeq));
        }
        runs.set(run.id, run);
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
      if (paperMissing) await rebuildPaperFromJournals();
    },

    positions(accountId) {
      return paper.positions(accountId);
    },

    async addProtectiveOrder(input) {
      const run = runOrThrow(input.runId);
      if (run.status !== 'running') throw new Error('protective-run-not-running');
      const snapshot = await accounts.read();
      const account = snapshot.items.find((item) => item.id === run.accountId);
      if (account === undefined) throw new Error('account-not-found');
      if (account.mode === 'live') throw new Error('protective-live-not-supported');
      if (run.riskMode !== 'autonomous') throw new Error('protective-requires-autonomous');
      const executor = executors.get(account.executorId);
      if (executor === undefined || !executor.modes.includes(account.mode)) throw new Error('protective-mode-unsupported');
      if (!(executor.orderTypes ?? ['limit']).includes('market')) throw new Error('protective-market-unsupported');
      if (!Number.isFinite(input.qty) || input.qty <= 0 || !Number.isFinite(input.triggerPrice) || input.triggerPrice <= 0) {
        throw new Error('protective-invalid');
      }
      const positions = await positionsOfAccount(account);
      const held = positions.find((position) => position.instrumentId === input.instrumentId);
      if (held === undefined || held.qty <= 0) throw new Error('protective-position-required');
      if (input.qty > held.qty) throw new Error('protective-qty-exceeds-position');
      const id = `prot_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
      const order: ProtectiveOrder = {
        id,
        runId: run.id,
        accountId: account.id,
        instrumentId: input.instrumentId,
        side: 'sell',
        qty: input.qty,
        triggerPrice: input.triggerPrice,
        direction: input.direction,
        ...(input.ocoGroup === undefined ? {} : { ocoGroup: input.ocoGroup }),
        clientOrderId: `prot_${randomUUID().replaceAll('-', '').slice(0, 16)}`,
        createdAt: now(),
        status: 'armed',
      };
      const stored = protective.add(order);
      await saveProtective();
      await store.append('audit.jsonl', `${JSON.stringify({ type: 'protective.armed', id: stored.id, runId: stored.runId, at: now() })}\n`);
      return stored;
    },

    listProtectiveOrders(runId) {
      return protective.list(runId);
    },

    async cancelProtectiveOrder(id) {
      const cancelled = protective.cancel(id);
      if (!cancelled) return false;
      await saveProtective();
      const order = protective.get(id);
      await store.append('audit.jsonl', `${JSON.stringify({ type: 'protective.cancelled', id, runId: order?.runId, at: now() })}\n`);
      return true;
    },

    async openOrders(runId) {
      const run = runOrThrow(runId);
      const snapshot = await accounts.read();
      const account = snapshot.items.find((item) => item.id === run.accountId);
      if (account === undefined) return [];
      const executor = executors.get(account.executorId);
      return executor?.openOrders === undefined ? [] : await executor.openOrders(account, await credentialsOf(account));
    },

    async cancelOrder(runId, clientOrderId) {
      const run = runOrThrow(runId);
      const snapshot = await accounts.read();
      const account = snapshot.items.find((item) => item.id === run.accountId);
      if (account === undefined) return false;
      const executor = executors.get(account.executorId);
      return executor?.cancel === undefined ? false : await executor.cancel(account, clientOrderId, await credentialsOf(account));
    },

    async reconcileRun(runId) {
      const run = runOrThrow(runId);
      const snapshot = await accounts.read();
      const account = snapshot.items.find((item) => item.id === run.accountId);
      if (account === undefined) return { ok: false, message: 'account missing' };
      const executor = executors.get(account.executorId);
      const result = executor?.reconcile === undefined ? { ok: true } : await executor.reconcile(account, await credentialsOf(account));
      await store.append('audit.jsonl', `${JSON.stringify({ type: 'run.reconciled', runId: run.id, ok: result.ok, at: now() })}\n`);
      return result;
    },

    async accountSummary(accountId) {
      const snapshot = await accounts.read();
      const account = snapshot.items.find((item) => item.id === accountId);
      if (account === undefined) throw new Error('account-not-found');
      const accountSnapshot = await snapshotOf(account);
      const positionsValue = accountSnapshot.positions.reduce((sum, position) => sum + position.notional, 0);
      const cash = accountSnapshot.cash;
      // 期货/永续的仓位是敞口:权益由执行器给,不能拿现货口径相加。
      const equity = accountSnapshot.equity ?? cash + positionsValue;
      const stats = await accountStats(account);
      return { cash, positionsValue, equity, pnl: equity - (account.balance ?? 10_000), dayPnl: stats.pnl };
    },

    async accountPositions(accountId) {
      const snapshot = await accounts.read();
      const account = snapshot.items.find((item) => item.id === accountId);
      if (account === undefined) throw new Error('account-not-found');
      return await positionsOfAccount(account);
    },
  };
}
