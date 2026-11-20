import { describe, expect, it } from 'vitest';
import type { IndicatorBar } from '../../../src/shared/indicator/engine.ts';
import type { FeedBar } from '../../../src/host/feed/index.ts';
import type { LiveBars, LiveBarEvent, LiveSubscription } from '../../../src/host/feed/live.ts';
import { createMarketWatch, type MarketWatchDeps } from '../../../src/host/trading/market-watch.ts';
import type { StrategySignalScript } from '../../../src/host/trading/signal-script.ts';
import { DEFAULT_RISK_LIMITS, type Signal, type ExecutorSession } from '../../../src/shared/trading/index.ts';

/** 一根 bar。 */
function bar(time: number, close = 100): FeedBar {
  return { time, open: close, high: close, low: close, close, volume: 1 };
}

/** 一条最小可用的 running Executor Session。 */
function executorSession(overrides: Partial<ExecutorSession> = {}): ExecutorSession {
  return {
    id: 'r1', slug: 'r1', name: 'Executor Session 1', strategyId: 's1',
    execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] },
    sessionId: 'sess', status: 'running', riskRuleId: 'full-access',
    riskRuleConfigSnapshot: { limits: { ...DEFAULT_RISK_LIMITS, symbolAllowlist: ['BTC/USDT'] } },
    createdAt: 1,
    ...overrides,
  };
}

/** 假实时源:记下订阅并允许测试手动推帧。 */
function fakeLive() {
  const subscriptions: Array<{
    query: { venue: string; ticker: string; timeframe: string };
    onBar: (event: LiveBarEvent) => void;
    stopped: boolean;
    transport: 'websocket' | 'polling';
  }> = [];
  const live: LiveBars = {
    subscribe(query, onBar) {
      const entry = { query, onBar, stopped: false, transport: 'websocket' as const };
      subscriptions.push(entry);
      const subscription: LiveSubscription = {
        query,
        transport: () => entry.transport,
        stop() { entry.stopped = true; },
      };
      return subscription;
    },
    transports: () => subscriptions.map((entry) => ({ ...entry.query, transport: 'websocket' })),
    stopAll: () => { for (const entry of subscriptions) entry.stopped = true; },
  };
  return { live, subscriptions };
}

/** 等一轮微任务/宏任务(seed 与 evaluate 都是 fire-and-forget)。 */
async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** 造一套依赖;`history` 是首次补的历史。 */
function harness(options: {
  executorSessions?: readonly ExecutorSession[];
  positions?: readonly string[];
  venue?: string | undefined;
  /** true = 这条 Executor Session 没有绑定数据源(venue 解析为 undefined)。 */
  noVenue?: boolean;
  history?: readonly FeedBar[];
  /** null = 明确「没有脚本/引擎跑不了」。 */
  script?: StrategySignalScript | null;
  values?: readonly (number | null)[] | null;
  now?: () => number;
} = {}) {
  const observed: Array<{ instrumentId: string; price: number; at: number }> = [];
  const polled: Array<{ venue: string; ticker: string; timeframe: string; limit: number }> = [];
  const scriptCalls: Array<{ script: string; bars: readonly IndicatorBar[]; plot: string }> = [];
  const emitted: Signal[] = [];
  const persisted: Array<{ query: { venue: string; ticker: string; timeframe: string }; bars: readonly FeedBar[] }> = [];
  const warnings: string[] = [];
  const { live, subscriptions } = fakeLive();
  const deps: MarketWatchDeps = {
    executorSessions: () => options.executorSessions ?? [executorSession()],
    positionsOf: async () => (options.positions ?? []).map((instrumentId) => ({ instrumentId })),
    venue: async () => (options.noVenue === true ? undefined : options.venue === undefined ? 'binance' : options.venue),
    bars: async (query) => {
      polled.push(query);
      return options.history ?? [bar(1000, 10), bar(2000, 11), bar(3000, 12)];
    },
    observe: async (input) => { observed.push(input); },
    signalScript: async () => (options.script === null ? undefined : options.script ?? {
      path: 'strategies/main/signal.pine',
      script: 'plot(close)',
      config: { timeframe: '1', plot: 'signal' },
    }),
    runScript: async (script, bars, plot) => {
      scriptCalls.push({ script, bars, plot });
      return options.values === null ? undefined : options.values ?? [0, 0, 0, 1];
    },
    emit: async (signal) => { emitted.push(signal); },
    persistBars: (query, bars) => { persisted.push({ query, bars }); },
    live,
    now: options.now ?? (() => 10_000),
    warn: (message) => { warnings.push(message); },
  };
  return { deps, observed, polled, scriptCalls, emitted, persisted, warnings, subscriptions };
}

