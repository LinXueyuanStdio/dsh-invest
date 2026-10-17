/**
 * 六个 `chart.*` 客户端动作。
 *
 * 这里用**真的**动作/引擎注册表与假控制器,所以「注册表里有没有这条」「执行体到底
 * 提交了几次」都能断言。文档客户端换成 vi.fn:它是 HTTP —— 断言的是**调用形状**
 * (patch、baseRevision、次数),而不是网络。
 * @module tests/client/chart/actions
 */

import { describe, expect, it, vi } from 'vitest';
import {
  actionError,
  projectOutput,
  registerChartActions,
} from '../../../src/client/chart/actions.ts';
import { createFakeController, type FakeController } from './fake.ts';
import type { ChartController } from '../../../src/client/chart/controller.ts';
import { createActionRegistry } from '../../../src/shared/actions/registry.ts';
import { DEFAULT_CHART_DOCUMENT, type ChartDocument, type Study } from '../../../src/shared/document.ts';
import { createEngineRegistry } from '../../../src/shared/engines/registry.ts';
import type { EngineBar, EngineOutput, InvestEngine } from '../../../src/shared/engines.ts';
import { isActionErrorCode } from '../../../src/shared/actions.ts';
import type { CommitResult, DocumentsClient, ReadResult } from '../../../src/client/shell.ts';

/** 三根 bar,时间递增。 */
const BARS: EngineBar[] = [
  { time: 1000, open: 1, high: 2, low: 1, close: 2, volume: 10 },
  { time: 2000, open: 2, high: 3, low: 2, close: 3, volume: 10 },
  { time: 3000, open: 3, high: 4, low: 3, close: 4, volume: 10 },
];

/** 一份含一条已有指标的文档。 */
function documentWith(symbol: string): ChartDocument {
  const existing: Study = {
    id: 's_1_0',
    language: 'pine',
    visible: true,
    title: '已有',
    source: 'plot(close)',
    inputs: {},
  };
  return { ...DEFAULT_CHART_DOCUMENT, symbol, studies: [existing] };
}

/** 造一份文档客户端替身。 */
function fakeDocuments(options: {
  document?: ChartDocument;
  revision?: number;
  source?: ReadResult['source'];
  commit?: CommitResult;
  readError?: Error;
  /** 提交被调用时执行:用来断言「提交时画布还没动」。 */
  onCommit?: () => void;
} = {}) {
  const document = options.document ?? documentWith('BINANCE:BTCUSDT');
  const read = vi.fn(async (): Promise<ReadResult> => {
    if (options.readError !== undefined) throw options.readError;
    return { document, revision: options.revision ?? 1, source: options.source ?? 'file' };
  });
  const commit = vi.fn(async (
    _patch: Partial<ChartDocument>,
    _baseRevision: number,
  ): Promise<CommitResult> => {
    options.onCommit?.();
    return options.commit ?? { ok: true, revision: 2 };
  });
  const documents: DocumentsClient = { read, commit };
  return { documents, read, commit, document };
}

/** 一个固定产出的 pine 引擎。 */
function fakeEngine(output: EngineOutput | Error): InvestEngine & { run: ReturnType<typeof vi.fn> } {
  return {
    language: 'pine',
    side: 'client',
    capabilities: { incremental: false, visibleRange: false, inputs: true },
    run: vi.fn(async () => {
      if (output instanceof Error) throw output;
      return output;
    }),
  } as InvestEngine & { run: ReturnType<typeof vi.fn> };
}

