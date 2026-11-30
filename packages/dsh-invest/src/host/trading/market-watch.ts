/**
 * 盯盘循环:行情推送 → 喂价 → 跑策略的 Pine 信号脚本 → 进准入门叫醒 agent。
 *
 * 它替代了「页面取 bar 的副作用」与「每 5 秒 HTTP 轮询」这两条旧生产者:
 *
 * 1. **订阅优先**:每条 (venue, ticker, timeframe) 走 {@link createLiveBars} 的
 *    WebSocket;建不起来时同一层已经回退到轮询,这里不需要分支。
 * 2. **每根新收盘的 K 线跑一次脚本**:正在形成的那根不跑 —— 用未收盘价算出来的
 *    信号会随最后一秒反复改写,而 agent 一旦被叫醒就会去做决定。
 * 3. **只报状态切换**:`signalTransitions` 在 `>0 / <0 / 0` 之间翻转时才产生信号,
 *    所以「一直持多」不会每分钟叫一次 agent。
 *
 * 行情喂给 `observePrice` 仍然每次 tick 都做(节流到 `observeIntervalMs`),因为
 * 权益、盈亏与保护单要的是价格,不是信号。
 *
 * @module dsh-invest/host/trading/market-watch
 */

import type { IndicatorBar } from '../../shared/indicator/engine.ts';
import { accountIdOfExecutorSession, type Signal, type ExecutorSession } from '../../shared/trading/index.ts';
import type { FeedBar } from '../feed/index.ts';
import { createLiveBars, tickerOf, type LiveBars, type LiveBarEvent, type LiveSocket } from '../feed/live.ts';
import { signalTransitions, type StrategySignalScript } from './signal-script.ts';

/** 一次订阅的标识。 */
interface WatchQuery {
  readonly venue: string;
  readonly ticker: string;
  readonly timeframe: string;
}

/** 一个 Executor Session 在这个 watch 里的身份。 */
interface WatchExecutorSession {
  readonly executorSessionId: string;
  readonly strategyId: string;
  readonly instrumentId: string;
}

/** 一条订阅及其缓冲区。 */
interface Watch {
  readonly key: string;
  readonly query: WatchQuery;
  readonly executorSessions: Map<string, WatchExecutorSession>;
  /** 按 bar 开盘时间索引;同一根被推送多次时留最后一份。 */
  readonly buffer: Map<number, FeedBar>;
  /** 已经看到过的最新 bar 时间。 */
  latest: number;
  lastObserveAt: number;
  /** 上一次把缓冲写进行情缓存的时刻;落盘按分钟粒度就够,不必每 tick 都写。 */
  lastPersistAt: number;
  /** 上一次补历史的时刻(`0` = 还没补过);与 SEED_MIN_INTERVAL_MS 一起做节流。 */
  lastSeedAt: number;
  /** 每个 Executor Session 已经评估到哪个 bar 时间(只报它之后的切换)。 */
  readonly evaluated: Map<string, number>;
  /** 串行化评估:同一根 bar 的两次推送不能各算一遍并各发一条信号。 */
  queue: Promise<void>;
  /** 同一 watch 上不同 Executor Session 的标的写法可能不同。 */
  readonly instruments: Set<string>;
  readonly subscription: { stop(): void; transport(): string };
  /** 上一次看到这条订阅的传输方式;从轮询回到推送时补一次历史。 */
  transport: string;
}