describe('订阅集合', () => {
  it('为运行中的 Executor Session 的「持仓 ∪ 白名单」建订阅，并补一次历史', async () => {
    const { deps, subscriptions, polled } = harness({ positions: ['BTC/USDT', 'ETH/USDT'] });
    const watch = createMarketWatch(deps);
    await watch.tick();
    await flush();
    expect(subscriptions.map((entry) => entry.query)).toEqual([
      { venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' },
      { venue: 'binance', ticker: 'ETHUSDT', timeframe: '1' },
    ]);
    expect(polled.map((query) => query.limit)).toEqual([200, 200]);
  });

  it('Executor Session 没有绑定数据源:不订阅、不补历史,只告警一次', async () => {
    const { deps, subscriptions, polled, warnings } = harness({ noVenue: true });
    const watch = createMarketWatch(deps);
    await watch.tick();
    await watch.tick();
    await flush();
    expect(subscriptions).toHaveLength(0);
    expect(polled).toHaveLength(0);
    expect(warnings.filter((line) => line.includes('没有绑定数据源'))).toHaveLength(1);
  });

  it('回测、已停止的 Executor Session、以及没有数据源时一条订阅都不建', async () => {
    const stopped = harness({ executorSessions: [executorSession({ status: 'stopped' })] });
    await createMarketWatch(stopped.deps).tick();
    expect(stopped.subscriptions).toHaveLength(0);

    const backtest = harness({ executorSessions: [executorSession({ execution: { kind: 'backtest', initialCash: 1000 } })] });
    await createMarketWatch(backtest.deps).tick();
    expect(backtest.subscriptions).toHaveLength(0);

    const noVenue = harness({ venue: '' });
    await createMarketWatch(noVenue.deps).tick();
    expect(noVenue.subscriptions).toHaveLength(0);
  });

  it('同一个标的被两条 Executor Session 共用时只订阅一次', async () => {
    const { deps, subscriptions } = harness({ executorSessions: [executorSession(), executorSession({ id: 'r2' })] });
    await createMarketWatch(deps).tick();
    expect(subscriptions).toHaveLength(1);
  });

  it('Executor Session 停了之后下一次 tick 撤掉订阅', async () => {
    let executorSessions: readonly ExecutorSession[] = [executorSession()];
    const { deps, subscriptions } = harness({ executorSessions: [] });
    deps.executorSessions = () => executorSessions;
    const watch = createMarketWatch(deps);
    await watch.tick();
    expect(subscriptions).toHaveLength(1);
    executorSessions = [];
    await watch.tick();
    expect(subscriptions[0]?.stopped).toBe(true);
  });

  it('从轮询回到推送时补一次历史（断线期间漏的 bar）', async () => {
    /*
     * 时钟必须走一段:补历史有一分钟节流(见 SEED_MIN_INTERVAL_MS),而「同一瞬间
     * 抖动一次」既不是真实断线,也不该补 —— 那时一根 bar 都没漏。
     */
    let now = 10_000;
    const { deps, subscriptions, polled } = harness({ now: () => now });
    const watch = createMarketWatch(deps);
    await watch.tick();
    await flush();
    expect(polled).toHaveLength(1);
    const entry = subscriptions[0];
    if (entry === undefined) throw new Error('no subscription');
    entry.transport = 'polling';
    now += 61_000;
    await watch.tick();
    expect(polled).toHaveLength(1);
    entry.transport = 'websocket';
    await watch.tick();
    await flush();
    expect(polled).toHaveLength(2);
  });

  it('信号脚本的周期决定订阅周期；没有脚本时用 1 分钟', async () => {
    const { deps, subscriptions } = harness({
      script: {
        path: 'strategies/main/signal.pine',
        script: 'plot(close)',
        config: { timeframe: '5', plot: 'signal' },
      },
    });
    await createMarketWatch(deps).tick();
    expect(subscriptions[0]?.query.timeframe).toBe('5');
  });
});

describe('喂价', () => {
  it('每根到达的 bar 都把收盘价喂给运行时（节流）', async () => {
    let clock = 10_000;
    const { deps, subscriptions, observed } = harness({ now: () => clock });
    const watch = createMarketWatch(deps);
    await watch.tick();
    await flush();
    const entry = subscriptions[0];
    if (entry === undefined) throw new Error('no subscription');
    entry.onBar({ bar: bar(4000, 55), closed: false, transport: 'websocket' });
    expect(observed).toEqual([{ instrumentId: 'BTC/USDT', price: 55, at: 10_000 }]);
    // 5 秒内再来一根:只更新缓冲区,不再喂价。
    clock = 11_000;
    entry.onBar({ bar: bar(4000, 56), closed: false, transport: 'websocket' });
    expect(observed).toHaveLength(1);
    clock = 16_000;
    entry.onBar({ bar: bar(4000, 57), closed: false, transport: 'websocket' });
    expect(observed).toHaveLength(2);
    expect(observed[1]).toMatchObject({ price: 57, at: 16_000 });
  });
});

describe('落盘写者', () => {
  it('live recorder 是 cache 的唯一写者：按分钟节流把缓冲写进 persistBars', async () => {
    let clock = 100_000;
    const { deps, subscriptions, persisted } = harness({ now: () => clock });
    const watch = createMarketWatch(deps);
    await watch.tick();
    await flush();
    const entry = subscriptions[0];
    if (entry === undefined) throw new Error('no subscription');
    entry.onBar({ bar: bar(4000, 55), closed: false, transport: 'websocket' });
    expect(persisted).toHaveLength(1);
    expect(persisted[0]?.query).toEqual({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1' });
    expect(persisted[0]?.bars.at(-1)?.close).toBe(55);
    // 一分钟内不重复写。
    clock = 120_000;
    entry.onBar({ bar: bar(5000, 56), closed: false, transport: 'websocket' });
    expect(persisted).toHaveLength(1);
    clock = 160_000;
    entry.onBar({ bar: bar(6000, 57), closed: false, transport: 'websocket' });
    expect(persisted).toHaveLength(2);
    expect(persisted[1]?.bars.at(-1)?.close).toBe(57);
  });
});

describe('信号脚本', () => {
  it('收盘的那一根才跑脚本，状态切换进 emit', async () => {
    const { deps, subscriptions, scriptCalls, emitted } = harness();
    const watch = createMarketWatch(deps);
    await watch.tick();
    await flush();
    const entry = subscriptions[0];
    if (entry === undefined) throw new Error('no subscription');
    entry.onBar({ bar: bar(4000, 20), closed: true, transport: 'websocket' });
    await flush();
    expect(scriptCalls).toHaveLength(1);
    expect(scriptCalls[0]?.bars.map((item) => item.time)).toEqual([1000, 2000, 3000, 4000]);
    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toMatchObject({
      executorSessionId: 'r1', instrumentId: 'BTC/USDT', kind: 'bar.close', at: 4000,
      dedupeKey: 'pine:s1:BTC/USDT:4000',
    });
  });

  it('形成中的那根只喂价，不跑脚本', async () => {
    const { deps, subscriptions, scriptCalls } = harness();
    const watch = createMarketWatch(deps);
    await watch.tick();
    await flush();
    const entry = subscriptions[0];
    if (entry === undefined) throw new Error('no subscription');
    entry.onBar({ bar: bar(3000, 13), closed: false, transport: 'websocket' });
    await flush();
    expect(scriptCalls).toHaveLength(0);
  });

  it('没有信号脚本时只喂价、不跑引擎', async () => {
    const { deps, subscriptions, scriptCalls, emitted } = harness({ script: null });
    const watch = createMarketWatch(deps);
    await watch.tick();
    await flush();
    const entry = subscriptions[0];
    if (entry === undefined) throw new Error('no subscription');
    entry.onBar({ bar: bar(4000, 20), closed: true, transport: 'websocket' });
    await flush();
    expect(scriptCalls).toHaveLength(0);
    expect(emitted).toHaveLength(0);
  });

  it('引擎跑不了（undefined）时不发信号，也不推进游标', async () => {
    const { deps, subscriptions, scriptCalls, emitted } = harness({ values: null });
    const watch = createMarketWatch(deps);
    await watch.tick();
    await flush();
    const entry = subscriptions[0];
    if (entry === undefined) throw new Error('no subscription');
    entry.onBar({ bar: bar(4000, 20), closed: true, transport: 'websocket' });
    await flush();
    entry.onBar({ bar: bar(5000, 21), closed: true, transport: 'websocket' });
    await flush();
    expect(scriptCalls).toHaveLength(2);
    expect(emitted).toHaveLength(0);
  });

  it('游标之前的历史切换不会被补发', async () => {
    // values 在 2000 就从 0 翻到 1，但那是补历史里的 bar：不应该叫醒 agent。
    const { deps, subscriptions, emitted } = harness({ values: [0, 1, 1, 1] });
    const watch = createMarketWatch(deps);
    await watch.tick();
    await flush();
    const entry = subscriptions[0];
    if (entry === undefined) throw new Error('no subscription');
    entry.onBar({ bar: bar(4000, 20), closed: true, transport: 'websocket' });
    await flush();
    expect(emitted).toHaveLength(0);
  });

  it('补历史失败也能从第一根收盘 bar 开始算', async () => {
    const { deps, subscriptions, scriptCalls, warnings } = harness();
    deps.bars = async () => { throw new Error('history down'); };
    const watch = createMarketWatch(deps);
    await watch.tick();
    await flush();
    const entry = subscriptions[0];
    if (entry === undefined) throw new Error('no subscription');
    entry.onBar({ bar: bar(4000, 20), closed: true, transport: 'websocket' });
    await flush();
    expect(scriptCalls).toHaveLength(1);
    expect(scriptCalls[0]?.bars.map((item) => item.time)).toEqual([4000]);
    expect(warnings.join('\n')).toContain('history down');
  });

  it('脚本抛错只警告一次，下一根继续重试', async () => {
    const { deps, subscriptions, warnings, emitted } = harness();
    let calls = 0;
    deps.runScript = async () => {
      calls += 1;
      throw new Error('pine failed');
    };
    const watch = createMarketWatch(deps);
    await watch.tick();
    await flush();
    const entry = subscriptions[0];
    if (entry === undefined) throw new Error('no subscription');
    entry.onBar({ bar: bar(4000, 20), closed: true, transport: 'websocket' });
    await flush();
    entry.onBar({ bar: bar(5000, 21), closed: true, transport: 'websocket' });
    await flush();
    expect(calls).toBe(2);
    expect(emitted).toHaveLength(0);
    expect(warnings.filter((message) => message.includes('pine failed'))).toHaveLength(1);
  });
});

describe('诊断', () => {
  it('transports 透传实时源的状态', async () => {
    const { deps } = harness();
    const watch = createMarketWatch(deps);
    await watch.tick();
    expect(watch.transports()).toEqual([
      { venue: 'binance', ticker: 'BTCUSDT', timeframe: '1', transport: 'websocket' },
    ]);
  });

  it('start 建计时器；stop 撤订阅', async () => {
    const { deps, subscriptions } = harness();
    const watch = createMarketWatch(deps);
    const stop = watch.start();
    await flush();
    expect(subscriptions).toHaveLength(1);
    stop();
    expect(subscriptions[0]?.stopped).toBe(true);
  });
});

describe('订阅覆盖', () => {
  /*
   * 保护单是本地构造、靠 observePrice 触发的（交易所侧没有这张单）。所以
   * 「标的是否被订阅」等于「这个标的是否有保护」—— 被上限截掉的标的会静默裸奔：
   * 2026-10-29 的 SPCX 空单在 144.46 越过 143.70 的止损后仍显示 armed。
   * 上限默认值必须容得下一份现实的 allowlist。
   */
  it('allowlist 超过 12 个标的时全部订阅，一个都不漏', async () => {
    const tickers = [
      'BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'DOGE',
      'SOXL', 'SNDK', 'SKHYNIX', 'XAU', 'SKHY', 'CL',
      'KORU', 'SPCX', 'MU', 'XAG', 'BZ', 'SNXX',
    ];
    const { deps, subscriptions } = harness({
      executorSessions: [executorSession({
        riskRuleConfigSnapshot: {
          limits: { ...DEFAULT_RISK_LIMITS, symbolAllowlist: tickers.map((ticker) => `${ticker}/USDT`) },
        },
      })],
    });
    const watch = createMarketWatch(deps);
    await watch.tick();
    expect(subscriptions).toHaveLength(tickers.length);
    expect(watch.transports().map((entry) => entry.ticker).sort()).toEqual(
      tickers.map((ticker) => `${ticker}USDT`).sort(),
    );
  });
});

describe('抖动与退避', () => {
  it('WS 抖动(cp→polling→ws→polling→ws)不会每次都重下 200 根', async () => {
    let now = 10_000;
    const { deps, polled, subscriptions } = harness({ now: () => now });
    const watch = createMarketWatch(deps);
    await watch.tick();
    await flush();
    expect(polled).toHaveLength(1);
    expect(subscriptions).toHaveLength(1);

    // 三次抖动:每次回到 websocket 都会触发一次「补历史」的机会。
    for (const transport of ['polling', 'websocket', 'polling', 'websocket'] as const) {
      subscriptions[0]!.transport = transport;
      now += 5_000;
      await watch.tick();
      await flush();
    }
    // 一分钟内只允许补一次:重复补历史在慢链路上就是重复的 200 根请求。
    expect(polled).toHaveLength(1);

    // 过了节流窗口,回到 websocket 才真的再补一次。
    now += 61_000;
    subscriptions[0]!.transport = 'polling';
    await watch.tick();
    await flush();
    subscriptions[0]!.transport = 'websocket';
    await watch.tick();
    await flush();
    expect(polled).toHaveLength(2);
  });
});
