/**
 * 动态分组 host 半：模型只从真实候选池选、写入/失败状态、模型目录。
 */
import { describe, expect, it, vi } from 'vitest';
import { instrumentRefKey } from 'dsh-invest/identity';
import {
  buildCandidates,
  DynamicCandidatesError,
  dynamicGroup,
  dynamicGroupId,
  listModels,
  PER_INSTRUMENT_QUOTE_LIMIT,
  replaceGroupItems,
  runDynamic,
  runSelection,
  type DynamicRunInput,
  type LlmLike,
} from '../../src/host/dynamic.ts';
import * as dynamicRoute from '../../src/host/dynamic.ts';
import type { WatchlistDocument, WatchlistHostService } from 'dsh-invest/client/service';

const DOC: WatchlistDocument = {
  schemaVersion: 3,
  revision: 3,
  createdAt: 1,
  updatedAt: 1,
  groups: [{ id: 'g-default', name: '自选', parentId: null, order: 0 }],
  items: [],
};

const input: DynamicRunInput = {
  name: '成交额前 2',
  sources: ['binance'],
  prompt: '成交额前 2',
  provider: 'deepseek-account',
  model: 'deepseek-flash',
  autoRefresh: false,
  intervalSec: 3600,
  candidates: [
    { instrumentId: 'binance:BTCUSDT', provider: 'binance', market: 'spot', code: 'BTCUSDT', price: 100, pct: 1, amount: 500 },
    { instrumentId: 'binance:ETHUSDT', provider: 'binance', market: 'spot', code: 'ETHUSDT', price: 10, pct: 2, amount: 300 },
  ],
};

const SOURCES = {
  list: () => [
    { id: 'binance', label: { zh: '币安', en: 'Binance' }, dynamicScreen: true, order: 0 },
    { id: 'coinbase', label: { zh: 'Coinbase', en: 'Coinbase' }, dynamicScreen: true, order: 1 },
    { id: 'metadata-only', label: { zh: '仅元数据', en: 'Metadata only' }, dynamicScreen: false, order: 2 },
  ],
};

function fakeLlm(reply: string): LlmLike {
  return {
    listProviders: () => [{ id: 'deepseek-account', name: 'DeepSeek' }],
    listModels: async () => [{ provider: 'deepseek-account', id: 'deepseek-flash', name: 'Flash' }],
    stream: () => (async function* () {
      yield { type: 'text-delta', text: reply };
      yield { type: 'finish', reason: { kind: 'stop' } };
    })(),
  };
}

function fakeService(document: WatchlistDocument = DOC) {
  const commits: unknown[] = [];
  let current = document;
  const service = {
    get: vi.fn(async () => ({ ok: true as const, document: current, source: 'file' as const })),
    getQuotes: vi.fn(async (_scope, targets: readonly { venue: string; market?: string; ticker: string }[]) => ({
      ok: true as const,
      quotes: targets.map((target, index) => ({
        key: instrumentRefKey(target),
        venue: target.venue,
        ticker: target.ticker,
        prevClose: 1,
        chg: 0,
        price: 10 + index,
        pct: index,
        amount: 1_000 - index,
      })),
    })),
    commit: vi.fn(async (_scope, ops: unknown) => {
      commits.push(ops);
      current = { ...current, revision: current.revision + 1 };
      return { ok: true as const, document: current };
    }),
  };
  return { service: service as unknown as WatchlistHostService, commits };
}

/** 一个 venue → 目录行的替身。 */
function fakeCatalog(rowsByVenue: Record<string, readonly { ticker: string; market?: string; status?: string; assetClass?: string }[]>) {
  const warm = vi.fn();
  return {
    warm,
    rowsForVenue: vi.fn(async (venue: string) => {
      const rows = rowsByVenue[venue];
      return rows === undefined ? undefined : { rows, asOf: 1 };
    }),
  };
}

