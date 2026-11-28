import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleTradingRoute } from '../../../src/host/trading/routes.ts';
import { createTradingRuntime, type TradingRuntime } from '../../../src/host/trading/runtime.ts';
import { createTestRuntime } from './test-runtime.ts';
import { createBacktestEngineRegistry, createBuiltinBacktestEngine } from '../../../src/host/backtest/engines.ts';
import { DEFAULT_RISK_LIMITS, parseAccount } from '../../../src/shared/trading/index.ts';
import { approvalLocale, resetApprovalLocaleForTests } from '../../../src/host/trading/approval-locale.ts';

let root = '';
let runtime: TradingRuntime;

interface CallResult {
  status: number;
  body: any;
}

const TEST_CONFIG = { limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] } };

async function call(route: string, options: { method?: string; body?: unknown; rawBody?: string; headers?: Record<string, string>; fetch?: typeof fetch; runtime?: TradingRuntime; backtestEngines?: import('../../../src/host/backtest/engines.ts').BacktestEngineRegistry; instrumentIdOf?: (venue: string, ticker: string) => string | undefined; executorEquityFallback?: (id: string, options: { readonly limit?: number }) => Promise<unknown>; lake?: import('../../../src/host/lake/routes.ts').LakeRouteDeps; sources?: readonly import('../../../src/shared/sources.ts').PluginSourceInfo[] } = {}): Promise<CallResult> {
  const req = {
    method: options.method ?? 'GET',
    url: route,
    ...(options.headers === undefined ? {} : { headers: options.headers }),
    _events: new Map<string, (...args: unknown[]) => void>(),
    on(this: { _events: Map<string, (...args: unknown[]) => void> }, event: string, listener: (...args: unknown[]) => void) {
      this._events.set(event, listener);
    },
    destroy() {},
  };
  let status = 0;
  let text = '';
  const res = {
    statusCode: 0,
    setHeader() {},
    end(body?: string) { status = res.statusCode; text = body ?? ''; },
    get statusCodeValue() { return status; },
  };
  const promise = handleTradingRoute(req as never, res as never, route, options.runtime ?? runtime, {
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    ...(options.backtestEngines === undefined ? {} : { backtestEngines: options.backtestEngines }),
    ...(options.instrumentIdOf === undefined ? {} : { instrumentIdOf: options.instrumentIdOf }),
    ...(options.executorEquityFallback === undefined ? {} : { executorEquityFallback: options.executorEquityFallback }),
    ...(options.lake === undefined ? {} : { lake: options.lake }),
    ...(options.sources === undefined ? {} : { sources: options.sources }),
  });
  if (options.rawBody !== undefined || options.body !== undefined) {
    let body = options.body;
    if ((options.method ?? 'GET') === 'POST' && route === '/trading/strategies'
      && typeof body === 'object' && body !== null && !Array.isArray(body)
      && !Object.hasOwn(body, 'riskRuleConfig')) {
      body = { ...(body as Record<string, unknown>), riskRuleConfig: TEST_CONFIG };
    }
    req._events.get('data')?.(new TextEncoder().encode(options.rawBody ?? JSON.stringify(body)));
    req._events.get('end')?.();
  }
  await promise;
  return { status: res.statusCode, body: text === '' ? undefined : JSON.parse(text) };
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-routes-'));
  simSecrets.clear();
  runtime = createTestRuntime({ root, now: () => 1000, paperMarkets: () => [{ venue: 'binance', marketType: 'spot' }] });
});

