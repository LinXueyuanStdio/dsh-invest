import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPricePoller, tickerOfInstrument } from '../../../src/host/trading/price-poller.ts';
import { DEFAULT_RISK_LIMITS, type TradingRun } from '../../../src/shared/trading/index.ts';

/** 一条最小可用的 Run。 */
function run(overrides: Partial<TradingRun> = {}): TradingRun {
  return {
    id: 'r1', slug: 'r1', name: 'Run 1', strategyId: 's1',
    execution: { kind: 'paper', accountId: 'a1' },
    sessionId: '', status: 'running', riskRuleId: 'full-access',
    riskRuleConfigSnapshot: { limits: { ...DEFAULT_RISK_LIMITS, symbolAllowlist: ['BTC/USDT'] } },
    createdAt: 1,
    ...overrides,
  };
}

/** 造一个把每次调用都记下来的依赖集。 */
function harness(options: {
  runs?: readonly TradingRun[];
  positions?: readonly string[];
  venue?: string | undefined;
  close?: number | undefined;
  barsError?: Error;
  positionsError?: Error;
  venueError?: Error;
} = {}) {
  const observed: Array<{ instrumentId: string; price: number; at: number }> = [];
  const requested: Array<{ venue: string; ticker: string; timeframe: string; limit: number }> = [];
  const warnings: string[] = [];
  const poller = createPricePoller({
    runs: () => options.runs ?? [run()],
    positionsOf: async () => {
      if (options.positionsError !== undefined) throw options.positionsError;
      return (options.positions ?? ['BTC/USDT']).map((instrumentId) => ({ instrumentId }));
    },
    venue: async () => {
      if (options.venueError !== undefined) throw options.venueError;
      return options.venue === undefined ? 'binance' : options.venue;
    },
    bars: async (input) => {
      requested.push(input);
      if (options.barsError !== undefined) throw options.barsError;
      return [{ close: options.close ?? 62_000 }];
    },
    observe: async (input) => { observed.push(input); },
    now: () => 123,
    warn: (message) => { warnings.push(message); },
  });
  return { poller, observed, requested, warnings };
}

describe('tickerOfInstrument', () => {
  it('把交易标的还原成交易所 ticker', () => {
    expect(tickerOfInstrument('BTC/USDT')).toBe('BTCUSDT');
    expect(tickerOfInstrument('eth-btc')).toBe('ETHBTC');
    expect(tickerOfInstrument('600519')).toBe('600519');
  });
});

describe('价格轮询', () => {
  it('对运行中的 Run 取最新收盘价并喂给 observePrice', async () => {
    const { poller, observed, requested } = harness();
    await poller.tick();
    expect(requested).toEqual([{ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1', limit: 1 }]);
    expect(observed).toEqual([{ instrumentId: 'BTC/USDT', price: 62_000, at: 123 }]);
  });

  it('持仓与白名单取并集，同一标的只取一次', async () => {
    const { poller, observed, requested } = harness({ positions: ['BTC/USDT', 'ETH/USDT'] });
    await poller.tick();
    expect(requested.map((row) => row.ticker)).toEqual(['BTCUSDT', 'ETHUSDT']);
    expect(observed.map((row) => row.instrumentId)).toEqual(['BTC/USDT', 'ETH/USDT']);
  });

  it('停了的、回测的、以及没有 running Run 时一个请求都不发', async () => {
    const stopped = harness({ runs: [run({ status: 'stopped' })] });
    await stopped.poller.tick();
    const backtest = harness({ runs: [run({ execution: { kind: 'backtest', initialCash: 1_000 } })] });
    await backtest.poller.tick();
    const idle = harness({ runs: [] });
    await idle.poller.tick();
    expect([...stopped.requested, ...backtest.requested, ...idle.requested]).toHaveLength(0);
  });

  it('读设置/建 feed 失败时只警告一次，不发请求', async () => {
    const { poller, requested, warnings } = harness({ venueError: new Error('settings unreadable') });
    await poller.tick();
    await poller.tick();
    expect(requested).toHaveLength(0);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('settings unreadable');
  });

  it('没有配数据源时不发请求', async () => {
    const { poller, requested } = harness({ venue: '' });
    await poller.tick();
    expect(requested).toHaveLength(0);
  });

  it('没有收盘价或值非法时跳过这条标的', async () => {
    const { poller, observed } = harness({ close: Number.NaN });
    await poller.tick();
    expect(observed).toHaveLength(0);
  });

  it('取行情失败按标的各警告一次，不影响下一轮与其它标的', async () => {
    const { poller, observed, warnings } = harness({ barsError: new Error('upstream down'), positions: ['BTC/USDT', 'ETH/USDT'] });
    await poller.tick();
    await poller.tick();
    expect(observed).toHaveLength(0);
    // 两个标的各报一次；第二轮不重复。
    expect(warnings).toHaveLength(2);
    expect(warnings.join('\n')).toContain('upstream down');
  });

  it('读持仓失败时退回白名单', async () => {
    const { poller, observed, warnings } = harness({ positionsError: new Error('no venue') });
    await poller.tick();
    expect(observed.map((row) => row.instrumentId)).toEqual(['BTC/USDT']);
    expect(warnings[0]).toContain('读取持仓失败');
  });

  it('start 先跑一次，之后按间隔跑；stop 之后不再跑；重复 start 是 no-op', async () => {
    vi.useFakeTimers();
    try {
      const { poller, observed } = harness();
      const stop = poller.start();
      const noop = poller.start();
      await vi.advanceTimersByTimeAsync(0);
      expect(observed).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(observed).toHaveLength(2);
      stop();
      noop();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(observed).toHaveLength(2);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });
});

afterEach(() => {
  vi.useRealTimers();
});