describe('宿主候选池', () => {
  it('批量报价源按目录全量参与,按成交额排序;下市行不进池', async () => {
    const { service } = fakeService();
    const catalog = fakeCatalog({
      binance: [
        { ticker: 'BTCUSDT', market: 'spot', status: 'trading', assetClass: 'crypto' },
        { ticker: 'ETHUSDT', market: 'spot', status: 'trading', assetClass: 'crypto' },
        { ticker: 'DEAD', status: 'delisted' },
      ],
    });
    const result = await buildCandidates(
      { service, sources: SOURCES, catalog: () => catalog, quoteBatch: () => true },
      { kind: 'workspace', workspace: '/w' },
      { sources: ['binance'] },
    );
    expect(result.warming).toBe(false);
    expect(result.candidates.map((one) => one.instrumentId)).toEqual(['binance:spot:BTCUSDT', 'binance:spot:ETHUSDT']);
    expect(result.sources).toEqual([{ id: 'binance', rows: 3, quoted: 2, truncated: false }]);
  });

  it('同一 ticker 的不同市场各留一行,不按 venue:ticker 合并', async () => {
    const { service } = fakeService();
    const catalog = fakeCatalog({
      binance: [
        { ticker: 'BTCUSDT', market: 'spot', status: 'trading', assetClass: 'crypto' },
        { ticker: 'BTCUSDT', market: 'linear-usdt', status: 'trading', assetClass: 'crypto' },
      ],
    });
    const result = await buildCandidates(
      { service, sources: SOURCES, catalog: () => catalog, quoteBatch: () => true },
      { kind: 'workspace', workspace: '/w' },
      { sources: ['binance'] },
    );
    expect(result.candidates.map((one) => one.instrumentId))
      .toEqual(['binance:spot:BTCUSDT', 'binance:linear-usdt:BTCUSDT']);
  });

  it('没有批量报价切面的源只报价 600 行并标 truncated', async () => {
    const rows = Array.from({ length: PER_INSTRUMENT_QUOTE_LIMIT + 1 }, (_, index) => ({
      ticker: `S${index}USDT`,
      market: 'spot',
    }));
    const { service } = fakeService();
    const catalog = fakeCatalog({ binance: rows });
    const result = await buildCandidates(
      { service, sources: SOURCES, catalog: () => catalog, quoteBatch: () => false },
      { kind: 'workspace', workspace: '/w' },
      { sources: ['binance'] },
    );
    expect(result.sources[0]).toMatchObject({ rows: 601, quoted: 600, truncated: true });
    expect(result.candidates).toHaveLength(600);
  });

  it('目录冷启动时排一次刷新并返回 warming', async () => {
    const { service } = fakeService();
    const catalog = fakeCatalog({});
    const result = await buildCandidates(
      { service, sources: SOURCES, catalog: () => catalog, quoteBatch: () => true },
      { kind: 'workspace', workspace: '/w' },
      { sources: ['binance'] },
    );
    expect(result).toEqual({
      candidates: [],
      sources: [{ id: 'binance', rows: 0, quoted: 0, truncated: false }],
      warming: true,
    });
    expect(catalog.warm).toHaveBeenCalledWith(['binance']);
  });

  it('没有目录读面时给可映射的错误', async () => {
    const { service } = fakeService();
    await expect(buildCandidates(
      { service, sources: SOURCES },
      { kind: 'workspace', workspace: '/w' },
      { sources: ['binance'] },
    )).rejects.toBeInstanceOf(DynamicCandidatesError);
  });
});

describe('runSelection', () => {
  it('只接受候选池里的 id/code,拒绝模型编造的标的', async () => {
    const llm = fakeLlm('```json\n{"symbols":["BTCUSDT","binance:FAKE"],"reason":"x"}\n```');
    const result = await runSelection(llm, input);
    expect(result.instruments).toEqual(['binance:BTCUSDT']);
    expect(result.rationale).toBe('x');
  });

  it('候选列表放在 user 消息里,格式是 JSON', async () => {
    let captured: Record<string, unknown> | undefined;
    const llm: LlmLike = {
      ...fakeLlm('{"symbols":[]}'),
      stream: (options) => {
        captured = options;
        return (async function* () { yield { type: 'text-delta', text: '{"symbols":[]}' }; })();
      },
    };
    await runSelection(llm, input);
    expect(JSON.stringify(captured)).toContain('USER QUERY');
    expect(JSON.stringify(captured)).toContain('binance:BTCUSDT');
  });
});

