import { fixtureEngine } from '../script-fixture.ts';
/**
 * 图表页回测的两条路由。
 *
 * 这里用真的 `createBacktest` 与真的文档存储,只替身行情与引擎:要钉住的正是
 * 「路由写出的输入能被执行体原样读回、结果与报告落在该落的地方」这条链。
 *
 * @module tests/host/backtest/route
 */

import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { createBacktest, type Backtest } from '../../../src/host/backtest/index.ts';
import { commitChartBacktest, readChartBacktest, runChartBacktest, type ChartBacktestDeps } from '../../../src/host/backtest/route.ts';
import type { ChartsStore } from '../../../src/host/charts/index.ts';
import { createDocumentStore } from '../../../src/host/document/store.ts';
import { investDir } from '../../../src/host/paths.ts';
import type { FeedBar, HostFeed } from '../../../src/host/feed/index.ts';
import { createScriptEngineRegistry } from '../../../src/shared/indicator/registry.ts';
import { DEFAULT_CHART_DOCUMENT, type ChartDocument, type Study } from '../../../src/shared/document.ts';
import type { ScriptEngine } from '../../../src/shared/indicator/engine.ts';

const BASE = 1_700_000_000_000;
const STEP = 3_600_000;

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'dsh-invest-chart-backtest-'));
});

const activeBacktests = new Set<Backtest>();
afterEach(async () => {
  for (const backtest of activeBacktests) backtest.close();
  activeBacktests.clear();
  await rm(root, { recursive: true, force: true });
});

/** 20 根固定的小时线。 */
function bars(count = 20): FeedBar[] {
  return Array.from({ length: count }, (_, index) => {
    const open = 100 + index;
    return {
      time: BASE + index * STEP,
      open,
      high: open + 1,
      low: open - 1,
      close: open + 0.5,
      volume: 1_000 + index,
    };
  });
}

const STRATEGY_SOURCE = '//@version=5\nstrategy("S", initial_capital=100000)\nstrategy.entry("L", strategy.long)';
const INDICATOR_SOURCE = '//@version=5\nindicator("I")\nplot(close)';

/** 一份带一条策略指标的图文档。 */
function documentWith(source: string, studyId = 's1'): ChartDocument {
  const study: Study = {
    id: studyId,
    language: 'pine',
    visible: true,
    title: 'S',
    source,
  };
  return {
    ...DEFAULT_CHART_DOCUMENT,
    instrument: { venue: 'BINANCE', ticker: 'BTCUSDT' },
    timeframe: '60',
    studies: [study],
  };
}

/** 造一个只有 `open` 的图库替身;文档已经写进 `store` 指向的文件。 */
function fakeCharts(store: ReturnType<typeof createDocumentStore>): ChartsStore {
  return {
    open: async (slug: string) => (slug === 'main' ? store : undefined),
  } as unknown as ChartsStore;
}

/** 行情替身:把给定的一组 K 线原样返回。 */
function fakeFeed(rows: FeedBar[]): HostFeed {
  return { bars: async () => ({ bars: rows, asOf: BASE }) } as unknown as HostFeed;
}

/** 策略引擎替身:成交与净值都按输入 K 线造。 */
function strategyEngine(): ScriptEngine {
  return fixtureEngine(async (_script, input) => ({
      plots: [],
      strategy: {
        initialCapital: 100_000,
        trades: [{
          entryTime: input[0]!.time,
          entryPrice: input[0]!.open,
          exitTime: input[1]!.time,
          exitPrice: input[1]!.open,
          size: 1,
          profit: 1,
        }],
        equity: input.map((bar, index) => ({ time: bar.time, value: 100_000 + index })),
      },
    }));
}

