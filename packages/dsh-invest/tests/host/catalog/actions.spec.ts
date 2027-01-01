/**
 * `data.catalog.*` 宿主动作：查询透传、命中/未命中分档、刷新目标解析与只读 SQL。
 *
 * 这里用真的动作注册表 + 真的 `handleCatalogRoute`，只把 `CatalogService` 换成
 * 不让 SQLite 参与的替身 —— 动作的价值在「参数怎么折成目录请求、结果怎么投影」，
 * 那两层必须走生产路径才会被这组用例盯住。
 */

import { describe, expect, it } from 'vitest';
import { createBroker } from '../../../src/host/actions/broker.ts';
import { createActionRegistry } from '../../../src/host/actions/registry.ts';
import {
  readCatalogInstrument,
  registerCatalogActions,
  type ReadUnderlyings,
} from '../../../src/host/catalog/actions.ts';
import type { CatalogService } from '../../../src/host/catalog/service.ts';
import { CatalogScreenError } from '../../../src/host/catalog/screen.ts';
import type {
  CatalogSearchQuery,
  CatalogSlotDecl,
  CatalogSlotState,
} from '../../../src/shared/invest/catalog.ts';

function slotDecl(patch: Partial<CatalogSlotDecl> = {}): CatalogSlotDecl {
  return {
    id: 'sse:etf',
    venue: 'sse',
    market: 'etf',
    assetClass: 'etf',
    title: { zh: '沪市 ETF', en: 'SSE ETFs' },
    version: 1,
    needs: ['ticker', 'assetClass'],
    cadence: { kind: 'interval', softTtlMs: 60_000 },
    retention: { softTtlMs: 60_000, hardTtlMs: 120_000, keepGenerations: 3 },
    merge: { mode: 'single' },
    limits: { maxRows: 1_000, maxBytes: 1_000_000, minRows: 1 },
    ...patch,
  };
}

function slotState(patch: Partial<CatalogSlotState> = {}): CatalogSlotState {
  return {
    id: 'sse:etf',
    venue: 'sse',
    market: 'etf',
    generation: 1,
    source: 'provider:sse',
    contributors: [{ source: 'provider:sse', rows: 1, asOf: 1 }],
    asOf: 1,
    indexedAt: 2,
    rows: 1,
    bytes: 100,
    digest: 'abc',
    state: 'active',
    stale: false,
    missing: [],
    ...patch,
  };
}

interface Capture {
  readonly searches: CatalogSearchQuery[];
  readonly refreshed: { slots: readonly string[]; force: boolean | undefined; workspace?: string }[];
  readonly screens: { sql: string; limit: number }[];
}

/** 造一个不碰 SQLite 的目录服务；用例用 `overrides` 改单条读面。 */
function service(capture: Capture, overrides: Partial<CatalogService> = {}): CatalogService {
  const base: CatalogService = {
    available: () => true,
    start: () => {},
    close: () => {},
    search: (query) => {
      capture.searches.push(query);
      return {
        q: query.q,
        rows: [{ venue: 'sse', ticker: '510050', market: 'etf', assetClass: 'etf', name: '50ETF' }],
        total: 1,
        limit: query.limit ?? 500,
        revision: 7,
        nextCursor: 'n2',
        staleSlots: [],
      };
    },
    searchSymbols: (query) => {
      capture.searches.push(query);
      return {
        q: query.q,
        rows: [{ venue: 'sse', ticker: '510050', market: 'etf', assetClass: 'etf', name: '50ETF' }],
        total: 1,
        limit: query.limit ?? 500,
        revision: 7,
        nextCursor: 'n2',
        staleSlots: [],
      };
    },
    get: (key) => key.ticker === '510050'
      ? {
        row: { venue: 'sse', ticker: '510050', market: 'etf', assetClass: 'etf', name: '50ETF' },
        asOf: 11,
        stale: false,
        generation: 3,
      }
      : undefined,
    eventRows: (_venue, ticker) => (ticker === '1'
      ? [
        { ticker: '1', market: 'prediction', assetClass: 'prediction', eventId: 'e1' },
        { ticker: '2', market: 'prediction', assetClass: 'prediction', eventId: 'e1' },
      ]
      : undefined),
    snapshot: () => undefined,
    snapshotFor: () => undefined,
    screen: (sql, limit) => {
      capture.screens.push({ sql, limit });
      return {
        rows: [{ venue: 'sse', ticker: '510050', market: 'etf', assetClass: 'etf' }],
        truncated: true,
      };
    },
    catalogRowsForVenue: async () => undefined,
    slotSummaries: () => [],
    ensureFresh: async () => { throw new Error('unused'); },
    refresh: (slots, options) => {
      capture.refreshed.push({ slots: [...slots], force: options?.force, workspace: options?.workspace });
      return { accepted: [...slots], skipped: [] };
    },
    report: () => ({ revision: 7, slots: [], sources: [] }),
    subscribe: () => () => {},
    registerVenue: () => () => {},
    slotDecls: () => [slotDecl()],
    slots: () => [slotState()],
    revision: () => 7,
    scheduler: () => ({ running: true, pending: 0, active: 0, nextDueAt: 5 }),
    slotForVenue: () => undefined,
    resume: () => 0,
  };
  return { ...base, ...overrides };
}