/** 构造参数。 */
export interface MarketWatchDeps {
  /** 当前全部 Executor Session;只有 running 且非回测的会被盯。 */
  executorSessions(): readonly ExecutorSession[];
  /** 某个账户的持仓。 */
  positionsOf(accountId: string): Promise<readonly { readonly instrumentId: string }[]>;
  /** 这条 Executor Session 应该订阅的行情 venue;undefined 表示它没有绑定数据源。 */
  venue(executorSession: ExecutorSession): Promise<string | undefined>;
  /** 取一段行情:首次补历史与轮询回退都走它。 */
  bars(input: {
    readonly venue: string;
    readonly ticker: string;
    readonly timeframe: string;
    readonly limit: number;
  }): Promise<readonly FeedBar[]>;
  /** 把价格交给交易运行时(marks / 保护单 / 触发器 / 结果重算)。 */
  observe(input: { readonly instrumentId: string; readonly price: number; readonly at: number }): Promise<unknown>;
  /** 读策略的信号脚本;没有脚本时 undefined(这条 Executor Session 只喂价)。 */
  signalScript(strategyId: string): Promise<StrategySignalScript | undefined>;
  /**
   * 用宿主指标引擎跑脚本并选出配置的那条线。
   *
   * 返回 undefined 表示「跑不了」(没注册指标引擎/脚本报错),调用方只警告、不把它
   * 当成空信号 —— 两者的区别是「脚本说平」与「脚本没跑」。
   */
  runScript(
    script: string,
    bars: readonly IndicatorBar[],
    plot: string,
  ): Promise<readonly (number | null)[] | undefined>;
  /** 把算出来的信号交给准入门。 */
  emit(signal: Signal): Promise<unknown>;
  /**
   * 把盯到的收盘 K 线写进行情缓存(可选)。
   *
   * 盯盘是唯一**持续**在收数据的生产者，也是 `cache/bars.sqlite` 的**唯一写者**
   * （I-09）。没有它时缓存不会被图表读取填充 —— 读路径只读、不回填。
   * 写失败由实现自己吞掉,这里不 await 返回值。
   */
  readonly persistBars?: (
    query: { readonly venue: string; readonly ticker: string; readonly timeframe: string },
    bars: readonly FeedBar[],
  ) => void;
  /**
   * 注入实时行情源;缺省用 {@link createLiveBars}。
   *
   * 只要 `subscribe`:注入进来的源可能是**共享**的(宿主把盯盘与浏览器推送接在同
   * 一张注册表上),对它调 `stopAll()` 会连别人的订阅一起拆掉。
   */
  readonly live?: Pick<LiveBars, 'subscribe'>;
  /**
   * WebSocket 工厂;缺省直连。宿主用它按设置决定走哪个代理(异步读设置)。
   */
  readonly connect?: (
    url: string,
    query: { readonly venue: string; readonly ticker: string; readonly timeframe: string },
  ) => LiveSocket | Promise<LiveSocket>;
  /** 重建订阅集合的间隔,缺省 5 秒。 */
  readonly intervalMs?: number;
  /** 喂价的节流间隔,缺省 5 秒(与旧轮询同频)。 */
  readonly observeIntervalMs?: number;
  /** 缓冲区保留多少根(也是脚本能看到的窗口),缺省 200。 */
  readonly historyLimit?: number;
  /** 一次 tick 最多看多少个标的(白名单可能很长)。 */
  readonly maxInstruments?: number;
  readonly now?: () => number;
  /** 诊断出口;每类失败只报一次。 */
  readonly warn?: (message: string) => void;
}

/** 盯盘循环。 */
export interface MarketWatch {
  /** 重建订阅集合并拉一次历史;失败被吞掉(下一次 tick 会再试)。 */
  tick(): Promise<void>;
  /** 开始盯盘;返回停止函数(重复调用只保留第一个计时器)。 */
  start(): () => void;
  /** 诊断:当前订阅的传输方式。 */
  transports(): readonly { readonly venue: string; readonly ticker: string; readonly timeframe: string; readonly transport: string }[];
  /** 调度读数:是否在跑、盯了几条、上一拍何时结束。 */
  status(): { readonly running: boolean; readonly watches: number; readonly intervalMs: number; readonly lastTickAt?: number };
}

