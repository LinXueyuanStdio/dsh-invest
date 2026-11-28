/**
 * Vela 下单面板:标的/账户映射与面板行为。
 *
 * @module tests/client/chart/order-panel
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  barCloseFrom,
  defaultAccountFor,
  describeError,
  instrumentOfSymbol,
  manualStrategySlug,
  mountOrderPanel,
  tradingErrorText,
  venueOfSymbol,
  type OrderPanelContext,
} from '../../../src/client/chart/order-panel.ts';
import { DEFAULT_RISK_LIMITS, type TradingAccount } from '../../../src/shared/trading/index.ts';
import { registerHostVenue } from '../../../src/client/chart/host-provider.ts';
import { registerClientChartProvider } from '../../../src/client/chart/provider-registry.ts';

/** 往输入框里敲一个值并触发 input。 */
function typeInto(root: HTMLElement, testId: string, value: string): void {
  const input = root.querySelector(`[data-testid="${testId}"]`) as HTMLInputElement;
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/** 等异步加载链跑完。 */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

/** 假 Vela 面板上下文。 */
function fakeContext(symbol = 'BINANCE:BTCUSDT', marketSymbol?: string): OrderPanelContext & { emit(event: string, payload?: unknown): void } {
  const listeners = new Map<string, Set<(payload?: unknown) => void>>();
  return {
    symbol,
    timeframe: '60',
    chart: {
      ...(marketSymbol === undefined ? {} : { market: { symbol: marketSymbol } }),
      on(event: string, handler: (payload?: unknown) => void) {
        const set = listeners.get(event) ?? new Set<(payload?: unknown) => void>();
        set.add(handler);
        listeners.set(event, set);
        return () => { set.delete(handler); };
      },
    },
    toast: () => {},
    emit(event: string, payload?: unknown) {
      for (const handler of listeners.get(event) ?? []) handler(payload);
    },
  };
}

/** 一个测试账户。 */
function account(overrides: Partial<TradingAccount> = {}): TradingAccount {
  return {
    id: 'a1',
    label: 'Paper',
    executorId: 'paper',
    mode: 'paper',
    defaultRiskRuleId: 'full-access',
    
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe('venueOfSymbol', () => {
  it('把 provider 段折成小写并保留点号', () => {
    expect(venueOfSymbol('BINANCE:BTCUSDT')).toBe('binance');
    expect(venueOfSymbol('CCXT.COINBASE:BTC-USD')).toBe('ccxt.coinbase');
  });

  it('没有 provider 段时返回空串', () => {
    expect(venueOfSymbol('BTCUSDT')).toBe('');
  });
});

describe('instrumentOfSymbol', () => {
  it('把 Binance 的连写 ticker 折成交易用的 BASE/QUOTE', () => {
    expect(instrumentOfSymbol('BINANCE:BTCUSDT')).toBe('BTC/USDT');
    expect(instrumentOfSymbol('BINANCE:ETHBTC')).toBe('ETH/BTC');
    expect(instrumentOfSymbol('BINANCE:1000SHIBUSDT')).toBe('1000SHIB/USDT');
  });

  it('行情面 ticker 带市场键时先摘市场键（迁移后的形状）', () => {
    expect(instrumentOfSymbol('BINANCE:inverse-btc:BTC/USD:BTC')).toBe('BTC/USD:BTC');
    expect(instrumentOfSymbol('BINANCE:linear-usdt:BTC/USDT:USDT')).toBe('BTC/USDT:USDT');
    expect(instrumentOfSymbol('BINANCE:spot:BTC/USDT')).toBe('BTC/USDT');
    // 没有市场键的规范标的原样保留（`BTC/USD:BTC` 的冒号前是交易对）。
    expect(instrumentOfSymbol('BINANCE:BTC/USD:BTC')).toBe('BTC/USD:BTC');
  });

  it('已经是 BASE/QUOTE 或带连字符时只做规整', () => {
    expect(instrumentOfSymbol('binance:BTC/USDT')).toBe('BTC/USDT');
    expect(instrumentOfSymbol('COINBASE:BTC-USD')).toBe('BTC/USD');
  });

  it('认不出的 ticker 原样返回', () => {
    expect(instrumentOfSymbol('BINANCE:FOO')).toBe('FOO');
    expect(instrumentOfSymbol('FOO')).toBe('FOO');
    expect(instrumentOfSymbol('BINANCE:')).toBe('');
  });
});

describe('defaultAccountFor', () => {
  it('优先选 provider 对应的执行器,testnet 排在 live 前', () => {
    const accounts = [
      account({ id: 'live', executorId: 'binance', mode: 'live' }),
      account({ id: 'paper' }),
      account({ id: 'test', executorId: 'binance', mode: 'testnet' }),
    ];
    expect(defaultAccountFor(accounts, 'BINANCE:BTCUSDT')?.id).toBe('test');
    expect(defaultAccountFor(accounts, 'BINANCE:BTCUSDT')?.id).toBe('test');
  });

  it('按三段式执行器 id 的 venue 段匹配,不拿整串和 venue 比', () => {
    const accounts = [
      account({ id: 'spot-live', executorId: 'live:binance:spot', mode: 'live' }),
      account({ id: 'spot-test', executorId: 'testnet:binance:spot', mode: 'testnet' }),
      account({ id: 'coinbase', executorId: 'live:coinbase:spot', mode: 'live' }),
      account({ id: 'paper-binance', executorId: 'paper:binance:spot', mode: 'paper' }),
    ];
    // testnet 排在 paper/live 前；paper 也是 binance 这一族，但不能盖过 testnet。
    expect(defaultAccountFor(accounts, 'BINANCE:BTCUSDT')?.id).toBe('spot-test');
    expect(defaultAccountFor(accounts, 'COINBASE:BTC-USD')?.id).toBe('coinbase');
    // `LIVE` 不是任何执行器的 venue 段；整串比较的旧实现会误命中 `live:binance:spot`。
    expect(defaultAccountFor(accounts, 'LIVE:BTCUSDT')?.id).toBe('paper-binance');
  });

  it('ccxt 命名空间的 venue 与执行器 id 同源(都带 ccxt 前缀)', () => {
    const accounts = [
      account({ id: 'cb', executorId: 'live:ccxt.coinbase:spot', mode: 'live' }),
      account({ id: 'paper' }),
    ];
    // provider 段是 `CCXT.COINBASE`,执行器的 venue 段也是 `ccxt.coinbase`;
    // 两处不同源时(执行器写成 `live:ccxt:coinbase:spot`)这里会落回 paper。
    expect(defaultAccountFor(accounts, 'CCXT.COINBASE:BTC/USDT')?.id).toBe('cb');
  });

  it('账户自带 venue 时优先于 executorId 的段', () => {
    const accounts = [
      account({ id: 'a', executorId: 'live:mystery:spot', mode: 'live', venue: 'binance' }),
      account({ id: 'b', executorId: 'live:mystery:spot', mode: 'live', venue: 'coinbase' }),
    ];
    expect(defaultAccountFor(accounts, 'BINANCE:BTCUSDT')?.id).toBe('a');
    expect(defaultAccountFor(accounts, 'COINBASE:BTC-USD')?.id).toBe('b');
  });

  it('没有 provider 账户时回落到 paper', () => {
    const accounts = [account({ id: 'paper' }), account({ id: 'binance', executorId: 'binance', mode: 'live' })];
    expect(defaultAccountFor(accounts, 'COINBASE:BTC-USD')?.id).toBe('paper');
  });

  it('没有 paper 时也不把别的交易所的实盘账户当默认', () => {
    const accounts = [
      account({ id: 'live-binance', executorId: 'live:binance:spot', mode: 'live' }),
    ];
    expect(defaultAccountFor(accounts, 'COINBASE:BTC-USD')).toBeUndefined();
    // 同一 venue 的实盘仍然可以默认（用户在这个标的上确实有账户）。
    expect(defaultAccountFor(accounts, 'BINANCE:BTCUSDT')?.id).toBe('live-binance');
  });

  it('没有 paper 时 testnet 可以兜底，仍然不选 live', () => {
    const accounts = [
      account({ id: 'live-binance', executorId: 'live:binance:spot', mode: 'live' }),
      account({ id: 'test-coinbase', executorId: 'testnet:coinbase:spot', mode: 'testnet' }),
    ];
    // testnet 是安全兜底，即使它不是当前 venue；live 永远不自动选。
    expect(defaultAccountFor(accounts, 'COINBASE:BTC-USD')?.id).toBe('test-coinbase');
    expect(defaultAccountFor(accounts, 'KRAKEN:BTC-USD')?.id).toBe('test-coinbase');
  });

  it('什么都没有时返回 undefined', () => {
    expect(defaultAccountFor([], 'BINANCE:BTCUSDT')).toBeUndefined();
    expect(defaultAccountFor([account({ id: 'paper-mode', executorId: 'binance', mode: 'paper' })], 'BINANCE:BTCUSDT')?.id).toBe('paper-mode');
  });
});

describe('manualStrategySlug', () => {
  it('按账户生成合法的 strategy slug', () => {
    expect(manualStrategySlug('a1')).toBe('dsh-manual-a1');
    expect(manualStrategySlug('Paper Account')).toBe('dsh-manual-paper-account');
    expect(manualStrategySlug('')).toBe('dsh-manual-account');
  });
});

describe('tradingErrorText', () => {
  it('已知失败码翻成可操作的中英文', () => {
    expect(tradingErrorText('max-order-notional', 'zh')).toContain('单笔');
    expect(tradingErrorText('max-order-notional', 'en')).toContain('order');
    expect(tradingErrorText('insufficient-funds', 'zh')).toContain('资金');
    expect(tradingErrorText('session-active', 'en')).toContain('session');
  });

  it('未知失败码原样返回', () => {
    expect(tradingErrorText('something-else', 'zh')).toBe('something-else');
  });

  it('任何未列入封闭表的 code 都按通用交易所错误兜底（不硬编码 provider 名）', () => {
    for (const code of ['ccxt-credentials-missing', 'longbridge-order-rejected', 'kraken-order-too-small', 'some-new-venue-private-code']) {
      expect(describeError({ code, message: code }, 'zh')).toBe(tradingErrorText('venue-error', 'zh'));
    }
  });

  it('provider 已折好的封闭码优先于私有 message', () => {
    expect(describeError(Object.assign(new Error('ccxt-credentials-missing'), { code: 'unauthorized' }), 'zh'))
      .toBe(tradingErrorText('unauthorized', 'zh'));
    expect(describeError(Object.assign(new Error('longbridge-order-rejected'), { code: 'rejected' }), 'en'))
      .toBe(tradingErrorText('rejected', 'en'));
  });

  it('封闭码按通用文案翻,不再引用交易所名', () => {
    for (const [code, locale] of [
      ['rejected', 'en'],
      ['unauthorized', 'en'],
      ['venue-error', 'en'],
      ['not-covered', 'en'],
      ['rejected', 'zh'],
      ['unauthorized', 'zh'],
      ['venue-error', 'zh'],
      ['not-covered', 'zh'],
    ] as const) {
      const text = tradingErrorText(code, locale);
      expect(text, code).not.toBe(code);
      expect(text.toLowerCase(), code).not.toContain('binance');
    }
  });
});

describe('mountOrderPanel', () => {
  it('没有交易客户端时只说不可用,提交保持禁用', async () => {
    const body = document.createElement('div');
    mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh' });
    document.body.append(body);
    await settle();
    expect(body.textContent).toContain('交易服务不可用');
    expect((body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).disabled).toBe(true);
  });
});

import type { TradingApi, TradingState, PendingApproval, PlaceOrderInput, ProtectiveOrderInput, ProtectiveOrderView } from '../../../src/client/trading-api.ts';
import type { AccountSummary, Strategy, HoldingView, ExecutorSession } from '../../../src/shared/trading/index.ts';

/** 空的交易状态。 */
function stateOf(overrides: Partial<TradingState> = {}): TradingState {
  return {
    accounts: { items: [], revision: 1 },
    strategies: { items: [], revision: 1 },
    executorSessions: [],
    ...overrides,
  };
}

/** 一个测试 Executor Session。 */
function sessionOf(overrides: Partial<ExecutorSession> = {}): ExecutorSession {
  return {
    id: 'r1', slug: 'btc', name: 'BTC', strategyId: 'p1',
    // 执行目标是 Executor Session 的一部分:回测没有账户,paper/testnet/live 落在具体账户上。
    execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] },
    sessionId: '', status: 'running', riskRuleId: 'full-access',
     riskRuleConfigSnapshot: { limits: { ...DEFAULT_RISK_LIMITS, symbolAllowlist: ['BTC/USDT'] } },
    createdAt: 1, ...overrides,
  };
}

/** 一个测试 Strategy。 */
function strategyOf(overrides: Partial<Strategy> = {}): Strategy {
  // 策略不绑账户:账户由它的 Executor Session 反查(18 §2.3)。
  return { id: 'p1', slug: 'main', name: 'Main', createdAt: 1, updatedAt: 1, ...overrides };
}

/** 假交易客户端:足够跑面板的读写链,并记下调用顺序。 */
function fakeApi(options: {
  readonly state?: TradingState;
  readonly summary?: AccountSummary;
  readonly positions?: readonly HoldingView[];
  readonly place?: (input: PlaceOrderInput) => Promise<unknown>;
  readonly staleStrategy?: boolean;
  readonly dropStrategy?: boolean;
  readonly failSummary?: boolean;
  readonly failState?: boolean;
  readonly decideError?: boolean;
  readonly listExecutors?: () => Promise<readonly { id: string; modes: readonly string[]; orderTypes?: readonly string[]; orderEntryTypes?: readonly string[]; timeInForces?: readonly string[]; postOnly?: boolean }[]>;
  readonly protective?: ProtectiveOrderView[];
  readonly protectiveError?: Error;
  readonly protectiveErrorOn?: 'first' | 'second';
  readonly updateError?: boolean;
  readonly instrumentIdOf?: (input: { instrument: string }) => Promise<string | undefined>;
} = {}) {
  const calls: string[] = [];
  let current = options.state ?? stateOf();
  const place = options.place ?? (async () => ({ ok: true, fill: { clientOrderId: 'c1' } }));
  const api = {
    ...(options.instrumentIdOf === undefined ? {} : { instrumentIdOf: options.instrumentIdOf }),
    async readState() { calls.push('readState'); if (options.failState === true) throw new Error('offline'); return current; },
    async accountSummary() {
      calls.push('accountSummary');
      if (options.failSummary === true) throw new Error('summary-failed');
      return options.summary ?? { cash: 1000, positionsValue: 0, equity: 1000, pnl: 0, dayPnl: 0 };
    },
    async accountPositions() { calls.push('accountPositions'); return options.positions ?? []; },
    async listExecutors() {
      calls.push('listExecutors');
      return options.listExecutors?.() ?? [
        { id: 'paper', modes: ['paper'], orderTypes: ['limit', 'market'] },
        { id: 'binance', modes: ['testnet', 'live'], orderTypes: ['limit', 'market'] },
      ];
    },
    async addProtectiveOrder(input: ProtectiveOrderInput) {
      calls.push(`protective:${input.direction}:${input.qty}:${input.triggerPrice}:${input.ocoGroup ?? ''}`);
      const protectiveCount = calls.filter((call) => call.startsWith('protective:')).length;
      if (options.protectiveError !== undefined && (options.protectiveErrorOn === undefined || options.protectiveErrorOn === (protectiveCount === 1 ? 'first' : 'second'))) throw options.protectiveError;
      const order: ProtectiveOrderView = {
        id: `prot-${(options.protective?.length ?? 0) + 1}`, executorSessionId: input.executorSessionId, accountId: 'a1',
        instrumentId: input.instrumentId, side: 'sell', qty: input.qty, triggerPrice: input.triggerPrice,
        direction: input.direction, ...(input.ocoGroup === undefined ? {} : { ocoGroup: input.ocoGroup }),
        clientOrderId: input.clientOrderId ?? `c-${input.direction}`, createdAt: 1, status: 'armed',
      };
      options.protective?.push(order);
      return order;
    },
    async listProtectiveOrders() { return options.protective ?? []; },
    async updateAccount(id: string, input: { leverage?: number; marginMode?: 'cross' | 'isolated' }) {
      calls.push(`updateAccount:${id}:${input.leverage ?? ''}:${input.marginMode ?? ''}`);
      if (options.updateError === true) throw new Error('update-failed');
      current = {
        ...current,
        accounts: {
          ...current.accounts,
          revision: current.accounts.revision + 1,
          items: current.accounts.items.map((item) => item.id === id
            ? {
              ...item,
              ...(input.leverage === undefined ? {} : { leverage: input.leverage }),
              ...(input.marginMode === undefined ? {} : { marginMode: input.marginMode }),
            }
            : item),
        },
      };
      return { ok: true };
    },
    async cancelProtectiveOrder() { calls.push('cancelProtective'); return true; },
    async placeOrder(input: PlaceOrderInput) { calls.push(`placeOrder:${input.executorSessionId}:${input.side}:${input.qty}:${input.limitPrice ?? input.referencePrice}`); return place(input); },
    async createStrategy(input: { id: string; name: string; slug: string; baseRevision?: number }) {
      calls.push(`createStrategy:${input.slug}`);
      const created = strategyOf({ id: input.id, slug: input.slug, name: input.name });
      if (options.dropStrategy !== true) {
        current = { ...current, strategies: { ...current.strategies, items: [...current.strategies.items, created], revision: current.strategies.revision + 1 } };
      }
      if (options.staleStrategy === true) throw Object.assign(new Error('stale'), { code: 'stale-revision' });
      return { value: created, revision: current.strategies.revision };
    },
    async createExecutorSession(input: { strategyId: string; name: string; execution: { kind: 'paper' | 'testnet' | 'live'; accountId?: string; accounts?: readonly { accountId?: string }[] }; slug?: string; riskRuleId?: 'full-access' | 'human-approval'; sessionId?: string }) {
      const book = input.execution.accountId ?? input.execution.accounts?.[0]?.accountId ?? '';
      calls.push(`createExecutorSession:${book}:${input.riskRuleId ?? ''}`);
      const created = sessionOf({
        id: `run_manual_${current.executorSessions.length + 1}`, slug: input.slug ?? 'manual', name: input.name,
        strategyId: input.strategyId,
        execution: input.execution.kind === 'paper'
          ? { ...input.execution, accounts: input.execution.accounts?.map((item) => ({ ...item, accountId: item.accountId ?? 'a1' })) ?? [] } as never
          : input.execution as never,
        sessionId: input.sessionId ?? '', status: 'created', riskRuleId: input.riskRuleId ?? 'full-access',
      });
      current = { ...current, executorSessions: [...current.executorSessions, created] };
      return created;
    },
    async startExecutorSession(executorSessionId: string) {
      calls.push(`startExecutorSession:${executorSessionId}`);
      const found = current.executorSessions.find((item) => item.id === executorSessionId);
      if (found === undefined) throw new Error('session-not-found');
      const next = { ...found, status: 'running' as const };
      current = { ...current, executorSessions: current.executorSessions.map((item) => item.id === executorSessionId ? next : item) };
      return next;
    },
    async resumeExecutorSession(executorSessionId: string) {
      calls.push(`resumeExecutorSession:${executorSessionId}`);
      const found = current.executorSessions.find((item) => item.id === executorSessionId);
      if (found === undefined) throw new Error('session-not-found');
      const next = { ...found, status: 'running' as const };
      current = { ...current, executorSessions: current.executorSessions.map((item) => item.id === executorSessionId ? next : item) };
      return next;
    },
    async decideApproval(id: string, outcome: 'allowed-once' | 'rejected') {
      calls.push(`decideApproval:${id}:${outcome}`);
      if (options.decideError === true) throw new Error('approval-failed');
      return { id, status: outcome === 'allowed-once' ? 'approved' : 'rejected' } as PendingApproval;
    },
  };
  return { api: api as unknown as TradingApi, calls, state: () => current };
}

  it('用宿主给的交易面身份，不把行情面 ticker 当标的（BINANCE:BTCUSD_PERP → BTC/USD:BTC）', async () => {
    const seen: string[] = [];
    const { api } = fakeApi({
      instrumentIdOf: async ({ instrument }) => {
        seen.push(instrument);
        return instrument === 'BINANCE:BTCUSD_PERP' ? 'BTC/USD:BTC' : undefined;
      },
    });
    const body = document.createElement('div');
    mountOrderPanel({ ctx: fakeContext('BINANCE:BTCUSD_PERP'), body, locale: 'zh', api, sessionId: 's1' });
    document.body.append(body);
    await settle();
    expect(seen).toContain('BINANCE:BTCUSD_PERP');
    expect(body.querySelector('.dsh-invest-order-symbol')?.textContent).toBe('BTC/USD:BTC');
  });

  it('宿主没有映射（旧 host / 认不出）时保留启发式，不把面板拖进错误态', async () => {
    const { api } = fakeApi({ instrumentIdOf: async () => undefined });
    const body = document.createElement('div');
    mountOrderPanel({ ctx: fakeContext('BINANCE:BTCUSD_PERP'), body, locale: 'zh', api, sessionId: 's1' });
    document.body.append(body);
    await settle();
    expect(body.querySelector('.dsh-invest-order-symbol')?.textContent).toBe('BTCUSD_PERP');
    // 失败不影响表单：下单按钮仍然按账户状态渲染，而不是停在加载态。
    expect(body.querySelector('[data-testid="order-panel-submit"]')).not.toBeNull();
  });

  it('旧 host 没有 instrumentIdOf 方法时根本不发解析请求', async () => {
    const { api } = fakeApi();
    const body = document.createElement('div');
    mountOrderPanel({ ctx: fakeContext('BINANCE:BTCUSD_PERP'), body, locale: 'zh', api, sessionId: 's1' });
    document.body.append(body);
    await settle();
    expect(body.querySelector('.dsh-invest-order-symbol')?.textContent).toBe('BTCUSD_PERP');
  });

  it('没有账户时只给连接入口,点击打开交易设置', async () => {
    const { api } = fakeApi();
    const body = document.createElement('div');
    let opened = 0;
    mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1', openSettings: () => { opened += 1; } });
    document.body.append(body);
    await settle();
    expect(body.textContent).toContain('连接');
    const connect = body.querySelector('[data-testid="order-panel-connect"]') as HTMLButtonElement;
    connect.click();
    expect(opened).toBe(1);
    expect((body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('把 per-Executor Session 的 paper 账户也列进账户下拉', async () => {
    const paper = account({ id: 'paper:r-paper:spot', label: 'Paper Executor Session', executorId: 'paper:binance:spot' });
    const { api } = fakeApi({
      state: stateOf({
        paperAccounts: [paper],
        executorSessions: [sessionOf({
          id: 'r-paper',
          name: 'Paper Executor Session',
          status: 'running',
          execution: { kind: 'paper', accounts: [{ accountId: paper.id, executorId: 'paper:binance:spot', initialCash: 10_000 }] },
        })],
      }),
    });
    const body = document.createElement('div');
    mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
    document.body.append(body);
    await settle();
    const select = body.querySelector('[data-testid="order-panel-account"]') as HTMLSelectElement;
    expect([...select.options].map((option) => option.value)).toContain(paper.id);
  });

  it('默认选 provider 对应账户,并自动选中当前会话的 Executor Session', async () => {
    const { api } = fakeApi({
      state: stateOf({
        accounts: { revision: 1, items: [
          account({ id: 'paper', label: 'Paper' }),
          account({ id: 'binance-test', label: 'Binance Testnet', executorId: 'binance', mode: 'testnet' }),
          account({ id: 'binance-live', label: 'Binance Live', executorId: 'binance', mode: 'live' }),
        ] },
        executorSessions: [sessionOf({ id: 'session-1', execution: { kind: 'testnet', accountId: 'binance-test' }, sessionId: 's1', name: 'Agent Executor Session' })],
      }),
    });
    const body = document.createElement('div');
    mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
    document.body.append(body);
    await settle();
    const select = body.querySelector('[data-testid="order-panel-account"]') as HTMLSelectElement;
    expect(select.value).toBe('binance-test');
    expect(body.textContent).toContain('Agent Executor Session');
    expect((body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('当前会话有 Executor Session 时直接用它下单,不创建 Manual Executor Session', async () => {
    const captured: PlaceOrderInput[] = [];
    const { api, calls } = fakeApi({
      state: stateOf({
        accounts: { revision: 1, items: [account({ id: 'binance-test', label: 'Binance Testnet', executorId: 'binance', mode: 'testnet' })] },
        strategies: { revision: 1, items: [strategyOf({ id: 'p-session', slug: 'agent', name: 'Agent' })] },
        executorSessions: [sessionOf({ id: 'session-1', execution: { kind: 'testnet', accountId: 'binance-test' }, strategyId: 'p-session', sessionId: 's1', name: 'Agent Executor Session' })],
      }),
      place: async (input) => { captured.push(input); return { ok: true }; },
    });
    const body = document.createElement('div');
    mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
    document.body.append(body);
    await settle();
    typeInto(body, 'order-panel-price', '60000');
    typeInto(body, 'order-panel-qty', '0.01');
    (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
    await settle();
    expect(calls.some((call) => call.startsWith('createStrategy'))).toBe(false);
    expect(captured[0]).toMatchObject({ executorSessionId: 'session-1', instrumentId: 'BTC/USDT', side: 'buy', qty: 0.01, limitPrice: 60000 });
  });

  it('审批通过后成交给出成交提示', async () => {
    const approval: PendingApproval = {
      id: 'ap-filled', executorSessionId: 'session-1', summary: 'buy 1 BTC/USDT @ 100', createdAt: 1, status: 'pending', expiresAt: Date.now() + 60_000,
      order: { executorSessionId: 'session-1', instrumentId: 'BTC/USDT', side: 'buy', qty: 1, limitPrice: 100 },
    };
    let calls = 0;
    const { api } = fakeApi({
      state: stateOf({
        accounts: { revision: 1, items: [account({ id: 'binance-test', label: 'Binance Testnet', executorId: 'binance', mode: 'testnet' })] },
        executorSessions: [sessionOf({ id: 'session-1', execution: { kind: 'testnet', accountId: 'binance-test' }, sessionId: 's1', name: 'Agent Executor Session', riskRuleId: 'human-approval' })],
      }),
      place: async () => { calls += 1; return calls === 1 ? { approval } : { ok: true }; },
    });
    const body = document.createElement('div');
    mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
    document.body.append(body);
    await settle();
    typeInto(body, 'order-panel-price', '100');
    typeInto(body, 'order-panel-qty', '1');
    (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
    await settle();
    (body.querySelector('[data-testid="order-panel-approve"]') as HTMLButtonElement).click();
    await settle();
    expect(body.textContent).toContain('订单已成交');
  });

  it('没有会话 Executor Session 时提交会建 Manual strategy/executorSession 并复用', async () => {
    const captured: PlaceOrderInput[] = [];
    const { api, calls } = fakeApi({
      state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
      place: async (input) => { captured.push(input); return { ok: true, order: { id: 'o1' } }; },
    });
    const body = document.createElement('div');
    mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
    document.body.append(body);
    await settle();
    typeInto(body, 'order-panel-price', '100');
    typeInto(body, 'order-panel-qty', '1');
    (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
    await settle();
    expect(body.textContent).toContain('订单已挂出');
    expect(calls).toContain('createStrategy:dsh-manual-a1');
    expect(calls.some((call) => call.startsWith('createExecutorSession:'))).toBe(true);
    expect(calls.some((call) => call.startsWith('startExecutorSession:'))).toBe(true);
    expect(captured[0]?.executorSessionId).toMatch(/^run_manual_/);
    expect(body.textContent).toContain('Manual');

    captured.length = 0;
    typeInto(body, 'order-panel-qty', '2');
    (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
    await settle();
    expect(calls.filter((call) => call === 'createStrategy:dsh-manual-a1')).toHaveLength(1);
    expect(captured[0]?.executorSessionId).toBe('run_manual_1');
  });

  it('已有 Manual Executor Session 时直接复用,不重复建 strategy', async () => {
    const captured: PlaceOrderInput[] = [];
    const { api, calls } = fakeApi({
      state: stateOf({
        accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] },
        strategies: { revision: 1, items: [strategyOf({ id: 'manual-a1', slug: 'dsh-manual-a1', name: 'Manual' })] },
        executorSessions: [sessionOf({ id: 'manual-session', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, strategyId: 'manual-a1', name: 'Manual' })],
      }),
      place: async (input) => { captured.push(input); return { ok: true }; },
    });
    const body = document.createElement('div');
    mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
    document.body.append(body);
    await settle();
    typeInto(body, 'order-panel-price', '100');
    typeInto(body, 'order-panel-qty', '1');
    (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
    await settle();
    expect(calls.some((call) => call.startsWith('createStrategy'))).toBe(false);
    expect(calls.some((call) => call.startsWith('createExecutorSession'))).toBe(false);
    expect(captured[0]?.executorSessionId).toBe('manual-session');
  });

  it('百分比按钮按可用资金/持仓算数量', async () => {
    const { api } = fakeApi({
      state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] }, executorSessions: [sessionOf({ riskRuleConfigSnapshot: { limits: { ...DEFAULT_RISK_LIMITS, symbolAllowlist: ['BTC/USDT'], maxOrderNotional: 1000, maxPositionNotional: 150 } } })] }),
      summary: { cash: 1000, positionsValue: 50, equity: 1050, pnl: 50, dayPnl: 0 },
      positions: [{ instrumentId: 'BTC/USDT', qty: 0.5, avgPrice: 100, markPrice: 100, notional: 50 }],
    });
    const body = document.createElement('div');
    mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
    document.body.append(body);
    await settle();
    typeInto(body, 'order-panel-price', '100');
    (body.querySelector('[data-testid="order-panel-percent-25"]') as HTMLButtonElement).click();
    expect((body.querySelector('[data-testid="order-panel-qty"]') as HTMLInputElement).value).toBe('2.5');
    (body.querySelector('[data-testid="order-panel-side-sell"]') as HTMLButtonElement).click();
    (body.querySelector('[data-testid="order-panel-percent-50"]') as HTMLButtonElement).click();
    expect((body.querySelector('[data-testid="order-panel-qty"]') as HTMLInputElement).value).toBe('0.25');
  });

  it('审批单在面板里批准后再提交', async () => {
    const captured: PlaceOrderInput[] = [];
    const approval: PendingApproval = {
      id: 'ap1', executorSessionId: 'session-1', summary: 'buy 1 BTC/USDT @ 100', createdAt: 1, status: 'pending', expiresAt: Date.now() + 60_000,
      order: { executorSessionId: 'session-1', instrumentId: 'BTC/USDT', side: 'buy', qty: 1, limitPrice: 100 },
    };
    const { api, calls } = fakeApi({
      state: stateOf({
        accounts: { revision: 1, items: [account({ id: 'binance-test', label: 'Binance Testnet', executorId: 'binance', mode: 'testnet' })] },
        executorSessions: [sessionOf({ id: 'session-1', execution: { kind: 'testnet', accountId: 'binance-test' }, sessionId: 's1', name: 'Agent Executor Session', riskRuleId: 'human-approval' })],
      }),
      place: async (input) => { captured.push(input); return captured.length === 1 ? { approval } : { ok: true, order: { id: 'o1' } }; },
    });
    const body = document.createElement('div');
    mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
    document.body.append(body);
    await settle();
    typeInto(body, 'order-panel-price', '100');
    typeInto(body, 'order-panel-qty', '1');
    (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
    await settle();
    expect((body.querySelector('[data-testid="order-panel-approval"]') as HTMLElement).hidden).toBe(false);
    (body.querySelector('[data-testid="order-panel-approve"]') as HTMLButtonElement).click();
    await settle();
    expect(calls).toContain('decideApproval:ap1:allowed-once');
    expect(captured[1]?.approvalId).toBe('ap1');
    expect((body.querySelector('[data-testid="order-panel-approval"]') as HTMLElement).hidden).toBe(true);
  });

  it('回放中禁用下单,结束后恢复', async () => {
    const ctx = fakeContext();
    const { api } = fakeApi({
      state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    });
    const body = document.createElement('div');
    mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' });
    document.body.append(body);
    await settle();
    typeInto(body, 'order-panel-price', '100');
    typeInto(body, 'order-panel-qty', '1');
    (ctx as unknown as { emit(event: string, payload?: unknown): void }).emit('replay:start');
    expect(body.textContent).toContain('回放中');
    expect((body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).disabled).toBe(true);
    (ctx as unknown as { emit(event: string, payload?: unknown): void }).emit('replay:end');
    expect((body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).disabled).toBe(false);
  });

  it('实盘账户要求二次确认', async () => {
    const captured: PlaceOrderInput[] = [];
    const { api } = fakeApi({
      state: stateOf({
        accounts: { revision: 1, items: [account({ id: 'binance-live', label: 'Binance Live', executorId: 'binance', mode: 'live' })] },
        executorSessions: [sessionOf({ id: 'session-1', execution: { kind: 'live', accountId: 'binance-live' }, sessionId: 's1', name: 'Live Executor Session', riskRuleId: 'human-approval' })],
      }),
      place: async (input) => { captured.push(input); return { ok: true }; },
    });
    const body = document.createElement('div');
    mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
    document.body.append(body);
    await settle();
    typeInto(body, 'order-panel-price', '100');
    typeInto(body, 'order-panel-qty', '1');
    const submit = body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement;
    submit.click();
    await settle();
    expect(captured).toHaveLength(0);
    expect(submit.textContent).toContain('确认');
    submit.click();
    await settle();
    expect(captured).toHaveLength(1);
  });

  it('最新价来自图表 tick,用户改过价格后不再覆盖', async () => {
    const ctx = fakeContext();
    const { api } = fakeApi({
      state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    });
    const body = document.createElement('div');
    mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' });
    document.body.append(body);
    await settle();
    (ctx as unknown as { emit(event: string, payload?: unknown): void }).emit('bar', { close: 123.45 });
    expect((body.querySelector('[data-testid="order-panel-price"]') as HTMLInputElement).value).toBe('123.45');
    typeInto(body, 'order-panel-price', '100');
    (ctx as unknown as { emit(event: string, payload?: unknown): void }).emit('bar', { close: 200 });
    expect((body.querySelector('[data-testid="order-panel-price"]') as HTMLInputElement).value).toBe('100');
  });

  it('host 失败码翻成可操作提示', async () => {
    const { api } = fakeApi({
      state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
      place: async () => { throw Object.assign(new Error('120 > 100'), { code: 'max-order-notional' }); },
    });
    const body = document.createElement('div');
    mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
    document.body.append(body);
    await settle();
    typeInto(body, 'order-panel-price', '120');
    typeInto(body, 'order-panel-qty', '1');
    (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
    await settle();
    expect(body.textContent).toContain('单笔名义金额');
  });

  it('没有 provider 账户时说明回落到 Paper', async () => {
    const { api } = fakeApi({
      state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    });
    const body = document.createElement('div');
    mountOrderPanel({ ctx: fakeContext('BINANCE:BTCUSDT'), body, locale: 'zh', api, sessionId: 's1' });
    document.body.append(body);
    await settle();
    expect(body.textContent).toContain('先用 Paper');
  });

it('点「最新价」把图表 tick 填进价格', async () => {
  const captured: PlaceOrderInput[] = [];
  const ctx = fakeContext();
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    place: async (input) => { captured.push(input); return { ok: true }; },
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  (ctx as unknown as { emit(event: string, payload?: unknown): void }).emit('bar', { close: 123.45 });
  (body.querySelector('[data-testid="order-panel-last"]') as HTMLButtonElement).click();
  expect((body.querySelector('[data-testid="order-panel-price"]') as HTMLInputElement).value).toBe('123.45');
  typeInto(body, 'order-panel-qty', '1');
  (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
  await settle();
  expect(captured[0]?.limitPrice).toBe(123.45);
});

it('没填价格时百分比按钮给出说明', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  (body.querySelector('[data-testid="order-panel-percent-25"]') as HTMLButtonElement).click();
  expect(body.textContent).toContain('先填价格');
});

it('审批过期后禁用批准并给出重新下单的说明', async () => {
  const approval: PendingApproval = {
    id: 'ap-old', executorSessionId: 'r1', summary: 'old', createdAt: 1, status: 'pending', expiresAt: Date.now() - 1000,
    order: { executorSessionId: 'r1', instrumentId: 'BTC/USDT', side: 'buy', qty: 1, limitPrice: 100 },
  };
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    place: async () => ({ approval }),
  });
  const body = document.createElement('div');
  const handle = mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  typeInto(body, 'order-panel-qty', '1');
  (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
  await settle();
  expect(body.textContent).toContain('审批已过期');
  expect((body.querySelector('[data-testid="order-panel-approve"]') as HTMLButtonElement).disabled).toBe(true);
  handle.destroy();
  expect(body.querySelector('.dsh-invest-order')).toBeNull();
});

it('审批倒计时每秒刷新', async () => {
  const approval: PendingApproval = {
    id: 'ap-tick', executorSessionId: 'r1', summary: 'tick', createdAt: 1, status: 'pending', expiresAt: Date.now() + 5000,
    order: { executorSessionId: 'r1', instrumentId: 'BTC/USDT', side: 'buy', qty: 1, limitPrice: 100 },
  };
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    place: async () => ({ approval }),
  });
  const body = document.createElement('div');
  const handle = mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  typeInto(body, 'order-panel-qty', '1');
  (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
  await settle();
  const before = body.textContent;
  await new Promise((resolve) => setTimeout(resolve, 1100));
  expect(body.textContent).not.toBe(before);
  expect(body.textContent).toContain('剩余');
  handle.destroy();
});

it('状态读取失败与账户汇总失败都有可读说明', async () => {
  const failingState = fakeApi({ failState: true });
  const first = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body: first, locale: 'zh', api: failingState.api, sessionId: 's1' });
  document.body.append(first);
  await settle();
  expect(first.textContent).toContain('offline');

  const failingSummary = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    failSummary: true,
  });
  const second = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body: second, locale: 'zh', api: failingSummary.api, sessionId: 's1' });
  document.body.append(second);
  await settle();
  expect(second.textContent).toContain('summary-failed');
});

it('会话 Executor Session 处于 created 时先启动再下单', async () => {
  const { api, calls } = fakeApi({
    state: stateOf({
      accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] },
      executorSessions: [sessionOf({ id: 'session-1', sessionId: 's1', status: 'created' })],
    }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  typeInto(body, 'order-panel-qty', '1');
  (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
  await settle();
  expect(calls).toContain('startExecutorSession:session-1');
});

it('Manual Executor Session 停止后新建;slug 被占用时顺延', async () => {
  const { api, calls } = fakeApi({
    state: stateOf({
      accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] },
      strategies: { revision: 1, items: [strategyOf({ id: 'manual-a1', slug: 'dsh-manual-a1', name: 'Manual' })] },
      executorSessions: [
        sessionOf({ id: 'old-session', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, strategyId: 'manual-a1', name: 'Manual', slug: 'manual', status: 'stopped' }),
        sessionOf({ id: 'other-session', execution: { kind: 'paper', accounts: [{ accountId: 'a2', executorId: 'paper:binance:spot', initialCash: 1000 }] }, strategyId: 'manual-a1', name: 'Manual', status: 'stopped', slug: 'manual-2' }),
      ],
    }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  typeInto(body, 'order-panel-qty', '1');
  (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
  await settle();
  expect(calls.some((call) => call.startsWith('createExecutorSession:'))).toBe(true);
  const state = (api as unknown as { readState(): Promise<TradingState> });
  const executorSessions = (await state.readState()).executorSessions;
  expect(executorSessions.some((item) => item.slug === 'manual-3')).toBe(true);
});

it('Manual strategy 存在但没有账户记录时,账户只落在新建 Executor Session 的执行目标上', async () => {
  const { api, calls } = fakeApi({
    state: stateOf({
      accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] },
      strategies: { revision: 1, items: [strategyOf({ id: 'manual-a1', slug: 'dsh-manual-a1', name: 'Manual' })] },
    }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  typeInto(body, 'order-panel-qty', '1');
  (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
  await settle();
  expect(calls.some((call) => call.startsWith('createExecutorSession:'))).toBe(true);
  // 策略不再持有账户:账户是 Executor Session 的执行目标,「策略用过哪些账户」由 Executor Session 反查。
  const state = (api as unknown as { readState(): Promise<TradingState> });
  const executorSessions = (await state.readState()).executorSessions.filter((item) => item.strategyId === 'manual-a1');
  expect(executorSessions.map((item) => item.execution)).toContainEqual(expect.objectContaining({ kind: 'paper' }));
});

it('Manual strategy 创建遇到 stale-revision 时重读', async () => {
  const { api, calls } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    staleStrategy: true,
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  typeInto(body, 'order-panel-qty', '1');
  (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
  await settle();
  expect(calls.some((call) => call.startsWith('createStrategy'))).toBe(true);
  expect(calls.some((call) => call.startsWith('createExecutorSession'))).toBe(true);
});

it('createStrategy 后仍找不到 strategy 时报错', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    dropStrategy: true,
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  typeInto(body, 'order-panel-qty', '1');
  (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
  await settle();
  expect(body.textContent).toContain('Strategy 不存在');
});

it('缺价格/数量时提交给出说明', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement)
    .dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await settle();
  expect(body.textContent).toContain('先填数量和价格');
});

it('下单返回 ok:false 时把码翻成可操作提示', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    place: async () => ({ ok: false, code: 'insufficient-funds' }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  typeInto(body, 'order-panel-qty', '1');
  (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
  await settle();
  expect(body.textContent).toContain('可用资金不足');
});

it('拒绝审批与审批失败都有说明', async () => {
  const approval: PendingApproval = {
    id: 'ap1', executorSessionId: 'r1', summary: 'x', createdAt: 1, status: 'pending', expiresAt: Date.now() + 60_000,
    order: { executorSessionId: 'r1', instrumentId: 'BTC/USDT', side: 'buy', qty: 1, limitPrice: 100 },
  };
  const reject = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    place: async () => ({ approval }),
  });
  const body = document.createElement('div');
  const handle = mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api: reject.api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  typeInto(body, 'order-panel-qty', '1');
  (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
  await settle();
  (body.querySelector('[data-testid="order-panel-reject"]') as HTMLButtonElement).click();
  await settle();
  expect(reject.calls).toContain('decideApproval:ap1:rejected');
  expect((body.querySelector('[data-testid="order-panel-approval"]') as HTMLElement).hidden).toBe(true);
  handle.destroy();

  const failed = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    place: async () => ({ approval }),
    decideError: true,
  });
  const second = document.createElement('div');
  const secondHandle = mountOrderPanel({ ctx: fakeContext(), body: second, locale: 'zh', api: failed.api, sessionId: 's1' });
  document.body.append(second);
  await settle();
  typeInto(second, 'order-panel-price', '100');
  typeInto(second, 'order-panel-qty', '1');
  (second.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
  await settle();
  (second.querySelector('[data-testid="order-panel-approve"]') as HTMLButtonElement).click();
  await settle();
  expect(second.textContent).toContain('approval-failed');
  secondHandle.destroy();
});

it('批准后二次下单失败也显示出来', async () => {
  const approval: PendingApproval = {
    id: 'ap1', executorSessionId: 'r1', summary: 'x', createdAt: 1, status: 'pending', expiresAt: Date.now() + 60_000,
    order: { executorSessionId: 'r1', instrumentId: 'BTC/USDT', side: 'buy', qty: 1, limitPrice: 100 },
  };
  let calls = 0;
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    place: async () => {
      calls += 1;
      return calls === 1 ? { approval } : { ok: false, code: 'max-order-notional' };
    },
  });
  const body = document.createElement('div');
  const handle = mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  typeInto(body, 'order-panel-qty', '1');
  (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
  await settle();
  (body.querySelector('[data-testid="order-panel-approve"]') as HTMLButtonElement).click();
  await settle();
  expect(body.textContent).toContain('单笔名义金额');
  handle.destroy();
});

it('切标的后重置价格与标的,onChart 重订事件,destroy 清干净', async () => {
  const ctx = fakeContext();
  const { api, calls } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
  });
  const body = document.createElement('div');
  const handle = mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  const before = calls.filter((call) => call === 'readState').length;
  (ctx as unknown as { symbol: string }).symbol = 'BINANCE:ETHUSDT';
  (ctx as unknown as { emit(event: string, payload?: unknown): void }).emit('market:changed', { symbol: 'BINANCE:ETHUSDT' });
  await settle();
  expect(body.textContent).toContain('ETH/USDT');
  expect(calls.filter((call) => call === 'readState').length).toBeGreaterThan(before);
  handle.onChart({});
  await settle();
  handle.onChart();
  await settle();
  handle.destroy();
  expect(body.querySelector('.dsh-invest-order')).toBeNull();
});

it('没有 sessionId 时仍然按随手单创建 Manual Executor Session', async () => {
  const { api, calls } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  typeInto(body, 'order-panel-qty', '1');
  (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
  await settle();
  expect(calls.some((call) => call.startsWith('createExecutorSession'))).toBe(true);
});

it('实盘账户没有会话 Executor Session 时 Manual Executor Session 用 human-approval', async () => {
  const { api, calls } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'binance-live', label: 'Live', executorId: 'binance', mode: 'live' })] } }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  typeInto(body, 'order-panel-qty', '1');
  const submit = body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement;
  submit.click();
  await settle();
  submit.click();
  await settle();
  expect(calls).toContain('createExecutorSession:binance-live:human-approval');
});