/** 组装请求级依赖;图文档先写进文件,路由读的是文件里的那份。 */
async function depsOf(options: {
  readonly document?: ChartDocument;
  readonly feed?: HostFeed;
  readonly contractReplay?: Parameters<typeof createBacktest>[0]['contractReplay'];
  readonly engine?: ScriptEngine | false;
} = {}): Promise<ChartBacktestDeps> {
  const document = options.document ?? documentWith(STRATEGY_SOURCE);
  const seeded = createDocumentStore({ file: join(root, '.dsh', 'invest', 'chart.json') });
  const written = await seeded.commit(document, 0);
  expect(written.ok).toBe(true);
  const scriptEngines = createScriptEngineRegistry();
  if (options.engine !== false) scriptEngines.register(options.engine ?? strategyEngine());
  const backtest: Backtest = createBacktest({
    root: investDir(root),
    scriptEngines,
    contractReplay: options.contractReplay,
    now: () => BASE + 10 * STEP,
    documents: async (slug) => {
      const store = createDocumentStore({ file: join(root, '.dsh', 'invest', 'chart.json') });
      return slug === 'main' ? { slug, store } : undefined;
    },
  });
  activeBacktests.add(backtest);
  return {
    charts: async () => fakeCharts(seeded),
    feed: async () => options.feed ?? fakeFeed(bars()),
    workspace: async () => root,
    backtest: () => backtest,
    now: () => BASE + 10 * STEP,
  };
}

/** 读一次运行目录里的文本。 */
async function readRun(name: string, file: string): Promise<string> {
  return readFile(join(investDir(root), 'backtest', name, file), 'utf8');
}