afterEach(async () => {
  /*
   * 全量跑(多 worker)时 `rm` 会偶尔撞上 `ENOTEMPTY`:目录刚被读空,又有一笔落盘
   * 在里面建了文件。重试是这里唯一正确的处理 —— 断言已经跑完,不能因为清理竞态
   * 把一条通过的用例判红。
   */
  resetApprovalLocaleForTests();
  await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

const account = {
  id: 'a1', label: 'paper', executorId: 'paper:binance:spot', mode: 'paper', balance: 1000, defaultRiskRuleId: 'full-access',
  limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 100000, maxDailyNotional: 100000, maxPositionNotional: 100000, symbolAllowlist: ['BTC/USDT'] },
};


/**
 * 直接往集合里种账户。
 *
 * `/accounts` 已经不允许创建 paper 账户（它只由 Executor Session 创建时生成），但这些用例要一个
 * 执行目标来钉 Executor Session 路由本身，所以绕过 HTTP 种一份旧式账户数据。
 */
async function seedAccount(overrides: Record<string, unknown> = {}, credentials?: Record<string, string>): Promise<void> {
  const snapshot = await runtime.accounts.read();
  const parsed = parseAccount({ ...account, ...overrides });
  if (!parsed.ok) throw new Error(parsed.message);
  await runtime.createAccount(parsed.value, snapshot.revision, credentials);
}

/** 带凭据字段的 testnet 执行器；核心只内置 paper，所以由用例自己注册。 */
describe('approval locale', () => {
  it('remembers the last locale the client sent on a trading request', async () => {
    await call('/trading/state', { headers: { 'x-dsh-invest-locale': 'zh-CN' } });
    expect(approvalLocale()).toBe('zh');
    await call('/trading/state', { headers: { 'x-dsh-invest-locale': 'en-US' } });
    expect(approvalLocale()).toBe('en');
    // 未知语言不覆盖上一次;下一次真正的语言请求再改。
    await call('/trading/state', { headers: { 'x-dsh-invest-locale': 'xx-YY' } });
    expect(approvalLocale()).toBe('en');
  });
});

describe('egress IP', () => {
  /**
   * 按端点造一个出站替身：只解析 A 的端点与只解析 AAAA 的端点给不同答案，
   * 双栈兜底端点另给一份。族由端点决定，和真实网络一致。
   */
  function familyFetch(options: {
    readonly ipv4?: string;
    readonly ipv6?: string;
    readonly fallback?: string;
    readonly ipv6AnswersWith?: string;
  }): typeof fetch {
    return (async (url: string | URL) => {
      const target = String(url);
      if (target.includes('ipv6') || target.includes('api64')) {
        const value = options.ipv6AnswersWith ?? options.ipv6;
        if (value === undefined) throw new Error('no ipv6');
        return { ok: true, text: async () => value } as never;
      }
      if (target.includes('ipv4') || target.includes('ipify')) {
        if (options.ipv4 === undefined) throw new Error('no ipv4');
        return { ok: true, text: async () => JSON.stringify({ ip: options.ipv4 }) } as never;
      }
      if (options.fallback === undefined) throw new Error('no fallback');
      return { ok: true, text: async () => options.fallback } as never;
    }) as typeof fetch;
  }

  it('returns IPv4 and IPv6 separately', async () => {
    const result = await call('/trading/egress-ip', {
      fetch: familyFetch({ ipv4: '203.0.113.9', ipv6: '2001:db8::1' }),
    });
    expect(result).toMatchObject({
      status: 200,
      body: { ip: '203.0.113.9', ipv4: '203.0.113.9', ipv6: '2001:db8::1' },
    });
  });

  it('reports an IPv6-only egress without inventing an IPv4', async () => {
    const result = await call('/trading/egress-ip', {
      fetch: familyFetch({ ipv6: '2001:db8::1' }),
    });
    expect(result).toMatchObject({ status: 200, body: { ip: '2001:db8::1', ipv6: '2001:db8::1' } });
    expect(result.body.ipv4).toBeUndefined();
  });

  it('discards a wrong-family answer from the dual-stack fallback endpoint', async () => {
    // api64.ipify.org 在只有 IPv4 时会回 IPv4；不能把它当成 IPv6 的出口。
    const result = await call('/trading/egress-ip', {
      fetch: familyFetch({ ipv4: '203.0.113.9', ipv6AnswersWith: '203.0.113.9' }),
    });
    expect(result).toMatchObject({ status: 200, body: { ip: '203.0.113.9', ipv4: '203.0.113.9' } });
    expect(result.body.ipv6).toBeUndefined();
  });

  it('falls back to the dual-stack endpoint and reports failures', async () => {
    const fallback = await call('/trading/egress-ip', {
      fetch: familyFetch({ fallback: '198.51.100.4' }),
    });
    expect(fallback).toMatchObject({ status: 200, body: { ip: '198.51.100.4', ipv4: '198.51.100.4' } });
    const failed = await call('/trading/egress-ip', { fetch: async () => { throw new Error('offline'); } });
    expect(failed).toMatchObject({ status: 502, body: { code: 'egress-ip-unavailable' } });
  });

  it('probes through the egress path this key will use', async () => {
    // 不使用代理:与全局代理的出口 IP 不是同一个,不能拿 GET 那一份顶替。
    const direct = await call('/trading/egress-ip', {
      method: 'POST',
      body: { proxy: { mode: 'none' } },
      fetch: familyFetch({ ipv4: '198.51.100.7' }),
    });
    expect(direct).toMatchObject({ status: 200, body: { ip: '198.51.100.7' } });
  });

  it('refuses an unusable custom proxy instead of reporting the direct IP', async () => {
    const bad = await call('/trading/egress-ip', {
      method: 'POST',
      body: { proxy: { mode: 'custom', url: 'socks5://127.0.0.1:7890' } },
    });
    expect(bad).toMatchObject({ status: 400, body: { code: 'bad-args' } });
    const unknown = await call('/trading/egress-ip', {
      method: 'POST',
      body: { proxy: { mode: 'magic' } },
    });
    expect(unknown).toMatchObject({ status: 400, body: { code: 'bad-args' } });
  });

  it('rejects unsupported methods', async () => {
    await expect(call('/trading/egress-ip', { method: 'PUT' })).resolves.toMatchObject({ status: 405 });
  });

  it('validates unknown-order resolution requests', async () => {
    await expect(call('/trading/sessions/missing/unknown-orders/c1/resolve', { method: 'POST' })).resolves.toMatchObject({ status: 404 });
    await expect(call('/trading/sessions/missing/unknown-orders/c1/resolve')).resolves.toMatchObject({ status: 405 });
    const stub = { status: () => ({ id: 'r1', sessionId: '' }), resolveUnknownOrder: async () => ({ id: 'r1' }) } as unknown as TradingRuntime;
    await expect(call('/trading/sessions/r1/unknown-orders/c1/resolve', { method: 'POST', runtime: stub })).resolves.toMatchObject({ status: 200, body: { executorSession: { id: 'r1' } } });
    const guarded = { status: () => ({ id: 'r1', sessionId: 's1' }), resolveUnknownOrder: async () => ({ id: 'r1' }) } as unknown as TradingRuntime;
    await expect(call('/trading/sessions/r1/unknown-orders/c1/resolve', { method: 'POST', runtime: guarded })).resolves.toMatchObject({ status: 403 });
  });
});

const simcredFields = [
  { key: 'apiKey', label: 'API Key', required: true },
  { key: 'apiSecret', label: 'API Secret', secret: true, required: true },
] as const;

function registerSimcred(): () => void {
  return runtime.executors.register({
    id: 'simcred',
    modes: ['testnet'],
    credentialFields: simcredFields,
    credentials: simCredentialStore(),
    async place() { return { ok: true }; },
  });
}

/** 执行器自己存的凭据；核心不再有 credentials.json。 */
const simSecrets = new Map<string, Record<string, string>>();

function simCredentialStore(): import('../../../src/host/trading/credentials.ts').ProviderCredentials {
  return {
    async read(target) {
      const values = simSecrets.get(target.id);
      return values === undefined ? undefined : { ...values };
    },
    async write(target, values) {
      const incoming = Object.fromEntries(
        Object.entries(values).filter(([, value]) => typeof value === 'string' && value.trim() !== ''),
      );
      simSecrets.set(target.id, { ...simSecrets.get(target.id), ...incoming });
    },
    async remove(target) {
      simSecrets.delete(target.id);
    },
  };
}

/** 读仿真凭据；没有写入时 undefined。 */
function readSecrets(): Record<string, string> | undefined {
  return simSecrets.get('a1');
}

describe('trading routes', () => {
  it('lists registered backtest engines and rejects methods', async () => {
    const registry = createBacktestEngineRegistry();
    registry.register(createBuiltinBacktestEngine({ sources: () => ['BINANCE'] }));
    await expect(call('/trading/backtest-engines', { backtestEngines: registry })).resolves.toMatchObject({ status: 200, body: { engines: registry.list() } });
    await expect(call('/trading/backtest-engines', { method: 'POST', backtestEngines: registry })).resolves.toMatchObject({ status: 405 });
    await expect(call('/trading/backtest-engines')).resolves.toMatchObject({ status: 503 });
  });

  it('runs a backtest through a registered engine', async () => {
    const registry = createBacktestEngineRegistry();
    registry.register(createBuiltinBacktestEngine({ sources: () => ['BINANCE'] }));
    const bars = [
      { time: 1, open: 100, high: 110, low: 90, close: 105 },
      { time: 2, open: 105, high: 115, low: 100, close: 110 },
    ];
    const result = await call('/trading/backtest/run', {
      method: 'POST', backtestEngines: registry, body: { sources: ['BINANCE'], bars, initialCash: 1000 },
    });
    expect(result.status).toBe(200);
    expect(result.body.result).toMatchObject({ engineId: 'builtin:simple', initialCash: 1000 });
    expect(result.body.result.trades).toHaveLength(2);
    await expect(call('/trading/backtest/run', { method: 'POST', backtestEngines: registry, rawBody: '{' })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/backtest/run', { method: 'POST', backtestEngines: registry, body: { sources: [], bars, initialCash: 1000 } })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/backtest/run', { method: 'POST', backtestEngines: registry, body: [] })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/backtest/run', { method: 'POST', backtestEngines: registry, body: { sources: ['NASDAQ'], bars, initialCash: 1000 } })).resolves.toMatchObject({ status: 404 });
    await expect(call('/trading/backtest/run', { method: 'GET', backtestEngines: registry })).resolves.toMatchObject({ status: 405 });
    await expect(call('/trading/backtest/run', { method: 'POST' })).resolves.toMatchObject({ status: 503 });
  });

  it('estimates backtest costs through the covering engine', async () => {
    const registry = createBacktestEngineRegistry();
    registry.register(createBuiltinBacktestEngine({ sources: () => ['BINANCE'] }));
    const estimated = await call('/trading/backtest/estimate', {
      method: 'POST', backtestEngines: registry, body: { sources: ['BINANCE'] },
    });
    expect(estimated.status).toBe(200);
    expect(estimated.body.estimate).toMatchObject({ feeBps: 10, slippageBps: 5, fundingBps: 0 });
    // 非字符串的数据源被丢掉,剩下的才是真的输入。
    await expect(call('/trading/backtest/estimate', { method: 'POST', backtestEngines: registry, body: { sources: ['BINANCE', 7] } })).resolves.toMatchObject({ status: 200 });
    await expect(call('/trading/backtest/estimate', { method: 'POST', backtestEngines: registry, rawBody: '{' })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/backtest/estimate', { method: 'POST', backtestEngines: registry, body: { sources: [] } })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/backtest/estimate', { method: 'POST', backtestEngines: registry, body: [] })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/backtest/estimate', { method: 'POST', backtestEngines: registry, body: { sources: ['NASDAQ'] } })).resolves.toMatchObject({ status: 404 });
    await expect(call('/trading/backtest/estimate', { method: 'GET', backtestEngines: registry })).resolves.toMatchObject({ status: 405 });
    await expect(call('/trading/backtest/estimate', { method: 'POST' })).resolves.toMatchObject({ status: 503 });
  });

  it('surfaces engine estimate failures', async () => {
    const registry = createBacktestEngineRegistry();
    registry.register({
      info: {
        id: 'plugin:failing', label: 'Failing', sources: ['LOCAL'],
        assetClasses: ['spot'], capabilities: { fees: false, slippage: false, funding: false },
      },
      async estimate() { throw new Error('estimate-down'); },
      async run() { return {} as never; },
    });
    await expect(call('/trading/backtest/estimate', { method: 'POST', backtestEngines: registry, body: { sources: ['LOCAL'] } }))
      .resolves.toMatchObject({ status: 500, body: { code: 'estimate-down' } });
  });

  it('reads and replaces the allocation table', async () => {
    const calls: unknown[] = [];
    const stub = {
      allocations: { async read() { return { items: [], revision: 3 }; } },
      async replaceAllocations(items: unknown, baseRevision: number) {
        calls.push({ items, baseRevision });
        return { items, revision: baseRevision + 1 };
      },
    } as unknown as TradingRuntime;
    const listed = await call('/trading/allocations', { runtime: stub });
    expect(listed.status).toBe(200);
    expect(listed.body).toMatchObject({ allocations: [], revision: 3 });

    const item = { strategyId: 's1', accountId: 'a1', instrumentId: 'BTC/USDT', share: 0.5 };
    const written = await call('/trading/allocations', { method: 'PUT', body: { allocations: [item], baseRevision: 3 }, runtime: stub });
    expect(written.status).toBe(200);
    expect(written.body).toMatchObject({ revision: 4 });
    expect(calls).toEqual([{ items: [item], baseRevision: 3 }]);

    // 非法 JSON 与缺字段都要 400,而不是把半张表写进去。
    expect((await call('/trading/allocations', { method: 'PUT', rawBody: '{ bad', runtime: stub })).status).toBe(400);
    expect((await call('/trading/allocations', { method: 'PUT', body: { allocations: [] }, runtime: stub })).status).toBe(400);
    expect((await call('/trading/allocations', { method: 'PUT', body: { allocations: [{ ...item, share: 'x' }], baseRevision: 3 }, runtime: stub })).status).toBe(400);
    expect((await call('/trading/allocations', { method: 'POST', runtime: stub })).status).toBe(405);
  });

  it('serves the strategy NAV series with its range and sampling options', async () => {
    const seen: unknown[] = [];
    const stub = {
      async strategyNav(strategyId: string, options: unknown) {
        seen.push({ strategyId, options });
        return { strategyId, points: [{ at: 1, net: 0, gross: 0, realizedPnl: 0, unrealizedPnl: 0 }] };
      },
    } as unknown as TradingRuntime;
    const result = await call('/trading/strategies/s1/nav?from=10&to=20&maxPoints=5', { runtime: stub });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ strategyId: 's1' });
    expect(seen).toEqual([{ strategyId: 's1', options: { from: 10, to: 20, maxPoints: 5 } }]);
    // 坏数字被忽略,不把 NaN 传下去。
    await call('/trading/strategies/s1/nav?from=nope', { runtime: stub });
    expect(seen[1]).toEqual({ strategyId: 's1', options: {} });
    const post = await call('/trading/strategies/s1/nav', { method: 'POST', runtime: stub });
    expect(post.status).toBe(405);
  });

  it('reads and writes the strategy document under strategies/<slug>', async () => {
    await seedAccount();
    await expect(call('/trading/strategies', {
      method: 'POST',
      body: { id: 'pf1', name: 'BTC 突破', slug: 'btc-breakout', baseRevision: 0 },
    })).resolves.toMatchObject({ status: 200 });

    const first = await call('/trading/strategies/pf1/document');
    expect(first).toMatchObject({ status: 200, body: { path: 'strategies/btc-breakout/strategy.md' } });
    expect(first.body.markdown).toContain('# BTC 突破');
    expect(await readFile(join(root, 'strategies/btc-breakout/strategy.md'), 'utf8')).toContain('# BTC 突破');

    await expect(call('/trading/strategies/pf1/document', {
      method: 'PUT', body: { markdown: '# 新策略\n\n只做 BTC。' },
    })).resolves.toMatchObject({ status: 200, body: { markdown: '# 新策略\n\n只做 BTC。\n' } });
    await expect(call('/trading/strategies/pf1/document')).resolves.toMatchObject({ status: 200, body: { markdown: '# 新策略\n\n只做 BTC。\n' } });

    await expect(call('/trading/strategies/pf1/document', { method: 'PUT', body: { markdown: '  ' } })).resolves.toMatchObject({ status: 500, body: { code: 'strategy document is empty' } });
    await expect(call('/trading/strategies/pf1/document', { method: 'PUT', rawBody: '{' })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/strategies/pf1/document', { method: 'PUT', body: { markdown: 1 } })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/strategies/missing/document')).resolves.toMatchObject({ status: 404 });
    await expect(call('/trading/strategies/pf1/document', { method: 'POST' })).resolves.toMatchObject({ status: 405 });
  });

  it('persists strategy-level risk config and freezes it into a executorSession', async () => {
    await seedAccount();
    const created = await call('/trading/strategies', {
      method: 'POST',
      body: {
        id: 'pf-risk', name: 'Risk', slug: 'risk', baseRevision: 0,
        riskRuleId: 'human-approval',
        riskRuleConfig: { limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 250, maxDailyNotional: 500, symbolAllowlist: ['BTC/USDT'] } },
      },
    });
    expect(created).toMatchObject({
      status: 200,
      body: { value: { riskRuleId: 'human-approval', riskRuleConfig: { limits: { maxOrderNotional: 250 } } } },
    });

    const executorSession = await call('/trading/sessions', {
      method: 'POST',
      body: {
        strategyId: 'pf-risk', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'Risk executorSession',
        riskRuleId: 'human-approval',
        riskRuleConfig: { limits: { ...DEFAULT_RISK_LIMITS, maxOrderNotional: 250 } },
      },
    });
    expect(executorSession).toMatchObject({
      status: 200,
      body: { executorSession: { riskRuleId: 'human-approval', riskRuleConfigSnapshot: { limits: { maxOrderNotional: 250 } } } },
    });
    // 策略级风控真的落盘:重读 state 仍然在。
    const state = await call('/trading/state');
    const strategy = (state.body.strategies.items as Array<Record<string, unknown>>).find((item) => item['id'] === 'pf-risk');
    expect(strategy).toMatchObject({ riskRuleId: 'human-approval', riskRuleConfig: { limits: { maxOrderNotional: 250 } } });
  });

  it('stores leverage and margin mode, and rejects out-of-range values', async () => {
    await seedAccount({ leverage: 5, marginMode: 'isolated' });
    const revision = 1;

    await expect(call('/trading/accounts', { method: 'POST', body: { ...account, id: 'a2', leverage: 200, baseRevision: 0 } }))
      .resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/accounts/a1', { method: 'PATCH', body: { label: 'paper', baseRevision: revision, marginMode: 'sideways' } }))
      .resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/accounts/a1', { method: 'PATCH', body: { label: 'paper', baseRevision: revision, leverage: 300 } }))
      .resolves.toMatchObject({ status: 400 });

    const updated = await call('/trading/accounts/a1', { method: 'PATCH', body: { label: 'paper', baseRevision: revision, leverage: 10, marginMode: 'cross' } });
    expect(updated).toMatchObject({ status: 200, body: { value: { leverage: 10, marginMode: 'cross' } } });

    // 持仓模式同属账户级执行设置：双向持仓要能存下来，拼错要拒。
    await expect(call('/trading/accounts/a1', { method: 'PATCH', body: { label: 'paper', baseRevision: updated.body.revision, positionMode: 'both' } }))
      .resolves.toMatchObject({ status: 400 });
    const hedged = await call('/trading/accounts/a1', { method: 'PATCH', body: { label: 'paper', baseRevision: updated.body.revision, positionMode: 'hedge' } });
    expect(hedged).toMatchObject({ status: 200, body: { value: { positionMode: 'hedge' } } });
  });


  it('does not expose a funding endpoint; funding belongs to the executor', async () => {
    await expect(call('/trading/funding?instrumentId=BTC/USDT')).resolves.toMatchObject({ status: 404 });
  });

  it('creates account, strategy, executorSession, starts and places an order', async () => {
    await seedAccount();
    await expect(call('/trading/strategies', { method: 'POST', body: { id: 'pf1', name: '主组合', slug: 'main', baseRevision: 0 } })).resolves.toMatchObject({ status: 200 });
    const created = await call('/trading/sessions', { method: 'POST', body: { strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'BTC 突破', slug: 'btc-breakout', sessionId: 's1' } });
    expect(created.status).toBe(200);
    expect(created.body.executorSession.sessionId).toBe('s1');
    const executorSessionId = created.body.executorSession.id as string;
    await expect(call(`/trading/sessions/${executorSessionId}/start`, { method: 'POST', body: {} })).resolves.toMatchObject({ status: 403 });
    await expect(call(`/trading/sessions/${executorSessionId}/start`, { method: 'POST', body: {}, headers: { 'x-dsh-invest-session': 's1' } })).resolves.toMatchObject({ status: 200 });
    await expect(call('/trading/orders', { method: 'POST', body: { executorSessionId, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000 }, headers: { 'x-dsh-invest-session': 's1' } })).resolves.toMatchObject({ status: 409 });
    await expect(call('/trading/strategies/pf1/attach', { method: 'POST', body: { sessionId: 's1' } })).resolves.toMatchObject({ status: 200 });
    await expect(call('/trading/orders', { method: 'POST', body: { executorSessionId, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000 } })).resolves.toMatchObject({ status: 403, body: { code: 'not-operator' } });
    await expect(call('/trading/orders', { method: 'POST', body: { executorSessionId, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000 }, headers: { 'x-dsh-invest-session': 's1' } })).resolves.toMatchObject({ status: 200, body: { ok: true } });
    const triggerBody = { executorSessionId, instrumentId: 'BTC/USDT', kind: 'price.cross', threshold: 100, direction: 'above' };
    await expect(call('/trading/triggers', { method: 'POST', body: triggerBody })).resolves.toMatchObject({ status: 403 });
    const addedTrigger = await call('/trading/triggers', { method: 'POST', body: triggerBody, headers: { 'x-dsh-invest-session': 's1' } });
    const triggerId = addedTrigger.body.trigger.id as string;
    await expect(call(`/trading/triggers/${triggerId}`, { method: 'DELETE' })).resolves.toMatchObject({ status: 403 });
    await expect(call(`/trading/triggers/${triggerId}`, { method: 'DELETE', headers: { 'x-dsh-invest-session': 's1' } })).resolves.toMatchObject({ status: 200 });
    const paperAccountId = (runtime.status(executorSessionId).execution as unknown as { accounts: Array<{ accountId: string }> }).accounts[0]!.accountId;
    const summary = await call(`/trading/accounts/${paperAccountId}/summary`);
    expect(summary).toMatchObject({ status: 200, body: { summary: { cash: 400, equity: 1000, pnl: 0, dayPnl: 0 } } });
    await expect(call(`/trading/accounts/${paperAccountId}/summary`, { method: 'POST' })).resolves.toMatchObject({ status: 405 });
    // 带 executorSessionId 的汇总把初始资金一起带回来;paper 账户用配置的 1000 做基线。
    await expect(call(`/trading/accounts/${paperAccountId}/summary?executorSessionId=${executorSessionId}`)).resolves.toMatchObject({
      status: 200, body: { summary: { startingEquity: 1000, equity: 1000, pnl: 0 } },
    });
    // Executor Session 权益曲线:GET 会追加一个采样点;`sample=0` 是纯读。
    const equity = await call(`/trading/sessions/${executorSessionId}/equity`);
    expect(equity.status).toBe(200);
    expect(equity.body.executorSessionId).toBe(executorSessionId);
    expect(equity.body.points.length).toBeGreaterThanOrEqual(1);
    expect(equity.body.points.at(-1)).toMatchObject({ equity: 1000, cash: 400, positionsValue: 600 });
    await expect(call(`/trading/sessions/${executorSessionId}/equity?sample=0`)).resolves.toMatchObject({ status: 200 });
    /*
     * 缺 `before` 必须是「最新页」,不能因为 `Number(null) === 0` 被当成回填游标;
     * 分页参数才走历史页。这是长 Executor Session 回填的入口判据。
     */
    const latestPage = await call(`/trading/sessions/${executorSessionId}/equity?sample=0&limit=1`);
    expect(latestPage.status).toBe(200);
    expect(latestPage.body.points).toHaveLength(1);
    expect(latestPage.body.hasMore).toBe(false);
    // 显式 before=0 才是「比 0 更早」:一条都不该有(缺参数不等于 0)。
    const beforeZero = await call(`/trading/sessions/${executorSessionId}/equity?sample=0&before=0`);
    expect(beforeZero.status).toBe(200);
    expect(beforeZero.body.points).toHaveLength(0);
    await expect(call(`/trading/sessions/${executorSessionId}/equity`, { method: 'POST' })).resolves.toMatchObject({ status: 405 });
    const positions = await call(`/trading/accounts/${paperAccountId}/positions`);
    expect(positions).toMatchObject({ status: 200, body: { positions: [{ instrumentId: 'BTC/USDT', qty: 0.01 }] } });
    await expect(call(`/trading/accounts/${paperAccountId}/positions`, { method: 'POST' })).resolves.toMatchObject({ status: 405 });
    const report = await call(`/trading/sessions/${executorSessionId}/report`);
    expect(report).toMatchObject({ status: 200, body: { report: { metrics: { trades: 1 } } } });
    await expect(call(`/trading/sessions/${executorSessionId}/report`, { method: 'HEAD' })).resolves.toMatchObject({ status: 200 });
    await expect(call(`/trading/sessions/${executorSessionId}/open-orders`)).resolves.toMatchObject({ status: 200, body: { orders: [] } });
    await expect(call(`/trading/sessions/${executorSessionId}/sync-orders`, { method: 'POST', body: {}, headers: { 'x-dsh-invest-session': 's1' } })).resolves.toMatchObject({ status: 200, body: { synced: 0, failures: [] } });
    await expect(call(`/trading/sessions/${executorSessionId}/sync-orders`, { method: 'POST', body: {} })).resolves.toMatchObject({ status: 403 });
    await expect(call(`/trading/sessions/${executorSessionId}/sync-orders`)).resolves.toMatchObject({ status: 405 });
    await expect(call(`/trading/sessions/${executorSessionId}/reconcile`, { method: 'POST', body: {}, headers: { 'x-dsh-invest-session': 's1' } })).resolves.toMatchObject({ status: 200, body: { result: { ok: true } } });
    await expect(call(`/trading/sessions/${executorSessionId}/reconcile`)).resolves.toMatchObject({ status: 405 });
    await expect(call(`/trading/sessions/${executorSessionId}/orders/c1`, { method: 'DELETE' })).resolves.toMatchObject({ status: 403 });
    await expect(call(`/trading/sessions/${executorSessionId}/orders/c1`, { method: 'DELETE', headers: { 'x-dsh-invest-session': 's1' } })).resolves.toMatchObject({ status: 200, body: { cancelled: false } });
    await expect(call(`/trading/sessions/${executorSessionId}/orders/c1`)).resolves.toMatchObject({ status: 405 });
    await expect(call(`/trading/sessions/${executorSessionId}/open-orders`, { method: 'POST' })).resolves.toMatchObject({ status: 405 });
    const journal = await call(`/trading/sessions/${executorSessionId}/journal?kind=transactions&limit=1`);
    await expect(call(`/trading/sessions/${executorSessionId}/journal`)).resolves.toMatchObject({ status: 200 });
    await expect(call(`/trading/sessions/${executorSessionId}/journal?kind=events&from=1&limit=1`)).resolves.toMatchObject({ status: 200 });
    await expect(call(`/trading/sessions/${executorSessionId}/journal`, { method: 'HEAD' })).resolves.toMatchObject({ status: 200 });
    expect(journal).toMatchObject({ status: 200, body: { records: [{ type: 'fill' }] } });
    await expect(call(`/trading/sessions/${executorSessionId}/journal?kind=nope`)).resolves.toMatchObject({ status: 400 });
    await expect(call(`/trading/sessions/${executorSessionId}/report`, { method: 'POST', body: {} })).resolves.toMatchObject({ status: 405 });
    await expect(call(`/trading/sessions/${executorSessionId}/kill-switch`, { method: 'POST', body: { latched: true }, headers: { 'x-dsh-invest-session': 's1' } })).resolves.toMatchObject({ status: 200, body: { latched: true } });
    await expect(call(`/trading/sessions/${executorSessionId}/kill-switch`, { method: 'POST', body: {}, headers: { 'x-dsh-invest-session': 's1' } })).resolves.toMatchObject({ status: 400 });
    await expect(call(`/trading/sessions/${executorSessionId}/journal`, { method: 'POST', body: {} })).resolves.toMatchObject({ status: 405 });
    const state = await call('/trading/state');
    expect(state.status).toBe(200);
    // paper 账户跟着 Executor Session 走，不出现在可管理的账户列表里。
    expect(state.body.accounts.items).toHaveLength(0);
    expect(state.body.executorSessions).toHaveLength(1);
    expect((await call(`/trading/sessions/${executorSessionId}`)).body.executorSession.status).toBe('running');
  });

  it('rejects a request without a readable body stream', async () => {
    let status = 0;
    let text = '';
    const req = { method: 'POST', url: '/trading/accounts' };
    const res = { statusCode: 0, setHeader() {}, end(body?: string) { status = res.statusCode; text = body ?? ''; } };
    await handleTradingRoute(req as never, res as never, '/trading/accounts', runtime);
    expect(status).toBe(400);
    expect(JSON.parse(text)).toMatchObject({ code: 'bad-args' });
  });

  it('covers method, body and invalid-arg branches', async () => {
    const req = { method: 'GET', url: '/other' };
    const res = { statusCode: 0, setHeader() {}, end() {} };
    await expect(handleTradingRoute(req as never, res as never, '/other', runtime)).resolves.toBe(false);
    await expect(call('/trading')).resolves.toMatchObject({ status: 200 });
    await expect(call('/trading/state', { method: 'HEAD' })).resolves.toMatchObject({ status: 200 });
    await expect(call('/trading/state', { method: 'POST' })).resolves.toMatchObject({ status: 405 });
    await expect(call('/trading/accounts', { method: 'POST', body: account })).resolves.toMatchObject({ status: 400, body: { code: 'paper-account-removed' } });
    await seedAccount();
    await expect(call('/trading/accounts', { method: 'POST', body: { id: 'x' } })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/strategies', { method: 'POST', rawBody: '{' })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/strategies', { method: 'POST', body: { id: 'x' } })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/sessions', { method: 'POST', rawBody: '{' })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/orders', { method: 'POST', rawBody: '{' })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/orders', { method: 'POST', body: {} })).resolves.toMatchObject({ status: 404 });
    await expect(call('/trading/accounts', { method: 'POST', rawBody: 'x'.repeat(1024 * 1024 + 1) })).resolves.toMatchObject({ status: 400 });
  });

  it('creates, lists and removes triggers', async () => {
    await seedAccount();
    await expect(call('/trading/accounts', { method: 'POST', body: 1 })).resolves.toMatchObject({ status: 400 });
    await seedAccount({ id: 'a2' });
    await expect(call('/trading/strategies', { method: 'POST', body: { id: 'pf1', name: 'P', slug: 'main', baseRevision: 0 } })).resolves.toMatchObject({ status: 200 });
    const created = await call('/trading/sessions', { method: 'POST', body: { strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'T', slug: 'trig-one' } });
    const executorSessionId = created.body.executorSession.id as string;
    const minimal = await call('/trading/triggers', { method: 'POST', body: { executorSessionId, instrumentId: 'BTC/USDT', kind: 'pct.change', threshold: 5 } });
    expect(minimal).toMatchObject({ status: 200 });
    expect(minimal.body.trigger.id).toMatch(/^trig_/);
    const added = await call('/trading/triggers', { method: 'POST', body: { executorSessionId, instrumentId: 'BTC/USDT', kind: 'price.cross', threshold: 100, direction: 'above' } });
    expect(added).toMatchObject({ status: 200, body: { trigger: { threshold: 100 } } });
    const id = added.body.trigger.id as string;
    await expect(call(`/trading/triggers?executorSessionId=${executorSessionId}`)).resolves.toMatchObject({ status: 200, body: { triggers: expect.arrayContaining([expect.objectContaining({ id })]) } });
    await expect(call(`/trading/trigger-states?executorSessionId=${executorSessionId}`)).resolves.toMatchObject({ status: 200, body: { states: expect.arrayContaining([expect.objectContaining({ id, fireCount: 0 })]) } });
    await expect(call('/trading/triggers', { method: 'POST', body: { executorSessionId, instrumentId: 'BTC/USDT', kind: 'nope', threshold: 1 } })).resolves.toMatchObject({ status: 400 });
    await expect(call(`/trading/triggers/${id}`, { method: 'DELETE' })).resolves.toMatchObject({ status: 200, body: { removed: true } });
    await expect(call('/trading/triggers', { method: 'PUT' })).resolves.toMatchObject({ status: 405 });
    await expect(call('/trading/triggers', { method: 'POST', rawBody: '{' })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/triggers', { method: 'POST', body: {} })).resolves.toMatchObject({ status: 400 });
    await expect(call(`/trading/triggers/${id}`, { method: 'GET' })).resolves.toMatchObject({ status: 405 });
  });

  it('parses a reduce-only order without a basis', async () => {
    await seedAccount();
    await call('/trading/strategies', { method: 'POST', body: { id: 'pf1', name: 'P', slug: 'main', baseRevision: 0 } });
    const created = await call('/trading/sessions', { method: 'POST', body: { strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'RO', slug: 'reduce-only' } });
    const executorSessionId = created.body.executorSession.id as string;
    await call(`/trading/sessions/${executorSessionId}/start`, { method: 'POST', body: {} });
    const placed = await call('/trading/orders', {
      method: 'POST',
      body: { executorSessionId, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.01, limitPrice: 60000, reduceOnly: true, basis: '' },
    });
    // 没有持仓:只减仓单会被门拒绝,但解析分支已经走到。
    expect(placed.body).toMatchObject({ ok: false, code: 'reduce-only-no-position' });
  });

  it('lists the built-in risk rules and rejects writes', async () => {
    const listed = await call('/trading/risk-rules');
    expect(listed.body.rules).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'full-access', builtin: true }),
      expect.objectContaining({ id: 'human-approval', builtin: true }),
    ]));
    await expect(call('/trading/risk-rules', { method: 'POST' })).resolves.toMatchObject({ status: 405 });
  });

  it('lists a bare risk rule without optional fields', async () => {
    runtime.riskRules.register({ id: 'bare:rule', evaluate: () => ({ decision: 'allow' as const, code: 'ok', detail: '' }) });
    const listed = await call('/trading/risk-rules');
    expect(listed.body.rules).toEqual(expect.arrayContaining([{ id: 'bare:rule' }]));
  });

  it('lists a plugin-registered risk rule with its metadata', async () => {
    runtime.riskRules.register({
      id: 'auto:test', version: '2', label: 'Auto test', description: 'review orders',
      evaluate: () => ({ decision: 'allow' as const, code: 'ok', detail: '' }),
    });
    const listed = await call('/trading/risk-rules');
    expect(listed.body.rules).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'auto:test', version: '2', label: 'Auto test', description: 'review orders' }),
    ]));
  });

  it('summarizes executorSessions by id', async () => {
    await seedAccount();
    await call('/trading/strategies', { method: 'POST', body: { id: 'pf1', name: 'P', slug: 'main', baseRevision: 0 } });
    const created = await call('/trading/sessions', { method: 'POST', body: { strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'S', slug: 'summaries' } });
    const executorSessionId = created.body.executorSession.id as string;
    const listed = await call(`/trading/sessions/summaries?ids=${executorSessionId}`);
    expect(listed).toMatchObject({ status: 200, body: { summaries: { [executorSessionId]: { executorSessionId, orders: 0, trades: 0 } } } });
    await expect(call(`/trading/sessions/summaries?ids=${executorSessionId}`, { method: 'HEAD' })).resolves.toMatchObject({ status: 200 });
    await expect(call('/trading/sessions/summaries')).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/sessions/summaries?ids=,')).resolves.toMatchObject({ status: 400 });
    await expect(call(`/trading/sessions/summaries?ids=${executorSessionId}`, { method: 'POST' })).resolves.toMatchObject({ status: 405 });
  });

  it('trims executorSession ids and drops empty segments', async () => {
    const stub = { summarizeExecutorSessions: async (ids: readonly string[]) => ({ ids }) } as unknown as TradingRuntime;
    const listed = await call('/trading/sessions/summaries?ids=%20r1%20,%20,r2', { runtime: stub });
    expect(listed).toMatchObject({ status: 200, body: { summaries: { ids: ['r1', 'r2'] } } });
  });

  it('lists registered executors', async () => {
    await expect(call('/trading/executors')).resolves.toMatchObject({ status: 200, body: { executors: [{ id: 'paper:binance:spot', modes: ['paper'], orderTypes: ['limit', 'market'], venue: 'binance' }] } });
    await expect(call('/trading/executors', { method: 'HEAD' })).resolves.toMatchObject({ status: 200 });
    await expect(call('/trading/executors', { method: 'POST' })).resolves.toMatchObject({ status: 405 });
  });

  it('takes kind and venue from executor fields, not from the id', async () => {
    const dispose = runtime.executors.register({
      id: 'paper:mystery:thing', modes: ['paper'], venue: 'mystery', marketType: 'linear-usdt',
      async place() { return { ok: true }; },
    });
    try {
      const listed = await call('/trading/executors?venue=mystery');
      expect(listed.status).toBe(200);
      expect(listed.body.executors).toMatchObject([{ id: 'paper:mystery:thing', kind: 'perp', venue: 'mystery', marketType: 'linear-usdt' }]);
    } finally {
      dispose();
    }
  });

  it('falls back to the id segment only for executors without marketType', async () => {
    const dispose = runtime.executors.register({
      id: 'paper:legacy:spot', modes: ['paper'],
      async place() { return { ok: true }; },
    });
    try {
      const listed = await call('/trading/executors?venue=legacy');
      expect(listed.body.executors).toMatchObject([{ id: 'paper:legacy:spot', kind: 'spot', venue: 'legacy' }]);
    } finally {
      dispose();
    }
  });

  it('pages /trading/executors with a cursor and filters', async () => {
    const disposers = [0, 1, 2, 3, 4].map((index) => runtime.executors.register({
      id: `paper:bench:${index}`, modes: ['paper'], venue: 'bench', marketType: 'spot',
      async place() { return { ok: true }; },
    }));
    try {
      const first = await call('/trading/executors?venue=bench&limit=2');
      expect(first.status).toBe(200);
      expect((first.body.executors as Array<{ id: string }>).map((row) => row.id)).toEqual(['paper:bench:0', 'paper:bench:1']);
      expect(first.body.hasNext).toBe(true);
      expect(typeof first.body.nextCursor).toBe('string');

      const second = await call(`/trading/executors?venue=bench&limit=2&cursor=${encodeURIComponent(String(first.body.nextCursor))}`);
      expect((second.body.executors as Array<{ id: string }>).map((row) => row.id)).toEqual(['paper:bench:2', 'paper:bench:3']);
      expect(second.body.hasNext).toBe(true);

      const third = await call(`/trading/executors?venue=bench&limit=2&cursor=${encodeURIComponent(String(second.body.nextCursor))}`);
      expect((third.body.executors as Array<{ id: string }>).map((row) => row.id)).toEqual(['paper:bench:4']);
      expect(third.body.hasNext).toBe(false);
      expect(third.body.nextCursor).toBeUndefined();

      // 无 limit 仍是全量（旧客户端兼容）；过滤只收本市场。
      const full = await call('/trading/executors?venue=bench');
      expect(full.body.executors).toHaveLength(5);
      expect(full.body.hasNext).toBe(false);

      const filtered = await call('/trading/executors?venue=bench&q=bench%3A3');
      expect((filtered.body.executors as Array<{ id: string }>).map((row) => row.id)).toEqual(['paper:bench:3']);

      const byMode = await call('/trading/executors?venue=bench&mode=paper&limit=10');
      expect(byMode.body.executors).toHaveLength(5);
      expect(byMode.body.hasNext).toBe(false);
    } finally {
      for (const dispose of disposers.reverse()) dispose();
    }
  });

  it('reads the lake series table once for every executor', async () => {
    /*
     * allSeries() 是 SQLite 全表（本机 7k 行）。以前它在每个执行器的 map 里各调一次，
     * 同步 CPU 会堵住同轮发出的 /trading/state（策略页的「正在读取交易状态…」）。
     * 这条用例钉住：不管注册多少个执行器，全表只读一次。
     */
    const now = Date.now();
    const allSeries = vi.fn(() => [
      { seriesId: 'acme:spot:BTC:trade:1d', lastTs: now },
      { seriesId: 'acme:spot:ETH:trade:1d', lastTs: 0 },
    ]);
    const disposeA = runtime.executors.register({
      id: 'paper:acme:spot', modes: ['paper'], venue: 'acme', marketType: 'spot',
      async place() { return { ok: true }; },
    });
    const disposeB = runtime.executors.register({
      id: 'paper:acme:spot:alt', modes: ['paper'], venue: 'acme', marketType: 'spot',
      async place() { return { ok: true }; },
    });
    try {
      const listed = await call('/trading/executors', { lake: { cache: { allSeries } } as never });
      expect(listed.status).toBe(200);
      expect(allSeries).toHaveBeenCalledTimes(1);
      const row = (listed.body.executors as Array<Record<string, unknown>>)
        .find((executor) => executor['id'] === 'paper:acme:spot');
      expect(row).toMatchObject({ dataKinds: ['trade'], timeframes: ['1d'], symbols: 2, coveragePct: 50 });
    } finally {
      disposeB();
      disposeA();
    }
  });

  it('带后缀的执行器 id 用显式 marketType，不从 id 推导', async () => {
    const dispose = runtime.executors.register({
      id: 'paper:tencent:stock:1d',
      modes: ['paper'],
      venue: 'tencent',
      marketType: 'stock',
      market: 'spot',
      timeframe: '1d',
      settleCurrency: 'CNY',
      accountKind: 'cash',
      supportsLeverage: false,
      supportsShort: false,
      fees: { takerBps: 3 },
      lotSize: 100,
      settlementDays: 1,
      description: { zh: 'A 股日线模拟盘', en: 'A-share daily paper' },
      async place() { return { ok: true }; },
    });
    try {
      const listed = await call('/trading/executors');
      expect(listed.status).toBe(200);
      const row = (listed.body.executors as Array<{ id: string; venue?: string; marketType?: string }>)
        .find((executor) => executor.id === 'paper:tencent:stock:1d');
      // 不显式声明时 id 会被切成 `stock:1d`，台账会去查一个不存在的市场。
      expect(row).toMatchObject({
        venue: 'tencent',
        marketType: 'stock',
        timeframe: '1d',
        settleCurrency: 'CNY',
        accountKind: 'cash',
        supportsLeverage: false,
        supportsShort: false,
        fees: { takerBps: 3 },
        lotSize: 100,
        settlementDays: 1,
        description: { zh: 'A 股日线模拟盘', en: 'A-share daily paper' },
      });
    } finally {
      dispose();
    }
  });

  it('带后缀但不自带市场键的执行器不会被 id 推导出假市场', async () => {
    const dispose = runtime.executors.register({
      id: 'paper:acme:stock:1d',
      modes: ['paper'],
      venue: 'acme',
      async place() { return { ok: true }; },
    });
    try {
      const listed = await call('/trading/executors');
      const row = (listed.body.executors as Array<{ id: string; marketType?: string }>)
        .find((executor) => executor.id === 'paper:acme:stock:1d');
      expect(row).toBeDefined();
      expect(row!.marketType).toBeUndefined();
    } finally {
      dispose();
    }
  });

  it('lists credential fields declared by a registered executor', async () => {
    const dispose = registerSimcred();
    try {
      const listed = await call('/trading/executors');
      expect(listed.status).toBe(200);
      // 列表行还会带 kind/venue/marketType 等派生字段；本用例的契约是执行器自己声明的
      // 凭据字段，所以按包含匹配，credentialFields 仍逐项全等。
      expect(listed.body.executors).toEqual(expect.arrayContaining([expect.objectContaining({
        id: 'simcred',
        modes: ['testnet'],
        orderTypes: ['limit'],
        credentialFields: [
          { key: 'apiKey', label: 'API Key', required: true },
          { key: 'apiSecret', label: 'API Secret', secret: true, required: true },
        ],
      })]));
      // 通用 paper 只为旧账户/旧 Executor Session 保留，不出现在可新建执行器列表里。
      expect((listed.body.executors as Array<{ id: string }>).some((executor) => executor.id === 'paper')).toBe(false);
    } finally {
      dispose();
    }
  });

  it('stores account credentials through the provider, not in state files', async () => {
    const dispose = registerSimcred();
    try {
      await expect(call('/trading/accounts', {
        method: 'POST',
        body: {
          ...account, executorId: 'simcred', mode: 'testnet', baseRevision: 0,
          credentials: { apiKey: 'key-value', apiSecret: 'super-secret' },
        },
      })).resolves.toMatchObject({ status: 200 });

      const state = await call('/trading/state');
      expect(state.status).toBe(200);
      expect(state.body.accounts.items).toHaveLength(1);
      expect(JSON.stringify(state.body)).not.toContain('super-secret');
      expect(JSON.stringify(state.body)).not.toContain('key-value');
      // 账户集合文件同样只放配置。
      expect(await readFile(join(root, 'accounts.json'), 'utf8')).not.toContain('super-secret');

      // 密钥在 provider 自己的存储里；核心没有 credentials.json。
      expect(readSecrets()).toEqual({ apiKey: 'key-value', apiSecret: 'super-secret' });
      await expect(readFile(join(root, 'credentials.json'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      dispose();
    }
  });

  it('updates credentials on PATCH and keeps them when omitted', async () => {
    const dispose = registerSimcred();
    try {
      await expect(call('/trading/accounts', {
        method: 'POST',
        body: {
          ...account, executorId: 'simcred', mode: 'testnet', baseRevision: 0,
          credentials: { apiKey: 'old-key', apiSecret: 'old-secret' },
        },
      })).resolves.toMatchObject({ status: 200 });

      await expect(call('/trading/accounts/a1', {
        method: 'PATCH',
        body: { label: 'Rotated', baseRevision: 1, credentials: { apiKey: 'new-key', apiSecret: 'new-secret' } },
      })).resolves.toMatchObject({ status: 200 });
      expect(readSecrets()).toEqual({ apiKey: 'new-key', apiSecret: 'new-secret' });

      // 省略 credentials 只改配置，不碰密钥。
      await expect(call('/trading/accounts/a1', {
        method: 'PATCH',
        body: { label: 'Renamed', baseRevision: 2 },
      })).resolves.toMatchObject({ status: 200, body: { value: { label: 'Renamed' } } });
      expect(readSecrets()).toEqual({ apiKey: 'new-key', apiSecret: 'new-secret' });

      // 空字符串 = 保留原值（provider 存储的合并语义）。
      await expect(call('/trading/accounts/a1', {
        method: 'PATCH',
        body: { label: 'Renamed', baseRevision: 3, credentials: { apiKey: '', apiSecret: '' } },
      })).resolves.toMatchObject({ status: 200 });
      expect(readSecrets()).toEqual({ apiKey: 'new-key', apiSecret: 'new-secret' });
    } finally {
      dispose();
    }
  });

  it('removes account credentials when the account is deleted', async () => {
    const dispose = registerSimcred();
    try {
      await expect(call('/trading/accounts', {
        method: 'POST',
        body: {
          ...account, executorId: 'simcred', mode: 'testnet', baseRevision: 0,
          credentials: { apiKey: 'key-value', apiSecret: 'super-secret' },
        },
      })).resolves.toMatchObject({ status: 200 });
      expect(readSecrets()).toEqual({ apiKey: 'key-value', apiSecret: 'super-secret' });

      await expect(call('/trading/accounts/a1', { method: 'DELETE' })).resolves.toMatchObject({ status: 200 });
      expect(readSecrets()).toBeUndefined();
    } finally {
      dispose();
    }
  });

  it('ignores non-string credential values', async () => {
    const dispose = registerSimcred();
    try {
      // 数组整体被忽略：请求成功，但没有写入任何密钥。
      await expect(call('/trading/accounts', {
        method: 'POST',
        body: { ...account, executorId: 'simcred', mode: 'testnet', baseRevision: 0, credentials: ['apiKey'] },
      })).resolves.toMatchObject({ status: 200 });
      expect(readSecrets()).toBeUndefined();

      // 全是非字符串值：同样被忽略。
      await expect(call('/trading/accounts/a1', {
        method: 'PATCH',
        body: { label: 'Numeric', baseRevision: 1, credentials: { apiKey: 1, apiSecret: 2 } },
      })).resolves.toMatchObject({ status: 200 });
      expect(readSecrets()).toBeUndefined();

      // 混合值：只留下字符串项，其余静默丢弃。
      await expect(call('/trading/accounts/a1', {
        method: 'PATCH',
        body: { label: 'Mixed', baseRevision: 2, credentials: { apiKey: 'kept-key', apiSecret: 3 } },
      })).resolves.toMatchObject({ status: 200 });
      expect(readSecrets()).toEqual({ apiKey: 'kept-key' });
    } finally {
      dispose();
    }
  });

  it('probes an account connection', async () => {
    await seedAccount();
    await expect(call('/trading/accounts/a1/test', { method: 'POST', body: {} })).resolves.toMatchObject({ status: 200, body: { ok: true, state: 'connected' } });
    await expect(call('/trading/accounts/a1/test', { method: 'GET' })).resolves.toMatchObject({ status: 405 });
    await expect(call('/trading/accounts/missing/test', { method: 'POST', body: {} })).resolves.toMatchObject({ status: 404 });
  });

  it('queues an HTTP order when a rule leaves requiresHuman undefined', async () => {
    runtime.riskRules.register({ id: 'no-human', evaluate: () => ({ decision: 'allow' as const, code: 'ok', detail: '' }) });
    await seedAccount();
    await call('/trading/strategies', { method: 'POST', body: { id: 'pf-undefined', name: 'U', slug: 'undef', baseRevision: 0 } });
    const created = await call('/trading/sessions', { method: 'POST', body: { strategyId: 'pf-undefined', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'U', slug: 'u-session', riskRuleId: 'no-human' } });
    const executorSessionId = created.body.executorSession.id as string;
    await call(`/trading/sessions/${executorSessionId}/start`, { method: 'POST', body: {} });
    const pending = await call('/trading/orders', { method: 'POST', body: { executorSessionId, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000 } });
    expect(pending).toMatchObject({ status: 202, body: { approval: { status: 'pending' } } });
  });

  it('requires explicit approval for HTTP orders in human-approval mode', async () => {
    await seedAccount();
    await expect(call('/trading/strategies', { method: 'POST', body: { id: 'pf1', name: 'P', slug: 'main', baseRevision: 0 } })).resolves.toMatchObject({ status: 200 });
    const created = await call('/trading/sessions', { method: 'POST', body: { strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'H', slug: 'human-one', riskRuleId: 'human-approval' } });
    const executorSessionId = created.body.executorSession.id as string;
    await call(`/trading/sessions/${executorSessionId}/start`, { method: 'POST', body: {} });
    const order = { executorSessionId, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000 };
    const pending = await call('/trading/orders', { method: 'POST', body: order });
    expect(pending).toMatchObject({ status: 202, body: { approval: { status: 'pending' } } });
    const approvalId = pending.body.approval.id as string;
    await expect(call('/trading/approvals')).resolves.toMatchObject({ status: 200, body: { approvals: [{ id: approvalId }] } });
    await expect(call('/trading/approvals', { method: 'HEAD' })).resolves.toMatchObject({ status: 200 });
    await expect(call(`/trading/approvals/${approvalId}/decide`, { method: 'POST', body: { outcome: 'allowed-once' } })).resolves.toMatchObject({ status: 200 });
    await expect(call('/trading/orders', { method: 'POST', body: { ...order, approvalId } })).resolves.toMatchObject({ status: 200, body: { ok: true } });
    const third = await call('/trading/orders', { method: 'POST', body: { ...order, clientOrderId: 'coid-third', basis: 'sig', reduceOnly: true } });
    expect(third).toMatchObject({ status: 202 });
    const thirdId = third.body.approval.id as string;
    await expect(call('/trading/approvals', { method: 'POST' })).resolves.toMatchObject({ status: 405 });
    await expect(call(`/trading/approvals/${thirdId}/decide`, { method: 'GET' })).resolves.toMatchObject({ status: 405 });
    await expect(call(`/trading/approvals/${thirdId}/decide`, { method: 'POST', body: { outcome: 'nope' } })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/approvals/missing/decide', { method: 'POST', body: { outcome: 'allowed-once' } })).resolves.toMatchObject({ status: 404 });
    await expect(call('/trading/orders', { method: 'POST', body: { ...order, approvalId: 'missing' } })).resolves.toMatchObject({ status: 404 });
    await expect(call('/trading/orders', { method: 'POST', body: { ...order, approvalId: thirdId } })).resolves.toMatchObject({ status: 409 });
    await call(`/trading/approvals/${thirdId}/decide`, { method: 'POST', body: { outcome: 'rejected' } });
    await expect(call('/trading/orders', { method: 'POST', body: { ...order, approvalId: thirdId } })).resolves.toMatchObject({ status: 403 });
    await expect(call('/trading/orders', { method: 'POST', body: { ...order, qty: 0.001, approval: 'allowed-once' } })).resolves.toMatchObject({ status: 200 });
    const cancellable = await call('/trading/orders', { method: 'POST', body: order });
    const cancelId = cancellable.body.approval.id as string;
    await expect(call(`/trading/approvals/${cancelId}`, { method: 'DELETE' })).resolves.toMatchObject({ status: 200, body: { cancelled: true } });
    await expect(call(`/trading/approvals/${cancelId}`, { method: 'GET' })).resolves.toMatchObject({ status: 405 });
  });

  it('restricts approval decisions to the operator session', async () => {
    await seedAccount();
    await expect(call('/trading/strategies', { method: 'POST', body: { id: 'pf1', name: 'P', slug: 'main', baseRevision: 0 } })).resolves.toMatchObject({ status: 200 });
    const created = await call('/trading/sessions', { method: 'POST', body: { strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'Session', slug: 'session-1', riskRuleId: 'human-approval', sessionId: 's1' } });
    const executorSessionId = created.body.executorSession.id as string;
    await expect(call(`/trading/sessions/${executorSessionId}/start`, { method: 'POST', body: {}, headers: { 'x-dsh-invest-session': 's1' } })).resolves.toMatchObject({ status: 200 });
    await expect(call('/trading/strategies/pf1/attach', { method: 'POST', body: { sessionId: 's1' } })).resolves.toMatchObject({ status: 200 });
    const pending = await call('/trading/orders', { method: 'POST', body: { executorSessionId, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000 }, headers: { 'x-dsh-invest-session': 's1' } });
    const approvalId = pending.body.approval.id as string;
    await expect(call(`/trading/approvals/${approvalId}/decide`, { method: 'POST', body: { outcome: 'allowed-once' } })).resolves.toMatchObject({ status: 403 });
    await expect(call(`/trading/approvals/${approvalId}`, { method: 'DELETE' })).resolves.toMatchObject({ status: 403 });
    await expect(call(`/trading/approvals/${approvalId}/decide`, { method: 'POST', body: { outcome: 'allowed-once' }, headers: { 'x-dsh-invest-session': 's1' } })).resolves.toMatchObject({ status: 200 });
  });

  it('removes an account and exposes the workspace audit', async () => {
    await seedAccount();
    await expect(call('/trading/strategies', { method: 'POST', body: { id: 'pf1', name: 'P', slug: 'main', baseRevision: 0 } })).resolves.toMatchObject({ status: 200 });
    await expect(call('/trading/accounts/a1', { method: 'DELETE' })).resolves.toMatchObject({ status: 200 });
    expect((await call('/trading/state')).body.accounts.items).toEqual([]);
    // 账户与策略之间没有边:删账户不会改动策略实体,也没有 accountIds 可清。
    const strategies = (await call('/trading/state')).body.strategies.items as Array<Record<string, unknown>>;
    expect(strategies).toHaveLength(1);
    expect(strategies[0]).not.toHaveProperty('accountIds');
    await expect(call('/trading/audit', { method: 'POST' })).resolves.toMatchObject({ status: 405 });
    await expect(call('/trading/audit', { method: 'HEAD' })).resolves.toMatchObject({ status: 200 });
    const audit = await call('/trading/audit');
    expect(audit).toMatchObject({ status: 200 });
    expect((audit.body.entries as Array<{ type?: string }>).some((entry) => entry.type === 'account.removed')).toBe(true);
  });

  it('serves the read-only portfolio views and refuses writes', async () => {
    await seedAccount();
    await expect(call('/trading/strategies', { method: 'POST', body: { id: 'pf1', name: 'P', slug: 'main', baseRevision: 0 } })).resolves.toMatchObject({ status: 200 });
    const listed = await call('/trading/portfolios');
    expect(listed.status).toBe(200);
    expect(listed.body.portfolios).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'strat:pf1', scope: { kind: 'strategy', strategyId: 'pf1' } }),
    ]));
    // 策略切片不拥有资金:没有 cash/equity。
    const strategy = (listed.body.portfolios as Array<Record<string, unknown>>).find((item) => item['id'] === 'strat:pf1');
    expect(strategy).not.toHaveProperty('cash');
    expect(listed.body.failures).toEqual([]);
    await expect(call('/trading/portfolios', { method: 'HEAD' })).resolves.toMatchObject({ status: 200 });
    await expect(call('/trading/portfolios', { method: 'POST' })).resolves.toMatchObject({ status: 405 });
  });

  it('deletes an empty strategy with the revision in the query or body', async () => {
    await seedAccount();
    await expect(call('/trading/strategies', { method: 'POST', body: { id: 'pf1', name: 'P', slug: 'main', baseRevision: 0 } })).resolves.toMatchObject({ status: 200 });
    await expect(call('/trading/strategies/pf1')).resolves.toMatchObject({ status: 405 });
    await expect(call('/trading/strategies/pf1', { method: 'DELETE', body: {} })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/strategies/pf1?baseRevision=nope', { method: 'DELETE' })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/strategies/pf1?baseRevision=-1', { method: 'DELETE' })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/strategies/pf1?baseRevision=1', { method: 'DELETE' })).resolves.toMatchObject({ status: 200, body: { revision: 2 } });
    expect((await call('/trading/state')).body.strategies.items).toEqual([]);

    // body 里的 baseRevision 同样可用。
    await expect(call('/trading/strategies', { method: 'POST', body: { id: 'pf1', name: 'P', slug: 'main', baseRevision: 2 } })).resolves.toMatchObject({ status: 200 });
    // stale revision 与 collection store 一样是 409,不是「找不到」。
    await expect(call('/trading/strategies/pf1', { method: 'DELETE', body: { baseRevision: 99 } })).resolves.toMatchObject({ status: 409 });
    await expect(call('/trading/strategies/pf1', { method: 'DELETE', body: { baseRevision: 3 } })).resolves.toMatchObject({ status: 200, body: { revision: 4 } });
    await expect(call('/trading/strategies/missing', { method: 'DELETE', body: { baseRevision: 4 } })).resolves.toMatchObject({ status: 404 });
  });

  it('refuses to delete a strategy that still owns executorSessions', async () => {
    await seedAccount();
    await expect(call('/trading/strategies', { method: 'POST', body: { id: 'pf1', name: 'P', slug: 'main', baseRevision: 0 } })).resolves.toMatchObject({ status: 200 });
    await expect(call('/trading/sessions', { method: 'POST', body: { strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'Kept', slug: 'kept' } })).resolves.toMatchObject({ status: 200 });
    const refused = await call('/trading/strategies/pf1?baseRevision=1', { method: 'DELETE' });
    expect(refused).toMatchObject({ status: 409, body: { code: 'strategy-has-sessions' } });
    expect((await call('/trading/state')).body.strategies.items).toHaveLength(1);
  });

  it('updates an account label and risk mode', async () => {
    await seedAccount();
    await expect(call('/trading/accounts/a1', { method: 'PATCH', body: { label: 'Renamed', defaultRiskRuleId: 'human-approval', baseRevision: 1 } })).resolves.toMatchObject({ status: 200, body: { value: { label: 'Renamed', defaultRiskRuleId: 'human-approval' } } });
    await expect(call('/trading/accounts/a1', { method: 'PATCH', body: { label: 'Renamed', riskRuleId: 'full-access', baseRevision: 2 } })).resolves.toMatchObject({ status: 200, body: { value: { defaultRiskRuleId: 'full-access' } } });
    await expect(call('/trading/accounts/a1', { method: 'PATCH', rawBody: '{' })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/accounts/a1', { method: 'PATCH', body: { label: 'Renamed', baseRevision: 2, limits: { maxOrderNotional: 5000 } } })).resolves.toMatchObject({ status: 200 });
    await expect(call('/trading/accounts/a1', { method: 'PUT', body: { label: 'Renamed', defaultRiskRuleId: 'full-access', baseRevision: 3 } })).resolves.toMatchObject({ status: 200 });
    await expect(call('/trading/accounts/a1', { method: 'PATCH', body: { label: 'Renamed', defaultRiskRuleId: 'nope', limits: [], baseRevision: 4 } })).resolves.toMatchObject({ status: 200 });
    await expect(call('/trading/accounts/a1', { method: 'PATCH', body: { label: 'Renamed', mode: 'testnet', executorId: 'testnet:binance:spot', credentialRef: { testnet: 'k' }, baseRevision: 5 } })).resolves.toMatchObject({ status: 200, body: { value: { mode: 'testnet', credentialRef: { testnet: 'k' } } } });
    await expect(call('/trading/accounts/a1', { method: 'PATCH', body: { label: 'Renamed', mode: 'nope', executorId: '', baseRevision: 6 } })).resolves.toMatchObject({ status: 200 });
    await expect(call('/trading/accounts/a1', { method: 'GET' })).resolves.toMatchObject({ status: 405 });
    await expect(call('/trading/accounts/a1', { method: 'PATCH', body: { label: 'x' } })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/accounts/missing', { method: 'PATCH', body: { label: 'x', baseRevision: 1 } })).resolves.toMatchObject({ status: 404 });
  });

  it('attaches and detaches a strategy', async () => {
    await seedAccount();
    await expect(call('/trading/strategies', { method: 'POST', body: { id: 'pf1', name: 'P', slug: 'main', baseRevision: 0 } })).resolves.toMatchObject({ status: 200 });
    await expect(call('/trading/strategies/pf1/attach', { method: 'POST', body: { sessionId: 's1' } })).resolves.toMatchObject({ status: 200, body: { value: { attachedSessionId: 's1' } } });
    await expect(call('/trading/strategies/pf1/attach', { method: 'POST', body: { sessionId: 's2' } })).resolves.toMatchObject({ status: 409 });
    await expect(call('/trading/strategies/pf1/attach', { method: 'POST', body: {} })).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/strategies/pf1/attach', { method: 'GET' })).resolves.toMatchObject({ status: 405 });
    await expect(call('/trading/strategies/pf1/detach', { method: 'POST', body: {} })).resolves.toMatchObject({ status: 200 });
    expect((await call('/trading/state')).body.strategies.items[0].attachedSessionId).toBeUndefined();
  });

  it('covers executorSession subroute methods and stop', async () => {
    await seedAccount();
    await expect(call('/trading/strategies', { method: 'POST', body: { id: 'pf1', name: 'P', slug: 'main', baseRevision: 0 } })).resolves.toMatchObject({ status: 200 });
    const created = await call('/trading/sessions', { method: 'POST', body: { strategyId: 'pf1', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'R', slug: 'r-one' } });
    const executorSessionId = created.body.executorSession.id as string;
    await expect(call(`/trading/sessions/${executorSessionId}`, { method: 'POST' })).resolves.toMatchObject({ status: 405 });
    await expect(call(`/trading/sessions/${executorSessionId}/start`, { method: 'GET' })).resolves.toMatchObject({ status: 405 });
    await expect(call(`/trading/sessions/${executorSessionId}/start`, { method: 'POST', body: {}, headers: { 'x-dsh-invest-session': 's1' } })).resolves.toMatchObject({ status: 200 });
    await expect(call(`/trading/sessions/${executorSessionId}/pause`, { method: 'POST', body: {}, headers: { 'x-dsh-invest-session': 's1' } })).resolves.toMatchObject({ status: 404 });
    await expect(call('/trading/orders', { method: 'POST', body: { executorSessionId } })).resolves.toMatchObject({ status: 400 });
    await expect(call(`/trading/sessions/${executorSessionId}/stop`, { method: 'POST', body: {}, headers: { 'x-dsh-invest-session': 's1' } })).resolves.toMatchObject({ status: 200 });
    await expect(call(`/trading/sessions/${executorSessionId}/orders`, { method: 'POST', body: {} })).resolves.toMatchObject({ status: 404 });
  });

  it('defaults a missing method to GET', async () => {
    const res = { statusCode: 0, setHeader() {}, end() {} };
    await handleTradingRoute({ url: '/trading/state' } as never, res as never, '/trading/state', runtime);
    expect(res.statusCode).toBe(200);
  });

  it('accepts a string body chunk', async () => {
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const req = { method: 'POST', url: '/trading/accounts', on(event: string, listener: (...args: unknown[]) => void) { listeners.set(event, listener); }, destroy() {} };
    const res = { statusCode: 0, setHeader() {}, end() {} };
    const promise = handleTradingRoute(req as never, res as never, '/trading/accounts', runtime);
    listeners.get('data')?.('{');
    listeners.get('end')?.();
    await promise;
    expect(res.statusCode).toBe(400);
  });

  it('maps a non-Error throw to 500', async () => {
    const req = { method: 'GET', url: '/trading/sessions/x' };
    const res = { statusCode: 0, setHeader() {}, end() {} };
    await handleTradingRoute(req as never, res as never, '/trading/sessions/x', { status() { throw 'boom'; } } as never);
    expect(res.statusCode).toBe(500);
  });

  it('returns 403 for live autonomous start without approval', async () => {
    runtime.executors.register({
      id: 'sim-live', modes: ['live'], orderTypes: ['limit', 'market'],
      place: async () => ({ ok: true }),
      snapshot: async () => ({ cash: 1000, positions: [] }),
    });
    await seedAccount({ id: 'live1', mode: 'live', executorId: 'sim-live' });
    await expect(call('/trading/strategies', { method: 'POST', body: { id: 'pf1', name: 'P', slug: 'main', baseRevision: 0 } })).resolves.toMatchObject({ status: 200 });
    const created = await call('/trading/sessions', { method: 'POST', body: { strategyId: 'pf1', execution: { kind: 'live', accountId: 'live1' }, name: 'L', slug: 'live-one', riskRuleId: 'full-access' } });
    await expect(call(`/trading/sessions/${created.body.executorSession.id}/start`, { method: 'POST', body: {} })).resolves.toMatchObject({ status: 403 });
    await expect(call(`/trading/sessions/${created.body.executorSession.id}/start`, { method: 'POST', body: { approval: 'unavailable' } })).resolves.toMatchObject({ status: 403 });
    // 启动被拒后留下的 `created` Executor Session 必须能停:否则这个账户再也建不出新 Executor Session。
    await expect(call(`/trading/sessions/${created.body.executorSession.id}/stop`, { method: 'POST', body: {} })).resolves.toMatchObject({ status: 200, body: { executorSession: { status: 'stopped' } } });
  });

  it('maps unknown runtime errors to 500', async () => {
    await expect(call('/trading/strategies', { method: 'POST', body: { id: 'pf', name: 'P', slug: 'main', baseRevision: 0 } })).resolves.toMatchObject({ status: 200 });
    await expect(call('/trading/strategies', { method: 'POST', body: { id: 'pf', name: 'P', slug: 'main', baseRevision: 1 } })).resolves.toMatchObject({ status: 500 });
  });

  it('maps bad JSON, stale revision, missing executorSession and unknown route', async () => {
    const listeners = new Map<string, (...args: unknown[]) => void>();
    const req = { method: 'POST', url: '/trading/accounts', on(event: string, listener: (...args: unknown[]) => void) { listeners.set(event, listener); }, destroy() {} };
    let status = 0;
    const res = { statusCode: 0, setHeader() {}, end() { status = res.statusCode; } };
    const promise = handleTradingRoute(req as never, res as never, '/trading/accounts', runtime);
    listeners.get('data')?.(new TextEncoder().encode('{'));
    listeners.get('end')?.();
    await promise;
    expect(status).toBe(400);

    await expect(call('/trading/strategies', { method: 'POST', body: { id: 'pf', name: 'P', slug: 'main', baseRevision: 99 } })).resolves.toMatchObject({ status: 409 });
    await expect(call('/trading/sessions/nope')).resolves.toMatchObject({ status: 404 });
    await expect(call('/trading/nope')).resolves.toMatchObject({ status: 404 });
  });

  it('maps edge errors and empty query args', async () => {
    const missingRule = {
      status: () => ({ id: 'r-x', sessionId: '', riskRuleId: 'full-access', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] } }),
      riskRules: { list: () => [{ id: 'full-access', requiresHuman: false }] },
      startExecutorSession: async () => { throw new Error('risk-rule-missing'); },
    } as unknown as TradingRuntime;
    await expect(call('/trading/sessions/r-x/start', { method: 'POST', body: {}, runtime: missingRule }))
      .resolves.toMatchObject({ status: 409, body: { code: 'risk-rule-missing' } });

    const thrown = {
      status: () => ({ id: 'r-x', sessionId: '', riskRuleId: 'full-access', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] } }),
      riskRules: { list: () => [{ id: 'full-access', requiresHuman: false }] },
      placeOrder: async () => { throw 'boom'; },
    } as unknown as TradingRuntime;
    await expect(call('/trading/orders', { method: 'POST', runtime: thrown, body: { executorSessionId: 'r-x', instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000 } }))
      .resolves.toMatchObject({ status: 500, body: { code: 'error' } });

    await expect(call('/trading/sessions/summaries?ids=')).resolves.toMatchObject({ status: 400 });
    await expect(call('/trading/audit?limit=0')).resolves.toMatchObject({ status: 200 });
    await expect(call('/trading/strategies', { method: 'POST', rawBody: 'null' })).resolves.toMatchObject({ status: 400 });
  });

  it('returns 405 for wrong methods and 400 for invalid args', async () => {
    await expect(call('/trading/accounts', { method: 'GET' })).resolves.toMatchObject({ status: 405 });
    await expect(call('/trading/sessions', { method: 'POST', body: {} })).resolves.toMatchObject({ status: 400 });
    // execution 是 Executor Session 唯一的执行目标来源:缺了它不能猜成 paper/live。
    await expect(call('/trading/sessions', { method: 'POST', body: { strategyId: 'pf1', name: 'no execution' } }))
      .resolves.toMatchObject({ status: 400, body: { code: 'bad-args' } });
    await expect(call('/trading/orders', { method: 'POST', body: {} })).resolves.toMatchObject({ status: 404 });
    // 回测 Executor Session 不接受下单:路由在解析 intent 之前就拒绝。
    const backtestRuntime = {
      status: () => ({ id: 'r-bt', sessionId: '', execution: { kind: 'backtest', initialCash: 1000 } }),
    } as unknown as TradingRuntime;
    await expect(call('/trading/orders', {
      method: 'POST', runtime: backtestRuntime,
      body: { executorSessionId: 'r-bt', instrumentId: 'BTC/USDT', side: 'buy', qty: 1, limitPrice: 100 },
    })).resolves.toMatchObject({ status: 409, body: { code: 'session-backtest' } });
  });
  it('accepts a market order for a paper executorSession and rejects it for a live executorSession', async () => {
    await seedAccount();
    await call('/trading/strategies', { method: 'POST', body: { id: 'pf-market', name: '市价', slug: 'market', baseRevision: 0 } });
    const created = await call('/trading/sessions', { method: 'POST', body: { strategyId: 'pf-market', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'Market', slug: 'market', sessionId: 's1' } });
    const executorSessionId = created.body.executorSession.id as string;
    await call(`/trading/sessions/${executorSessionId}/start`, { method: 'POST', body: {}, headers: { 'x-dsh-invest-session': 's1' } });
    await call('/trading/strategies/pf-market/attach', { method: 'POST', body: { sessionId: 's1' } });

    const paper = await call('/trading/orders', {
      method: 'POST',
      body: { executorSessionId, instrumentId: 'BTC/USDT', side: 'buy', type: 'market', qty: 0.01, referencePrice: 60000 },
      headers: { 'x-dsh-invest-session': 's1' },
    });
    expect(paper).toMatchObject({ status: 200, body: { ok: true } });

    const liveRuntime = {
      status: () => ({ id: 'r-live', sessionId: '', riskRuleId: 'full-access', execution: { kind: 'live', accountId: 'a1' } }),
      riskRules: { list: () => [{ id: 'full-access', requiresHuman: false }] },
      placeOrder: async () => ({ ok: false, code: 'market-not-allowed-live', message: 'live accounts only accept limit orders' }),
    } as unknown as TradingRuntime;
    const live = await call('/trading/orders', {
      method: 'POST',
      runtime: liveRuntime,
      body: { executorSessionId: 'r-live', instrumentId: 'BTC/USDT', side: 'buy', type: 'market', qty: 0.01, referencePrice: 60000 },
    });
    expect(live).toMatchObject({ status: 400, body: { code: 'market-not-allowed-live' } });

    const missing = await call('/trading/orders', {
      method: 'POST',
      body: { executorSessionId, instrumentId: 'BTC/USDT', side: 'buy', type: 'market', qty: 0.01 },
      headers: { 'x-dsh-invest-session': 's1' },
    });
    expect(missing).toMatchObject({ status: 400, body: { code: 'bad-args' } });
  });

  it('opens a market approval with type and reference price', async () => {
    await seedAccount();
    await call('/trading/strategies', { method: 'POST', body: { id: 'pf-mkt-appr', name: '市价审批', slug: 'mkt-appr', baseRevision: 0 } });
    const created = await call('/trading/sessions', { method: 'POST', body: { strategyId: 'pf-mkt-appr', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'Market approval', slug: 'market-approval', sessionId: 's1', riskRuleId: 'human-approval' } });
    const executorSessionId = created.body.executorSession.id as string;
    await call(`/trading/sessions/${executorSessionId}/start`, { method: 'POST', body: {}, headers: { 'x-dsh-invest-session': 's1' } });
    await call('/trading/strategies/pf-mkt-appr/attach', { method: 'POST', body: { sessionId: 's1' } });
    const pending = await call('/trading/orders', {
      method: 'POST',
      body: { executorSessionId, instrumentId: 'BTC/USDT', side: 'buy', type: 'market', qty: 0.01, referencePrice: 60000 },
      headers: { 'x-dsh-invest-session': 's1' },
    });
    expect(pending).toMatchObject({
      status: 202,
      body: { approval: { status: 'pending', order: { type: 'market', referencePrice: 60000 } } },
    });
    expect(pending.body.approval.summary).toContain('market ~60000');
  });

  it('rejects replaying an approval as a different order type', async () => {
    await seedAccount();
    await call('/trading/strategies', { method: 'POST', body: { id: 'pf-appr-type', name: '审批类型', slug: 'appr-type', baseRevision: 0 } });
    const created = await call('/trading/sessions', { method: 'POST', body: { strategyId: 'pf-appr-type', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'Approval type', slug: 'approval-type', sessionId: 's1', riskRuleId: 'human-approval' } });
    const executorSessionId = created.body.executorSession.id as string;
    await call(`/trading/sessions/${executorSessionId}/start`, { method: 'POST', body: {}, headers: { 'x-dsh-invest-session': 's1' } });
    await call('/trading/strategies/pf-appr-type/attach', { method: 'POST', body: { sessionId: 's1' } });
    const pending = await call('/trading/orders', {
      method: 'POST',
      body: { executorSessionId, instrumentId: 'BTC/USDT', side: 'buy', qty: 1, limitPrice: 100 },
      headers: { 'x-dsh-invest-session': 's1' },
    });
    expect(pending.status).toBe(202);
    const approvalId = pending.body.approval.id as string;
    await call(`/trading/approvals/${approvalId}/decide`, { method: 'POST', body: { outcome: 'allowed-once' }, headers: { 'x-dsh-invest-session': 's1' } });
    const replayed = await call('/trading/orders', {
      method: 'POST',
      body: { executorSessionId, instrumentId: 'BTC/USDT', side: 'buy', type: 'market', qty: 1, referencePrice: 100, approvalId },
      headers: { 'x-dsh-invest-session': 's1' },
    });
    expect(replayed).toMatchObject({ status: 409, body: { code: 'approval-mismatch' } });
  });

  it('rejects a protective order without a executorSession or a required field', async () => {
    await expect(call('/trading/protective-orders', { method: 'POST', body: {} })).resolves.toMatchObject({ status: 404, body: { code: 'session-not-found' } });
    await seedAccount();
    await call('/trading/strategies', { method: 'POST', body: { id: 'pf-protect-bad', name: 'P', slug: 'protect-bad', baseRevision: 0 } });
    const created = await call('/trading/sessions', { method: 'POST', body: { strategyId: 'pf-protect-bad', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'Bad', slug: 'bad' } });
    const executorSessionId = created.body.executorSession.id as string;
    await expect(call('/trading/protective-orders', { method: 'POST', body: { executorSessionId } })).resolves.toMatchObject({ status: 400, body: { code: 'bad-args' } });
    await expect(call('/trading/protective-orders', { method: 'POST', rawBody: '{' })).resolves.toMatchObject({ status: 400, body: { code: 'bad-args' } });
  });

  it('arms, lists and cancels a protective order', async () => {
    await seedAccount();
    await call('/trading/strategies', { method: 'POST', body: { id: 'pf-protect', name: '保护', slug: 'protect', baseRevision: 0 } });
    const created = await call('/trading/sessions', { method: 'POST', body: { strategyId: 'pf-protect', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, name: 'Protect', slug: 'protect', sessionId: 's1' } });
    const executorSessionId = created.body.executorSession.id as string;
    await call(`/trading/sessions/${executorSessionId}/start`, { method: 'POST', body: {}, headers: { 'x-dsh-invest-session': 's1' } });
    await call('/trading/strategies/pf-protect/attach', { method: 'POST', body: { sessionId: 's1' } });
    await call('/trading/orders', { method: 'POST', body: { executorSessionId, instrumentId: 'BTC/USDT', side: 'buy', qty: 0.5, limitPrice: 100 }, headers: { 'x-dsh-invest-session': 's1' } });

    const body = { executorSessionId, instrumentId: 'BTC/USDT', side: 'sell', qty: 0.5, triggerPrice: 120, direction: 'above', ocoGroup: 'g1' };
    await expect(call('/trading/protective-orders', { method: 'POST', body })).resolves.toMatchObject({ status: 403, body: { code: 'not-operator' } });
    const armed = await call('/trading/protective-orders', { method: 'POST', body, headers: { 'x-dsh-invest-session': 's1' } });
    expect(armed).toMatchObject({ status: 200, body: { order: { status: 'armed', qty: 0.5 } } });
    const id = armed.body.order.id as string;
    await expect(call(`/trading/protective-orders?executorSessionId=${executorSessionId}`)).resolves.toMatchObject({ status: 200, body: { orders: [{ id }] } });
    await expect(call(`/trading/protective-orders/${id}`, { method: 'DELETE' })).resolves.toMatchObject({ status: 403 });
    await expect(call(`/trading/protective-orders/${id}`, { method: 'DELETE', headers: { 'x-dsh-invest-session': 's1' } })).resolves.toMatchObject({ status: 200, body: { cancelled: true } });
    await expect(call('/trading/protective-orders', { method: 'POST', body: { ...body, qty: 0.6 }, headers: { 'x-dsh-invest-session': 's1' } })).resolves.toMatchObject({ status: 400, body: { code: 'protective-qty-exceeds-position' } });
    await expect(call('/trading/protective-orders/missing', { method: 'DELETE', headers: { 'x-dsh-invest-session': 's1' } })).resolves.toMatchObject({ status: 404 });
  });

});