it('英文界面与没有 provider 段的标的也能画出来', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext('FOO'), body, locale: 'en', api });
  document.body.append(body);
  await settle();
  expect(body.textContent).toContain('Available');
  expect(body.textContent).not.toContain('Price (');
});

it('最新价未知时点按钮不改价格;坏 tick 也不改', async () => {
  const ctx = fakeContext();
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  (body.querySelector('[data-testid="order-panel-last"]') as HTMLButtonElement).dispatchEvent(new MouseEvent('click', { bubbles: true }));
  expect((body.querySelector('[data-testid="order-panel-price"]') as HTMLInputElement).value).toBe('');
  (ctx as unknown as { emit(event: string, payload?: unknown): void }).emit('bar', {});
  (ctx as unknown as { emit(event: string, payload?: unknown): void }).emit('bar', { close: 'x' });
  expect((body.querySelector('[data-testid="order-panel-price"]') as HTMLInputElement).value).toBe('');
});

it('卖出百分比在没有持仓时给 0', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  (body.querySelector('[data-testid="order-panel-side-sell"]') as HTMLButtonElement).click();
  (body.querySelector('[data-testid="order-panel-percent-50"]') as HTMLButtonElement).click();
  expect((body.querySelector('[data-testid="order-panel-qty"]') as HTMLInputElement).value).toBe('0');
});

