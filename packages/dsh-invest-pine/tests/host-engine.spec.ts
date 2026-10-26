/**
 * 宿主批量引擎 —— 这里**不替身 pinets**:真引擎跑真脚本,才证明「装了本包,
 * `plot(close)` 就有一条与输入等长的线」不是靠 mock 编出来的。
 */
import { describe, expect, it } from 'vitest';
import { createHostPineEngine } from '../src/host/engine.ts';
import { runPine } from '../src/shared/run.ts';
import type { IndicatorBar } from 'dsh-invest';

const BARS: IndicatorBar[] = Array.from({ length: 10 }, (_, index) => ({
  time: 1_700_000_000_000 + index * 60_000,
  open: 100 + index,
  high: 101 + index,
  low: 99 + index,
  close: 100.5 + index,
  volume: 10 + index,
}));

const PLOT_CLOSE = '//@version=6\nindicator("t")\nplot(close)';

describe('createHostPineEngine', () => {
  it('声明 pine / host / 能力(批量执行没有增量/可视区间,inputs 未接通)', () => {
    const engine = createHostPineEngine();
    expect(engine.language).toBe('pine');
    expect(engine.side).toBe('host');
    expect(engine.capabilities).toEqual({
      incremental: false,
      visibleRange: false,
      inputs: false,
    });
    // 批处理适配器不提供图表工厂。
    expect(engine.velaEngine).toBeUndefined();
  });

  it('10 根 bar + plot(close):一条线、长度 10、最后一点等于最后一根收盘价', async () => {
    const output = await createHostPineEngine().run(PLOT_CLOSE, BARS);

    expect(output.plots).toHaveLength(1);
    const plot = output.plots[0]!;
    expect(plot.title).toBe('#0');
    expect(plot.values).toHaveLength(BARS.length);
    expect(plot.values.at(-1)).toBeCloseTo(BARS[9]!.close, 10);
    expect(output.warnings).toEqual([]);
  });

  it('两条 plot 保留标题与颜色(颜色是 pinets 解析后的十六进制)', async () => {
    const output = await createHostPineEngine().run(
      '//@version=6\nindicator("t")\nplot(close, "Close", color.red)\nplot(open, "Open", color.green)',
      BARS,
    );

    expect(output.plots.map((plot) => plot.title)).toEqual(['Close', 'Open']);
    for (const plot of output.plots) {
      expect(plot.color).toMatch(/^#[0-9A-F]{6}$/i);
      expect(plot.values).toHaveLength(BARS.length);
    }
  });

  it('语法错误归一化成 `line 3:` 前缀(pinets 只给 `at 3:6`)', async () => {
    await expect(createHostPineEngine().run('//@version=6\nindicator("t")\nplot(', BARS))
      .rejects.toThrow(/^line 3:/);
  });

  it('signal 已中止时拒绝,且 name 是 AbortError', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(createHostPineEngine().run(PLOT_CLOSE, BARS, { signal: controller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' });
  });

  it('把 IndicatorBar 映射成 pinets 的 Kline(time → openTime,closeTime = time + 1)', async () => {
    const seen: unknown[] = [];
    await runPine(
      'x',
      [{ time: 123, open: 1, high: 2, low: 0.5, close: 1.5 }],
      {
        createPine: (bars) => {
          seen.push(...bars);
          return { run: async () => ({ plots: {}, warnings: [] }) };
        },
      },
    );

    expect(seen).toEqual([{
      openTime: 123,
      closeTime: 124,
      open: 1,
      high: 2,
      low: 0.5,
      close: 1.5,
      volume: 0,
      quoteAssetVolume: 0,
      numberOfTrades: 0,
      takerBuyBaseAssetVolume: 0,
      takerBuyQuoteAssetVolume: 0,
      ignore: 0,
    }]);
  });

  it('createPine 抛 engine-missing 时原样传播,不被归一化吞掉 code', async () => {
    const coded = Object.assign(new Error('缺少 pinets'), { code: 'engine-missing' });

    await expect(runPine('x', BARS, {
      createPine: () => { throw coded; },
    })).rejects.toBe(coded);
  });
});