describe('动态写入', () => {
  it('创建顶层 group、替换 group items,并写 ok 状态', async () => {
    const { service, commits } = fakeService();
    const llm = fakeLlm('{"symbols":["binance:BTCUSDT"],"reason":"最大"}');
    const result = await runDynamic({ service, llm, sources: SOURCES }, { kind: 'workspace', workspace: '/w' }, input);
    expect(result.groupId).toMatch(/^g-dyn-/);
    expect(commits).toHaveLength(1);
    const ops = commits[0] as Array<{ kind: string; patch: { groups: any[]; items: any[] } }>;
    expect(ops[0]?.patch.groups.at(-1)?.dynamic).toMatchObject({
      lastStatus: 'ok', sources: ['binance'],
    });
    // 结构只从选中的候选投影来:venue/ticker/market 都写进条目。
    expect(ops[0]?.patch.items).toEqual([
      expect.objectContaining({
        venue: 'binance', ticker: 'BTCUSDT', market: 'spot', origin: 'dynamic', groupId: result.groupId,
      }),
    ]);
  });

  it('请求没带候选时在 host 构建候选池', async () => {
    const { service, commits } = fakeService();
    const catalog = fakeCatalog({ binance: [{ ticker: 'BTCUSDT', market: 'spot' }] });
    const llm = fakeLlm('{"symbols":["binance:spot:BTCUSDT"]}');
    const result = await runDynamic(
      { service, llm, sources: SOURCES, catalog: () => catalog, quoteBatch: () => true },
      { kind: 'workspace', workspace: '/w' },
      { ...input, candidates: [] },
    );
    expect(result.groupId).toMatch(/^g-dyn-/);
    const ops = commits[0] as Array<{ patch: { items: any[] } }>;
    expect(ops[0]?.patch.items[0]).toMatchObject({
      venue: 'binance', market: 'spot', ticker: 'BTCUSDT', origin: 'dynamic',
    });
  });

  it('rules 模式:创建时让模型生成过滤条件,刷新不调模型', async () => {
    const { service, commits } = fakeService();
    const llm = fakeLlm('{"name":"高涨幅","filter":"pct >= 2"}');
    const rules = { ...input, name: undefined };
    const result = await runDynamic({ service, llm, sources: SOURCES }, { kind: 'workspace', workspace: '/w' }, rules);
    const ops = commits[0] as Array<{ patch: { groups: any[]; items: any[] } }>;
    const group = ops[0]?.patch.groups.at(-1);
    expect(group?.name).toBe('高涨幅');
    expect(group?.dynamic).toMatchObject({ mode: 'rules', filter: 'pct >= 2' });
    expect(ops[0]?.patch.items.map((item) => item.ticker)).toEqual(['ETHUSDT']);
    expect(result.groupId).toMatch(/^g-dyn-/);
  });

  it('模型一次调用自己选 model 模式并给出细化 prompt', async () => {
    const { service, commits } = fakeService();
    const llm = fakeLlm(JSON.stringify({
      name: '语义选股', strategy: 'model', prompt: '选出最强的 L1 资产',
      symbols: ['binance:BTCUSDT'], reason: '语义条件',
    }));
    const unnamed = { ...input, name: undefined };
    await runDynamic({ service, llm, sources: SOURCES }, { kind: 'workspace', workspace: '/w' }, unnamed);
    const ops = commits[0] as Array<{ patch: { groups: any[]; items: any[] } }>;
    expect(ops[0]?.patch.groups.at(-1)?.dynamic).toMatchObject({
      mode: 'model', screenPrompt: '选出最强的 L1 资产',
    });
    expect(ops[0]?.patch.items.map((item) => item.ticker)).toEqual(['BTCUSDT']);
  });

  it('没有填名称时用模型生成的 name', async () => {
    const { service, commits } = fakeService();
    const llm = fakeLlm('{"name":"模型生成的分组","symbols":["binance:BTCUSDT"]}');
    const unnamed = { ...input, name: undefined };
    const result = await runDynamic({ service, llm, sources: SOURCES }, { kind: 'workspace', workspace: '/w' }, unnamed);
    const ops = commits[0] as Array<{ patch: { groups: any[] } }>;
    expect(ops[0]?.patch.groups.at(-1)?.name).toBe('模型生成的分组');
    expect(result.groupId).toMatch(/^g-dyn-/);
  });

  it('已有 rules 分组刷新时不调用模型', async () => {
    const existing = {
      ...DOC,
      groups: [{
        id: 'g-rules', name: '静态', parentId: null, order: 0,
        dynamic: {
          prompt: 'p', provider: 'deepseek-account', model: 'deepseek-flash',
          autoRefresh: false, intervalSec: 3600, mode: 'rules' as const, filter: 'pct > 1',
          sources: ['binance'],
        },
      }],
      items: [],
    };
    const { service } = fakeService(existing);
    const llm = fakeLlm('{}');
    const stream = vi.spyOn(llm, 'stream');
    await runDynamic({ service, llm, sources: SOURCES }, { kind: 'workspace', workspace: '/w' }, input, 'g-rules');
    expect(stream).not.toHaveBeenCalled();
  });

  it('多选数据源写进 group', async () => {
    const { service, commits } = fakeService();
    const llm = fakeLlm('{"symbols":["binance:BTCUSDT"]}');
    const multi = { ...input, sources: ['binance', 'coinbase'] as const };
    await runDynamic({ service, llm, sources: SOURCES }, { kind: 'workspace', workspace: '/w' }, multi);
    const ops = commits[0] as Array<{ patch: { groups: any[] } }>;
    expect(ops[0]?.patch.groups.at(-1)?.dynamic.sources).toEqual(['binance', 'coinbase']);
  });

  it('选中的候选把目录名字写进条目', async () => {
    const { service, commits } = fakeService();
    const llm = fakeLlm('{"symbols":["binance:BTCUSDT"]}');
    const named = {
      ...input,
      candidates: [{ ...input.candidates[0]!, name: '比特币' }],
    };
    await runDynamic({ service, llm, sources: SOURCES }, { kind: 'workspace', workspace: '/w' }, named);
    const ops = commits[0] as Array<{ patch: { items: Array<Record<string, unknown>> } }>;
    expect(ops[0]?.patch.items[0]).toMatchObject({
      venue: 'binance',
      ticker: 'BTCUSDT',
      market: 'spot',
      name: '比特币',
    });
  });

  it('模型失败时保留旧 items,把 error 写进 group', async () => {
    const existing = {
      ...DOC,
      groups: [dynamicGroup('g-dyn', 'd', 0, input)],
      items: [{ id: 'old', venue: 'binance', ticker: 'ETHUSDT', groupId: 'g-dyn', order: 0, addedAt: 1 }],
    };
    const { service, commits } = fakeService(existing);
    const llm: LlmLike = { ...fakeLlm(''), stream: () => (async function* () { throw new Error('upstream down'); })() };
    await expect(runDynamic({ service, llm, sources: SOURCES }, { kind: 'workspace', workspace: '/w' }, input, 'g-dyn'))
      .rejects.toThrow('upstream down');
    const ops = commits[0] as Array<{ patch: { groups: any[] } }>;
    expect(ops[0]?.patch.groups[0]?.dynamic.lastStatus).toBe('error');
    expect(ops[0]?.patch.groups[0]?.dynamic.lastError).toContain('upstream down');
  });
});