it('汇总还没到时百分比按钮不会炸', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
  });
  const hanging = Object.create(api) as TradingApi;
  (hanging as unknown as { accountSummary(): Promise<unknown> }).accountSummary = () => new Promise(() => {});
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api: hanging, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  (body.querySelector('[data-testid="order-panel-percent-25"]') as HTMLButtonElement).click();
  // 余额还没到时不写 0（那会被当成一个已经读到的答案），只给一句可读说明。
  expect((body.querySelector('[data-testid="order-panel-qty"]') as HTMLInputElement).value).toBe('');
  expect(body.textContent).toContain('还没有读到可用资金');
});

it('切标的时同 symbol 不重读,没有 payload symbol 时按 ctx.symbol', async () => {
  const ctx = fakeContext();
  const { api, calls } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  const before = calls.filter((call) => call === 'readState').length;
  (ctx as unknown as { emit(event: string, payload?: unknown): void }).emit('market:changed', {});
  await settle();
  expect(calls.filter((call) => call === 'readState').length).toBe(before);
});

it('抛出字符串时也能显示', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    place: async () => { throw 'boom'; },
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  typeInto(body, 'order-panel-qty', '1');
  (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
  await settle();
  expect(body.textContent).toContain('boom');
});


it('标的没有 base/quote 段时标签不写空括号', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext('BINANCE:'), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  expect(body.textContent).not.toContain('价格 (');
  expect(body.textContent).not.toContain('数量 (');
});

