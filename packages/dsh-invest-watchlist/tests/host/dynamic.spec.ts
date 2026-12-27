/**
 * 动态分组 host 半：问句 → SQL → 自选。
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { instrumentRefKey } from 'dsh-invest/identity';
import { DynamicTracker, nextRun } from '../../src/host/tracking.ts';
import { apply } from '../../src/index.ts';
import { SCREEN_ENGINE } from '../../src/shared/screener.ts';
import { executeScreen } from '../../src/host/screener.ts';
import type { InvestOutboxService } from 'dsh-invest';
import { describe, expect, it, vi } from 'vitest';
import {
  dynamicGroupId,
  listModels,
  replaceGroupItems,
  runDynamic,
  type CatalogLike,
  type CatalogScreenRowLike,
  type DynamicRunInput,
  type LlmLike,
} from '../../src/host/dynamic.ts';
import * as dynamicRoute from '../../src/host/dynamic.ts';
import { createDynamicActions } from '../../src/host/dynamic-actions.ts';
import type { WebLike } from '../../src/host/web-tools.ts';
import type { WatchlistDocument, WatchlistHostService } from 'dsh-invest/client/service';

const DOC: WatchlistDocument = {
  schemaVersion: 3,
  revision: 3,
  createdAt: 1,
  updatedAt: 1,
  groups: [{ id: 'g-default', name: '自选', parentId: null, order: 0 }],
  items: [],
};

const SQL = 'SELECT * FROM screen_instrument ORDER BY turnover DESC LIMIT 2';

const input: DynamicRunInput = {
  name: '成交额前二',
  prompt: '成交额前 2 的标的',
  provider: 'deepseek-account',
  model: 'deepseek-flash',
};

const ROWS: readonly CatalogScreenRowLike[] = [
  { venue: 'binance', ticker: 'BTCUSDT', market: 'spot', name: 'Bitcoin' },
  { venue: 'binance', ticker: 'ETHUSDT', market: 'spot', name: 'Ethereum' },
];

function reply(sql = SQL, name = '成交额前二'): string {
  return JSON.stringify({ name, sql, reason: '按成交额排序' });
}

function fakeLlm(replies: readonly string[]): { llm: LlmLike; calls: unknown[] } {
  const calls: unknown[] = [];
  let index = 0;
  const llm: LlmLike = {
    listProviders: () => [{ id: 'deepseek-account', name: 'DeepSeek' }],
    listModels: async () => [{ provider: 'deepseek-account', id: 'deepseek-flash', name: 'Flash' }],
    stream: (options) => {
      calls.push(options);
      const text = replies[Math.min(index, replies.length - 1)] ?? '';
      index += 1;
      return (async function* () {
        yield { type: 'text-delta', text };
        yield { type: 'finish', reason: { kind: 'stop' } };
      })();
    },
  };
  return { llm, calls };
}

function fakeService(document: WatchlistDocument = DOC) {
  const commits: unknown[] = [];
  let current = document;
  const service = {
    get: vi.fn(async () => ({ ok: true as const, document: current, source: 'file' as const })),
    commit: vi.fn(async (_scope, ops: unknown) => {
      commits.push(ops);
      for (const op of ops as Array<{ kind: string; patch?: Partial<WatchlistDocument> }>) {
        if (op.kind === 'patch' && op.patch !== undefined) current = { ...current, ...op.patch };
      }
      current = { ...current, revision: current.revision + 1 };
      return { ok: true as const, document: current };
    }),
  };
  return { service: service as unknown as WatchlistHostService, commits, current: () => current };
}

function fakeCatalog(rows: readonly CatalogScreenRowLike[] = ROWS): CatalogLike & {
  screen: ReturnType<typeof vi.fn>;
} {
  return {
    slots: () => [
      {
        id: 'binance:spot',
        venue: 'binance',
        market: 'spot',
        title: { zh: 'Binance · 现货', en: 'Binance · Spot' },
        assetClass: 'crypto',
        rows: 10,
      },
      {
        id: 'tencent:stock',
        venue: 'tencent',
        market: 'stock',
        title: { zh: '腾讯行情 · A股', en: 'Tencent · A-shares' },
        assetClass: 'equity',
        rows: 5_582,
      },
    ],
    screen: vi.fn((_sql: string, limit: number) => ({
      rows: rows.slice(0, limit),
      truncated: rows.length > limit,
    })),
  };
}

describe('多条件选股', () => {
  const definition = {
    slot: 'binance:spot', rules: [
      { field: 'change_pct', operator: '>=', value: -2.5 },
      { field: 'price', operator: '<', value: 120 },
    ],
    sort: 'volume', order: 'desc', limit: 1,
  };
  it('不配置模型也能保存、刷新，目录缺失时保留之前的成员与定义', async () => {
    const { service, current } = fakeService();
    const catalog = fakeCatalog();
    const scope = { kind: 'global' } as const;
    const request = { ...SCREEN_ENGINE, prompt: JSON.stringify(definition), name: '筛选' };
    const { groupId } = await runDynamic({ service, catalog: () => catalog }, scope, request);
    expect(catalog.screen).toHaveBeenCalledWith(expect.stringContaining(
      'change_pct >= -2.5 AND price < 120 AND volume IS NOT NULL ORDER BY volume DESC, ticker ASC LIMIT 1'), 1);
    expect(current().items.map((item) => item.ticker)).toEqual(['BTCUSDT']);
    await dynamicRoute.refreshDynamic({ service, catalog: () => fakeCatalog([ROWS[1]!]) }, scope, { groupId });
    expect(current().items.map((item) => item.ticker)).toEqual(['ETHUSDT']);
    await expect(runDynamic({ service, catalog: () => catalog }, scope, {
      ...request, prompt: JSON.stringify({ ...definition, slot: 'absent' }),
    }, groupId)).rejects.toThrow();
    expect(current().items.map((item) => item.ticker)).toEqual(['ETHUSDT']);
    expect(current().groups.find((g) => g.id === groupId)?.dynamic?.prompt).toBe(request.prompt);
  });
  it('真实 SQLite 过滤条件取交集，排除缺值、其他市场和退市项，同分按代码稳定排序', () => {
    const db = new DatabaseSync(':memory:');
    try {
      db.exec(`CREATE TABLE screen_instrument (venue, market, ticker, status, price, change_pct, volume);
        INSERT INTO screen_instrument VALUES
          ('binance','spot','A',NULL,100,1,50),
          ('binance','spot','B',NULL,100,-2.5,100),
          ('binance','spot','C',NULL,100,1,100),
          ('binance','spot','D','delisted',100,1,120),
          ('binance','spot','E',NULL,120,1,130),
          ('binance','spot','F',NULL,100,-3,140),
          ('binance','spot','G',NULL,NULL,1,150),
          ('binance','other','H',NULL,100,1,160),
          ('binance','spot','I',NULL,100,1,NULL)`);
      const result = executeScreen({
        slots: fakeCatalog().slots,
        screen: (sql) => ({ rows: db.prepare(sql).all() as unknown as CatalogScreenRowLike[], truncated: false }),
      }, { ...definition, limit: 10 });
      expect(result.rows.map((r) => r.ticker)).toEqual(['B', 'C', 'A']);
    } finally { db.close(); }
  });

  it('字段、运算符、数值及上限校验均在执行之前完成', () => {
    const catalog = fakeCatalog();
    for (const patch of [
      { rules: [] }, { rules: [{ ...definition.rules[0], field: 'foo' }] },
      { rules: [{ ...definition.rules[0], operator: 'OR' }] },
      { rules: [{ ...definition.rules[0], value: Infinity }] }, { limit: 61 }, { sort: 'bogus' }, { order: 'anything' },
    ]) expect(() => executeScreen(catalog, { ...definition, ...patch })).toThrow();
    expect(catalog.screen).not.toHaveBeenCalled();
  });
});

describe('text2sql 选股', () => {
  it('模型生成 SQL，执行结果落成分组 items', async () => {
    const { service, current } = fakeService();
    const catalog = fakeCatalog();
    const { llm, calls } = fakeLlm([reply()]);
    const result = await runDynamic(
      { service, llm, catalog: () => catalog },
      { kind: 'workspace', workspace: '/w' },
      input,
    );
    expect(calls).toHaveLength(2);
    expect(catalog.screen).toHaveBeenCalledWith(SQL, 2_000);
    const group = result.document.groups.find((one) => one.id === result.groupId);
    expect(group?.dynamic?.sql).toBe(SQL);
    expect(group?.dynamic?.rationale).toBe('按成交额排序');
    expect(group?.name).toBe('成交额前二');
    const items = result.document.items.filter((item) => item.groupId === result.groupId);
    expect(items.map((item) => [item.venue, item.ticker, item.market, item.name])).toEqual([
      ['binance', 'BTCUSDT', 'spot', 'Bitcoin'],
      ['binance', 'ETHUSDT', 'spot', 'Ethereum'],
    ]);
    expect(calls[0]).toMatchObject({ provider: 'deepseek-account', model: 'deepseek-flash' });
    expect(JSON.stringify(calls[0])).toContain('screen_instrument');
    // 系统提示里带上了目录里的市场，模型才知道 venue/market 怎么映射。
    expect(JSON.stringify(calls[0])).toContain('binance | spot');
    expect(current().groups).toHaveLength(2);
  });

  it('运行结果回给模型复核，复核可以修正 SQL', async () => {
    const { service } = fakeService();
    const catalog = fakeCatalog();
    const correctedSql = 'SELECT * FROM screen_instrument LIMIT 1';
    const { llm, calls } = fakeLlm([
      reply(),
      JSON.stringify({ name: '复核名', reason: '复核理由', sql: correctedSql }),
    ]);
    const result = await runDynamic(
      { service, llm, catalog: () => catalog },
      { kind: 'workspace', workspace: '/w' },
      { ...input, name: undefined },
    );
    expect(calls).toHaveLength(2);
    // 第二次调用必须带上执行结果（行数 + 样本行）。
    expect(JSON.stringify(calls[1])).toContain('rowCount');
    expect(JSON.stringify(calls[1])).toContain('BTCUSDT');
    const group = result.document.groups.find((one) => one.id === result.groupId);
    expect(group?.dynamic?.sql).toBe(correctedSql);
    expect(group?.name).toBe('复核名');
    expect(catalog.screen).toHaveBeenLastCalledWith(correctedSql, 2_000);
  });

  it('结果超长时落 CSV，模型拿路径与行数', async () => {
    const rows = Array.from({ length: 60 }, (_, index) => ({
      venue: 'binance',
      ticker: `T${String(index)}`,
      market: 'spot',
      name: `标的 ${String(index)}`,
    }));
    const { service } = fakeService();
    const catalog = fakeCatalog(rows);
    const { llm, calls } = fakeLlm([reply(), JSON.stringify({ name: '长结果', reason: '完整结果已落盘' })]);
    const result = await runDynamic(
      { service, llm, catalog: () => catalog },
      { kind: 'workspace', workspace: '/w' },
      input,
      undefined,
      { persistResult: true },
    );
    const csvPath = result.outcome?.csvPath;
    expect(csvPath).toBeDefined();
    expect(result.outcome?.rowCount).toBe(60);
    expect(JSON.stringify(calls[1])).toContain('csvPath');
    const csv = await readFile(csvPath!, 'utf8');
    const lines = csv.trimEnd().split('\n');
    expect(lines).toHaveLength(61);
    expect(lines[0]).toContain('venue,market,ticker');
    expect(lines[1]).toContain('binance,spot,T0');
    await rm(csvPath!, { force: true });
  });

  it('模型返回 refresh=prompt 时随分组保存', async () => {
    const { service } = fakeService();
    const catalog = fakeCatalog();
    const { llm } = fakeLlm([
      JSON.stringify({ name: '网页名单', sql: SQL, refresh: 'prompt', reason: '名单会过期' }),
      JSON.stringify({ name: '网页名单', refresh: 'prompt', reason: '确认' }),
    ]);
    const result = await runDynamic(
      { service, llm, catalog: () => catalog },
      { kind: 'workspace', workspace: '/w' },
      input,
    );
    const group = result.document.groups.find((one) => one.id === result.groupId);
    expect(group?.dynamic?.refreshMode).toBe('prompt');
  });

  it('refreshMode=sql 时刷新直接重跑已存的 SQL，不再调用模型', async () => {
    const { service } = fakeService();
    const catalog = fakeCatalog();
    const { llm, calls } = fakeLlm([
      reply(),
      JSON.stringify({ name: '成交额前二', reason: '结果正确' }),
    ]);
    const first = await runDynamic(
      { service, llm, catalog: () => catalog },
      { kind: 'workspace', workspace: '/w' },
      input,
    );
    expect(first.document.groups.find((one) => one.id === first.groupId)?.dynamic?.refreshMode).toBe('sql');
    const second = await runDynamic(
      { service, llm, catalog: () => catalog },
      { kind: 'workspace', workspace: '/w' },
      { ...input, name: undefined, groupId: first.groupId },
      first.groupId,
    );
    expect(calls).toHaveLength(2);
    expect(catalog.screen).toHaveBeenCalledTimes(2);
    const group = second.document.groups.find((one) => one.id === first.groupId);
    expect(group?.dynamic?.sql).toBe(SQL);
    expect(group?.dynamic?.prompt).toBe(input.prompt);
    expect(group?.dynamic?.refreshMode).toBe('sql');
  });

  it('refreshMode=prompt 时刷新按问句重新生成 SQL', async () => {
    const { service } = fakeService();
    const catalog = fakeCatalog();
    const regenerated = 'SELECT * FROM screen_instrument LIMIT 1';
    const { llm, calls } = fakeLlm([
      reply(),
      JSON.stringify({ name: '成交额前二', refresh: 'prompt', reason: '结果正确' }),
      reply(regenerated, '重写后的分组'),
      JSON.stringify({ name: '重写后的分组', refresh: 'prompt', reason: '已重写' }),
    ]);
    const first = await runDynamic(
      { service, llm, catalog: () => catalog },
      { kind: 'workspace', workspace: '/w' },
      input,
    );
    expect(first.document.groups.find((one) => one.id === first.groupId)?.dynamic?.refreshMode).toBe('prompt');
    const second = await runDynamic(
      { service, llm, catalog: () => catalog },
      { kind: 'workspace', workspace: '/w' },
      { ...input, name: undefined, groupId: first.groupId },
      first.groupId,
    );
    expect(calls).toHaveLength(4);
    const group = second.document.groups.find((one) => one.id === first.groupId);
    expect(group?.dynamic?.sql).toBe(regenerated);
    expect(group?.dynamic?.refreshMode).toBe('prompt');
  });

  it('问句变了会重新生成 SQL', async () => {
    const { service } = fakeService();
    const catalog = fakeCatalog();
    const { llm, calls } = fakeLlm([reply(), reply('SELECT * FROM screen_instrument LIMIT 1', '新条件')]);
    const first = await runDynamic(
      { service, llm, catalog: () => catalog },
      { kind: 'workspace', workspace: '/w' },
      input,
    );
    const second = await runDynamic(
      { service, llm, catalog: () => catalog },
      { kind: 'workspace', workspace: '/w' },
      { ...input, prompt: '换一个问句', groupId: first.groupId },
      first.groupId,
    );
    expect(calls).toHaveLength(4);
    const group = second.document.groups.find((one) => one.id === first.groupId);
    expect(group?.dynamic?.sql).toBe('SELECT * FROM screen_instrument LIMIT 1');
  });

  it('SQL 执行失败时把错误交回模型重写一次', async () => {
    const { service } = fakeService();
    const catalog = fakeCatalog();
    catalog.screen
      .mockImplementationOnce(() => { throw new Error('no such column: volume24h'); })
      .mockReturnValue({ rows: ROWS, truncated: false });
    const { llm, calls } = fakeLlm([
      reply('SELECT volume24h FROM screen_instrument'),
      reply(),
    ]);
    const result = await runDynamic(
      { service, llm, catalog: () => catalog },
      { kind: 'workspace', workspace: '/w' },
      input,
    );
    expect(calls).toHaveLength(3);
    expect(JSON.stringify(calls[1])).toContain('no such column: volume24h');
    expect(result.document.groups.find((one) => one.id === result.groupId)?.dynamic?.sql).toBe(SQL);
  });

  it('SQL 执行两次都失败时不写新分组', async () => {
    const { service } = fakeService();
    const catalog = fakeCatalog();
    catalog.screen.mockImplementation(() => { throw new Error('boom'); });
    const { llm } = fakeLlm([reply(), reply()]);
    await expect(runDynamic(
      { service, llm, catalog: () => catalog },
      { kind: 'workspace', workspace: '/w' },
      input,
    )).rejects.toThrow('模型给出的 SQL 无法执行');
    expect(service.commit).not.toHaveBeenCalled();
  });

  it('空结果也是成功：分组写入 0 条并保留 SQL', async () => {
    const { service } = fakeService();
    const catalog = fakeCatalog([]);
    const { llm } = fakeLlm([reply()]);
    const result = await runDynamic(
      { service, llm, catalog: () => catalog },
      { kind: 'workspace', workspace: '/w' },
      input,
    );
    const group = result.document.groups.find((one) => one.id === result.groupId);
    expect(group?.dynamic?.lastStatus).toBe('ok');
    expect(group?.dynamic?.sql).toBe(SQL);
    expect(result.document.items.filter((item) => item.groupId === result.groupId)).toEqual([]);
  });

  it('已有分组失败时写回 error 状态', async () => {
    const { service, commits } = fakeService();
    const catalog = fakeCatalog();
    const { llm } = fakeLlm([reply()]);
    const first = await runDynamic(
      { service, llm, catalog: () => catalog },
      { kind: 'workspace', workspace: '/w' },
      input,
    );
    catalog.screen.mockImplementation(() => { throw new Error('catalog broke'); });
    const { llm: broken } = fakeLlm(['not json']);
    await expect(runDynamic(
      { service, llm: broken, catalog: () => catalog },
      { kind: 'workspace', workspace: '/w' },
      { ...input, prompt: '换问句', groupId: first.groupId },
      first.groupId,
    )).rejects.toThrow();
    const patch = commits.at(-1) as Array<{ patch: { groups: WatchlistDocument['groups'] } }>;
    const group = patch[0]?.patch.groups.find((one) => one.id === first.groupId);
    expect(group?.dynamic?.lastStatus).toBe('error');
    expect(group?.dynamic?.lastError).toContain('模型没有返回 JSON');
  });

  it('模型没有给出 SQL 时报可读错误', async () => {
    const { service } = fakeService();
    const { llm } = fakeLlm(['{}']);
    await expect(runDynamic(
      { service, llm, catalog: () => fakeCatalog() },
      { kind: 'workspace', workspace: '/w' },
      input,
    )).rejects.toThrow('模型没有返回 SQL');
  });
});

describe('动态分组的其它入口', () => {
  it('replaceGroupItems 只替换目标分组并保持 SQL 顺序', () => {
    const items = replaceGroupItems(DOC, 'g-dyn', [
      { venue: 'binance', ticker: 'A', market: 'spot' },
      { venue: 'tencent', ticker: 'B', name: ' 标的 B ' },
    ], 10);
    expect(items.map((item) => [item.groupId, item.venue, item.ticker, item.order, item.name])).toEqual([
      ['g-dyn', 'binance', 'A', 0, undefined],
      ['g-dyn', 'tencent', 'B', 1, '标的 B'],
    ]);
  });

  it('dynamicGroupId 每次不同', () => {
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

describe('动态跟踪', () => {
  const scope = { kind: 'global' } as const;
  const prefs = { frequency: 'weekdays', time: '15:10', notify: true } as const;
  const at = (date: number, hour = 12) => new Date(2026, 0, date, hour).getTime();

  it('持续入选保留首次时间、备注、标签和置顶，同毫秒跨组新成员不撞 id', () => {
    const items = replaceGroupItems(DOC, 'g', ROWS, 10);
    const document = { ...DOC, items: items.map((item) => ({ ...item, pinned: true, tags: ['tag'], note: 'note' })) };
    const next = replaceGroupItems(document, 'g', [...ROWS].reverse(), 20);
    expect(next[0]).toMatchObject({ ...document.items[1], order: 0 });
    expect(replaceGroupItems(document, 'other', ROWS, 10)[2]?.id).not.toBe(items[0]?.id);
  });

  it('只记录成功提交，价格按入选时锁定，离组封存，重入重算，变化通知不受排序影响', async () => {
    const { service } = fakeService();
    const push = vi.fn();
    let price = 110;
    service.getQuotes = vi.fn(async () => ({
      ok: true, quotes: ROWS.map((row) => ({ key: instrumentRefKey(row), price })),
    })) as unknown as WatchlistHostService['getQuotes'];
    const tracker = new DynamicTracker({ file: ':memory:', service, warn: vi.fn(),
      outbox: () => ({ push } as unknown as InvestOutboxService) });
    const now = vi.spyOn(Date, 'now').mockReturnValue(at(1));
    try {
      const deps = { service, tracker, llm: fakeLlm([reply()]).llm,
        catalog: () => fakeCatalog(ROWS.map((row) => ({ ...row, price: 100 }))) };
      const { groupId } = await runDynamic(deps, scope, input);
      const refresh = (rows: readonly CatalogScreenRowLike[]) => dynamicRoute.refreshDynamic(
        { ...deps, catalog: () => fakeCatalog(rows) }, scope, { groupId });
      const start = await tracker.snapshot(scope, groupId, 0, prefs);
      expect(start.current[0]?.changePct).toBeCloseTo(10);
      expect(start.current[0]?.days).toBe(1);
      await refresh([...ROWS].reverse());
      now.mockReturnValue(at(2));
      await refresh(ROWS);
      await refresh(ROWS);
      expect(push).not.toHaveBeenCalled();
      expect((await tracker.snapshot(scope, groupId)).current[0]?.days).toBe(2);
      const failed = vi.spyOn(service, 'commit').mockResolvedValueOnce({ ok: false, code: 'invalid', message: 'fail' });
      await expect(refresh([])).rejects.toThrow('fail');
      expect((await tracker.snapshot(scope, groupId)).history).toHaveLength(0);
      expect(failed).toHaveBeenCalled();
      expect(push).not.toHaveBeenCalled();
      now.mockReturnValue(at(3));
      await refresh([ROWS[1]!]);
      expect(push).toHaveBeenCalledTimes(1);
      expect(push.mock.calls[0]?.[0].body).toContain('Bitcoin');
      price = 120;
      await refresh(ROWS);
      const result = await tracker.snapshot(scope, groupId);
      expect(result.history).toHaveLength(1);
      expect(result.history[0]).toMatchObject({ days: 2, enteredAt: at(1), exitedAt: at(3), entryPrice: 100, price: 110 });
      expect(result.current[0]).toMatchObject({ days: 1, entryPrice: 120, changePct: 0 });
      expect(result.current[1]?.changePct).toBeCloseTo(20);
      expect(push).toHaveBeenCalledTimes(2);
      await tracker.snapshot(scope, groupId, 0, { ...prefs, notify: false });
      await refresh([]);
      expect(push).toHaveBeenCalledTimes(2);
      expect((await tracker.snapshot(scope, groupId)).history).toHaveLength(3);
    } finally {
      now.mockRestore();
      tracker.close();
    }
  });

  it('报价不可用不补造收益，跟踪路由校验排期并隔离作用域', async () => {
    const { service } = fakeService();
    const tracker = new DynamicTracker({ file: ':memory:', service, outbox: () => undefined, warn: vi.fn() });
    const deps = { tracker, service, catalog: () => fakeCatalog(), llm: fakeLlm([reply()]).llm };
    try {
      const { groupId } = await runDynamic(deps, scope, input);
      const request = async (settings: unknown) => {
        const res = response();
        await dynamicRoute.handleDynamicRoute(bodyRequest({ groupId, settings },
          '/dsh-invest-watchlist/dynamic/tracking?scope=global'), res.res, deps);
        return res.captured;
      };
      expect((await request({ ...prefs, time: '25:00' })).status).toBe(400);
      const result = await request(prefs);
      expect(result).toMatchObject({ status: 200, body: { settings: prefs } });
      const other = await tracker.snapshot({ kind: 'workspace', workspace: '/elsewhere' }, groupId);
      expect(other.settings.frequency).toBe('off');
      expect((await tracker.snapshot(scope, groupId)).current[0]?.changePct).toBeUndefined();
    } finally { tracker.close(); }
  });

  it('宿主按保存时间独立刷新并送到消息中心，卸载后停止', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'watchlist-timer-'));
    const { service, current } = fakeService();
    const { groupId } = await runDynamic({ service, catalog: () => fakeCatalog(), llm: fakeLlm([reply()]).llm }, scope, input);
    const push = vi.fn();
    const catalog = fakeCatalog([ROWS[0]!]);
    const routes: Array<{ handler: (req: dynamicRoute.DynamicRequestLike, res: dynamicRoute.DynamicResponseLike) => Promise<boolean> }> = [];
    const services: Record<string, unknown> = {
      webServer: { register: (route: typeof routes[number]) => { routes.push(route); } },
      investWatchlists: service, invest: { homeDir: dir }, investOutbox: { push },
      investMarket: { catalog: () => catalog }, llm: fakeLlm([reply()]).llm, agentDefaultModel: {}, sessions: {},
    };
    const disposers: Array<() => void> = [];
    const collect = (off: void | (() => void)) => { if (off) disposers.push(off); };
    const dispose = () => { for (const off of disposers.splice(0).reverse()) off(); };
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date(2026, 0, 2, 15, 9, 30));
    try {
      apply({
        effect(fn) { collect(fn()); },
        inject(deps, fn) {
          if (deps.every((key) => services[key])) collect(fn({ get: (name) => services[name] }));
        },
      });
      const result = response();
      await routes[0]!.handler(bodyRequest({ groupId, settings: prefs },
        '/dsh-invest-watchlist/dynamic/tracking?scope=global'), result.res);
      expect(result.captured.status).toBe(200);
      await vi.advanceTimersByTimeAsync(30_000);
      expect(current().items.map((item) => item.ticker)).toEqual(['BTCUSDT']);
      expect(push).toHaveBeenCalledOnce();
      dispose();
      await vi.advanceTimersByTimeAsync(4 * 86_400_000);
      expect(catalog.screen).toHaveBeenCalledOnce();
    } finally {
      dispose();
      vi.useRealTimers();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('工作日跳过周末，重启补跑一次，不重复领取，关停或删除后不再跑', async () => {
    const friday = at(2, 17);
    expect(nextRun(prefs, friday)).toBe(new Date(2026, 0, 5, 15, 10).getTime());
    const dir = await mkdtemp(join(tmpdir(), 'watchlist-tracking-'));
    const { service, current } = fakeService();
    const { groupId } = await runDynamic({ service, catalog: () => fakeCatalog(), llm: fakeLlm([reply()]).llm }, scope, input);
    const options = { file: join(dir, 'schedule.sqlite'), service, warn: vi.fn(), outbox: () => undefined };
    let tracker = new DynamicTracker(options);
    const refresh = vi.fn(async () => {});
    try {
      const scheduled = await tracker.snapshot(scope, groupId, 0, prefs);
      tracker.close();
      tracker = new DynamicTracker(options);
      const due = scheduled.nextAt! + 7 * 86_400_000;
      await tracker.tick(refresh, scheduled.nextAt! - 1);
      expect(refresh).not.toHaveBeenCalled();
      await Promise.all([tracker.tick(refresh, due), tracker.tick(refresh, due)]);
      await tracker.tick(refresh, due);
      expect(refresh).toHaveBeenCalledExactlyOnceWith(scope, groupId);
      await tracker.snapshot(scope, groupId, 0, { ...prefs, frequency: 'off' });
      await tracker.tick(refresh, due + 86_400_000);
      await tracker.snapshot(scope, groupId, 0, prefs);
      await service.commit(scope, [{ kind: 'patch', patch: { groups: [] } }], current().revision);
      await tracker.tick(refresh, due);
      expect(refresh).toHaveBeenCalledTimes(1);
    } finally {
      tracker.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('动态路由', () => {
  it('非本机拒绝;未知路径不处理', async () => {
    let res = response();
    expect(await dynamicRoute.handleDynamicRoute({
      url: '/dsh-invest-watchlist/dynamic/models', method: 'GET', socket: { remoteAddress: '10.0.0.1' },
    }, res.res, { service: fakeService().service })).toBe(true);
    expect(res.captured.status).toBe(403);

    res = response();
    expect(await dynamicRoute.handleDynamicRoute({
      url: '/dsh-invest/other', method: 'GET', socket: { remoteAddress: '127.0.0.1' },
    }, res.res, { service: fakeService().service })).toBe(false);
  });

  it('sources/candidates 路由已经删除', async () => {
    for (const path of ['/dynamic/sources', '/dynamic/candidates']) {
      const res = response();
      await dynamicRoute.handleDynamicRoute({
        url: `/dsh-invest-watchlist${path}`, method: 'GET', socket: { remoteAddress: '127.0.0.1' },
      }, res.res, { service: fakeService().service });
      expect(res.captured.status).toBe(404);
    }
  });

  it('models 返回模型与默认项', async () => {
    const res = response();
    const { llm } = fakeLlm([reply()]);
    await dynamicRoute.handleDynamicRoute(
      { url: '/dsh-invest-watchlist/dynamic/models', method: 'GET', socket: { remoteAddress: '127.0.0.1' } },
      res.res,
      { service: fakeService().service, llm, defaultModel: { provider: 'deepseek-account', model: 'deepseek-flash' } },
    );
    expect(res.captured.status).toBe(200);
    expect(res.captured.body).toMatchObject({ default: { provider: 'deepseek-account', id: 'deepseek-flash' } });
  });

  it('create 需要会话;缺会话给 400', async () => {
    const res = response();
    await dynamicRoute.handleDynamicRoute(bodyRequest(input, '/dsh-invest-watchlist/dynamic/create', {}), res.res, {
      service: fakeService().service, sessions: { get: () => undefined },
    });
    expect(res.captured.status).toBe(400);
    expect(res.captured.body).toMatchObject({ code: 'bad-scope' });
  });

  it('create 走会话作用域并返回 groupId', async () => {
    const { service } = fakeService();
    const { llm } = fakeLlm([reply()]);
    const res = response();
    await dynamicRoute.handleDynamicRoute(bodyRequest(input), res.res, {
      service,
      llm,
      catalog: () => fakeCatalog(),
      sessions: { get: () => ({ header: { cwd: '/w' } }) },
    });
    expect(res.captured.status).toBe(200);
    expect(typeof (res.captured.body as { groupId?: unknown }).groupId).toBe('string');
  });

  it('非法输入给 400', async () => {
    const res = response();
    await dynamicRoute.handleDynamicRoute(
      bodyRequest({ ...input, prompt: '' }),
      res.res,
      { service: fakeService().service, sessions: { get: () => ({ header: { cwd: '/w' } }) } },
    );
    expect(res.captured.status).toBe(400);
    expect(res.captured.body).toMatchObject({ code: 'bad-args' });
  });
});

describe('watchlist.dynamic 宿主动作', () => {
  it('create 用当前模型建组，run 让模型决定是否重跑已存 SQL', async () => {
    const { service, current } = fakeService();
    const catalog = fakeCatalog();
    const { llm, calls } = fakeLlm([
      reply(),
      JSON.stringify({ name: '动作组', reason: '结果正确' }),
    ]);
    const actions = createDynamicActions({
      deps: { service, llm, catalog: () => catalog },
      defaultModel: () => ({ provider: 'deepseek-account', model: 'deepseek-flash' }),
    });
    const create = actions.find((action) => action.name === 'watchlist.dynamic.create');
    const run = actions.find((action) => action.name === 'watchlist.dynamic.run');
    expect(create).toBeDefined();
    expect(run).toBeDefined();

    const created = await create!.run(
      { prompt: '成交额前 2 的标的', name: '动作组' },
      { cwd: '/w' },
    ) as {
      ok: boolean; groupId: string; name: string; sql: string; rowCount: number;
      truncated: boolean; itemCount: number;
    };
    expect(created).toMatchObject({
      ok: true,
      name: '动作组',
      sql: SQL,
      rowCount: 2,
      truncated: false,
      itemCount: 2,
    });
    expect(calls).toHaveLength(2);
    const group = current().groups.find((one) => one.id === created.groupId);
    expect(group?.dynamic?.prompt).toBe('成交额前 2 的标的');

    const before = calls.length;
    const refreshed = await run!.run({ groupId: created.groupId }, { cwd: '/w' }) as {
      groupId: string; rowCount: number; itemCount: number;
    };
    expect(refreshed).toMatchObject({ groupId: created.groupId, rowCount: 2, itemCount: 2, refreshMode: 'sql' });
    // 模型已在创建时决定只重跑 SQL，刷新不再调用模型。
    expect(calls).toHaveLength(before);
    expect(catalog.screen).toHaveBeenCalledTimes(2);
  });

  it('没有默认模型且未传 provider/model 时拒绝', async () => {
    const { service } = fakeService();
    const catalog = fakeCatalog();
    const { llm } = fakeLlm([reply()]);
    const actions = createDynamicActions({
      deps: { service, llm, catalog: () => catalog },
      defaultModel: () => undefined,
    });
    const create = actions.find((action) => action.name === 'watchlist.dynamic.create')!;
    await expect(create.run({ prompt: '成交额前 2 的标的' }, { cwd: '/w' })).rejects.toMatchObject({
      code: 'bad-args',
    });
  });

  it('run 拒绝非动态分组', async () => {
    const { service } = fakeService();
    const catalog = fakeCatalog();
    const { llm } = fakeLlm([reply()]);
    const actions = createDynamicActions({ deps: { service, llm, catalog: () => catalog } });
    const run = actions.find((action) => action.name === 'watchlist.dynamic.run')!;
    await expect(run.run({ groupId: 'g-default' }, { cwd: '/w' })).rejects.toMatchObject({
      code: 'bad-args',
    });
  });
});

describe('web 工具循环', () => {
  it('先调用 web_search，把结果回填后再生成 SQL', async () => {
    const { service } = fakeService();
    const catalog = fakeCatalog();
    const streamCalls: Array<Record<string, unknown>> = [];
    const llm: LlmLike = {
      listProviders: () => [],
      listModels: async () => [],
      stream: (options) => {
        streamCalls.push(options);
        const index = streamCalls.length;
        return (async function* () {
          if (index === 1) {
            yield {
              type: 'tool-call-delta', index: 0, id: 'call-1', name: 'web_search',
              argumentsDelta: '{"queries":["A股 市盈率"]}',
            };
            yield {
              type: 'block-end', index: 0,
              block: { type: 'tool-call', id: 'call-1', name: 'web_search', arguments: '{"queries":["A股 市盈率"]}' },
            };
            yield { type: 'finish', reason: { kind: 'tool-calls' } };
            return;
          }
          if (index === 2) {
            yield { type: 'text-delta', index: 0, text: reply() };
            yield { type: 'finish', reason: { kind: 'stop' } };
            return;
          }
          yield { type: 'text-delta', index: 0, text: JSON.stringify({ name: '网页辅助', reason: '用网页名单' }) };
          yield { type: 'finish', reason: { kind: 'stop' } };
        })();
      },
    };
    const web: WebLike = {
      search: vi.fn(async () => ({
        content: '低市盈率名单',
        sources: [{ url: 'https://a.test/pe', title: 'PE 榜单', summary: '600519 等' }],
        truncated: false,
      })),
      fetch: vi.fn(),
    };
    const result = await runDynamic(
      { service, llm, catalog: () => catalog, web },
      { kind: 'workspace', workspace: '/w' },
      input,
    );
    expect(web.search).toHaveBeenCalledWith(
      { query: 'A股 市盈率', maxResults: 5, llmProvider: 'deepseek-account' },
      undefined,
    );
    expect(streamCalls).toHaveLength(3);
    const second = streamCalls[1]!;
    expect((second['tools'] as Array<{ name: string }>).map((one) => one.name)).toEqual(['web_search', 'web_fetch']);
    const messages = second['messages'] as Array<{ role: string }>;
    expect(messages.some((message) => message.role === 'tool')).toBe(true);
    expect(JSON.stringify(messages)).toContain('https://a.test/pe');
    const group = result.document.groups.find((one) => one.id === result.groupId);
    expect(group?.dynamic?.sql).toBe(SQL);
  });
});