/** 一套已接线的最小环境。 */
function harness(options: {
  controller?: ChartController | undefined;
  engine?: InvestEngine | undefined;
  documents?: ReturnType<typeof fakeDocuments>;
  output?: EngineOutput;
} = {}) {
  const actions = createActionRegistry();
  const engines = createEngineRegistry();
  const controller = 'controller' in options ? options.controller : createFakeController({ bars: BARS });
  const docs = options.documents ?? fakeDocuments();
  const engine = 'engine' in options
    ? options.engine
    : fakeEngine(options.output ?? { plots: [] });
  if (engine !== undefined) engines.register(engine);
  const dispose = registerChartActions({
    actions,
    engines,
    controller: () => controller,
    documents: docs.documents,
  });
  /** 取一条已注册的动作来跑;没有就是接线错了。 */
  async function run(name: string, args: unknown): Promise<unknown> {
    const action = actions.get(name);
    if (action === undefined) throw new Error(`动作未注册:${name}`);
    return action.run(args);
  }
  return { actions, engines, controller, docs, engine, dispose, run };
}

/** 取第一次提交的 patch 与 baseRevision。 */
function commitCall(docs: ReturnType<typeof fakeDocuments>): {
  patch: Partial<ChartDocument>;
  baseRevision: number;
} {
  const call = docs.commit.mock.calls[0];
  if (call === undefined) throw new Error('文档没有被提交。');
  return { patch: call[0], baseRevision: call[1] };
}

/** 从提交的 patch 里取 studies(没有就是接线错了)。 */
function studiesOf(patch: Partial<ChartDocument>): Study[] {
  if (patch.studies === undefined) throw new Error('提交里没有 studies。');
  return patch.studies;
}

/** 取一次失败的码与说明(失败是异常,由 shell 翻译成码)。 */
async function failureOf(promise: Promise<unknown>): Promise<{ code: string; message: string; revision?: number }> {
  try {
    await promise;
  } catch (error) {
    const record = error as { code?: unknown; message?: unknown; revision?: unknown };
    return {
      code: typeof record.code === 'string' ? record.code : '',
      message: typeof record.message === 'string' ? record.message : '',
      ...(typeof record.revision === 'number' ? { revision: record.revision } : {}),
    };
  }
  throw new Error('预期抛错,但成功返回了。');
}

describe('chart 动作注册', () => {
  it('注册六条动作,元数据与计划一致', () => {
    const { actions } = harness();
    const list = actions.list();
    expect(list.map((action) => action.name)).toEqual([
      'chart.get_state',
      'chart.screenshot',
      'chart.set_symbol',
      'chart.set_timeframe',
      'chart.run_script',
      'chart.apply_script',
    ]);
    for (const action of list) {
      expect(action.side).toBe('client');
      expect(action.autoOpen).toBe('chart');
    }
    const byName = new Map(list.map((action) => [action.name, action]));
    expect(byName.get('chart.get_state')?.idempotency).toBe('pure');
    expect(byName.get('chart.run_script')?.idempotency).toBe('pure');
    expect(byName.get('chart.set_symbol')?.idempotency).toBe('mutable');
    expect(byName.get('chart.set_timeframe')?.idempotency).toBe('mutable');
    expect(byName.get('chart.apply_script')?.idempotency).toBe('mutable');
    expect(byName.get('chart.get_state')?.timeoutMs).toBe(20000);
    expect(byName.get('chart.run_script')?.timeoutMs).toBe(30000);
    expect(byName.get('chart.apply_script')?.timeoutMs).toBe(30000);
    expect(byName.get('chart.get_state')?.args).toEqual({ type: 'object' });
  });

  it('参数 schema 声明了必填字段', () => {
    const { actions } = harness();
    const byName = new Map(actions.list().map((action) => [action.name, action]));
    expect(byName.get('chart.set_symbol')?.args).toMatchObject({
      type: 'object',
      required: ['symbol'],
      properties: { symbol: { type: 'string' } },
    });
    expect(byName.get('chart.set_timeframe')?.args).toMatchObject({
      type: 'object',
      required: ['timeframe'],
      properties: { timeframe: { type: 'string' } },
    });
    expect(byName.get('chart.run_script')?.args).toMatchObject({
      type: 'object',
      required: ['source'],
      properties: { source: { type: 'string' }, last: { type: 'integer', minimum: 1, maximum: 500 } },
    });
    expect(byName.get('chart.apply_script')?.args).toMatchObject({
      type: 'object',
      required: ['source'],
      properties: { source: { type: 'string' }, title: { type: 'string' } },
    });
  });

  it('disposer 注销全部六条', () => {
    const { actions, dispose } = harness();
    expect(actions.list()).toHaveLength(6);
    dispose();
    expect(actions.list()).toEqual([]);
  });
});