it('实盘卖出确认按钮写卖出', async () => {
  const { api } = fakeApi({
    state: stateOf({
      accounts: { revision: 1, items: [account({ id: 'binance-live', label: 'Live', executorId: 'binance', mode: 'live' })] },
      executorSessions: [sessionOf({ id: 'session-1', execution: { kind: 'live', accountId: 'binance-live' }, sessionId: 's1', name: 'Live Executor Session', riskRuleId: 'human-approval' })],
    }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  typeInto(body, 'order-panel-qty', '1');
  (body.querySelector('[data-testid="order-panel-side-sell"]') as HTMLButtonElement).click();
  const submit = body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement;
  submit.click();
  await settle();
  expect(submit.textContent).toContain('确认卖出');
});

it('可用资金不是有限数时百分比不写进数量', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    summary: { cash: Number.NaN, positionsValue: 0, equity: 0, pnl: 0, dayPnl: 0 },
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  (body.querySelector('[data-testid="order-panel-percent-25"]') as HTMLButtonElement).click();
  expect((body.querySelector('[data-testid="order-panel-qty"]') as HTMLInputElement).value).toBe('');
});

it('刷新按钮与重新打开面板都重读账户', async () => {
  const { api, calls } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
  });
  const body = document.createElement('div');
  const handle = mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  const before = calls.filter((call) => call === 'readState').length;
  (body.querySelector('[data-testid="order-panel-refresh"]') as HTMLButtonElement).click();
  await settle();
  expect(calls.filter((call) => call === 'readState').length).toBeGreaterThan(before);
  const afterRefresh = calls.filter((call) => call === 'readState').length;
  handle.onOpen();
  await settle();
  expect(calls.filter((call) => call === 'readState').length).toBeGreaterThan(afterRefresh);
  handle.destroy();
});