function setup(overrides: Partial<CatalogService> = {}, readUnderlyings?: ReadUnderlyings) {
  const capture: Capture = { searches: [], refreshed: [], screens: [] };
  const registry = createActionRegistry();
  const deps = { service: service(capture, overrides) };
  const dispose = registerCatalogActions(registry, (context) => ({ ...deps, workspace: context?.cwd }), readUnderlyings);
  const broker = createBroker({ hostActions: registry, clientActions: () => [] });
  return { capture, registry, broker, dispose, deps };
}

type Dispatch = ReturnType<typeof createBroker>['dispatch'];

function dispatch(broker: { dispatch: Dispatch }, name: string, args: unknown) {
  return broker.dispatch(name, args, { cwd: '/tmp/ws' });
}

describe('catalog 动作的注册面', () => {
  it('六条动作都自描述：参数、成功形状、示例与失败码都在动作面上', () => {
    const { registry } = setup();
    const infos = registry.list();
    expect(infos.map((info) => info.name).sort()).toEqual([
      'data.catalog.alternatives',
      'data.catalog.event',
      'data.catalog.refresh',
      'data.catalog.screen',
      'data.catalog.slots',
      'data.search_symbol',
    ]);
    for (const info of infos) {
      expect(info.side).toBe('host');
      expect(info.class).toBe('headless');
      expect(Object.keys(info.args).length).toBeGreaterThan(0);
      expect(info.returns).toBeDefined();
      expect(info.examples?.length).toBeGreaterThan(0);
      expect(info.errors).toContain('bad-args');
    }
  });

  it('disposer 撤掉整组动作与分组说明', () => {
    const { registry, dispose } = setup();
    expect(registry.descriptions()).toHaveLength(1);
    dispose();
    expect(registry.list()).toHaveLength(0);
    expect(registry.descriptions()).toHaveLength(0);
  });
});