/** 缺省保留的窗口。 */
const DEFAULT_HISTORY = 200;
/**
 * 缺省一次 tick 的标的上限。
 *
 * 这个上限本来是为了约束订阅数量（每条订阅一个 WebSocket，建不起来时退化成轮询，
 * 轮询会吃交易所的请求配额）。但 12 这个值**小于现实里的 allowlist**，后果不是
 * 「少盯几个标的」，而是**被截掉的标的没有 tick → 挂在它上面的保护单永远不触发**：
 * 2026-10-29 的 SPCX 空单就是这样在 144.46 越过了 143.70 的止损还显示 `armed`。
 *
 * 保护单是本地构造、靠 `observePrice` 触发的（见 runtime 的 `observePrice`），
 * 所以「有没有被盯」等于「有没有保护」。上限必须足以覆盖 allowlist 全量，
 * 否则风控会出现静默空洞。64 够容纳任何现实的 allowlist，又仍然是个有界的数。
 */
const DEFAULT_MAX_INSTRUMENTS = 64;
/** 把盯到的 K 线写进缓存的最小间隔。 */
const PERSIST_INTERVAL_MS = 60_000;
/**
 * 两次「补历史」之间至少隔多久。
 *
 * 补历史只在 WS 抖动后才有意义,而抖动是常态(代理断一下、节点切一次)。没有这个
 * 节流,每一次「回到推送」都会重下 200 根 —— 一条慢链路上这是几百 KB 的白烧。
 */
const SEED_MIN_INTERVAL_MS = 60_000;

