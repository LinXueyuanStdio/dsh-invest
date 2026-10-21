/**
 * 给运行中的 Run 喂行情。
 *
 * 为什么需要它：权益、盈亏、保护单与触发器都读 `marks`，而 `marks` 只有两个入口 ——
 * `trigger.observe`（人/agent 手动喂）和客户端取 `/data/:venue/bars` 时的副作用。
 * 前者要求有人恰好在看着，后者只在图表页被打开时发生。于是一条 paper Run 建好之后，
 * 价格永远停在成交价上，Run 详情页的「权益 / 盈亏」也就永远是 0。
 *
 * 这个轮询只做一件事：对**运行中的、非回测**的 Run，把「持仓 ∪ 白名单」里的标的
 * 逐个取一根最新 K 线，把收盘价喂给 `observePrice`。之后的重算、保护单触发、
 * 准入门叫醒都由那条既有链路完成 —— 这里不重写任何逻辑。
 *
 * @module dsh-invest/host/trading/price-poller
 */

import type { TradingRun } from '../../shared/trading/index.ts';

/** 一次轮询要看的标的数量上限：白名单可能很长，别把一次 tick 变成 N 个请求。 */
const MAX_INSTRUMENTS = 12;

/**
 * 轮询用的周期。行情层用的是 Vela 的分钟写法（`'1'` = 1 分钟），不是 Binance 的
 * `1m` —— 写错会被 feed 直接拒掉（`not-covered`），而轮询会把它当成一次失败吞掉。
 */
const TIMEFRAME = '1';

/** 默认轮询间隔。 */
const DEFAULT_INTERVAL_MS = 5_000;

/** 轮询依赖。全部做成函数：运行时会话、设置与 feed 都可能晚于创建就绪。 */
export interface PricePollerDeps {
  /** 当前全部 Run；只有 running 且非回测的会被看。 */
  readonly runs: () => readonly TradingRun[];
  /** 某个账户的持仓标的。 */
  readonly positionsOf: (accountId: string) => Promise<readonly { readonly instrumentId: string }[]>;
  /** 当前工作区选中的行情 venue（例如 `binance`）；undefined 表示没配数据源。 */
  readonly venue: () => Promise<string | undefined>;
  /** 取一段行情；`limit: 1` 即最新一根。 */
  readonly bars: (input: {
    readonly venue: string;
    readonly ticker: string;
    readonly timeframe: string;
    readonly limit: number;
  }) => Promise<readonly { readonly close?: number }[]>;
  /** 把一次观察交给交易运行时（marks / 保护单 / 触发器 / 结果重算都在里面）。 */
  readonly observe: (input: { readonly instrumentId: string; readonly price: number; readonly at: number }) => Promise<unknown>;
  /** 轮询间隔，缺省 5 秒。 */
  readonly intervalMs?: number;
  /** 时钟（测试）。 */
  readonly now?: () => number;
  /** 诊断出口；每类失败只报一次，避免每 5 秒刷屏。 */
  readonly warn?: (message: string) => void;
}

/** 轮询器。 */
export interface PricePoller {
  /** 跑一次；失败被吞掉（下一次 tick 会再试）。 */
  tick(): Promise<void>;
  /** 开始轮询；返回停止函数（重复调用只保留第一个计时器）。 */
  start(): () => void;
}

/**
 * 交易标的 → 交易所 ticker。`BTC/USDT` → `BTCUSDT`。
 * @param instrumentId - 交易侧标的。
 * @returns 行情侧 ticker。
 */
export function tickerOfInstrument(instrumentId: string): string {
  return instrumentId.replace(/[^A-Za-z0-9]/gu, '').toUpperCase();
}

/**
 * 造一个价格轮询器。
 * @param deps - 见 {@link PricePollerDeps}。
 * @returns 轮询器。
 */
export function createPricePoller(deps: PricePollerDeps): PricePoller {
  const intervalMs = deps.intervalMs ?? DEFAULT_INTERVAL_MS;
  const now = deps.now ?? (() => Date.now());
  const warned = new Set<string>();
  let timer: ReturnType<typeof setInterval> | undefined;

  /** 同一类失败只报一次。 */
  const warnOnce = (key: string, message: string): void => {
    if (warned.has(key)) return;
    warned.add(key);
    deps.warn?.(message);
  };

  const tick = async (): Promise<void> => {
    const live = deps.runs().filter((run) => run.status === 'running' && run.execution.kind !== 'backtest');
    if (live.length === 0) return;
    let venue: string | undefined;
    try {
      venue = await deps.venue();
    } catch (error) {
      // 读设置/建 feed 失败要留一句话：静默吞掉会让「页面不动」没有任何线索。
      warnOnce('venue', `读取行情源失败: ${String(error)}`);
      return;
    }
    if (venue === undefined || venue === '') return;
    const seen = new Set<string>();
    for (const run of live) {
      // 上面的 filter 已经排除了回测，但控制流收窄不会跨过数组调用。
      const execution = run.execution;
      if (execution.kind === 'backtest') continue;
      const positions = await deps.positionsOf(execution.accountId).catch((error: unknown) => {
        warnOnce(`positions:${execution.accountId}`, `读取持仓失败(${execution.accountId}): ${String(error)}`);
        return [] as const;
      });
      const allowlist = run.riskRuleConfigSnapshot?.limits.symbolAllowlist ?? [];
      for (const instrumentId of [...positions.map((position) => position.instrumentId), ...allowlist]) {
        if (instrumentId === '') continue;
        if (seen.has(instrumentId)) continue;
        if (seen.size >= MAX_INSTRUMENTS) break;
        seen.add(instrumentId);
        try {
          const rows = await deps.bars({ venue, ticker: tickerOfInstrument(instrumentId), timeframe: TIMEFRAME, limit: 1 });
          const close = rows.at(-1)?.close;
          if (typeof close !== 'number' || !Number.isFinite(close) || close <= 0) continue;
          await deps.observe({ instrumentId, price: close, at: now() });
        } catch (error) {
          warnOnce(`bars:${instrumentId}`, `取行情失败(${instrumentId}): ${String(error)}`);
        }
      }
    }
  };

  return {
    tick,
    start: () => {
      if (timer !== undefined) return () => {};
      void tick().catch(() => { /* tick 自己吞错；这里只防未处理的拒绝 */ });
      timer = setInterval(() => { void tick().catch(() => { /* 同上 */ }); }, intervalMs);
      return () => {
        if (timer === undefined) return;
        clearInterval(timer);
        timer = undefined;
      };
    },
  };
}