describe('data.search_symbol', () => {
  it('把关键词、venue/品种/市场过滤与游标折成目录查询，并回一整页', async () => {
    const { broker, capture } = setup();
    const cursor = 'a'.repeat(256);
    const result = await dispatch(broker, 'data.search_symbol', {
      query: 'BTC',
      venues: ['binance', 'ccxt.okx', 'binance'],
      classes: ['crypto'],
      market: 'spot',
      limit: 5,
      cursor,
    });
    expect(result.ok).toBe(true);
    expect(capture.searches[0]).toMatchObject({
      q: 'BTC',
      venues: ['binance', 'ccxt.okx'],
      classes: ['crypto'],
      market: 'spot',
      limit: 5,
      cursor,
    });
    expect(result.ok && result.result).toMatchObject({
      query: 'BTC',
      rows: [{ symbol: { venue: 'sse', market: 'etf', ticker: '510050' }, name: '50ETF' }],
      total: 1,
      limit: 5,
      nextCursor: 'n2',
      staleSlots: [],
    });
  });

  it('留空 query 也能浏览：缺省 limit 20，不写空查询键', async () => {
    const { broker, capture } = setup();
    await dispatch(broker, 'data.search_symbol', { venues: ['sse'] });
    expect(capture.searches[0]).toMatchObject({ q: '', venues: ['sse'], limit: 20 });
    expect(capture.searches[0]?.market).toBeUndefined();
    expect(capture.searches[0]?.cursor).toBeUndefined();
  });

  it('单个 venue 也能筛选，命中的 symbol 可原样交给换源动作', async () => {
    const { broker, capture } = setup();
    const result = await dispatch(broker, 'data.search_symbol', { venue: 'sse', query: '50ETF' });
    expect(capture.searches[0]).toMatchObject({ q: '50ETF', venues: ['sse'] });
    const body = result.ok ? result.result as { rows: { symbol: unknown }[] } : undefined;
    const alternatives = await dispatch(broker, 'data.catalog.alternatives', { symbol: body?.rows[0]?.symbol });
    expect(alternatives.ok && alternatives.result).toEqual({ name: '50ETF', candidates: [] });
  });

  it.each([
    { venue: 'sse', venues: ['binance'] },
    { venue: 'sse,binance' },
    { venue: ' ' },
    { venue: 'binance', underlyingType: ' ' },
    { venues: ['sse,binance'] },
    { underlyingType: 'EQUITY' },
    { underlyingType: 'EQUITY', venues: ['binance', 'ccxt.okx'] },
    { underlyingType: 'EQUITY', venue: 'binance', classes: ['crypto'] },
    { unknown: 'value' },
  ])('拒绝冲突、隐含多源或不认识的筛选项 %o', async (args) => {
    const { broker, capture } = setup();
    expect(await dispatch(broker, 'data.search_symbol', args)).toMatchObject({ ok: false, code: 'bad-args' });
    expect(capture.searches).toHaveLength(0);
  });

  it('枚举外的品种在派发前就被拒成 bad-args', async () => {
    const { broker, capture } = setup();
    const result = await dispatch(broker, 'data.search_symbol', { classes: ['not-an-asset-class'] });
    expect(result).toMatchObject({ ok: false, code: 'bad-args' });
    expect(capture.searches).toHaveLength(0);
  });
});

describe('data.search_symbol 按来源的合约标的类型筛选', () => {
  const args = { venue: 'binance', underlyingType: 'EQUITY', market: 'linear-usdt' };
  const first = {
    symbol: { venue: args.venue, market: args.market, ticker: 'TSLA/USDT:USDT' },
    underlyingType: 'EQUITY',
    baseAsset: 'TSLA',
    contractType: 'TRADIFI_PERPETUAL',
    underlyingSubType: ['TradFi'],
  };
  const second = { ...first, symbol: { ...first.symbol, ticker: 'TUSDT' }, baseAsset: 'T' };

  it('本地目录未就绪时按来源、类型、市场与关键词过滤，再翻页', async () => {
    const requests: unknown[] = [];
    const { broker, capture } = setup({ available: () => false }, async (venue, context) => {
      requests.push({ venue, cwd: context?.cwd });
      return [
        { ...first, underlyingType: 'INDEX' },
        { ...first, symbol: { ...first.symbol, venue: 'other' } },
        { ...first, symbol: { ...first.symbol, market: 'other' } },
        first, second,
      ];
    });
    const page = await dispatch(broker, 'data.search_symbol', { ...args, limit: 1 });
    expect(page.ok && page.result).toEqual({ query: '', underlyingTypes: ['EQUITY', 'INDEX'], rows: [first], total: 2, limit: 1, nextCursor: '1' });
    expect(requests).toEqual([{ venue: args.venue, cwd: '/tmp/ws' }]);
    const next = await dispatch(broker, 'data.search_symbol', { ...args, limit: 1, cursor: '1' });
    expect(next.ok && next.result).toEqual({ query: '', underlyingTypes: ['EQUITY', 'INDEX'], rows: [second], total: 2, limit: 1 });
    const filtered = await dispatch(broker, 'data.search_symbol', { ...args, query: 'tslausdt', underlyingType: 'equity' });
    expect(filtered.ok && filtered.result).toMatchObject({ query: 'tslausdt', rows: [first], total: 1 });
    expect(capture.searches).toHaveLength(0);
  });

  it('无来源或错误游标不会降级为全市场搜索', async () => {
    const { broker } = setup();
    expect(await dispatch(broker, 'data.search_symbol', args)).toMatchObject({ ok: false, code: 'not-implemented' });
    const available = setup({}, async () => [first]);
    expect(await dispatch(available.broker, 'data.search_symbol', { ...args, cursor: '-1' }))
      .toMatchObject({ ok: false, code: 'bad-args' });
  });

  it('调用方取消时，不再返回在途的命中', async () => {
    const controller = new AbortController();
    const { broker } = setup({}, async (_venue, context) => {
      if (context?.signal === controller.signal) controller.abort();
      return [first];
    });
    const result = await broker.dispatch('data.search_symbol', args, { signal: controller.signal });
    expect(result).toMatchObject({ ok: false, code: 'superseded' });
  });
});