describe('chart.screenshot', () => {
  it('返回控制器的 PNG data URL', async () => {
    const { run, controller } = harness();
    const result = await run('chart.screenshot', {});
    expect(result).toMatchObject({
      dataUrl: expect.stringMatching(/^data:image\/png;base64,/),
    });
    expect((controller as FakeController).calls.screenshot).toBe(1);
  });

  it('渲染器不支持时是可重试的 ui-not-ready', async () => {
    const controller = createFakeController({ bars: BARS });
    controller.screenshot = () => null;
    const { run } = harness({ controller });
    await expect(run('chart.screenshot', {})).rejects.toMatchObject({ code: 'ui-not-ready' });
  });
});

describe('chart.get_state', () => {
  it('读文档并给出 sourceKind', async () => {
    const { run, docs } = harness();
    const result = await run('chart.get_state', {});
    expect(docs.read).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      revision: 1,
      source: 'file',
      sourceKind: 'direct',
      document: docs.document,
    });
  });

  it('宿主适配器的标的是 host 来源', async () => {
    const docs = fakeDocuments({ document: documentWith('BINANCE.HOST:BTCUSDT') });
    const { run } = harness({ documents: docs });
    expect(await run('chart.get_state', {})).toMatchObject({ sourceKind: 'host' });
  });

  it('宿主后缀大小写不敏感(文档里可以是 binance.host:)', async () => {
    const docs = fakeDocuments({ document: documentWith('binance.host:BTCUSDT') });
    const { run } = harness({ documents: docs });
    expect(await run('chart.get_state', {})).toMatchObject({ sourceKind: 'host' });
  });

  it('控制器还没挂载 → ui-not-ready,且不碰 HTTP', async () => {
    const docs = fakeDocuments();
    const { run } = harness({ controller: undefined, documents: docs });
    expect((await failureOf(run('chart.get_state', {}))).code).toBe('ui-not-ready');
    expect(docs.read).not.toHaveBeenCalled();
  });

  it('文档读失败 → 有码的错误(不把异常漏给调用方)', async () => {
    const docs = fakeDocuments({ readError: new Error('boom') });
    const { run } = harness({ documents: docs });
    const failure = await failureOf(run('chart.get_state', {}));
    expect(failure.code).toBe('not-implemented');
    expect(failure.message).toContain('boom');
  });
});