it('ctx.symbol 为空时从 chart.market 读标的', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext('', 'BINANCE:ETHUSDT'), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  expect(body.textContent).toContain('ETH/USDT');
  expect(body.textContent).toContain('限价');
  expect(body.textContent).toContain('USDT');
});

it('host 的 bad-args 走封闭码文案，不显示内部参数名', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    place: async () => { throw Object.assign(new Error('intent.instrumentId is required'), { code: 'bad-args' }); },
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  typeInto(body, 'order-panel-qty', '1');
  (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
  await settle();
  expect(body.textContent).toContain('请求参数不合法');
  expect(body.textContent).not.toContain('intent.instrumentId is required');
});

it('刷新时跟着最新的 ctx.symbol 换标的', async () => {
  const ctx = fakeContext();
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  (ctx as unknown as { symbol: string }).symbol = 'BINANCE:ETHUSDT';
  (body.querySelector('[data-testid="order-panel-refresh"]') as HTMLButtonElement).click();
  await settle();
  expect(body.textContent).toContain('ETH/USDT');
  expect(body.textContent).toContain('限价');
  expect(body.textContent).toContain('USDT');
});

it('标的晚到时账户跟着 provider 重新默认', async () => {
  const ctx = fakeContext('');
  const { api, calls } = fakeApi({
    state: stateOf({
      accounts: { revision: 1, items: [
        account({ id: 'paper', label: 'Paper' }),
        account({ id: 'binance-test', label: 'Binance Testnet', executorId: 'binance', mode: 'testnet' }),
      ] },
    }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  const select = body.querySelector('[data-testid="order-panel-account"]') as HTMLSelectElement;
  expect(select.value).toBe('paper');
  (ctx as unknown as { symbol: string }).symbol = 'BINANCE:BTCUSDT';
  (body.querySelector('[data-testid="order-panel-refresh"]') as HTMLButtonElement).click();
  await settle();
  expect(select.value).toBe('binance-test');
  expect(calls).toContain('accountSummary');
});

it('用户手动选过账户后,换标的也不覆盖', async () => {
  const ctx = fakeContext('');
  const { api } = fakeApi({
    state: stateOf({
      accounts: { revision: 1, items: [
        account({ id: 'paper', label: 'Paper' }),
        account({ id: 'binance-test', label: 'Binance Testnet', executorId: 'binance', mode: 'testnet' }),
      ] },
    }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  const select = body.querySelector('[data-testid="order-panel-account"]') as HTMLSelectElement;
  select.value = 'paper';
  select.dispatchEvent(new Event('change', { bubbles: true }));
  await settle();
  (ctx as unknown as { symbol: string }).symbol = 'BINANCE:BTCUSDT';
  (body.querySelector('[data-testid="order-panel-refresh"]') as HTMLButtonElement).click();
  await settle();
  expect(select.value).toBe('paper');
});

it('没有 provider 账户也没有 Paper 时不默认选实盘，保持未选中并提示', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'b1', label: 'Binance Live', executorId: 'live:binance:spot', mode: 'live' })] } }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext('COINBASE:BTC-USD'), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  const select = body.querySelector('[data-testid="order-panel-account"]') as HTMLSelectElement;
  expect(select.value).toBe('');
  expect(body.textContent).toContain('不会默认用实盘');
  expect(body.textContent).not.toContain('先用 Binance Live');
});