describe('/trading/instrument', () => {
  const resolver = (venue: string, ticker: string): string | undefined =>
    venue === 'binance' && ticker === 'BTCUSD_PERP' ? 'BTC/USD:BTC' : undefined;

  it('把行情面 ticker 折成交易面 instrumentId（venue 段大小写不敏感）', async () => {
    const result = await call('/trading/instrument?instrument=BINANCE:BTCUSD_PERP', { instrumentIdOf: resolver });
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ ok: true, instrumentId: 'BTC/USD:BTC' });
  });

  it('认不出的标的 / 缺参数 / 没接能力都是 404，不编一个 id', async () => {
    expect((await call('/trading/instrument?instrument=BINANCE:NOPE', { instrumentIdOf: resolver })).status).toBe(404);
    expect((await call('/trading/instrument', { instrumentIdOf: resolver })).status).toBe(404);
    const unsupported = await call('/trading/instrument?instrument=BINANCE:BTCUSD_PERP');
    expect(unsupported.status).toBe(404);
    expect(unsupported.body.code).toBe('unknown-instrument');
  });

  it('只接受 GET/HEAD', async () => {
    const result = await call('/trading/instrument?instrument=BINANCE:BTCUSD_PERP', { method: 'POST', instrumentIdOf: resolver });
    expect(result.status).toBe(405);
  });
});

it('falls back to the JSONL equity when the legacy session is missing', async () => {
  const calls: Array<{ id: string; options: { readonly limit?: number } }> = [];
  const result = await call('/trading/sessions/new-jsonl/equity?limit=2', {
    executorEquityFallback: async (id, options) => {
      calls.push({ id, options });
      return { points: [{ at: 1, equity: 10, cash: 4, positionsValue: 6 }] };
    },
  });
  expect(result.status).toBe(200);
  expect(result.body).toEqual({ points: [{ at: 1, equity: 10, cash: 4, positionsValue: 6 }] });
  expect(calls).toEqual([{ id: 'new-jsonl', options: { limit: 2 } }]);
});