describe('chart.set_symbol / chart.set_timeframe', () => {
  it('set_symbol:提交成功后才换标的(提交那一刻画布还是旧值)', async () => {
    const controller = createFakeController({ bars: BARS });
    let symbolDuringCommit: string | undefined;
    const docs = fakeDocuments({
      onCommit: () => { symbolDuringCommit = controller.getState().symbol; },
    });
    const { run } = harness({ controller, documents: docs });
    const result = await run('chart.set_symbol', { symbol: 'BINANCE:ETHUSDT' });
    expect(symbolDuringCommit).toBe('BINANCE:BTCUSDT');
    expect(controller.calls.setSymbol).toEqual(['BINANCE:ETHUSDT']);
    expect(controller.getState().symbol).toBe('BINANCE:ETHUSDT');
    expect(docs.read).toHaveBeenCalledTimes(1);
    expect(docs.commit).toHaveBeenCalledTimes(1);
    expect(docs.commit).toHaveBeenCalledWith({ symbol: 'BINANCE:ETHUSDT' }, 1);
    expect(result).toEqual({ revision: 2 });
  });

  it('set_timeframe:提交成功后才换周期', async () => {
    const controller = createFakeController({ bars: BARS });
    let timeframeDuringCommit: string | undefined;
    const docs = fakeDocuments({
      onCommit: () => { timeframeDuringCommit = controller.getState().timeframe; },
    });
    const { run } = harness({ controller, documents: docs });
    const result = await run('chart.set_timeframe', { timeframe: '240' });
    expect(timeframeDuringCommit).toBe('60');
    expect(controller.calls.setTimeframe).toEqual(['240']);
    expect(controller.getState().timeframe).toBe('240');
    expect(docs.commit).toHaveBeenCalledWith({ timeframe: '240' }, 1);
    expect(result).toEqual({ revision: 2 });
  });

  it('stale-revision:提交失败不碰画布,抛带 revision 的 stale-revision', async () => {
    const controller = createFakeController({ bars: BARS });
    const docs = fakeDocuments({ commit: { ok: false, code: 'stale-revision', revision: 7 } });
    const { run } = harness({ documents: docs, controller });
    const failure = await failureOf(run('chart.set_symbol', { symbol: 'BINANCE:ETHUSDT' }));
    expect(failure.code).toBe('stale-revision');
    expect(failure.revision).toBe(7);
    expect(controller.calls.setSymbol).toEqual([]);
    expect(controller.getState().symbol).toBe('BINANCE:BTCUSDT');
  });

  it('提交的非 stale 失败保留原码与原说明,画布不换', async () => {
    const controller = createFakeController({ bars: BARS });
    const docs = fakeDocuments({ commit: { ok: false, code: 'superseded', message: '已被接管' } });
    const { run } = harness({ documents: docs, controller });
    const failure = await failureOf(run('chart.set_timeframe', { timeframe: '5' }));
    expect(failure.code).toBe('superseded');
    expect(failure.message).toContain('已被接管');
    expect(controller.calls.setTimeframe).toEqual([]);
    expect(controller.getState().timeframe).toBe('60');
  });

  it('画布操作抛错 → 成功 + displayed:false(文档已提交,不能让调用方重试)', async () => {
    const docs = fakeDocuments();
    const symbolController = createFakeController({
      bars: BARS,
      errors: { setSymbol: new Error('画布炸了') },
    });
    const symbolResult = await harness({ controller: symbolController, documents: docs })
      .run('chart.set_symbol', { symbol: 'X' }) as {
        revision: number;
        displayed?: boolean;
        warning?: string;
      };
    // 提交是推进点:文档已经写入。把它报成可重试的失败会让 agent 再提交一遍,
    // 与「失败路径 chart.json 一个字节不动」的承诺直接矛盾。
    expect(docs.commit).toHaveBeenCalledTimes(1);
    expect(symbolResult).toMatchObject({ revision: 2, displayed: false });
    expect(symbolResult.warning).toContain('画布未能切换');
    expect(symbolResult.warning).toContain('画布炸了');
    expect(symbolController.getState().symbol).toBe('BINANCE:BTCUSDT');

    const timeframeController = createFakeController({
      bars: BARS,
      errors: { setTimeframe: new Error('周期炸了') },
    });
    const timeframeResult = await harness({ controller: timeframeController, documents: docs })
      .run('chart.set_timeframe', { timeframe: '5' }) as {
        revision: number;
        displayed?: boolean;
        warning?: string;
      };
    expect(timeframeResult).toMatchObject({ revision: 2, displayed: false });
    expect(timeframeResult.warning).toContain('周期炸了');
    expect(timeframeController.getState().timeframe).toBe('60');
  });

  it('参数缺失/类型不对 → bad-args,且不换标的', async () => {
    const controller = createFakeController({ bars: BARS });
    const { run } = harness({ controller });
    expect((await failureOf(run('chart.set_symbol', {}))).code).toBe('bad-args');
    expect((await failureOf(run('chart.set_symbol', { symbol: 3 }))).code).toBe('bad-args');
    expect((await failureOf(run('chart.set_symbol', null))).code).toBe('bad-args');
    expect((await failureOf(run('chart.set_timeframe', { timeframe: '' }))).code).toBe('bad-args');
    expect(controller.calls.setSymbol).toEqual([]);
    expect(controller.calls.setTimeframe).toEqual([]);
  });

  it('控制器未挂载 → ui-not-ready,且不碰 HTTP', async () => {
    const docs = fakeDocuments();
    const { run } = harness({ controller: undefined, documents: docs });
    expect((await failureOf(run('chart.set_symbol', { symbol: 'X' }))).code).toBe('ui-not-ready');
    expect((await failureOf(run('chart.set_timeframe', { timeframe: '5' }))).code).toBe('ui-not-ready');
    expect(docs.read).not.toHaveBeenCalled();
    expect(docs.commit).not.toHaveBeenCalled();
  });
});