describe('POST /charts/:slug/backtests', () => {
  test('默认模拟的整页 1000 根在请求时就排除当前未收盘的 K 线', async () => {
    const hour = Math.floor((BASE + 10 * STEP) / STEP) * STEP;
    const feed = {
      bars: async (query: { to: number; limit: number }) => {
        expect(query).toMatchObject({ to: hour - 1, limit: 1000 });
        return { bars: bars(1000).map((bar, i) => ({ ...bar, time: hour - (1000 - i) * STEP })) };
      },
    } as unknown as HostFeed;
    const deps = await depsOf({ feed });
    const reply = await runChartBacktest(deps, 'main', { study: 's1', fillMode: 'bars' });
    expect(reply.status).toBe(200);
    expect(JSON.parse(await readRun(String(reply.body.name), 'result.json')).source)
      .toMatchObject({ rows: 1000, from: hour - 1000 * STEP, to: hour - STEP });
  });

  test('永续 K 线模拟只用已收盘行情，保留市场身份，明细记录实际区间', async () => {
    const document = documentWith(STRATEGY_SOURCE);
    document.instrument = { venue: 'binance', market: 'linear-usdt', ticker: 'BTC/USDT:USDT' };
    const deps = await depsOf({ document, contractReplay: async () => { throw new Error('不应读取全仓数据'); } });
    for (const from of [undefined, BASE + STEP]) {
      const reply = await runChartBacktest(deps, 'main', {
        study: 's1', fillMode: 'bars', from, to: from === undefined ? undefined : BASE + 19 * STEP,
      });
      expect(reply).toMatchObject({ status: 200 });
      const name = String(reply.body.name);
      expect(JSON.parse(await readRun(name, 'spec.json'))).toMatchObject({ series: document.instrument, fillMode: 'bars' });
      expect((await readChartBacktest(deps, 'main', name)).body).toMatchObject({
        from: from ?? BASE, to: BASE + STEP * 9,
      });
    }
  });

  test('逐笔全仓必须有参数，不能静默切换到 K 线模拟', async () => {
    const deps = await depsOf();
    for (const options of [{ fillMode: 'trades' }, { fillMode: 'bars', margin: {} }, { fillMode: 'other' }]) {
      expect((await runChartBacktest(deps, 'main', { study: 's1', ...options })).status).toBe(400);
    }
  });

  test('只选开始时间也从指定起点分页，不丢掉前面几页', async () => {
    const starts: number[] = [];
    const feed = {
      venues: [{ id: 'BINANCE', maxLimit: 3 }],
      bars: async (query: { from: number; to: number }) => {
        starts.push(query.from);
        return { bars: bars().filter(row => row.time >= query.from && row.time <= query.to) };
      },
    } as unknown as HostFeed;
    const reply = await runChartBacktest(await depsOf({ feed }), 'main', { study: 's1', from: BASE });
    expect(reply.status).toBe(200);
    expect(starts).toEqual([BASE, BASE + 3 * STEP, BASE + 6 * STEP, BASE + 9 * STEP]);
  });

  test('按上游容量分段请求完整历史，包含最后一根且各页互斥', async () => {
    const pages: unknown[] = [];
    const feed = {
      venues: [{ id: 'BINANCE', maxLimit: 3 }],
      bars: async (query: { from: number; to: number; limit: number }) => {
        pages.push([query.from, query.to, query.limit]);
        return { bars: bars().filter(row => row.time >= query.from && row.time <= query.to), asOf: BASE };
      },
    } as unknown as HostFeed;
    const deps = await depsOf({ feed });
    const reply = await runChartBacktest(deps, 'main', { study: 's1', from: BASE, to: BASE + 6 * STEP });
    expect(reply.status).toBe(200);
    expect(pages).toEqual([
      [BASE, BASE + 3 * STEP - 1, 3],
      [BASE + 3 * STEP, BASE + 6 * STEP - 1, 3],
      [BASE + 6 * STEP, BASE + 6 * STEP, 3],
    ]);
    expect(JSON.parse(await readRun(String(reply.body.name), 'request.json')).bars).toBe(7);
  });

  test('超过单次回测上限或上游返回截断标记时不生成部分结果', async () => {
    const feed = { bars: async () => ({ bars: bars(), asOf: BASE, truncated: true }) } as unknown as HostFeed;
    const deps = await depsOf({ feed });
    const input = { study: 's1', from: BASE, to: BASE + STEP * 100_000 };
    expect((await runChartBacktest(deps, 'main', input)).status).toBe(400);
    expect(await runChartBacktest(deps, 'main', { ...input, to: BASE + STEP * 20 }))
      .toMatchObject({ status: 502, body: { code: 'data-unavailable' } });
  });

  test('把图上策略写成可重放的运行目录,并返回策略账本的结果', async () => {
    const deps = await depsOf();
    const reply = await runChartBacktest(deps, 'main', { study: 's1' });
    expect(reply.status).toBe(200);
    const body = reply.body as { name: string; mode: string; metrics: Record<string, number>; reportAppended: boolean };
    expect(body.mode).toBe('strategy');
    expect(body.name).toBe('main-20231115-081320000');
    expect(body.reportAppended).toBe(true);
    expect(body.metrics['trades']).toBe(1);

    const spec = JSON.parse(await readRun(body.name, 'spec.json')) as Record<string, unknown>;
    expect(spec['source']).toBe(STRATEGY_SOURCE);
    expect(spec['cash']).toBeUndefined();
    const request = JSON.parse(await readRun(body.name, 'request.json')) as Record<string, unknown>;
    expect(request['chart']).toBe('main');
    expect(request['venue']).toBe('BINANCE');
    expect(request['timeframe']).toBe('60');
    const data = (await readRun(body.name, 'data/60.jsonl')).trim().split('\n');
    expect(data).toHaveLength(20);
    const result = JSON.parse(await readRun(body.name, 'result.json')) as Record<string, unknown>;
    expect(result['mode']).toBe('strategy');
    expect(result['initialCash']).toBe(100_000);
    expect(result['equity']).toHaveLength(20);
  });

  test('跑完把报告写进图文档:运行名做 id,带 mode 与运行时刻', async () => {
    const deps = await depsOf();
    const reply = await runChartBacktest(deps, 'main', { study: 's1' });
    expect(reply.status).toBe(200);
    const name = (reply.body as { name: string }).name;
    const store = createDocumentStore({ file: join(root, '.dsh', 'invest', 'chart.json') });
    const loaded = await store.load();
    expect(loaded.ok).toBe(true);
    const report = loaded.ok ? loaded.doc.reports[0] : undefined;
    expect(report?.id).toBe(`r_${name}`);
    expect(report?.mode).toBe('strategy');
    expect(report?.createdAt).toBe(BASE + 10 * STEP);
  });

  test('没有 strategy() 声明的指标脚本被拒,也不留目录', async () => {
    const deps = await depsOf({ document: documentWith(INDICATOR_SOURCE) });
    const reply = await runChartBacktest(deps, 'main', { study: 's1' });
    expect(reply.status).toBe(400);
    expect((reply.body as { code: string }).code).toBe('bad-args');
    const entries = await readdir(join(root, 'backtest')).catch(() => []);
    expect(entries).toEqual([]);
  });

  test('图上没有这条指标时是 bad-args', async () => {
    const deps = await depsOf();
    const reply = await runChartBacktest(deps, 'main', { study: 'nope' });
    expect(reply.status).toBe(400);
    expect((reply.body as { message: string }).message).toContain('nope');
  });

  test('区间里没有 K 线时是 bad-args', async () => {
    const deps = await depsOf({ feed: fakeFeed([]) });
    const reply = await runChartBacktest(deps, 'main', { study: 's1' });
    expect(reply.status).toBe(400);
    expect((reply.body as { message: string }).message).toContain('K 线');
  });

  test('引擎没有返回策略状态时是 bad-args', async () => {
    const indicatorEngine: ScriptEngine = fixtureEngine(async () => ({ plots: [{ title: 'x', values: [1] }] }));
    const deps = await depsOf({ engine: indicatorEngine });
    const reply = await runChartBacktest(deps, 'main', { study: 's1' });
    expect(reply.status).toBe(400);
    expect((reply.body as { message: string }).message).toContain('strategy()');
  });

  test('没装 Pine 引擎时是 engine-missing', async () => {
    const deps = await depsOf({ engine: false });
    const reply = await runChartBacktest(deps, 'main', { study: 's1' });
    expect(reply.status).toBe(503);
    expect((reply.body as { code: string }).code).toBe('engine-missing');
  });
});