describe('辅助', () => {
  it('replaceGroupItems 只替换目标组', () => {
    const doc = {
      ...DOC,
      groups: [...DOC.groups, { id: 'g2', name: 'B', parentId: null, order: 1 }],
      items: [
        { id: 'a', venue: 'binance', ticker: 'BTCUSDT', groupId: 'g-default', order: 0, addedAt: 1 },
        { id: 'b', venue: 'binance', ticker: 'ETHUSDT', groupId: 'g2', order: 0, addedAt: 1 },
      ],
    };
    const next = replaceGroupItems(doc, 'g2', [{ venue: 'binance', ticker: 'SOLUSDT' }], 10);
    expect(next.find((item) => item.id === 'a')).toBeDefined();
    expect(next.find((item) => item.groupId === 'g2')).toMatchObject({
      venue: 'binance',
      ticker: 'SOLUSDT',
      origin: 'dynamic',
    });
  });

  it('replaceGroupItems 用候选带的 market 与 name', () => {
    const doc = {
      ...DOC,
      groups: [...DOC.groups, { id: 'g2', name: 'B', parentId: null, order: 1 }],
      items: [],
    };
    const next = replaceGroupItems(
      doc,
      'g2',
      [{ venue: 'eastmoney', ticker: '600519', market: 'spot', name: '贵州茅台' }],
      10,
    );
    expect(next.find((item) => item.groupId === 'g2')).toMatchObject({
      venue: 'eastmoney',
      ticker: '600519',
      market: 'spot',
      name: '贵州茅台',
    });
  });

  it('dynamicGroupId 每次都不同', () => {
    expect(dynamicGroupId(1)).not.toBe(dynamicGroupId(1));
  });

  it('listModels 按 provider 聚合,单个 provider 失败不影响其它', async () => {
    const llm: LlmLike = {
      listProviders: () => [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }],
      listModels: async (provider) => provider === 'a'
        ? [{ id: 'm1', name: 'M1' }]
        : (() => { throw new Error('no key'); })(),
      stream: () => (async function* () {})(),
    };
    const models = await listModels(llm);
    expect(models).toEqual([{ provider: 'a', id: 'm1', name: 'M1' }]);
  });
});