describe('chart.run_script', () => {
  it('在图上 bars 上跑脚本并投影', async () => {
    const output: EngineOutput = {
      plots: [
        { title: 'fast', values: [1, 3, 5] },
        { title: 'slow', values: [2, 2, 2] },
      ],
    };
    const { run, engine, controller } = harness({ output });
    expect(controller?.getState().bars).toEqual(BARS);
    const result = await run('chart.run_script', { source: 'plot(close)' });
    expect((engine as InvestEngine).run).toHaveBeenCalledWith('plot(close)', BARS);
    expect(result).toEqual({
      series: [
        { title: 'fast', last: 5, min: 1, max: 5, changePct: 400, bars: 3, tail: [1, 3, 5] },
        { title: 'slow', last: 2, min: 2, max: 2, changePct: 0, bars: 3, tail: [2, 2, 2] },
      ],
      crossings: [{ time: 2000, kind: 'up', titles: ['fast', 'slow'] }],
      warnings: [],
    });
  });

  it('last 决定 tail 长度;未给时默认 3', async () => {
    const output: EngineOutput = { plots: [{ title: 'p', values: [1, 2, 3, 4, 5] }] };
    const { run } = harness({ output });
    const full = await run('chart.run_script', { source: 'x' }) as { series: Array<{ tail: number[] }> };
    expect(full.series[0]?.tail).toEqual([3, 4, 5]);
    const short = await run('chart.run_script', { source: 'x', last: 2 }) as { series: Array<{ tail: number[] }> };
    expect(short.series[0]?.tail).toEqual([4, 5]);
  });

  it('没有 pine 引擎 → engine-missing', async () => {
    const { run, engine } = harness({ engine: undefined });
    expect(engine).toBeUndefined();
    expect((await failureOf(run('chart.run_script', { source: 'x' }))).code).toBe('engine-missing');
  });

  it('图上还没有数据 → ui-not-ready(不去跑引擎)', async () => {
    const { run, engine } = harness({ controller: createFakeController({ bars: [] }) });
    expect((await failureOf(run('chart.run_script', { source: 'x' }))).code).toBe('ui-not-ready');
    expect((engine as InvestEngine).run).not.toHaveBeenCalled();
  });

  it('脚本编译失败 → script-error,说明保留行号', async () => {
    const { run } = harness({ engine: fakeEngine(new Error('line 3: 未定义变量 foo')) });
    const failure = await failureOf(run('chart.run_script', { source: 'plot(foo)' }));
    expect(failure.code).toBe('script-error');
    expect(failure.message).toContain('line 3');
  });

  it('last 越界/不是整数 → bad-args', async () => {
    const { run } = harness();
    expect((await failureOf(run('chart.run_script', { source: 'x', last: 0 }))).code).toBe('bad-args');
    expect((await failureOf(run('chart.run_script', { source: 'x', last: 501 }))).code).toBe('bad-args');
    expect((await failureOf(run('chart.run_script', { source: 'x', last: 1.5 }))).code).toBe('bad-args');
    expect((await failureOf(run('chart.run_script', { source: 'x', last: '3' }))).code).toBe('bad-args');
    expect((await failureOf(run('chart.run_script', {}))).code).toBe('bad-args');
  });

  it('控制器未挂载 → ui-not-ready', async () => {
    const { run } = harness({ controller: undefined });
    expect((await failureOf(run('chart.run_script', { source: 'x' }))).code).toBe('ui-not-ready');
  });
});