/** 造一个盯盘循环。 */
export function createMarketWatch(deps: MarketWatchDeps): MarketWatch {
  const now = deps.now ?? (() => Date.now());
  const intervalMs = deps.intervalMs ?? 5_000;
  const observeIntervalMs = deps.observeIntervalMs ?? 5_000;
  const historyLimit = deps.historyLimit ?? DEFAULT_HISTORY;
  const maxInstruments = deps.maxInstruments ?? DEFAULT_MAX_INSTRUMENTS;
  const warn = deps.warn ?? (() => {});
  const warned = new Set<string>();
  const watches = new Map<string, Watch>();
  /** 自己建的才自己拆:注入进来的可能是共享注册表。 */
  const ownsLive = deps.live === undefined;
  const live: Pick<LiveBars, 'subscribe'> = deps.live ?? createLiveBars({
    bars: deps.bars,
    warn,
  });
  let timer: ReturnType<typeof setInterval> | undefined;

  const warnOnce = (key: string, message: string): void => {
    if (warned.has(key)) return;
    warned.add(key);
    warn(message);
  };

  /** 按时间排序的缓冲区;只保留窗口内的最近 N 根。 */
  const sortedBars = (watch: Watch, through?: number): FeedBar[] => {
    const bars = [...watch.buffer.values()]
      .filter((bar) => through === undefined || bar.time <= through)
      .sort((a, b) => a.time - b.time);
    return bars.length > historyLimit ? bars.slice(-historyLimit) : bars;
  };

  const upsert = (watch: Watch, bar: FeedBar): void => {
    watch.buffer.set(bar.time, bar);
    if (bar.time > watch.latest) watch.latest = bar.time;
    if (watch.buffer.size <= historyLimit * 2) return;
    for (const time of [...watch.buffer.keys()].sort((a, b) => a - b).slice(0, watch.buffer.size - historyLimit)) {
      watch.buffer.delete(time);
    }
  };

  /** 把一个 Executor Session 的信号算出来并投递。 */
  const evaluate = async (watch: Watch, entry: WatchExecutorSession, through: number): Promise<void> => {
    /*
     * 没有游标（首次补历史失败、或推送先于历史到达）时**只报最近这一根**：
     * 用 `through - 1` 当起点，历史切换不会被补发成一批迟到的叫醒。
     */
    const last = watch.evaluated.get(entry.executorSessionId) ?? Math.max(0, through - 1);
    if (through <= last) return;
    let script: StrategySignalScript | undefined;
    try {
      script = await deps.signalScript(entry.strategyId);
    } catch (error) {
      warnOnce(`script:${entry.executorSessionId}`, `读取策略信号脚本失败(${entry.strategyId}):${String(error)}`);
      return;
    }
    if (script === undefined) {
      // 没有脚本也要推进游标:否则之后补上脚本时会把整段历史当成新信号。
      watch.evaluated.set(entry.executorSessionId, through);
      return;
    }
    const bars = sortedBars(watch, through);
    if (bars.length === 0) return;
    let values: readonly (number | null)[] | undefined;
    try {
      values = await deps.runScript(script.script, bars, script.config.plot);
    } catch (error) {
      warnOnce(`executorSession:${entry.executorSessionId}`, `信号脚本执行失败(${entry.strategyId}):${String(error)}`);
      return;
    }
    if (values === undefined) return;
    const signals = signalTransitions({
      executorSessionId: entry.executorSessionId,
      strategyId: entry.strategyId,
      instrumentId: entry.instrumentId,
      timeframe: watch.query.timeframe,
      plot: script.config.plot,
      bars,
      values,
      after: last,
      through,
    });
    watch.evaluated.set(entry.executorSessionId, through);
    for (const signal of signals) {
      try {
        await deps.emit(signal);
      } catch (error) {
        warnOnce(`emit:${entry.executorSessionId}`, `投递信号失败(${entry.executorSessionId}):${String(error)}`);
      }
    }
  };

  /** 一根 K 线到达:喂价,并在它收盘(或出现更晚的一根)时跑脚本。 */
  const onBar = (watch: Watch, event: LiveBarEvent): void => {
    const bar = event.bar;
    const newer = bar.time > watch.latest;
    upsert(watch, bar);
    const at = now();
    if (at - watch.lastObserveAt >= observeIntervalMs || watch.lastObserveAt === 0) {
      watch.lastObserveAt = at;
      for (const instrumentId of watch.instruments) {
        void deps.observe({ instrumentId, price: bar.close, at }).catch((error: unknown) => {
          warnOnce(`observe:${instrumentId}`, `喂价失败(${instrumentId}):${String(error)}`);
        });
      }
    }
    /*
     * 收盘只有两种可靠信号:上游明确说 `closed`(Binance 的 `k.x`),或出现了更晚
     * 的一根(形成中的那根已经翻篇)。其余更新只喂价,不跑脚本。
     */
    if (!event.closed && !newer) return;
    /*
     * 落盘只在**收盘**后做:形成中的那根每来一笔成交都会改写,写它等于把半根 K 线
     * 当历史(重开图表时会看到一根"再也长不大"的蜡烛)。节流到一分钟,因为 1m 是
     * 这条链路能拿到的最细粒度。
     */
    if (deps.persistBars !== undefined && at - watch.lastPersistAt >= PERSIST_INTERVAL_MS) {
      watch.lastPersistAt = at;
      try {
        deps.persistBars({ ...watch.query }, sortedBars(watch));
      } catch (error) {
        warnOnce(`persist:${watch.key}`, `写行情缓存失败(${watch.key}):${String(error)}`);
      }
    }
    const through = event.closed ? bar.time : bar.time - 1;
    for (const entry of [...watch.executorSessions.values()]) {
      // 串行:评估里有 await(读脚本、跑引擎),并发会让同一段窗口被算两遍。
      watch.queue = watch.queue
        .then(() => evaluate(watch, entry, through))
        .catch((error: unknown) => {
          warnOnce(`evaluate:${entry.executorSessionId}`, `信号评估失败(${entry.executorSessionId}):${String(error)}`);
        });
    }
  };

  /** 首次补历史:脚本需要 warmup,不能从一根 bar 开始算。 */
  const seed = async (watch: Watch): Promise<void> => {
    // 0 = 还没补过;否则一分钟内不再补(见 SEED_MIN_INTERVAL_MS)。
    if (watch.lastSeedAt > 0 && now() - watch.lastSeedAt < SEED_MIN_INTERVAL_MS) return;
    watch.lastSeedAt = now();
    try {
      const rows = await deps.bars({ ...watch.query, limit: historyLimit });
      for (const bar of rows) upsert(watch, bar);
      // 历史只用于 warmup:游标停在这里,所以补历史本身不会产生信号。
      for (const entry of watch.executorSessions.values()) {
        if (!watch.evaluated.has(entry.executorSessionId)) watch.evaluated.set(entry.executorSessionId, watch.latest);
      }
    } catch (error) {
      warnOnce(`seed:${watch.key}`, `补历史失败(${watch.key}):${String(error)}`);
    }
  };

  const addWatch = (key: string, query: WatchQuery, entries: readonly WatchExecutorSession[]): Watch => {
    // 订阅可能在 subscribe 内部同步产生第一帧(轮询的立即首拉);那时 watch 还没建好。
    let watch: Watch | undefined;
    const subscription = live.subscribe(query, (event) => {
      if (watch !== undefined) onBar(watch, event);
    });
    watch = {
      key,
      query,
      executorSessions: new Map(entries.map((entry) => [entry.executorSessionId, entry])),
      buffer: new Map(),
      latest: 0,
      lastObserveAt: 0,
      lastPersistAt: 0,
      lastSeedAt: 0,
      evaluated: new Map(),
      queue: Promise.resolve(),
      instruments: new Set(entries.map((entry) => entry.instrumentId)),
      subscription,
      transport: subscription.transport(),
    };
    watches.set(key, watch);
    void seed(watch);
    return watch;
  };

  const removeWatch = (watch: Watch): void => {
    watch.subscription.stop();
    watches.delete(watch.key);
  };

  const tickOnce = async (): Promise<void> => {
    const running = deps.executorSessions().filter((executorSession) => executorSession.status === 'running' && executorSession.execution.kind !== 'backtest');
    if (running.length === 0) {
      for (const watch of [...watches.values()]) removeWatch(watch);
      return;
    }
    /** key → 这次 tick 期望的订阅。 */
    const desired = new Map<string, { query: WatchQuery; entries: WatchExecutorSession[] }>();
    for (const executorSession of running) {
      const execution = executorSession.execution;
      if (execution.kind === 'backtest') continue;
      let venue: string | undefined;
      try {
        /*
         * 行情 venue 是**这条 Executor Session 的绑定**:账户执行器声明了就用它(永续账户不在
         * 现货源上取数),否则用 Executor Session 创建时绑定的数据源。没有绑定就跳过:一个全局
         * 默认源会让 `BTCUSDT` 因为用户改了别处的设置而指向另一个交易所。
         */
        venue = await deps.venue(executorSession);
      } catch (error) {
        warnOnce(`venue:${executorSession.id}`, `读取行情源失败(${executorSession.id}):${String(error)}`);
        continue;
      }
      if (venue === undefined || venue === '') {
        warnOnce(`venue-missing:${executorSession.id}`, `执行会话 ${executorSession.id} 没有绑定数据源,行情订阅跳过`);
        continue;
      }
      /*
       * 读持仓失败就退化成「空持仓」会让这个 tick 的订阅集合缩水 —— 保护单靠 tick 触发,
       * 所以缩水等于给持仓撤掉保护。至少要重试一次;两次都失败才降级,并且降级时要
       * 把 warnOnce 的那次静默丢掉换成「仍在盯着原先那些标的」的语义:
       * 下面的订阅合并逻辑不会 removeWatch 已经存在的 key(只要它在 desired 里),
       * 所以真正的保底是 allowlist 全量都在上限内 —— 见 DEFAULT_MAX_INSTRUMENTS 的注释。
       */
      let positions = await deps.positionsOf(accountIdOfExecutorSession(executorSession) ?? '').catch(() => undefined);
      if (positions === undefined) {
        positions = await deps.positionsOf(accountIdOfExecutorSession(executorSession) ?? '').catch((error: unknown) => {
          const id = accountIdOfExecutorSession(executorSession) ?? '';
          warnOnce(`positions:${id}`, `读取持仓失败(${id}):${String(error)}`);
          return [] as const;
        });
      }
      let timeframe = '1';
      try {
        const script = await deps.signalScript(executorSession.strategyId);
        if (script !== undefined) timeframe = script.config.timeframe;
      } catch (error) {
        warnOnce(`script:${executorSession.strategyId}`, `读取策略信号脚本失败(${executorSession.strategyId}):${String(error)}`);
      }
      const allowlist = executorSession.riskRuleConfigSnapshot?.limits.symbolAllowlist ?? [];
      const seen = new Set<string>();
      for (const instrumentId of [...positions.map((position) => position.instrumentId), ...allowlist]) {
        if (instrumentId === '') continue;
        const ticker = tickerOf(instrumentId);
        if (ticker === '' || seen.has(ticker)) continue;
        if (seen.size >= maxInstruments) break;
        seen.add(ticker);
        const key = `${venue}|${ticker}|${timeframe}`;
        const query: WatchQuery = { venue, ticker, timeframe };
        const slice = desired.get(key);
        const entry: WatchExecutorSession = { executorSessionId: executorSession.id, strategyId: executorSession.strategyId, instrumentId };
        if (slice === undefined) desired.set(key, { query, entries: [entry] });
        else slice.entries.push(entry);
      }
    }

    if (desired.size === 0) {
      warnOnce('empty-desired', `盯盘有 ${running.length} 个运行中的执行会话，但没有解析出任何订阅（检查 venue/allowlist）`);
    }

    for (const [key, want] of desired) {
      const existing = watches.get(key);
      if (existing === undefined) {
        addWatch(key, want.query, want.entries);
        continue;
      }
      // 复用订阅,只更新它替谁看:新来的 Executor Session 从当前 bar 开始,不补历史信号。
      for (const entry of want.entries) {
        if (existing.executorSessions.has(entry.executorSessionId)) continue;
        existing.executorSessions.set(entry.executorSessionId, entry);
        existing.instruments.add(entry.instrumentId);
        existing.evaluated.set(entry.executorSessionId, existing.latest);
      }
      const keep = new Set(want.entries.map((entry) => entry.executorSessionId));
      for (const executorSessionId of [...existing.executorSessions.keys()]) {
        if (!keep.has(executorSessionId)) {
          existing.executorSessions.delete(executorSessionId);
          existing.evaluated.delete(executorSessionId);
        }
      }
      existing.instruments.clear();
      for (const entry of existing.executorSessions.values()) existing.instruments.add(entry.instrumentId);
    }
    for (const [key, watch] of [...watches]) {
      if (!desired.has(key)) {
        removeWatch(watch);
        continue;
      }
      /*
       * 从轮询回到推送 = 断线期间可能漏了若干根。补一次历史把它们填回缓冲区;
       * 游标不后退,所以补进来的历史不会变成一批迟到的信号。
       */
      const transport = watch.subscription.transport();
      if (transport !== watch.transport) {
        watch.transport = transport;
        if (transport === 'websocket') void seed(watch);
      }
    }
  };

  let runningLoop = false;
  let lastTickAt: number | undefined;
  const tick = async (): Promise<void> => {
    await tickOnce();
    lastTickAt = now();
  };

  return {
    tick,
    start: () => {
      if (timer !== undefined) return () => {};
      runningLoop = true;
      void tick().catch(() => { /* tick 自己吞错;这里只防未处理的拒绝 */ });
      timer = setInterval(() => { void tick().catch(() => { /* 同上 */ }); }, intervalMs);
      return () => {
        runningLoop = false;
        if (timer === undefined) return;
        clearInterval(timer);
        timer = undefined;
        for (const watch of [...watches.values()]) removeWatch(watch);
        if (ownsLive) (live as LiveBars).stopAll();
      };
    },
    transports: () => [...watches.values()].map((watch) => ({
      venue: watch.query.venue,
      ticker: watch.query.ticker,
      timeframe: watch.query.timeframe,
      transport: String(watch.subscription.transport()),
    })),
    status: () => ({
      running: runningLoop,
      watches: watches.size,
      intervalMs,
      ...(lastTickAt === undefined ? {} : { lastTickAt }),
    }),
  };
}