it('Vela 还没有活动 cell 时也能画出空态', async () => {
  const ctx = fakeContext();
  Object.defineProperty(ctx, 'chart', { get() { throw new Error('VelaWorkspace has no active cell yet'); } });
  const { api } = fakeApi();
  const body = document.createElement('div');
  expect(() => mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' })).not.toThrow();
  document.body.append(body);
  await settle();
  expect((body.querySelector('[data-testid="order-panel-connect"]') as HTMLElement).hidden).toBe(false);
  expect((body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).disabled).toBe(true);
});

it('滑杆按百分比算数量', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    summary: { cash: 1000, positionsValue: 0, equity: 1000, pnl: 0, dayPnl: 0 },
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  const range = body.querySelector('[data-testid="order-panel-range"]') as HTMLInputElement;
  range.value = '50';
  range.dispatchEvent(new Event('input', { bubbles: true }));
  expect((body.querySelector('[data-testid="order-panel-qty"]') as HTMLInputElement).value).toBe('5');
  expect(body.textContent).toContain('50%');
});

it('齿轮打开交易设置', async () => {
  let opened = 0;
  const { api } = fakeApi();
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1', openSettings: () => { opened += 1; } });
  document.body.append(body);
  (body.querySelector('[data-testid="order-panel-gear"]') as HTMLButtonElement).click();
  expect(opened).toBe(1);
});

it('账户胶囊在单个账户时也可见,多账户时同样保留', async () => {
  const one = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
  });
  const oneBody = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body: oneBody, locale: 'zh', api: one.api, sessionId: 's1' });
  document.body.append(oneBody);
  await settle();
  expect((oneBody.querySelector('.dsh-invest-order-account-row') as HTMLElement).hidden).toBe(false);

  const many = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [
      account({ id: 'a1', label: 'Paper' }),
      account({ id: 'a2', label: 'Binance Testnet', executorId: 'binance', mode: 'testnet' }),
    ] } }),
  });
  const manyBody = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body: manyBody, locale: 'zh', api: many.api, sessionId: 's1' });
  document.body.append(manyBody);
  await settle();
  expect((manyBody.querySelector('.dsh-invest-order-account-row') as HTMLElement).hidden).toBe(false);
});

it('标的还没读到时不发单', async () => {
  const { api, calls } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(''), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  typeInto(body, 'order-panel-qty', '1');
  (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
  await settle();
  expect(body.textContent).toContain('还没有读到当前标的');
  expect(calls.some((call) => call.startsWith('placeOrder'))).toBe(false);
});

it('高级菜单展示合约订单类型但都不可用', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  const menu = body.querySelector('[data-testid="order-panel-advanced-menu"]') as HTMLElement;
  expect(menu.hidden).toBe(true);
  (body.querySelector('[data-testid="order-panel-advanced"]') as HTMLButtonElement).click();
  expect(menu.hidden).toBe(false);
  expect(menu.textContent).toContain('止损限价');
  expect(menu.textContent).toContain('只支持限价与市价');
  expect([...menu.querySelectorAll('button')].every((item) => (item as HTMLButtonElement).disabled)).toBe(true);
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  expect(menu.hidden).toBe(true);
  (body.querySelector('[data-testid="order-panel-advanced"]') as HTMLButtonElement).click();
  expect(menu.hidden).toBe(false);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  expect(menu.hidden).toBe(true);
  (body.querySelector('[data-testid="order-panel-advanced"]') as HTMLButtonElement).click();
  expect(menu.hidden).toBe(false);
  (body.querySelector('[data-testid="order-panel-advanced"]') as HTMLButtonElement).click();
  expect(menu.hidden).toBe(true);
});

it('执行器声明条件单时高级菜单可下单', async () => {
  let placed: PlaceOrderInput | undefined;
  const { api, calls } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    place: async (input) => { placed = input; return { ok: true, fill: { clientOrderId: 'c1' } }; },
    listExecutors: async () => [{
      id: 'paper', modes: ['paper'],
      orderTypes: ['limit', 'market'],
      orderEntryTypes: ['limit', 'market', 'stop-limit'],
      timeInForces: ['GTC', 'IOC'],
    }],
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  (body.querySelector('[data-testid="order-panel-advanced"]') as HTMLButtonElement).click();
  const stop = body.querySelector('[data-order-type="stop-limit"]') as HTMLButtonElement;
  expect(stop.disabled).toBe(false);
  stop.click();
  await settle();
  expect((body.querySelector('[data-testid="order-panel-trigger"]') as HTMLElement).closest('[hidden]')).toBeNull();
  typeInto(body, 'order-panel-price', '62000');
  typeInto(body, 'order-panel-trigger', '62500');
  typeInto(body, 'order-panel-qty', '0.1');
  (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
  await settle();
  expect(calls.some((call) => call.startsWith('placeOrder'))).toBe(true);
  expect(placed).toMatchObject({ type: 'stop-limit', limitPrice: 62000, stopPrice: 62500 });
});

it('止盈止损仍是禁用行,订单选项能展开只减仓', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  const tpsl = body.querySelector('[data-testid="order-panel-tpsl"]') as HTMLButtonElement;
  const options = body.querySelector('[data-testid="order-panel-options"]') as HTMLButtonElement;
  expect(tpsl.disabled).toBe(true);
  expect(tpsl.textContent).toContain('止盈 / 止损');
  expect(options.getAttribute('aria-expanded')).toBe('false');
  options.click();
  expect(options.getAttribute('aria-expanded')).toBe('true');
  expect((body.querySelector('[data-testid="order-panel-options-panel"]') as HTMLElement).hidden).toBe(false);
  expect(body.querySelector('[data-testid="order-panel-reduce-only"]')).not.toBeNull();
});

it('数量单位可以在 base 与 quote 之间切换并保留经济含义', async () => {
  const captured: PlaceOrderInput[] = [];
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    place: async (input) => { captured.push(input); return { ok: true }; },
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '10');
  typeInto(body, 'order-panel-qty', '1');
  (body.querySelector('[data-testid="order-panel-currency"]') as HTMLButtonElement).click();
  const amountInput = body.querySelector('[data-testid="order-panel-qty"]') as HTMLInputElement;
  expect((body.querySelector('[data-testid="order-panel-currency"]') as HTMLElement).textContent).toContain('USDT');
  expect(amountInput.value).toBe('10');
  amountInput.value = '100';
  amountInput.dispatchEvent(new Event('input', { bubbles: true }));
  (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
  await settle();
  expect(captured[0]?.qty).toBe(10);
});

it('只减仓会带进下单入参', async () => {
  const captured: PlaceOrderInput[] = [];
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    place: async (input) => { captured.push(input); return { ok: true }; },
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  (body.querySelector('[data-testid="order-panel-side-sell"]') as HTMLButtonElement).click();
  (body.querySelector('[data-testid="order-panel-options"]') as HTMLButtonElement).click();
  const reduce = body.querySelector('[data-testid="order-panel-reduce-only"]') as HTMLInputElement;
  reduce.checked = true;
  reduce.dispatchEvent(new Event('change', { bubbles: true }));
  expect(body.textContent).toContain('只减仓');
  typeInto(body, 'order-panel-price', '100');
  typeInto(body, 'order-panel-qty', '1');
  (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
  await settle();
  expect(captured[0]?.reduceOnly).toBe(true);
});

it('超过账户单笔上限时只提示,不替 host 拒单', async () => {
  const { api } = fakeApi({
    state: stateOf({
      accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] },
      executorSessions: [sessionOf({ sessionId: 's1', riskRuleConfigSnapshot: { limits: { ...DEFAULT_RISK_LIMITS, symbolAllowlist: ['BTC/USDT'], maxOrderNotional: 50, maxPositionNotional: 1000 } } })],
    }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  typeInto(body, 'order-panel-qty', '1');
  const warning = body.querySelector('[data-testid="order-panel-warning"]') as HTMLElement;
  expect(warning.hidden).toBe(false);
  expect(warning.textContent).toContain('超过单笔上限');
  expect((body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).disabled).toBe(false);
});

it('quote 模式下百分比按 USDT 金额算数量', async () => {
  const captured: PlaceOrderInput[] = [];
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    summary: { cash: 1000, positionsValue: 0, equity: 1000, pnl: 0, dayPnl: 0 },
    place: async (input) => { captured.push(input); return { ok: true }; },
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '10');
  (body.querySelector('[data-testid="order-panel-currency"]') as HTMLButtonElement).click();
  (body.querySelector('[data-testid="order-panel-percent-25"]') as HTMLButtonElement).click();
  expect((body.querySelector('[data-testid="order-panel-qty"]') as HTMLInputElement).value).toBe('250');
  (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
  await settle();
  expect(captured[0]?.qty).toBe(25);
});

it('标的不在规则白名单里时给出提示', async () => {
  const { api } = fakeApi({
    state: stateOf({
      accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] },
      executorSessions: [sessionOf({ sessionId: 's1', riskRuleConfigSnapshot: { limits: { ...DEFAULT_RISK_LIMITS, symbolAllowlist: ['BTC/USDT'], maxOrderNotional: 1000 } } })],
    }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext('BINANCE:ETHUSDT'), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  typeInto(body, 'order-panel-qty', '1');
  expect((body.querySelector('[data-testid="order-panel-warning"]') as HTMLElement).textContent).toContain('允许列表');
});

it('可用资金不足时给出提示', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    summary: { cash: 50, positionsValue: 0, equity: 50, pnl: 0, dayPnl: 0 },
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  typeInto(body, 'order-panel-qty', '1');
  expect((body.querySelector('[data-testid="order-panel-warning"]') as HTMLElement).textContent).toContain('可用资金不足');
});

it('预计超过持仓上限时给出提示', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] }, executorSessions: [sessionOf({ sessionId: 's1', riskRuleConfigSnapshot: { limits: { ...DEFAULT_RISK_LIMITS, symbolAllowlist: ['BTC/USDT'], maxOrderNotional: 1000, maxPositionNotional: 150 } } })] }),
    summary: { cash: 10_000, positionsValue: 0, equity: 10_000, pnl: 0, dayPnl: 0 },
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  typeInto(body, 'order-panel-price', '100');
  typeInto(body, 'order-panel-qty', '2');
  expect((body.querySelector('[data-testid="order-panel-warning"]') as HTMLElement).textContent).toContain('持仓上限');
});

it('卖出超过持仓时给出提示', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    positions: [],
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  (body.querySelector('[data-testid="order-panel-side-sell"]') as HTMLButtonElement).click();
  typeInto(body, 'order-panel-price', '100');
  typeInto(body, 'order-panel-qty', '1');
  expect((body.querySelector('[data-testid="order-panel-warning"]') as HTMLElement).textContent).toContain('持仓不足');
});