describe('chart.apply_script', () => {
  it('成功:先编译校验,再提交一条新指标,最后挂到图上', async () => {
    const output: EngineOutput = { plots: [{ title: 'EMA 20', values: [1, 2, 3] }] };
    const docs = fakeDocuments({ revision: 3, commit: { ok: true, revision: 4 } });
    const controller = createFakeController({ bars: BARS });
    const { run, engine } = harness({ documents: docs, controller, output });
    const result = await run('chart.apply_script', { source: 'plot(ema(close, 20))' });
    expect((engine as InvestEngine).run).toHaveBeenCalledWith('plot(ema(close, 20))', BARS);
    expect(docs.commit).toHaveBeenCalledTimes(1);
    const { patch, baseRevision } = commitCall(docs);
    expect(baseRevision).toBe(3);
    const studies = studiesOf(patch);
    expect(studies).toHaveLength(docs.document.studies.length + 1);
    const study = studies[1];
    expect(study).toEqual({
      id: 's_3_1',
      language: 'pine',
      visible: true,
      title: 'EMA 20',
      source: 'plot(ema(close, 20))',
      inputs: {},
    });
    expect(controller.calls.addStudy).toEqual([study]);
    // 成功的提交结果必须是 read revision + 1:revision 不前进 = 下一次提交会撞自己。
    expect(result).toMatchObject({ revision: 4 });
    expect((result as { projection: { series: unknown[] } }).projection.series).toHaveLength(1);
  });

  it('addStudy 失败:文档已写入 → 回成功 + displayed:false,不重复提交', async () => {
    const docs = fakeDocuments({ revision: 3, commit: { ok: true, revision: 4 } });
    const controller = createFakeController({
      bars: BARS,
      errors: { addStudy: new Error('画布没了') },
    });
    const { run } = harness({ documents: docs, controller });
    const result = await run('chart.apply_script', { source: 'plot(1)' }) as {
      revision: number;
      displayed?: boolean;
      warning?: string;
      projection: unknown;
    };
    expect(result.revision).toBe(4);
    expect(result.displayed).toBe(false);
    expect(result.warning).toContain('不要重试');
    expect(result.warning).toContain('画布没了');
    expect(docs.commit).toHaveBeenCalledTimes(1);
    expect(controller.calls.addStudy).toHaveLength(1);
    // 画布上确实没有:文档里有,屏幕上没有。
    expect(controller.getState().studies ?? []).toEqual([]);
  });

  it('显式 title 优先于第一个 plot 的标题', async () => {
    const output: EngineOutput = { plots: [{ title: 'EMA 20', values: [1] }] };
    const docs = fakeDocuments();
    const controller = createFakeController({ bars: BARS });
    const { run } = harness({ documents: docs, controller, output });
    await run('chart.apply_script', { source: 'plot(1)', title: '我的均线' });
    expect(studiesOf(commitCall(docs).patch)[1]?.title).toBe('我的均线');
  });

  it('空 title 回退到第一个 plot 的标题', async () => {
    const output: EngineOutput = { plots: [{ title: 'EMA 20', values: [1] }] };
    const docs = fakeDocuments();
    const controller = createFakeController({ bars: BARS });
    const { run } = harness({ documents: docs, controller, output });
    await run('chart.apply_script', { source: 'plot(1)', title: '' });
    expect(studiesOf(commitCall(docs).patch)[1]?.title).toBe('EMA 20');
  });

  it('没有 plot 也没有 title(或 title 为空)时用 Pine', async () => {
    const docs = fakeDocuments();
    const controller = createFakeController({ bars: BARS });
    const { run } = harness({ documents: docs, controller, output: { plots: [] } });
    await run('chart.apply_script', { source: 'plot(1)', title: '' });
    expect(studiesOf(commitCall(docs).patch)[1]?.title).toBe('Pine');
  });

  it('编译失败:零提交、不挂指标、script-error', async () => {
    const docs = fakeDocuments();
    const controller = createFakeController({ bars: BARS });
    const { run } = harness({ documents: docs, controller, engine: fakeEngine(new Error('line 2: 语法错误')) });
    const failure = await failureOf(run('chart.apply_script', { source: 'bad(' }));
    expect(failure.code).toBe('script-error');
    expect(failure.message).toContain('line 2');
    expect(docs.commit).not.toHaveBeenCalled();
    expect(controller.calls.addStudy).toEqual([]);
  });

  it('图上还没有数据:ui-not-ready,零提交且不挂指标(不去跑引擎)', async () => {
    const docs = fakeDocuments();
    const controller = createFakeController({ bars: [] });
    const { run, engine } = harness({ documents: docs, controller });
    const failure = await failureOf(run('chart.apply_script', { source: 'plot(1)' }));
    expect(failure.code).toBe('ui-not-ready');
    expect((engine as InvestEngine).run).not.toHaveBeenCalled();
    expect(docs.commit).not.toHaveBeenCalled();
    expect(controller.calls.addStudy).toEqual([]);
  });

  it('没有 pine 引擎:engine-missing 且零提交', async () => {
    const docs = fakeDocuments();
    const { run } = harness({ documents: docs, engine: undefined });
    expect((await failureOf(run('chart.apply_script', { source: 'x' }))).code).toBe('engine-missing');
    expect(docs.commit).not.toHaveBeenCalled();
  });

  it('stale-revision:不挂指标,抛带 revision 的码', async () => {
    const docs = fakeDocuments({ commit: { ok: false, code: 'stale-revision', revision: 9 } });
    const controller = createFakeController({ bars: BARS });
    const { run } = harness({ documents: docs, controller });
    const failure = await failureOf(run('chart.apply_script', { source: 'plot(1)' }));
    expect(failure.code).toBe('stale-revision');
    expect(failure.revision).toBe(9);
    expect(controller.calls.addStudy).toEqual([]);
  });

  it('封闭集合之外的提交码折成 not-implemented', async () => {
    const docs = fakeDocuments({ commit: { ok: false, code: 'disk-full', message: '磁盘满' } });
    const { run } = harness({ documents: docs });
    const failure = await failureOf(run('chart.apply_script', { source: 'plot(1)' }));
    expect(failure.code).toBe('not-implemented');
    expect(failure.message).toContain('磁盘满');
  });

  it('其他提交失败保留原码且不挂指标', async () => {
    const docs = fakeDocuments({ commit: { ok: false, code: 'superseded', message: '旧页面' } });
    const controller = createFakeController({ bars: BARS });
    const { run } = harness({ documents: docs, controller });
    const failure = await failureOf(run('chart.apply_script', { source: 'plot(1)' }));
    expect(failure.code).toBe('superseded');
    expect(controller.calls.addStudy).toEqual([]);
  });

  it('控制器未挂载 → ui-not-ready', async () => {
    const { run } = harness({ controller: undefined });
    expect((await failureOf(run('chart.apply_script', { source: 'x' }))).code).toBe('ui-not-ready');
  });

  it('参数缺失、title 不是字符串、参数不是对象 → bad-args', async () => {
    const { run } = harness();
    expect((await failureOf(run('chart.apply_script', {}))).code).toBe('bad-args');
    expect((await failureOf(run('chart.apply_script', { source: 'x', title: 3 }))).code).toBe('bad-args');
    expect((await failureOf(run('chart.apply_script', []))).code).toBe('bad-args');
  });
});