interface Captured { status: number; body: unknown }
function response(): { res: dynamicRoute.DynamicResponseLike; captured: Captured } {
  const captured: Captured = { status: 0, body: undefined };
  const res: dynamicRoute.DynamicResponseLike = {
    statusCode: 0,
    setHeader: () => undefined,
    end: (body?: string) => {
      captured.status = res.statusCode;
      captured.body = body === undefined ? undefined : JSON.parse(body);
    },
  };
  return { res, captured };
}

function bodyRequest(body: unknown, path = '/dsh-invest-watchlist/dynamic/create', headers: Record<string, string> = { 'x-dsh-invest-session': 's' }): dynamicRoute.DynamicRequestLike {
  const text = JSON.stringify(body);
  return {
    url: `http://127.0.0.1:3099${path}`,
    method: 'POST',
    socket: { remoteAddress: '127.0.0.1' },
    headers,
    on(event: string, listener: (...args: unknown[]) => void) {
      if (event === 'data') queueMicrotask(() => listener(new TextEncoder().encode(text)));
      if (event === 'end') queueMicrotask(() => listener());
      return this;
    },
  };
}

describe('动态路由', () => {
  it('非本机拒绝;未知路径不处理', async () => {
    let res = response();
    expect(await dynamicRoute.handleDynamicRoute({
      url: '/dsh-invest-watchlist/dynamic/models', method: 'GET', socket: { remoteAddress: '10.0.0.1' },
    }, res.res, { service: fakeService().service, llm: fakeLlm('{}'), sources: SOURCES })).toBe(true);
    expect(res.captured.status).toBe(403);

    res = response();
    expect(await dynamicRoute.handleDynamicRoute({
      url: '/dsh-invest/other', method: 'GET', socket: { remoteAddress: '127.0.0.1' },
    }, res.res, { service: fakeService().service, llm: fakeLlm('{}'), sources: SOURCES })).toBe(false);
  });

  it('sources 只返回 dynamicScreen 的源,并带展示元数据', async () => {
    const res = response();
    await dynamicRoute.handleDynamicRoute(
      { url: '/dsh-invest-watchlist/dynamic/sources', method: 'GET', socket: { remoteAddress: '127.0.0.1' } },
      res.res,
      { service: fakeService().service, llm: fakeLlm('{}'), sources: SOURCES },
    );
    expect(res.captured.status).toBe(200);
    expect(res.captured.body).toEqual({ sources: [
      { id: 'binance', label: { zh: '币安', en: 'Binance' } },
      { id: 'coinbase', label: { zh: 'Coinbase', en: 'Coinbase' } },
    ] });
  });

  it('models 返回模型与默认项', async () => {
    const res = response();
    await dynamicRoute.handleDynamicRoute(
      { url: '/dsh-invest-watchlist/dynamic/models', method: 'GET', socket: { remoteAddress: '127.0.0.1' } },
      res.res,
      { service: fakeService().service, llm: fakeLlm('{}'), sources: SOURCES, defaultModel: { provider: 'deepseek-account', model: 'deepseek-flash' } },
    );
    expect(res.captured.status).toBe(200);
    expect(res.captured.body).toMatchObject({ default: { provider: 'deepseek-account', id: 'deepseek-flash' } });
  });

  it('create 需要会话;缺会话给 400', async () => {
    const res = response();
    await dynamicRoute.handleDynamicRoute(bodyRequest(input, '/dsh-invest-watchlist/dynamic/create', {}), res.res, {
      service: fakeService().service, llm: fakeLlm('{"symbols":[]}'), sources: SOURCES,
      sessions: { get: () => undefined },
    });
    expect(res.captured.status).toBe(400);
    expect(res.captured.body).toMatchObject({ code: 'bad-scope' });
  });

  it('candidates 由 host 构建并返回每个源的读数', async () => {
    const catalog = fakeCatalog({ binance: [{ ticker: 'BTCUSDT', market: 'spot' }] });
    const res = response();
    await dynamicRoute.handleDynamicRoute(
      bodyRequest({ sources: ['binance'] }, '/dsh-invest-watchlist/dynamic/candidates'),
      res.res,
      {
        service: fakeService().service,
        llm: fakeLlm('{}'),
        sources: SOURCES,
        catalog: () => catalog,
        quoteBatch: () => true,
        sessions: { get: () => ({ header: { cwd: '/w' } }) },
      },
    );
    expect(res.captured.status).toBe(200);
    expect(res.captured.body).toMatchObject({
      warming: false,
      sources: [{ id: 'binance', rows: 1, quoted: 1, truncated: false }],
    });
    expect((res.captured.body as { candidates: unknown[] }).candidates).toHaveLength(1);
  });

  it('candidates 缺 sources 时拒绝', async () => {
    const res = response();
    await dynamicRoute.handleDynamicRoute(
      bodyRequest({}, '/dsh-invest-watchlist/dynamic/candidates'),
      res.res,
      {
        service: fakeService().service,
        llm: fakeLlm('{}'),
        sources: SOURCES,
        sessions: { get: () => ({ header: { cwd: '/w' } }) },
      },
    );
    expect(res.captured.status).toBe(400);
    expect(res.captured.body).toMatchObject({ code: 'bad-args' });
  });

  it('create 用 session cwd 写入并返回 groupId', async () => {
    const { service, commits } = fakeService();
    const res = response();
    await dynamicRoute.handleDynamicRoute(
      bodyRequest(input),
      res.res,
      {
        service,
        llm: fakeLlm('{"symbols":["BTCUSDT"]}'),
        sources: SOURCES,
        sessions: { get: () => ({ header: { cwd: '/w' } }) },
      },
    );
    expect(res.captured.status).toBe(200);
    expect(res.captured.body).toMatchObject({ groupId: expect.stringMatching(/^g-dyn-/) });
    expect(commits).toHaveLength(1);
  });

  it('缺 sources 时拒绝,不替用户挑一个默认源', async () => {
    const res = response();
    const { sources: _omit, ...withoutSources } = input;
    await dynamicRoute.handleDynamicRoute(
      bodyRequest(withoutSources),
      res.res,
      { service: fakeService().service, llm: fakeLlm('{"symbols":[]}'), sources: SOURCES, sessions: { get: () => ({ header: { cwd: '/w' } }) } },
    );
    expect(res.captured.status).toBe(400);
    expect(res.captured.body).toMatchObject({ code: 'bad-args' });
  });

  it('空注册表给可读错误(不是默认一个源)', async () => {
    const res = response();
    await dynamicRoute.handleDynamicRoute(
      bodyRequest(input),
      res.res,
      {
        service: fakeService().service,
        llm: fakeLlm('{"symbols":[]}'),
        sources: { list: () => [] },
        sessions: { get: () => ({ header: { cwd: '/w' } }) },
      },
    );
    expect(res.captured.status).toBe(400);
    expect(res.captured.body).toMatchObject({ code: 'bad-args', message: '没有可用的动态数据源' });
  });

  it('错误 body / 方法 / 无模型', async () => {
    let res = response();
    await dynamicRoute.handleDynamicRoute(bodyRequest({ prompt: 1 }, '/dsh-invest-watchlist/dynamic/create'), res.res, {
      service: fakeService().service, llm: fakeLlm('{}'), sources: SOURCES, sessions: { get: () => ({ header: { cwd: '/w' } }) },
    });
    expect(res.captured.status).toBe(400);

    res = response();
    await dynamicRoute.handleDynamicRoute(
      { url: '/dsh-invest-watchlist/dynamic/create', method: 'GET', socket: { remoteAddress: '127.0.0.1' } },
      res.res, { service: fakeService().service, llm: fakeLlm('{}'), sources: SOURCES },
    );
    expect(res.captured.status).toBe(405);

    res = response();
    await dynamicRoute.handleDynamicRoute(
      { url: '/dsh-invest-watchlist/dynamic/models', method: 'GET', socket: { remoteAddress: '127.0.0.1' } },
      res.res, { service: fakeService().service, llm: undefined, sources: SOURCES },
    );
    expect(res.captured.body).toMatchObject({ models: [] });
  });
});