it('空数量切换单位、再切回 base 都不丢状态', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  const currency = body.querySelector('[data-testid="order-panel-currency"]') as HTMLButtonElement;
  const input = body.querySelector('[data-testid="order-panel-qty"]') as HTMLInputElement;
  currency.click();
  expect(input.value).toBe('');
  typeInto(body, 'order-panel-price', '10');
  typeInto(body, 'order-panel-qty', '100');
  currency.click();
  expect(currency.textContent).toContain('BTC');
  expect(input.value).toBe('10');
});

it('订单选项再点一次会收起', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  const options = body.querySelector('[data-testid="order-panel-options"]') as HTMLButtonElement;
  options.click();
  options.click();
  expect(options.getAttribute('aria-expanded')).toBe('false');
  expect((body.querySelector('[data-testid="order-panel-options-panel"]') as HTMLElement).hidden).toBe(true);
});

it('买入时勾只减仓会提示并禁用提交', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  (body.querySelector('[data-testid="order-panel-options"]') as HTMLButtonElement).click();
  const reduce = body.querySelector('[data-testid="order-panel-reduce-only"]') as HTMLInputElement;
  reduce.checked = true;
  reduce.dispatchEvent(new Event('change', { bubbles: true }));
  typeInto(body, 'order-panel-price', '100');
  typeInto(body, 'order-panel-qty', '1');
  expect((body.querySelector('[data-testid="order-panel-warning"]') as HTMLElement).textContent).toContain('只减仓只能用于卖出');
  expect((body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).disabled).toBe(true);
});

it('enables market for paper and submits a reference price', async () => {
  const captured: PlaceOrderInput[] = [];
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    place: async (input) => { captured.push(input); return { ok: true }; },
  });
  const ctx = fakeContext();
  const body = document.createElement('div');
  mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  ctx.emit('bar', { close: 60000 });
  await settle();
  const market = body.querySelector('[data-testid="order-panel-market"]') as HTMLButtonElement;
  expect(market.disabled).toBe(false);
  market.click();
  expect((body.querySelector('.dsh-invest-order-price-card') as HTMLElement).hidden).toBe(true);
  const limit = body.querySelector('[data-testid="order-panel-limit"]') as HTMLButtonElement;
  limit.click();
  expect((body.querySelector('.dsh-invest-order-price-card') as HTMLElement).hidden).toBe(false);
  market.click();
  typeInto(body, 'order-panel-qty', '0.01');
  (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
  await settle();
  expect(captured[0]).toMatchObject({ type: 'market', referencePrice: 60000, qty: 0.01 });
});

it('disables market for a live account', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'live', label: 'Live', executorId: 'binance', mode: 'live' })] } }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  const market = body.querySelector('[data-testid="order-panel-market"]') as HTMLButtonElement;
  expect(market.disabled).toBe(true);
  expect(market.title).toMatch(/实盘|live/i);
});

it('disables market when the executor advertises only limit', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    listExecutors: async () => [{ id: 'paper', modes: ['paper'], orderTypes: ['limit'] }],
  });
  const ctx = fakeContext();
  const body = document.createElement('div');
  mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  ctx.emit('bar', { close: 60000 });
  await settle();
  const market = body.querySelector('[data-testid="order-panel-market"]') as HTMLButtonElement;
  expect(market.disabled).toBe(true);
  expect(market.title).toContain('不支持市价');
});

it('执行器能力读取失败时仍可限价下单', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    listExecutors: async () => { throw new Error('offline'); },
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  expect((body.querySelector('[data-testid="order-panel-market"]') as HTMLButtonElement).disabled).toBe(true);
  expect((body.querySelector('[data-testid="order-panel-limit"]') as HTMLButtonElement).disabled).toBe(false);
});

it('barCloseFrom 用 resolve 后的键读最后一根收盘价', () => {
  const resolve = (symbol: string) => symbol === 'BTCUSDT' ? { provider: 'binance', ticker: 'BTCUSDT' } : null;
  const read = (key: string) => key === 'binance|BTCUSDT|60' ? [{ close: 1 }, { close: 2 }] : undefined;
  expect(barCloseFrom(resolve, 'BTCUSDT', '60', read)).toBe(2);
  expect(barCloseFrom(resolve, 'ETHUSDT', '60', read)).toBeUndefined();
  expect(barCloseFrom(undefined, 'BTCUSDT', '60', read)).toBeUndefined();
  expect(barCloseFrom(resolve, '', '60', read)).toBeUndefined();
  expect(barCloseFrom(resolve, 'BTCUSDT', '60', () => [{ close: 0 }])).toBeUndefined();
});

it('does not use a position mark as the market reference', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    positions: [{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 100, markPrice: 100, notional: 100 }],
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  const market = body.querySelector('[data-testid="order-panel-market"]') as HTMLButtonElement;
  expect(market.disabled).toBe(true);
  expect(market.title).toContain('等待最新价');
});

it('arms TP and SL for a paper position', async () => {
  const { api, calls } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    positions: [{ instrumentId: 'BTC/USDT', qty: 0.5, avgPrice: 100, markPrice: 100, notional: 50 }],
  });
  const ctx = fakeContext();
  const body = document.createElement('div');
  mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  ctx.emit('bar', { close: 100 });
  await settle();
  const row = body.querySelector('[data-testid="order-panel-tpsl"]') as HTMLButtonElement;
  expect(row.disabled).toBe(false);
  row.click();
  typeInto(body, 'order-panel-take-profit', '120');
  typeInto(body, 'order-panel-stop-loss', '80');
  (body.querySelector('[data-testid="order-panel-arm-protection"]') as HTMLButtonElement).click();
  await settle();
  expect(calls.filter((call) => call.startsWith('protective:'))).toEqual([
    expect.stringMatching(/^protective:above:0\.5:120:/),
    expect.stringMatching(/^protective:below:0\.5:80:/),
  ]);
  const first = calls.find((call) => call.startsWith('protective:above:'))!.split(':');
  const second = calls.find((call) => call.startsWith('protective:below:'))!.split(':');
  expect(first[4]).toBe(second[4]);
  expect(body.textContent).toContain('保护单已挂');
});

it('disables TP/SL without a position and for a limit-only executor', async () => {
  const flat = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
  });
  const flatBody = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body: flatBody, locale: 'zh', api: flat.api, sessionId: 's1' });
  document.body.append(flatBody);
  await settle();
  expect((flatBody.querySelector('[data-testid="order-panel-tpsl"]') as HTMLButtonElement).disabled).toBe(true);

  const limited = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    positions: [{ instrumentId: 'BTC/USDT', qty: 0.5, avgPrice: 100, markPrice: 100, notional: 50 }],
    listExecutors: async () => [{ id: 'paper', modes: ['paper'], orderTypes: ['limit'] }],
  });
  const limitedCtx = fakeContext();
  const limitedBody = document.createElement('div');
  mountOrderPanel({ ctx: limitedCtx, body: limitedBody, locale: 'zh', api: limited.api, sessionId: 's1' });
  document.body.append(limitedBody);
  await settle();
  limitedCtx.emit('bar', { close: 100 });
  await settle();
  expect((limitedBody.querySelector('[data-testid="order-panel-tpsl"]') as HTMLButtonElement).disabled).toBe(true);
});

it('rejects a take profit below last and a stop above last', async () => {
  const { api, calls } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    positions: [{ instrumentId: 'BTC/USDT', qty: 0.5, avgPrice: 100, markPrice: 100, notional: 50 }],
  });
  const ctx = fakeContext();
  const body = document.createElement('div');
  mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  ctx.emit('bar', { close: 100 });
  await settle();
  (body.querySelector('[data-testid="order-panel-tpsl"]') as HTMLButtonElement).click();
  (body.querySelector('[data-testid="order-panel-arm-protection"]') as HTMLButtonElement).click();
  await settle();
  expect(body.textContent).toContain('至少填一个止盈价或止损价');
  typeInto(body, 'order-panel-take-profit', '120');
  typeInto(body, 'order-panel-stop-loss', '110');
  (body.querySelector('[data-testid="order-panel-arm-protection"]') as HTMLButtonElement).click();
  await settle();
  expect(body.textContent).toContain('止损价必须低于最新价');
  typeInto(body, 'order-panel-take-profit', '90');
  typeInto(body, 'order-panel-stop-loss', '80');
  (body.querySelector('[data-testid="order-panel-arm-protection"]') as HTMLButtonElement).click();
  await settle();
  expect(calls.filter((call) => call.startsWith('protective:'))).toHaveLength(0);
  expect(body.textContent).toContain('止盈价必须高于最新价');
});

it('shows a protective-order error from the host', async () => {
  const { api, calls } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    positions: [{ instrumentId: 'BTC/USDT', qty: 0.5, avgPrice: 100, markPrice: 100, notional: 50 }],
    protectiveError: new Error('protective-requires-autonomous'),
  });
  const ctx = fakeContext();
  const body = document.createElement('div');
  mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  ctx.emit('bar', { close: 100 });
  await settle();
  (body.querySelector('[data-testid="order-panel-tpsl"]') as HTMLButtonElement).click();
  typeInto(body, 'order-panel-take-profit', '120');
  (body.querySelector('[data-testid="order-panel-arm-protection"]') as HTMLButtonElement).click();
  await settle();
  expect(calls.filter((call) => call.startsWith('protective:'))).toHaveLength(1);
  expect(body.textContent).toContain('autonomous');
});

it('closes an open TP/SL panel when the account becomes ineligible', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [
      account({ id: 'a1', label: 'Paper' }),
      account({ id: 'live', label: 'Gone', executorId: 'gone', mode: 'live' }),
    ] } }),
    positions: [{ instrumentId: 'BTC/USDT', qty: 0.5, avgPrice: 100, markPrice: 100, notional: 50 }],
  });
  const ctx = fakeContext();
  const body = document.createElement('div');
  mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  ctx.emit('bar', { close: 100 });
  await settle();
  const select = body.querySelector('[data-testid="order-panel-account"]') as HTMLSelectElement;
  select.value = 'a1';
  select.dispatchEvent(new Event('change', { bubbles: true }));
  await settle();
  const row = body.querySelector('[data-testid="order-panel-tpsl"]') as HTMLButtonElement;
  row.click();
  expect((body.querySelector('[data-testid="order-panel-tpsl-panel"]') as HTMLElement).hidden).toBe(false);
  select.value = 'live';
  select.dispatchEvent(new Event('change', { bubbles: true }));
  await settle();
  expect((body.querySelector('[data-testid="order-panel-tpsl-panel"]') as HTMLElement).hidden).toBe(true);
  expect(row.disabled).toBe(true);
});