describe('data.view_symbol 的目录分区和 data.catalog.event', () => {
  const symbol = { venue: 'sse', market: 'etf', ticker: '510050' };

  it('命中时回目录行与时间语义', async () => {
    const { deps } = setup();
    expect(await readCatalogInstrument(deps, symbol)).toEqual({
      row: { symbol, assetClass: 'etf', name: '50ETF' },
      asOf: 11,
      stale: false,
      generation: 3,
    });
  });

  it('未命中是业务拒绝，并指路 data.search_symbol', async () => {
    const { deps } = setup();
    const result = await readCatalogInstrument(deps, { ...symbol, ticker: 'NOPE' });
    expect(result).toMatchObject({ ok: false, code: 'not-found' });
    expect(result.message).toContain('data.search_symbol');
  });

  it('event 回同事件各 outcome 的完整身份，缺失的 venue 取自本次查询', async () => {
    const { broker } = setup();
    const input = { venue: 'polymarket', ticker: '1', market: 'prediction' };
    const hit = await dispatch(broker, 'data.catalog.event', { symbol: input });
    expect(hit.ok && hit.result).toMatchObject({
      rows: [{ symbol: input }, { symbol: { ...input, ticker: '2' } }],
    });
    const miss = await dispatch(broker, 'data.catalog.event', { symbol: { ...input, ticker: 'nope' } });
    expect(miss.ok && miss.result).toMatchObject({ ok: false, code: 'not-found' });
  });

  it.each([
    { venue: 'sse', ticker: '510050' },
    { ...symbol, market: '  ' },
    { ...symbol, venue: 'bad venue' },
    { ...symbol, unknown: true },
  ])('拒绝不完整或错误的 symbol %o', async (value) => {
    const { broker } = setup();
    const result = await dispatch(broker, 'data.catalog.event', { symbol: value });
    expect(result).toMatchObject({ ok: false, code: 'bad-args' });
  });
});

describe('data.catalog.slots', () => {
  const twoSlots = () => [
    slotState(),
    slotState({
      id: 'sse:stock', market: 'stock', rows: 5, assetClass: 'equity',
      state: 'stale', stale: true, nextRefreshAt: 9,
      lastError: { code: 'rate-limited', message: '上游限速', at: 3 },
    }),
    slotState({ id: 'binance:spot', venue: 'binance', market: 'spot', assetClass: 'crypto', rows: 3 }),
  ];

  it('按 venue/品种过滤，只留 agent 决策要用的字段', async () => {
    const { broker } = setup({ slots: twoSlots });
    const result = await dispatch(broker, 'data.catalog.slots', { venue: 'sse' });
    expect(result.ok).toBe(true);
    const body = result.ok ? result.result as Record<string, unknown> : {};
    expect(body).toMatchObject({ available: true, revision: 7, total: 2, truncated: false });
    const slots = body['slots'] as Record<string, unknown>[];
    expect(slots).toHaveLength(2);
    expect(slots[0]).not.toHaveProperty('contributors');
    expect(slots[0]).not.toHaveProperty('digest');
    expect(slots[1]).toMatchObject({
      id: 'sse:stock',
      rows: 5,
      state: 'stale',
      stale: true,
      nextRefreshAt: 9,
      lastError: { code: 'rate-limited', message: '上游限速' },
    });
  });

  it('超出行数上限时截断但仍报告过滤后的总数', async () => {
    const { broker } = setup({ slots: twoSlots });
    const result = await dispatch(broker, 'data.catalog.slots', { venue: 'sse', limit: 1 });
    const body = result.ok ? result.result as Record<string, unknown> : {};
    expect(body).toMatchObject({ total: 2, truncated: true });
    expect(body['slots']).toHaveLength(1);
  });
});