describe('actionError', () => {
  it('带上封闭集合里的 code;revision 可选', () => {
    const plain = actionError('bad-args', '坏参数');
    expect(plain).toBeInstanceOf(Error);
    expect(plain.message).toBe('坏参数');
    expect(isActionErrorCode((plain as { code: unknown }).code)).toBe(true);
    expect((plain as { revision?: number }).revision).toBeUndefined();

    const stale = actionError('stale-revision', '撞车', 4);
    expect((stale as { revision?: number }).revision).toBe(4);
  });
});

describe('projectOutput', () => {
  it('数值统计只算有限值:null/NaN 被跳过', () => {
    const projection = projectOutput(
      { plots: [{ title: 'p', values: [null, 2, Number.NaN, 4] }] },
      BARS,
    );
    expect(projection.series[0]).toEqual({
      title: 'p',
      last: 4,
      min: 2,
      max: 4,
      changePct: 100,
      bars: 4,
      tail: [2, Number.NaN, 4],
    });
  });

  it('全是非有限值 → 统计为 null,不产出 NaN', () => {
    const projection = projectOutput({ plots: [{ title: 'p', values: [null, Number.NaN] }] }, BARS);
    expect(projection.series[0]).toEqual({
      title: 'p',
      last: null,
      min: null,
      max: null,
      changePct: null,
      bars: 2,
      tail: [null, Number.NaN],
    });
  });

  it('首值为 0 时涨幅无定义 → null', () => {
    const projection = projectOutput({ plots: [{ title: 'p', values: [0, 5] }] }, BARS);
    expect(projection.series[0]?.changePct).toBeNull();
  });

  it('tail 上限 500', () => {
    const values = Array.from({ length: 600 }, (_unused, index) => index);
    const projection = projectOutput({ plots: [{ title: 'p', values }] }, BARS, { last: 999 });
    expect(projection.series[0]?.tail).toHaveLength(500);
    expect(projection.series[0]?.tail[0]).toBe(100);
  });

  it('last 非有限值按缺省 3 处理(NaN 不能变成 slice(0))', () => {
    const values = [1, 2, 3, 4, 5];
    for (const last of [Number.NaN, Number.POSITIVE_INFINITY]) {
      const projection = projectOutput({ plots: [{ title: 'p', values }] }, BARS, { last });
      expect(projection.series[0]?.tail).toEqual([3, 4, 5]);
    }
  });

  it('穿越:相邻两条线在符号翻转的 bar 上各报一次', () => {
    const projection = projectOutput(
      {
        plots: [
          { title: 'a', values: [1, 3, 1] },
          { title: 'b', values: [2, 2, 2] },
        ],
      },
      BARS,
    );
    expect(projection.crossings).toEqual([
      { time: 2000, kind: 'up', titles: ['a', 'b'] },
      { time: 3000, kind: 'down', titles: ['a', 'b'] },
    ]);
  });

  it('相等、非有限值与缺 bar 都不产生穿越', () => {
    const projection = projectOutput(
      {
        plots: [
          { title: 'a', values: [2, null, 3, 4] },
          { title: 'b', values: [2, 0, 3, 2] },
        ],
      },
      [BARS[0] as EngineBar],
    );
    // 第 0 根相等、第 1 根缺 a 的值、第 2/3 根没有对应 bar 可打时间。
    expect(projection.crossings).toEqual([]);
  });

  it('bars 比 plot 短时不打时间,方向仍然更新', () => {
    const projection = projectOutput(
      {
        plots: [
          { title: 'a', values: [1, 3] },
          { title: 'b', values: [2, 2] },
        ],
      },
      [],
    );
    expect(projection.crossings).toEqual([]);
  });

  it('warnings 原样透传(含行号)', () => {
    const warnings = [{ line: 4, message: '未来函数' }];
    const projection = projectOutput({ plots: [], warnings }, BARS);
    expect(projection.warnings).toEqual(warnings);
    expect(projection.series).toEqual([]);
    expect(projection.crossings).toEqual([]);
  });
});