describe('GET /charts/:slug/backtests/:run', () => {
  test('读回净值与成交', async () => {
    const deps = await depsOf();
    const reply = await runChartBacktest(deps, 'main', { study: 's1' });
    const name = (reply.body as { name: string }).name;
    const detail = await readChartBacktest(deps, 'main', name);
    expect(detail.status).toBe(200);
    const body = detail.body as { mode: string; initialCash: number; equity: unknown[]; trades: unknown[] };
    expect(body.mode).toBe('strategy');
    expect(body.initialCash).toBe(100_000);
    expect(body.equity).toHaveLength(20);
    expect(body.trades).toHaveLength(1);
  });

  test('不存在的运行名是 404', async () => {
    const deps = await depsOf();
    const detail = await readChartBacktest(deps, 'main', 'missing');
    expect(detail.status).toBe(404);
  });

  test('运行属于另一张图时是 404', async () => {
    const deps = await depsOf();
    const reply = await runChartBacktest(deps, 'main', { study: 's1' });
    const name = (reply.body as { name: string }).name;
    const detail = await readChartBacktest(deps, 'other', name);
    expect(detail.status).toBe(404);
  });
});


describe('stage / commit', () => {
  test('stage 只写 result，commit 才追加带 studyId 的报告，detail 带回输入', async () => {
    const deps = await depsOf();
    const staged = await runChartBacktest(deps, 'main', {
      study: 's1',
      stage: true,
      source: STRATEGY_SOURCE,
      inputs: { Len: 5 },
    });
    expect(staged.status).toBe(200);
    const body = staged.body as { name: string; staged: boolean };
    expect(body.staged).toBe(true);

    const store = createDocumentStore({ file: join(root, '.dsh', 'invest', 'chart.json') });
    const before = await store.load();
    expect(before.ok && before.doc.reports).toEqual([]);

    const committed = await commitChartBacktest(deps, 'main', body.name, { studyId: 's1' });
    expect(committed.status).toBe(200);
    expect((committed.body as { report: { studyId?: string } }).report.studyId).toBe('s1');

    const after = await store.load();
    expect(after.ok && after.doc.reports).toHaveLength(1);
    expect(after.ok && after.doc.reports[0]?.studyId).toBe('s1');

    const detail = await readChartBacktest(deps, 'main', body.name);
    expect(detail.status).toBe(200);
    expect(detail.body['studyId']).toBe('s1');
    expect(detail.body['inputs']).toEqual({ Len: 5 });

    // 重复 commit 不重复写历史。
    const again = await commitChartBacktest(deps, 'main', body.name, { studyId: 's1' });
    expect(again.status).toBe(200);
    const afterAgain = await store.load();
    expect(afterAgain.ok && afterAgain.doc.reports).toHaveLength(1);
  });

  test('暂存回测缺少 source 时拒绝，不碰图表', async () => {
    const deps = await depsOf();
    const reply = await runChartBacktest(deps, 'main', { study: 's1', stage: true });
    expect(reply.status).toBe(400);
    expect((reply.body as { message: string }).message).toContain('source');
  });
});