describe('data.catalog.refresh', () => {
  it('用结构化身份解析 slot，不拼 slot id；force 原样下传', async () => {
    const { broker, capture } = setup();
    const result = await dispatch(broker, 'data.catalog.refresh', {
      venue: 'sse', market: 'etf', assetClass: 'etf', force: true,
    });
    expect(result.ok).toBe(true);
    expect(capture.refreshed).toEqual([{ slots: ['sse:etf'], force: true, workspace: '/tmp/ws' }]);
    expect(result.ok && result.result).toMatchObject({
      accepted: [{ slot: 'sse:etf', venue: 'sse', market: 'etf', assetClass: 'etf' }],
      skipped: [],
    });
  });

  it('一个 slot 都没命中时是 bad-args，并指路 data.catalog.slots', async () => {
    const { broker, capture } = setup();
    const result = await dispatch(broker, 'data.catalog.refresh', { venue: 'nope' });
    expect(result).toMatchObject({ ok: false, code: 'bad-args' });
    expect(result.ok ? '' : result.message).toContain('data.catalog.slots');
    expect(capture.refreshed).toHaveLength(0);
  });
});

describe('data.catalog.alternatives', () => {
  it('按名称与类型找其它 venue 的等价代码', async () => {
    const { broker } = setup({
      get: () => ({
        row: { venue: 'sse', ticker: '510050', market: 'etf', assetClass: 'etf', name: '50ETF', type: 'etf' },
        asOf: 1,
        stale: false,
        generation: 1,
      }),
      search: (query) => ({
        q: query.q,
        rows: [{
          venue: 'tencent', ticker: '510050', market: 'etf', assetClass: 'etf', name: '50ETF', type: 'etf',
        }],
        total: 1,
        limit: 500,
        revision: 7,
        staleSlots: [],
      }),
    });
    const result = await dispatch(broker, 'data.catalog.alternatives', {
      symbol: { venue: 'sse', market: 'etf', ticker: '510050' },
    });
    expect(result.ok && result.result).toMatchObject({
      name: '50ETF',
      candidates: [{ symbol: { venue: 'tencent', market: 'etf', ticker: '510050' } }],
    });
  });
});

describe('data.catalog.screen', () => {
  it('只读 SQL 与行数上限原样交给目录服务', async () => {
    const { broker, capture } = setup();
    const result = await dispatch(broker, 'data.catalog.screen', {
      sql: 'SELECT * FROM screen_instrument LIMIT 5',
      limit: 50,
    });
    expect(result.ok).toBe(true);
    expect(capture.screens).toEqual([{ sql: 'SELECT * FROM screen_instrument LIMIT 5', limit: 50 }]);
    expect(result.ok && result.result).toMatchObject({
      rows: [{ symbol: { venue: 'sse', market: 'etf', ticker: '510050' } }],
      truncated: true,
    });
  });

  it('SQL 被安全校验拒绝时折成 bad-args，消息原样带出', async () => {
    const { broker } = setup({
      screen: () => { throw new CatalogScreenError('invalid-sql', '只允许 SELECT 查询，收到 update'); },
    });
    const result = await dispatch(broker, 'data.catalog.screen', { sql: 'UPDATE screen_instrument SET price = 0' });
    expect(result).toMatchObject({ ok: false, code: 'bad-args' });
    expect(result.ok ? '' : result.message).toContain('只允许 SELECT 查询');
  });

  it('缺少市场的投影无法标识标的', async () => {
    const { broker } = setup({
      screen: () => ({
        rows: [{ venue: 'sse', market: '', ticker: '510050', assetClass: 'etf' }],
        truncated: false,
      }),
    });
    const result = await dispatch(broker, 'data.catalog.screen', { sql: 'SELECT venue, ticker FROM screen_instrument' });
    expect(result).toMatchObject({ ok: false, code: 'bad-args' });
  });

  it('索引没打开时是 not-implemented，而不是空结果', async () => {
    const { broker } = setup({ available: () => false });
    const result = await dispatch(broker, 'data.catalog.screen', { sql: 'SELECT * FROM screen_instrument' });
    expect(result).toMatchObject({ ok: false, code: 'not-implemented' });
  });

  it('缺 sql 在派发前就被拒', async () => {
    const { broker, capture } = setup();
    const result = await dispatch(broker, 'data.catalog.screen', {});
    expect(result).toMatchObject({ ok: false, code: 'bad-args' });
    expect(capture.screens).toHaveLength(0);
  });
});