it('allows TP/SL on a live account and explains the limit fill', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'live', label: 'Binance Live', executorId: 'binance', mode: 'live' })] } }),
    positions: [{ instrumentId: 'BTC/USDT', qty: 0.5, avgPrice: 100, markPrice: 100, notional: 50 }],
  });
  const ctx = fakeContext();
  const body = document.createElement('div');
  mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  ctx.emit('bar', { close: 100 });
  await settle();
  const row = body.querySelector('[data-testid="order-panel-tpsl"]') as HTMLButtonElement;
  expect(row.disabled).toBe(false);
  expect(row.title).toContain('限价保护单');
});

it('rejects protection on a live executorSession', async () => {
  const { api } = fakeApi({
    state: stateOf({
      accounts: { revision: 1, items: [account({ id: 'a1', label: 'Live', mode: 'live', executorId: 'binance' })] },
      strategies: { revision: 1, items: [strategyOf({ id: 'p1', slug: 'agent', name: 'Agent' })] },
      executorSessions: [sessionOf({ id: 'live', execution: { kind: 'live', accountId: 'a1' }, strategyId: 'p1', sessionId: 's1' })],
    }),
    listExecutors: async () => [{ id: 'binance', modes: ['live'], orderTypes: ['limit'] }],
    positions: [{ instrumentId: 'BTC/USDT', qty: 0.5, avgPrice: 100, markPrice: 100, notional: 50 }],
  });
  const body = document.createElement('div');
  const ctx = fakeContext();
  mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  ctx.emit('bar', { close: 100 });
  await settle();
  (body.querySelector('[data-testid="order-panel-tpsl"]') as HTMLButtonElement).click();
  typeInto(body, 'order-panel-take-profit', '120');
  (body.querySelector('[data-testid="order-panel-arm-protection"]') as HTMLButtonElement).click();
  await settle();
  expect(body.textContent).toContain('只支持 paper/testnet');
});

it('allows protection on a human-approval executorSession (the trigger still goes through the rule)', async () => {
  const { api } = fakeApi({
    state: stateOf({
      accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] },
      strategies: { revision: 1, items: [strategyOf({ id: 'p1', slug: 'agent', name: 'Agent' })] },
      executorSessions: [sessionOf({ id: 'session', execution: { kind: 'paper', accounts: [{ accountId: 'a1', executorId: 'paper:binance:spot', initialCash: 1000 }] }, strategyId: 'p1', sessionId: 's1', riskRuleId: 'human-approval' })],
    }),
    positions: [{ instrumentId: 'BTC/USDT', qty: 0.5, avgPrice: 100, markPrice: 100, notional: 50 }],
  });
  const ctx = fakeContext();
  const body = document.createElement('div');
  mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  ctx.emit('bar', { close: 100 });
  await settle();
  (body.querySelector('[data-testid="order-panel-tpsl"]') as HTMLButtonElement).click();
  typeInto(body, 'order-panel-take-profit', '120');
  (body.querySelector('[data-testid="order-panel-arm-protection"]') as HTMLButtonElement).click();
  await settle();
  expect(body.textContent).toContain('保护单已挂');
});

it('cancels the first leg when the second protective order fails', async () => {
  const { api, calls } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    positions: [{ instrumentId: 'BTC/USDT', qty: 0.5, avgPrice: 100, markPrice: 100, notional: 50 }],
    protectiveError: new Error('second leg failed'),
    protectiveErrorOn: 'second',
  });
  const ctx = fakeContext();
  const body = document.createElement('div');
  mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  ctx.emit('bar', { close: 100 });
  await settle();
  (body.querySelector('[data-testid="order-panel-tpsl"]') as HTMLButtonElement).click();
  typeInto(body, 'order-panel-take-profit', '120');
  typeInto(body, 'order-panel-stop-loss', '80');
  (body.querySelector('[data-testid="order-panel-arm-protection"]') as HTMLButtonElement).click();
  await settle();
  expect(calls).toContain('cancelProtective');
  expect(body.textContent).toContain('second leg failed');
});

it('falls back to the chart provider for a last price', async () => {
  const ctx = fakeContext();
  (ctx.chart as unknown as { data: unknown }).data = {
    resolve: () => null,
    providerInstance: () => ({ getBars: async () => [{ close: 123 }] }),
  };
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  expect((body.querySelector('[data-testid="order-panel-market"]') as HTMLButtonElement).disabled).toBe(false);
});

it('last-price fallback 的候选源来自 /sources 与图表注册表,不来自常量名单', async () => {
  registerHostVenue({ id: 'orderpanel-src', timeframes: ['60'], maxLimit: 0 });
  const off = registerClientChartProvider({ id: 'orderpanel-chart', timeframes: ['60'] });
  const asked: string[] = [];
  try {
    const ctx = fakeContext();
    (ctx.chart as unknown as { data: unknown }).data = {
      resolve: () => null,
      providerInstance: (name: string) => {
        asked.push(name);
        return undefined;
      },
    };
    const { api } = fakeApi({
      state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    });
    const body = document.createElement('div');
    mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' });
    document.body.append(body);
    await settle();
    expect(asked).toContain('orderpanel-src');
    expect(asked).toContain('orderpanel-chart');
    // 曾经的硬编码名单不再出现(源缺席时它们只是两次必然落空的请求)。
    expect(asked).not.toContain('coinbase');
    expect(asked).not.toContain('hyperliquid');
  } finally {
    off();
  }
});

it('tolerates a chart provider that cannot serve bars', async () => {
  const ctx = fakeContext();
  (ctx.chart as unknown as { data: unknown }).data = {
    resolve: () => null,
    providerInstance: () => ({ getBars: async () => { throw new Error('offline'); } }),
  };
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  expect((body.querySelector('[data-testid="order-panel-market"]') as HTMLButtonElement).disabled).toBe(true);
});

it('永续账户画出保证金/杠杆胶囊、开仓平仓与强平价', async () => {
  const captured: PlaceOrderInput[] = [];
  const { api } = fakeApi({
    state: stateOf({
      accounts: {
        revision: 1,
        items: [account({
          id: 'f1', label: 'Acme Perp', executorId: 'acme-perp', mode: 'testnet',
          leverage: 20, marginMode: 'cross',
        })],
      },
    }),
    listExecutors: async () => [
      { id: 'paper', modes: ['paper'], orderTypes: ['limit', 'market'] },
      { id: 'acme-perp', modes: ['testnet', 'live'], orderTypes: ['limit', 'market'], market: 'perp' },
    ],
    positions: [{ instrumentId: 'BTC/USDT', qty: 1, avgPrice: 90, markPrice: 100, notional: 100, liquidationPrice: 80, leverage: 20 }],
    place: async (input) => { captured.push(input); return { ok: true }; },
  });
  const ctx = fakeContext();
  const body = document.createElement('div');
  mountOrderPanel({ ctx, body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  ctx.emit('bar', { close: 100 });
  await settle();

  expect((body.querySelector('[data-testid="order-panel-margin-mode"]') as HTMLElement).textContent).toBe('全仓');
  expect((body.querySelector('[data-testid="order-panel-leverage"]') as HTMLElement).textContent).toBe('20x');
  expect((body.querySelector('[data-testid="order-panel-side-buy"]') as HTMLElement).textContent).toBe('开仓');
  expect((body.querySelector('[data-testid="order-panel-side-sell"]') as HTMLElement).textContent).toBe('平仓');
  expect((body.querySelector('[data-testid="order-panel-submit"]') as HTMLElement).textContent).toBe('开多');
  expect((body.querySelector('[data-testid="order-panel-submit-alt"]') as HTMLElement).textContent).toBe('开空');
  // 页脚两列都画强平/保证金/可开；有持仓时多头强平价来自交易所。
  expect(body.textContent).toContain('强平价格');
  expect(body.textContent).toContain('80.00 USDT');

  // 切到平仓：底部按钮变成平空/平多，勾上的 reduceOnly 进入下单入参。
  (body.querySelector('[data-testid="order-panel-side-sell"]') as HTMLButtonElement).click();
  expect((body.querySelector('[data-testid="order-panel-submit"]') as HTMLElement).textContent).toBe('平多');
  expect((body.querySelector('[data-testid="order-panel-submit-alt"]') as HTMLElement).textContent).toBe('平空');
  typeInto(body, 'order-panel-price', '100');
  typeInto(body, 'order-panel-qty', '1');
  (body.querySelector('[data-testid="order-panel-submit"]') as HTMLButtonElement).click();
  await settle();
  expect(captured[0]?.side).toBe('sell');
  expect(captured[0]?.reduceOnly).toBe(true);
});

it('永续的调整杠杆弹层能改倍数与保证金模式', async () => {
  const { api, calls } = fakeApi({
    state: stateOf({
      accounts: {
        revision: 1,
        items: [account({
          id: 'f1', label: 'Acme Perp', executorId: 'acme-perp', mode: 'testnet',
          leverage: 20, marginMode: 'cross',
        })],
      },
    }),
    listExecutors: async () => [
      { id: 'acme-perp', modes: ['testnet', 'live'], orderTypes: ['limit', 'market'], market: 'perp' },
    ],
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();

  (body.querySelector('[data-testid="order-panel-leverage"]') as HTMLButtonElement).click();
  const dialog = body.querySelector('[data-testid="order-panel-leverage-dialog"]') as HTMLElement;
  const value = dialog.querySelector('.dsh-invest-order-leverage-value') as HTMLElement;
  expect(dialog.hidden).toBe(false);
  expect(value.textContent).toBe('20x');
  (body.querySelector('[data-testid="order-panel-leverage-plus"]') as HTMLButtonElement).click();
  (body.querySelector('[data-testid="order-panel-leverage-plus"]') as HTMLButtonElement).click();
  expect(value.textContent).toBe('22x');
  (body.querySelector('[data-testid="order-panel-margin-isolated"]') as HTMLButtonElement).click();
  (body.querySelector('[data-testid="order-panel-leverage-confirm"]') as HTMLButtonElement).click();
  await settle();

  expect(calls).toContain('updateAccount:f1:22:isolated');
  expect(dialog.hidden).toBe(true);
  expect((body.querySelector('[data-testid="order-panel-leverage"]') as HTMLElement).textContent).toBe('22x');
  expect((body.querySelector('[data-testid="order-panel-margin-mode"]') as HTMLElement).textContent).toBe('逐仓');
});

it('余额读取失败落在可用那一行并带重试,不占状态行', async () => {
  const { api } = fakeApi({
    state: stateOf({ accounts: { revision: 1, items: [account({ id: 'a1', label: 'Paper' })] } }),
    failSummary: true,
  });
  const body = document.createElement('div');
  mountOrderPanel({ ctx: fakeContext(), body, locale: 'zh', api, sessionId: 's1' });
  document.body.append(body);
  await settle();
  expect(body.textContent).toContain('余额读取失败');
  expect((body.querySelector('[data-testid="order-panel-account-note"]') as HTMLElement).hidden).toBe(false);
  expect((body.querySelector('[data-testid="order-panel-status"]') as HTMLElement).textContent).not.toContain('summary-failed');
});
