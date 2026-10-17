/**
 * 客户端适配器的行为面。
 *
 * `pinets` 被替身取代(真实现由 tests/host-engine.spec.ts 跑),所以这里能精确
 * 构造 `context.plots` / `context.warnings` / 抛错形状,而不依赖脚本语义。
 * `vela-pinets` 不替身:默认工厂的两个构造器必须真的存在,才能证明「Worker 优先、
 * 失败退回主线程」不是一句注释。
 */
import { PineEngine, PineWorkerEngine } from '@luxalgo/vela-pinets';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPineEngine } from '../src/client/engine.ts';
import type { EngineBar } from 'dsh-invest';

const pinets = vi.hoisted(() => ({ run: vi.fn() }));

vi.mock('pinets', () => ({
  // vela-pinets 也 import 这三个名字;替身必须让它的模块图能完成初始化。
  PineTS: class {
    private readonly bars: readonly unknown[];
    constructor(bars: readonly unknown[]) {
      this.bars = bars;
    }
    run(script: string): unknown {
      return pinets.run(script, this.bars);
    }
  },
  Context: class {},
  Indicator: class {},
}));

const BARS: EngineBar[] = [
  { time: 1_700_000_000_000, open: 10, high: 11, low: 9, close: 10.5 },
  { time: 1_700_000_060_000, open: 10.5, high: 12, low: 10, close: 11.5 },
];

let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  pinets.run.mockReset();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  warn.mockRestore();
});

describe('createPineEngine', () => {
  it('声明 pine / client / 三项能力', () => {
    const engine = createPineEngine({ runtime: { run: vi.fn() } });
    expect(engine.language).toBe('pine');
    expect(engine.side).toBe('client');
    expect(engine.capabilities).toEqual({ incremental: true, visibleRange: true, inputs: true });
  });

  it('注入了 runtime 时原样委托(含 inputs 与 signal)', async () => {
    const output = { plots: [{ title: 'x', values: [1] }], warnings: [] };
    const run = vi.fn().mockResolvedValue(output);
    const engine = createPineEngine({ runtime: { run } });
    const controller = new AbortController();
    const inputs = { length: 20 };

    await expect(engine.run('study', BARS, { inputs, signal: controller.signal }))
      .resolves.toBe(output);
    expect(run).toHaveBeenCalledWith('study', BARS, { inputs, signal: controller.signal });
  });

  it('默认 runtime 把 pinets 的 plots 映射成 { title, color, values }', async () => {
    pinets.run.mockResolvedValue({
      plots: {
        '#0': {
          data: [
            { value: 10.5, options: { color: '#2962ff' } },
            { value: Number.NaN, options: {} },
          ],
          options: { overlay: false },
        },
        Close: {
          title: 'Close',
          options: { color: '#F23645' },
          data: [{ value: 12, options: { color: '#ignored' } }],
        },
        Open: {
          title: 'Open',
          data: [{ value: 11, options: {} }],
        },
        Empty: { title: 'Empty' },
        __labels__: { data: [{ value: [] }] },
      },
      warnings: [
        { message: 'out of bounds', method: 'series.get', bar: 3 },
        { method: 'anonymous' },
      ],
    });

    const output = await createPineEngine().run('plot(close)', BARS);

    expect(output.plots).toEqual([
      // 没有 title 时用 plots 的 key;颜色从第一个数据点取。
      { title: '#0', color: '#2962ff', values: [10.5, null] },
      // 条目级颜色优先于数据点颜色。
      { title: 'Close', color: '#F23645', values: [12] },
      // 完全没有颜色时不写 color 字段;没有 data 时 values 是空数组。
      { title: 'Open', values: [11] },
      { title: 'Empty', values: [] },
    ]);
    expect(output.warnings).toEqual([{ message: 'out of bounds' }]);
    // key 以 __ 开头的是绘图容器,不是指标线。
    expect(output.plots.some((plot) => plot.title.startsWith('__'))).toBe(false);
  });

  it('context.plots / context.warnings 形状不对时退化成空数组', async () => {
    pinets.run.mockResolvedValueOnce({ plots: null, warnings: 'not-an-array' });
    pinets.run.mockResolvedValueOnce({});
    const engine = createPineEngine();

    await expect(engine.run('x', BARS)).resolves.toEqual({ plots: [], warnings: [] });
    await expect(engine.run('x', BARS)).resolves.toEqual({ plots: [], warnings: [] });
  });

  it('错误归一化:line 前缀优先取 error.line / loc.line / line N / at L:C', async () => {
    const cases: { thrown: unknown; message: string }[] = [
      { thrown: { line: 7, message: 'boom' }, message: 'line 7: boom' },
      { thrown: { loc: { line: 8 }, message: 'boom' }, message: 'line 8: boom' },
      { thrown: new Error('line 9: boom'), message: 'line 9: boom' },
      {
        thrown: new Error('Failed to transpile Pine Script version 6: Unexpected token EOF at 3:6'),
        message: 'line 3: Failed to transpile Pine Script version 6: Unexpected token EOF at 3:6',
      },
      { thrown: new Error('boom'), message: 'boom' },
      { thrown: 'plain string', message: 'plain string' },
    ];

    for (const { thrown, message } of cases) {
      pinets.run.mockRejectedValueOnce(thrown);
      await expect(createPineEngine().run('x', BARS)).rejects.toMatchObject({ message });
    }
  });

  it('signal 已中止时不调用 runtime,抛 AbortError', async () => {
    const run = vi.fn();
    const engine = createPineEngine({ runtime: { run } });
    const controller = new AbortController();
    controller.abort();

    await expect(engine.run('x', BARS, { signal: controller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' });
    expect(run).not.toHaveBeenCalled();
  });

  it('运行结束后才中止也抛 AbortError(AbortError 不被归一化吞掉)', async () => {
    const controller = new AbortController();
    pinets.run.mockImplementationOnce(async () => {
      controller.abort();
      return { plots: {}, warnings: [] };
    });

    await expect(createPineEngine().run('x', BARS, { signal: controller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' });
  });

  it('Worker 构造失败时 warn 一次并退回主线程,结果按需缓存', () => {
    const sentinel = { language: 'pine' };
    const vela = vi.fn((worker: boolean) => {
      if (worker) throw new Error('CSP blocks blob: workers');
      return sentinel;
    });
    const engine = createPineEngine({ vela });

    expect(engine.velaEngine?.()).toBe(sentinel);
    expect(engine.velaEngine?.()).toBe(sentinel);
    expect(vela.mock.calls).toEqual([[true], [false]]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('Worker');
  });

  it('worker: false 直接从主线程开始,不告警', () => {
    const sentinel = { language: 'pine' };
    const vela = vi.fn(() => sentinel);
    const engine = createPineEngine({ worker: false, vela });

    expect(engine.velaEngine?.()).toBe(sentinel);
    expect(vela).toHaveBeenCalledWith(false);
    expect(warn).not.toHaveBeenCalled();
  });

  it('worker: false 时构造失败直接抛(没有可退的一层)', () => {
    const engine = createPineEngine({
      worker: false,
      vela: () => { throw new Error('no in-process engine'); },
    });
    expect(() => engine.velaEngine?.()).toThrow('no in-process engine');
  });

  it('默认工厂真的优先 Worker,worker: false 时用主线程实现', () => {
    expect(createPineEngine().velaEngine?.()).toBeInstanceOf(PineWorkerEngine);
    expect(createPineEngine({ worker: false }).velaEngine?.()).toBeInstanceOf(PineEngine);
  });
});
