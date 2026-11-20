import { describe, expect, it } from 'vitest';
import { createTradingApi } from '../../src/client/trading-api.ts';
import type { FetchInitLike, FetchLike, FetchResponseLike } from '../../src/client/shell.ts';

interface Call { url: string; init?: FetchInitLike }

function apiWith(body: unknown, options: { ok?: boolean; status?: number } = {}) {
  const calls: Call[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, ...(init === undefined ? {} : { init }) });
    return { ok: options.ok ?? true, status: options.status ?? 200, json: async () => body } as FetchResponseLike;
  };
  return { api: createTradingApi({ fetchImpl }), calls };
}

describe('trading api', () => {
  it('reads state and validates its shape', async () => {
    const { api, calls } = apiWith({ accounts: { items: [], revision: 0 }, strategies: { items: [], revision: 0 }, executorSessions: [] });
    await expect(api.readState()).resolves.toMatchObject({ executorSessions: [] });
    expect(calls[0]?.url).toBe('/dsh-invest/trading/state');
    const bad = apiWith({ accounts: {}, executorSessions: [] }).api;
    await expect(bad.readState()).rejects.toThrow('形状不符');
    const array = apiWith({ accounts: [], strategies: [], executorSessions: [] }).api;
    await expect(array.readState()).rejects.toThrow('形状不符');
  });

  it('resolves the trading-side instrument id, and treats every failure as “no mapping”', async () => {
    const ok = apiWith({ ok: true, instrumentId: 'BTC/USD:BTC' });
    await expect(ok.api.instrumentIdOf?.({ instrument: 'BINANCE:BTCUSD_PERP' })).resolves.toBe('BTC/USD:BTC');
    expect(ok.calls[0]?.url).toBe('/dsh-invest/trading/instrument?instrument=BINANCE%3ABTCUSD_PERP');

    // 404 / 空白 / 形状不符都归 undefined：调用方有回退，这条请求不该进错误态。
    const missing = apiWith({ code: 'unknown-instrument' }, { ok: false, status: 404 });
    await expect(missing.api.instrumentIdOf?.({ instrument: 'BINANCE:NOPE' })).resolves.toBeUndefined();
    await expect(apiWith({ ok: true, instrumentId: '  ' }).api.instrumentIdOf?.({ instrument: 'X:Y' })).resolves.toBeUndefined();
    await expect(apiWith({ ok: true }).api.instrumentIdOf?.({ instrument: 'X:Y' })).resolves.toBeUndefined();
  });

  it('probes the egress IP on the path the form selected', async () => {
    const global = apiWith({ ip: '203.0.113.7', ipv4: '203.0.113.7', ipv6: '2001:db8::1', source: 'ipify', at: 1 });
    await expect(global.api.egressIp?.()).resolves.toEqual({
      ip: '203.0.113.7', ipv4: '203.0.113.7', ipv6: '2001:db8::1', source: 'ipify', at: 1,
    });
    expect(global.calls[0]?.url).toBe('/dsh-invest/trading/egress-ip');
    expect(global.calls[0]?.init?.method).toBeUndefined();

    // 空字符串不是地址:不能画出一行空气。
    const empty = apiWith({ ip: '203.0.113.7', ipv4: '', ipv6: '  ' });
    await expect(empty.api.egressIp?.()).resolves.toEqual({ ip: '203.0.113.7' });

    const direct = apiWith({ ip: '198.51.100.4' });
    await expect(direct.api.egressIp?.({ mode: 'none' })).resolves.toEqual({ ip: '198.51.100.4' });
    expect(direct.calls[0]?.init?.method).toBe('POST');
    expect(direct.calls[0]?.init?.body).toBe(JSON.stringify({ proxy: { mode: 'none' } }));

    const custom = apiWith({ ip: '198.51.100.8' });
    await expect(custom.api.egressIp?.({ mode: 'custom', url: 'http://127.0.0.1:7890' })).resolves.toMatchObject({ ip: '198.51.100.8' });
    // 代理地址可能带凭据,走 body 而不是 query string。
    expect(custom.calls[0]?.init?.body).toBe(JSON.stringify({ proxy: { mode: 'custom', url: 'http://127.0.0.1:7890' } }));

    // 空 IP 不是成功:白名单里填一个空值只会让 Key 全部被拒。
    await expect(apiWith({ ip: '  ' }).api.egressIp?.()).rejects.toThrow('出口 IP 响应不完整');
  });

  it('lists backtest engines and validates the response shape', async () => {
    const { api, calls } = apiWith({ engines: [{ id: 'builtin:simple' }] });
    await expect(api.listBacktestEngines?.()).resolves.toEqual([{ id: 'builtin:simple' }]);
    expect(calls[0]?.url).toBe('/dsh-invest/trading/backtest-engines');
    await expect(apiWith({ engines: {} }).api.listBacktestEngines?.()).rejects.toThrow('回测引擎响应形状不符');
  });

  it('runs a backtest and validates the response shape', async () => {
    const { api, calls } = apiWith({ result: { engineId: 'builtin:simple' } });
    const input = { sources: ['BINANCE'], initialCash: 1000, bars: [{ time: 1, open: 1, high: 1, low: 1, close: 1 }] };
    await expect(api.runBacktest?.(input)).resolves.toMatchObject({ engineId: 'builtin:simple' });
    expect(calls[0]?.url).toBe('/dsh-invest/trading/backtest/run');
    expect(calls[0]?.init?.method).toBe('POST');
    await expect(apiWith({ result: null }).api.runBacktest?.(input)).rejects.toThrow('回测响应形状不符');
  });

  it('creates a persisted backtest executorSession and validates both halves of the response', async () => {
    const createdRun = { id: 'run_b1', strategyId: 'p1', execution: { kind: 'backtest', initialCash: 1000 } };
    const { api, calls } = apiWith({ executorSession: createdRun, result: { engineId: 'builtin:simple' } });
    const input = {
      // 回测没有账户:执行目标是 Executor Session 自己的模拟账本。
      strategyId: 'p1', name: 'Backtest 1', instrumentId: 'BTC/USDT', sources: ['BINANCE'],
      bars: [{ time: 1, open: 1, high: 1, low: 1, close: 1 }], initialCash: 1000,
    };
    await expect(api.runBacktestAsExecutorSession?.(input)).resolves.toMatchObject({ executorSession: { id: 'run_b1' }, result: { engineId: 'builtin:simple' } });
    expect(calls[0]?.url).toBe('/dsh-invest/trading/backtest/sessions');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(calls[0]?.init?.body).toBe(JSON.stringify(input));
    // 缺 result 与缺 executorSession 都不能按成功处理:界面拿到一半会打开一条没有结果的 Executor Session。
    await expect(apiWith({ executorSession: createdRun, result: null }).api.runBacktestAsExecutorSession?.(input)).rejects.toThrow('回测响应形状不符');
    await expect(apiWith({ executorSession: null, result: {} }).api.runBacktestAsExecutorSession?.(input)).rejects.toThrow('交易响应缺 Executor Session');
    // 执行目标是 Executor Session 的身份之一:没有它,界面说不出这条 Executor Session 用的是谁的钱。
    await expect(apiWith({ executorSession: { id: 'r1', strategyId: 'p1' }, result: {} }).api.runBacktestAsExecutorSession?.(input)).rejects.toThrow('交易响应缺 Executor Session');
  });

  it('estimates backtest costs and validates the response shape', async () => {    const { api, calls } = apiWith({ estimate: { feeBps: 10, slippageBps: 5, fundingBps: 0, asOf: 1 } });
    await expect(api.estimateBacktest?.({ sources: ['BINANCE'] })).resolves.toMatchObject({ feeBps: 10, slippageBps: 5 });
    expect(calls[0]?.url).toBe('/dsh-invest/trading/backtest/estimate');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ sources: ['BINANCE'] }));
    // 缺 estimate 与 feeBps 不是数字都算形状不符,不能把 undefined 当成 0 画出去。
    await expect(apiWith({}).api.estimateBacktest?.({ sources: ['BINANCE'] })).rejects.toThrow('回测估算响应形状不符');
    await expect(apiWith({ estimate: { feeBps: 'x', slippageBps: 5 } }).api.estimateBacktest?.({ sources: ['BINANCE'] })).rejects.toThrow('回测估算响应形状不符');
  });

  it('reads bars from the data route and validates the response', async () => {
    const { api, calls } = apiWith({ bars: [{ time: 1, open: 1, high: 1, low: 1, close: 1 }] });
    await expect(api.readBars?.({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1h', limit: 5 })).resolves.toHaveLength(1);
    expect(calls[0]?.url).toContain('/dsh-invest/data/binance/bars?');
    // 回测取 K 线是历史读取:必须带 observe=0,否则最后一根收盘价会被当成现价喂给运行时。
    expect(new URL(calls[0]?.url ?? '', 'http://localhost').searchParams.get('observe')).toBe('0');
    await expect(apiWith({ bars: null }).api.readBars?.({ venue: 'binance', ticker: 'BTCUSDT', timeframe: '1h', limit: 5 })).rejects.toThrow('行情响应形状不符');
  });

  it('reads and writes the strategy document endpoint', async () => {
    const { api, calls } = apiWith({ path: 'strategies/main/strategy.md', markdown: '# Main\n' });
    await expect(api.readStrategyDocument?.('p1')).resolves.toEqual({ path: 'strategies/main/strategy.md', markdown: '# Main\n' });
    expect(calls[0]?.url).toBe('/dsh-invest/trading/strategies/p1/document');
    await expect(api.writeStrategyDocument?.('p1', '# Next')).resolves.toEqual({ path: 'strategies/main/strategy.md', markdown: '# Main\n' });
    expect(calls[1]?.init?.method).toBe('PUT');
    const bad = apiWith({ path: 1 }).api;
    await expect(bad.readStrategyDocument?.('p1')).rejects.toThrow('策略文档响应形状不符');
  });

    it('deletes a strategy with the revision in the query', async () => {
    const { api, calls } = apiWith({ revision: 5 });
    await expect(api.deleteStrategy?.('p 1', 4)).resolves.toMatchObject({ revision: 5 });
    expect(calls[0]?.url).toBe('/dsh-invest/trading/strategies/p%201?baseRevision=4');
    expect(calls[0]?.init?.method).toBe('DELETE');
  });

  it('accepts a market order payload', async () => {
    const { api, calls } = apiWith({ ok: true });
    await api.placeOrder({ executorSessionId: 'r1', instrumentId: 'BTC/USDT', side: 'buy', type: 'market', qty: 1, referencePrice: 60000 });
    expect(JSON.parse(String(calls[0]?.init?.body))).toMatchObject({ type: 'market', qty: 1, referencePrice: 60000 });
  });

it('posts account/strategy/executorSession and reads the executorSession back', async () => {
    const { api, calls } = apiWith({ revision: 1, executorSession: { id: 'r1', strategyId: 'p1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] } } });
    await api.createAccount({ id: 'a1', label: 'paper', executorId: 'paper', mode: 'paper' });
    await api.updateAccount('a1', { label: 'Paper', defaultRiskRuleId: 'human-approval', baseRevision: 1 });
    await api.createStrategy({ id: 'p1', name: 'P', slug: 'main' });
    await api.attachStrategy('p1', 's1');
    await api.detachStrategy('p1');
    // 账户是 Executor Session 的执行目标,不是 Strategy 的成员边(18 §2.3)。
    await expect(api.createExecutorSession({ strategyId: 'p1', name: 'R', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] } })).resolves.toMatchObject({ id: 'r1' });
    expect(calls.map((call) => call.url)).toEqual([
      '/dsh-invest/trading/accounts', '/dsh-invest/trading/accounts/a1', '/dsh-invest/trading/strategies',
      '/dsh-invest/trading/strategies/p1/attach', '/dsh-invest/trading/strategies/p1/detach',
      '/dsh-invest/trading/sessions',
    ]);
    expect(calls[1]?.init?.method).toBe('PATCH');
    expect(calls.find((call) => call.url.endsWith('/detach'))?.init?.body).toBe(JSON.stringify({}));
    expect(calls[0]?.init?.method).toBe('POST');
    expect(calls[0]?.init?.headers?.['content-type']).toBe('application/json');
  });

  it('maps executorSession lifecycle endpoints and order placement', async () => {
    const { api, calls } = apiWith({ executorSession: { id: 'r1', strategyId: 'p1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] } }, ok: true });
    await api.startExecutorSession('r1', 'allowed-once');
    await api.startExecutorSession('r1');
    await api.pauseExecutorSession('r1');
    await api.stopExecutorSession('r1');
    await api.resumeExecutorSession('r1');
    await api.resumeExecutorSession('r1', 'rejected');
    await api.placeOrder({ executorSessionId: 'r1', instrumentId: 'BTC/USDT', side: 'buy', qty: 1, limitPrice: 2 });
    await api.setKillSwitch('r1', true);
    await api.testAccount('a1');
    await api.removeAccount('a1');
    await api.readAudit(5);
    expect(calls.map((call) => call.url)).toEqual([
      '/dsh-invest/trading/sessions/r1/start',
      '/dsh-invest/trading/sessions/r1/start',
      '/dsh-invest/trading/sessions/r1/pause',
      '/dsh-invest/trading/sessions/r1/stop',
      '/dsh-invest/trading/sessions/r1/resume',
      '/dsh-invest/trading/sessions/r1/resume',
      '/dsh-invest/trading/orders',
      '/dsh-invest/trading/sessions/r1/kill-switch',
      '/dsh-invest/trading/accounts/a1/test',
      '/dsh-invest/trading/accounts/a1',
      '/dsh-invest/trading/audit?limit=5',
    ]);
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ approval: 'allowed-once' }));
  });

  it('keeps the host error code on the thrown Error', async () => {
    const { api } = apiWith({ code: 'max-order-notional', message: '120 > 100' }, { ok: false, status: 500 });
    await expect(api.placeOrder({ executorSessionId: 'r1', instrumentId: 'BTC/USDT', side: 'buy', qty: 1, limitPrice: 120 }))
      .rejects.toMatchObject({ code: 'max-order-notional', message: '120 > 100' });
  });

  it('rejects a executorSession response without a executorSession and falls back on an HTTP message', async () => {
    const missing = apiWith({ ok: true });
    await expect(missing.api.createExecutorSession({ strategyId: 'p', name: 'R', execution: { kind: 'paper', accounts: [{ accountId: 'a', executorId: 'paper:binance:spot', initialCash: 1000 }] } })).rejects.toThrow('缺 Executor Session');
    const noMessage = apiWith({ code: 'nope' }, { ok: false, status: 500 });
    await expect(noMessage.api.stopExecutorSession('r1')).rejects.toThrow('HTTP 500');
  });

  it('reads a executorSession report and a journal tail', async () => {
    const { api, calls } = apiWith({ report: { metrics: { trades: 1 } }, records: [{ type: 'fill' }], lastSeq: 2, badTail: false });
    await expect(api.readExecutorSessionReport('r1')).resolves.toMatchObject({ metrics: { trades: 1 } });
    await expect(api.readExecutorSessionJournal('r1', 'events', 3, 2)).resolves.toMatchObject({ records: [{ type: 'fill' }], lastSeq: 2 });
    expect(calls[0]?.url).toBe('/dsh-invest/trading/sessions/r1/report');
    expect(calls[1]?.url).toBe('/dsh-invest/trading/sessions/r1/journal?kind=events&limit=3&from=2');
    const bad = apiWith({}).api;
    await expect(bad.readExecutorSessionReport('r1')).rejects.toThrow('缺 report');
  });

  it('reads the strategy directory listing and drops malformed rows', async () => {
    const { api, calls } = apiWith({
      path: 'strategies/main',
      files: [
        { name: 'sessions/', kind: 'directory', size: 0, entries: 2, updatedAt: 10 },
        { name: 'strategy.md', kind: 'file', size: 12, updatedAt: 11 },
        { name: 'bad.md', kind: 'symlink', size: 1, updatedAt: 12 },
        { name: 'no-size.md', kind: 'file', updatedAt: 13 },
      ],
    });
    await expect(api.readStrategyFiles?.('p1')).resolves.toEqual({
      path: 'strategies/main',
      files: [
        { name: 'sessions/', kind: 'directory', size: 0, entries: 2, updatedAt: 10 },
        { name: 'strategy.md', kind: 'file', size: 12, updatedAt: 11 },
      ],
    });
    expect(calls[0]?.url).toBe('/dsh-invest/trading/strategies/p1/files');
    await expect(apiWith({ path: 'strategies/main' }).api.readStrategyFiles?.('p1')).rejects.toThrow('策略文件响应形状不符');
    await expect(apiWith({ files: [] }).api.readStrategyFiles?.('p1')).rejects.toThrow('策略文件响应形状不符');
  });

  it('reads the strategy signal script; configured:false is a state, not a failure', async () => {
    const script = {
      configured: true,
      path: 'strategies/main/signal.pine',
      script: 'plot(close > open ? 1 : -1, title="signal")\n',
      config: { timeframe: '5', plot: 'signal' },
    };
    const { api, calls } = apiWith(script);
    await expect(api.readStrategySignal?.('p1')).resolves.toEqual(script);
    expect(calls[0]?.url).toBe('/dsh-invest/trading/strategies/p1/signal');

    await expect(apiWith({ configured: false }).api.readStrategySignal?.('p1'))
      .resolves.toEqual({ configured: false });
    await expect(apiWith({ configured: true, path: 'x' }).api.readStrategySignal?.('p1'))
      .rejects.toThrow('策略信号脚本响应形状不符');
    await expect(apiWith({}).api.readStrategySignal?.('p1'))
      .rejects.toThrow('策略信号脚本响应形状不符');
  });

  it('reads and writes the allocation table', async () => {
    const item = { strategyId: 's1', accountId: 'a1', instrumentId: 'BTC/USDT', share: 0.5 };
    const read = apiWith({ allocations: [item], revision: 2 });
    await expect(read.api.readAllocations?.()).resolves.toEqual({ allocations: [item], revision: 2 });
    expect(read.calls[0]?.url).toBe('/dsh-invest/trading/allocations');

    const write = apiWith({ allocations: [item], revision: 3 });
    await expect(write.api.writeAllocations?.([item], 2)).resolves.toEqual({ allocations: [item], revision: 3 });
    expect(write.calls[0]?.init?.method).toBe('PUT');

    await expect(apiWith({ allocations: [{ ...item, share: 'x' }], revision: 2 }).api.readAllocations?.()).rejects.toThrow('归因响应形状不符');
    await expect(apiWith({ revision: 2 }).api.readAllocations?.()).rejects.toThrow('归因响应形状不符');
  });

  it('reads a strategy NAV series and validates its points', async () => {
    const points = [
      { at: 1, net: 10, gross: 10, realizedPnl: 0, unrealizedPnl: 0 },
      { at: 2, net: 12, gross: 12, realizedPnl: 1, unrealizedPnl: 1 },
      { at: 'bad' },
    ];
    const { api, calls } = apiWith({ strategyId: 's1', points });
    await expect(api.readStrategyNav?.('s1', { from: 1, to: 2 })).resolves.toEqual({
      strategyId: 's1',
      points: points.slice(0, 2),
    });
    expect(calls[0]?.url).toBe('/dsh-invest/trading/strategies/s1/nav?from=1&to=2');
    await expect(apiWith({ points: [] }).api.readStrategyNav?.('s1')).rejects.toThrow('策略 NAV 响应形状不符');
    await expect(apiWith({ strategyId: 's1' }).api.readStrategyNav?.('s1')).rejects.toThrow('策略 NAV 响应形状不符');
  });

  it('reads executorSession files and drops rows that do not prove their shape', async () => {
    const { api, calls } = apiWith({ files: [
      { name: 'checkpoint.json', size: 4, updatedAt: 0 },
      null,
      'not-a-file',
      { name: 1, size: 4, updatedAt: 0 },
      { name: 'bad.txt', size: '4', updatedAt: 0 },
      { name: 'bad.json', size: 4 },
    ] });
    await expect(api.readExecutorSessionFiles?.('r1')).resolves.toEqual([{ name: 'checkpoint.json', size: 4, updatedAt: 0 }]);
    expect(calls[0]?.url).toBe('/dsh-invest/trading/sessions/r1/files');
    // 空数组是「目录确实为空」;缺字段/null 是读不到 —— 不能都画成空目录。
    await expect(apiWith({ files: [] }).api.readExecutorSessionFiles?.('r1')).resolves.toEqual([]);
    await expect(apiWith({}).api.readExecutorSessionFiles?.('r1')).rejects.toThrow('缺 files');
    await expect(apiWith({ files: null }).api.readExecutorSessionFiles?.('r1')).rejects.toThrow('缺 files');
  });

  it('reads executorSession summaries for the given ids', async () => {
    const summary = { executorSessionId: 'r1', pnl: 12, pnlPct: 1.2, orders: 1, trades: 1, fees: 0, durationMs: 60000 };
    const { api, calls } = apiWith({ summaries: { r1: summary } });
    await expect(api.readExecutorSessionSummaries?.(['r1', 'r2'])).resolves.toMatchObject({ r1: summary });
    expect(calls[0]?.url).toBe('/dsh-invest/trading/sessions/summaries?ids=r1,r2');
    await expect(apiWith({}).api.readExecutorSessionSummaries?.(['r1'])).rejects.toThrow('缺 summaries');
  });

  it('reads the derived portfolio view and drops malformed failures', async () => {
    const portfolio = { id: 'main', kind: 'strategy', equity: 1000 };
    const { api, calls } = apiWith({ portfolios: [portfolio], failures: [{ id: 'a2', message: 'offline' }, { id: 1 }, null] });
    await expect(api.readPortfolios?.()).resolves.toEqual({ portfolios: [portfolio], failures: [{ id: 'a2', message: 'offline' }] });
    expect(calls[0]?.url).toBe('/dsh-invest/trading/portfolios');
    // 缺 failures 不是错误:空数组就是「每一片都读到了」。
    await expect(apiWith({ portfolios: [] }).api.readPortfolios?.()).resolves.toEqual({ portfolios: [], failures: [] });
    // 缺 portfolios 不是空视图:它表示响应形状不对。
    await expect(apiWith({}).api.readPortfolios?.()).rejects.toThrow('组合响应形状不符');
  });

  it('reconciles a executorSession', async () => {
    const { api } = apiWith({ result: { ok: true } });
    await expect(api.reconcileExecutorSession('r1')).resolves.toEqual({ ok: true });
  });

  it('reads and cancels open orders', async () => {
    const { api, calls } = apiWith({ orders: [{ clientOrderId: 'c1' }] });
    await expect(api.openOrders('r1')).resolves.toEqual([{ clientOrderId: 'c1' }]);
    const cancel = apiWith({ cancelled: true });
    await expect(cancel.api.cancelOrder('r1', 'c1')).resolves.toBe(true);
    expect(cancel.calls[0]?.url).toBe('/dsh-invest/trading/sessions/r1/orders/c1');
  });

  it('syncs open orders and flattens the failure messages', async () => {
    const { api, calls } = apiWith({ synced: 2, failures: [{ clientOrderId: 'c1', message: 'offline' }, null, { message: 5 }] });
    await expect(api.syncOrders?.('r1')).resolves.toEqual({ synced: 2, failures: ['offline', 'sync failed'] });
    expect(calls[0]?.url).toBe('/dsh-invest/trading/sessions/r1/sync-orders');
    expect(calls[0]?.init?.method).toBe('POST');
    await expect(apiWith({ synced: 'x' }).api.syncOrders?.('r1')).resolves.toEqual({ synced: 0, failures: [] });
  });


  it('reads account positions', async () => {
    const { api } = apiWith({ positions: [{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 2, markPrice: 3, notional: 3 }] });
    await expect(api.accountPositions('a1')).resolves.toEqual([{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 2, markPrice: 3, notional: 3 }]);
    const empty = apiWith({});
    await expect(empty.api.accountPositions('a1')).resolves.toEqual([]);
  });

  it('reads an account summary', async () => {
    const { api } = apiWith({ summary: { cash: 1, positionsValue: 2, equity: 3, pnl: 2, dayPnl: 1 } });
    await expect(api.accountSummary('a1')).resolves.toEqual({ cash: 1, positionsValue: 2, equity: 3, pnl: 2, dayPnl: 1 });
    await expect(apiWith({}).api.accountSummary('a1')).rejects.toThrow('缺 summary');
  });

  it('passes executorSessionId to the summary and reads the executorSession equity series', async () => {
    const summary = apiWith({ summary: { cash: 1, positionsValue: 2, equity: 3, pnl: 2, dayPnl: 1, startingEquity: 1 } });
    await summary.api.accountSummary('a1', 'r1');
    expect(summary.calls[0]?.url).toBe('/dsh-invest/trading/accounts/a1/summary?executorSessionId=r1');

    const points = [
      { at: 1, equity: 1000, cash: 1000, positionsValue: 0 },
      { at: 2, equity: 1010, cash: 1000, positionsValue: 10 },
      { at: 3, equity: 'bad', cash: 1000, positionsValue: 10 },
    ];
    const equity = apiWith({ executorSessionId: 'r1', points });
    await expect(equity.api.readExecutorSessionEquity?.('r1')).resolves.toEqual({ executorSessionId: 'r1', points: points.slice(0, 2), hasMore: false });
    expect(equity.calls[0]?.url).toBe('/dsh-invest/trading/sessions/r1/equity');
    await expect(apiWith({ executorSessionId: 'r1', points: null }).api.readExecutorSessionEquity?.('r1')).rejects.toThrow('权益曲线响应形状不符');
  });

  it('lists risk rules with their labels and drops malformed entries', async () => {
    const { api } = apiWith({ rules: [
      { id: 'full-access', label: 'Full access', builtin: true },
      { id: 'human-approval', label: 'Human approval', builtin: true },
      { id: 7, label: 'bad' },
      { id: 'bad:fields', version: 2, label: 7 },
      null,
      [],
    ] });
    await expect(api.listRiskRules()).resolves.toEqual([
      { id: 'full-access', label: 'Full access', builtin: true },
      { id: 'human-approval', label: 'Human approval', builtin: true },
      { id: 'bad:fields' },
    ]);
    await expect(apiWith({}).api.listRiskRules()).resolves.toEqual([]);
  });

  it('lists, adds and removes triggers', async () => {
    const list = apiWith({ triggers: [{ id: 't1', executorSessionId: 'r1', instrumentId: 'BTC', kind: 'price.cross', threshold: 1, cooldownMs: 0 }] });
    await expect(list.api.listTriggers('r1')).resolves.toHaveLength(1);
    const states = apiWith({ states: [{ id: 't1', fireCount: 2 }] });
    await expect(states.api.listTriggerStates('r1')).resolves.toEqual([{ id: 't1', fireCount: 2 }]);
    const add = apiWith({ trigger: { id: 't2', executorSessionId: 'r1', instrumentId: 'BTC', kind: 'price.cross', threshold: 1, cooldownMs: 0 } });
    await expect(add.api.addTrigger({ executorSessionId: 'r1', instrumentId: 'BTC', kind: 'price.cross', threshold: 1 })).resolves.toMatchObject({ id: 't2' });
    const remove = apiWith({ removed: true });
    await expect(remove.api.removeTrigger('t2')).resolves.toBe(true);
    expect(remove.calls[0]?.url).toBe('/dsh-invest/trading/triggers/t2');
    expect(remove.calls[0]?.init?.method).toBe('DELETE');
  });

  it('resolves an unknown order through the executorSession endpoint', async () => {
    const { api, calls } = apiWith({ executorSession: {} });
    await expect(api.resolveUnknown('r 1', 'c/1')).resolves.toBeUndefined();
    expect(calls[0]?.url).toBe('/dsh-invest/trading/sessions/r%201/unknown-orders/c%2F1/resolve');
    expect(calls[0]?.init?.method).toBe('POST');
  });

  it('covers empty executor/trigger/audit shapes', async () => {
    const empty = apiWith({});
    await expect(empty.api.listExecutors()).resolves.toEqual([]);
    await expect(empty.api.listTriggers()).resolves.toEqual([]);
    await expect(empty.api.listTriggerStates()).resolves.toEqual([]);
    await expect(empty.api.readAudit()).resolves.toEqual([]);
    await expect(empty.api.addTrigger({ executorSessionId: 'r', instrumentId: 'BTC', kind: 'price.cross', threshold: 1 })).rejects.toThrow('缺 trigger');
  });

  it('covers empty approval and journal shapes', async () => {
    const empty = apiWith({});
    await expect(empty.api.listApprovals()).resolves.toEqual([]);
    await expect(empty.api.readExecutorSessionJournal('r1')).resolves.toEqual({ records: [], lastSeq: 0, badTail: false });
    await expect(empty.api.decideApproval('ap', 'rejected')).rejects.toThrow('缺 approval');
  });

  it('posts, lists and cancels protective orders', async () => {
    const order = { id: 'p1', executorSessionId: 'r1', accountId: 'a1', instrumentId: 'BTC/USDT', side: 'sell', qty: 1, triggerPrice: 120, direction: 'above', clientOrderId: 'c1', createdAt: 1, status: 'armed' };
    const { api, calls } = apiWith({ order, orders: [order], cancelled: true });
    await expect(api.addProtectiveOrder({ executorSessionId: 'r1', instrumentId: 'BTC/USDT', side: 'sell', qty: 1, triggerPrice: 120, direction: 'above' })).resolves.toMatchObject({ id: 'p1' });
    expect(JSON.parse(String(calls[0]?.init?.body))).toMatchObject({ side: 'sell', direction: 'above' });
    await expect(api.listProtectiveOrders('r1')).resolves.toHaveLength(1);
    expect(calls[1]?.url).toBe('/dsh-invest/trading/protective-orders?executorSessionId=r1');
    await expect(api.cancelProtectiveOrder('p1')).resolves.toBe(true);
    expect(calls[2]?.init?.method).toBe('DELETE');
    const bad = apiWith({ order: { id: 1 } }).api;
    await expect(bad.addProtectiveOrder({ executorSessionId: 'r1', instrumentId: 'BTC/USDT', side: 'sell', qty: 1, triggerPrice: 120, direction: 'above' })).rejects.toThrow('保护单响应形状不符');
  });

  it('lists and decides approvals', async () => {
    const list = apiWith({ approvals: [{ id: 'ap1', executorSessionId: 'r1', summary: 'x', createdAt: 1, status: 'pending', expiresAt: 1 }] });
    const executors = apiWith({ executors: [
      { id: 'paper', modes: ['paper'], orderTypes: ['limit', 'market'] },
      { id: 'sim', modes: ['testnet', 'live'], orderTypes: ['limit'] },
    ] });
    await expect(executors.api.listExecutors()).resolves.toEqual([
      { id: 'paper', modes: ['paper'], orderTypes: ['limit', 'market'] },
      { id: 'sim', modes: ['testnet', 'live'], orderTypes: ['limit'] },
    ]);
    await expect(list.api.listApprovals()).resolves.toHaveLength(1);
    const decide = apiWith({ approval: { id: 'ap1', executorSessionId: 'r1', summary: 'x', order: { executorSessionId: 'r1', instrumentId: 'BTC', side: 'buy', qty: 1, limitPrice: 1 }, createdAt: 1, status: 'approved', expiresAt: 1 } });
    await expect(decide.api.decideApproval('ap1', 'allowed-once')).resolves.toMatchObject({ status: 'approved' });
    expect(decide.calls[0]?.url).toBe('/dsh-invest/trading/approvals/ap1/decide');
    const cancel = apiWith({ cancelled: true });
    await expect(cancel.api.cancelApproval('ap1')).resolves.toBe(true);
  });

  it('surfaces host error messages and non-JSON responses', async () => {
    const failed = apiWith({ message: 'nope' }, { ok: false, status: 409 });
    await expect(failed.api.pauseExecutorSession('r1')).rejects.toThrow('nope');
    const notJson: FetchLike = async () => ({ ok: true, status: 200, json: async () => { throw new Error('x'); } });
    await expect(createTradingApi({ fetchImpl: notJson }).readState()).rejects.toThrow('不是 JSON');
  });
});
