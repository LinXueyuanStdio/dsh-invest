/**
 * 图表页回测对话框。
 *
 * 钉四件事:没有策略时的空状态、运行成功后指标与历史、运行失败的可读说明、
 * 详情读取失败后的重试。曲线本体是 Vela,这里给一条不足以画线的净值,避开 jsdom。
 *
 * @module tests/client/backtest-dialog
 */

import { afterEach, describe, expect, test, vi } from 'vitest';
import { createElement } from 'react';
import { ChartBacktestDialog } from '../../src/client/components/backtest-dialog.tsx';
import type { BacktestClient, ChartBacktestDetail, ChartBacktestRun } from '../../src/client/backtest-api.ts';
import { DICT_ZH, interpolate } from '../../src/client/i18n.ts';
import { DEFAULT_CHART_DOCUMENT, type ChartDocument, type Report, type Study } from '../../src/shared/document.ts';
import { flush, mount, type Mounted } from './helpers/kit.ts';

const t = (key: string, params?: Record<string, string | number>): string =>
  interpolate(DICT_ZH[key as keyof typeof DICT_ZH] ?? key, params);

let mounted: Mounted | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  document.body.innerHTML = '';
});

/** 一条策略指标。 */
function strategyStudy(id = 's1'): Study {
  return {
    id,
    language: 'pine',
    visible: true,
    title: 'S',
    source: '//@version=5\nstrategy("S", initial_capital=100000)\nstrategy.entry("L", strategy.long)',
  };
}

/** 一条指标(不该出现在策略下拉里)。 */
function plainStudy(): Study {
  return {
    id: 'i1',
    language: 'pine',
    visible: true,
    title: 'I',
    source: '//@version=5\nindicator("I")\nplot(close)',
  };
}

/** 一份报告。 */
function report(name = 'main-20261212-000000'): Report {
  return {
    id: `r_${name}`,
    name,
    scriptHash: 'hash',
    source: { file: 'backtest/main/data/60.jsonl', rows: 20, from: 1_700_000_000_000, to: 1_700_068_400_000 },
    metrics: { finalEquity: 101_000, totalReturnPct: 1, maxDrawdownPct: 2, sharpe: 0.5, trades: 3 },
    mode: 'strategy',
    createdAt: 1_700_068_400_000,
  };
}

/** 一份图文档。 */
function documentWith(studies: readonly Study[], reports: readonly Report[] = []): ChartDocument {
  return { ...DEFAULT_CHART_DOCUMENT, studies: [...studies], reports: [...reports] };
}

/** 运行摘要。 */
function summary(name = 'run-1'): ChartBacktestRun {
  return {
    name,
    mode: 'strategy',
    metrics: { finalEquity: 101_000, totalReturnPct: 1, maxDrawdownPct: 2, sharpe: 0.5, trades: 3 },
    scriptHash: 'hash',
    resultPath: '/tmp/result.json',
    reportAppended: true,
  };
}

/** 运行明细;净值只给一个点,避开 jsdom 里的 Vela。 */
function detail(name = 'run-1'): ChartBacktestDetail {
  return {
    name,
    mode: 'strategy',
    initialCash: 100_000,
    scriptHash: 'hash',
    metrics: { finalEquity: 101_000, totalReturnPct: 1, maxDrawdownPct: 2, sharpe: 0.5, trades: 3 },
    equity: [{ time: 1_700_000_000_000, value: 100_000 }],
    trades: [{
      entryTime: 1_700_000_000_000,
      entryPrice: 100,
      exitTime: 1_700_003_600_000,
      exitPrice: 101,
      qty: 1,
      pnl: 1,
    }],
  };
}

/** 对话框替身。 */
function fakeApi(options: {
  readonly run?: BacktestClient['run'];
  readonly read?: BacktestClient['read'];
} = {}): BacktestClient {
  return {
    run: options.run ?? vi.fn(async () => summary()),
    read: options.read ?? vi.fn(async () => detail()),
  };
}

/** 挂载对话框并返回 API 替身。 */
function open(options: {
  readonly studies?: readonly Study[];
  readonly reports?: readonly Report[];
  readonly api?: BacktestClient;
  readonly readDocument?: () => Promise<ChartDocument>;
} = {}): { api: BacktestClient; readDocument: () => Promise<ChartDocument> } {
  const api = options.api ?? fakeApi();
  const readDocument = options.readDocument
    ?? (async () => documentWith(options.studies ?? [strategyStudy()], options.reports ?? []));
  mounted = mount(createElement(ChartBacktestDialog, {
    slug: 'main',
    t,
    locale: 'zh',
    instrument: { venue: 'BINANCE', ticker: 'BTCUSDT' },
    timeframe: '60',
    studies: options.studies ?? [strategyStudy()],
    readDocument,
    api,
    onClose: () => {},
  }));
  return { api, readDocument };
}

/** 对话框里的按钮(portal 到 body)。 */
function button(label: string): HTMLButtonElement | null {
  return [...document.body.querySelectorAll('button')].find((one) => one.textContent === label) as HTMLButtonElement | null;
}

describe('ChartBacktestDialog', () => {
  test('图上没有策略指标时给出空状态并禁用运行', async () => {
    open({ studies: [plainStudy()] });
    await flush(async () => { await Promise.resolve(); });
    expect(document.body.textContent).toContain(DICT_ZH['chart.backtest.strategyEmpty']);
    expect(button(DICT_ZH['chart.backtest.run'])?.disabled).toBe(true);
  });

  test('运行成功后显示指标、成交与历史', async () => {
    const api = fakeApi();
    open({ api, reports: [report()] });
    await flush(async () => { await Promise.resolve(); });

    await flush(async () => {
      button(DICT_ZH['chart.backtest.run'])?.click();
      await Promise.resolve();
    });
    await flush(async () => { await Promise.resolve(); });

    expect(api.run).toHaveBeenCalledWith({ slug: 'main', study: 's1', from: expect.any(Number), to: expect.any(Number) });
    expect(api.read).toHaveBeenCalledWith('main', 'run-1');
    const metrics = document.body.querySelector('[data-testid="backtest-metrics"]');
    expect(metrics?.textContent).toContain(DICT_ZH['chart.backtest.metric.maxDrawdown']);
    expect(document.body.textContent).toContain(DICT_ZH['chart.backtest.metric.finalEquity']);
    expect(document.body.textContent).toContain('100,000.00');
    expect(document.body.textContent).toContain(DICT_ZH['chart.backtest.history']);
    expect(document.body.textContent).toContain('2023-11-14 – 2023-11-15');
    expect(document.body.textContent).toContain('1.00%');
  });

  test('运行失败时给一行可读说明', async () => {
    const api = fakeApi({ run: vi.fn(async () => { throw new Error('行情取不到'); }) });
    open({ api });
    await flush(async () => {
      button(DICT_ZH['chart.backtest.run'])?.click();
      await Promise.resolve();
    });
    await flush(async () => { await Promise.resolve(); });
    expect(document.body.textContent).toContain('回测失败：行情取不到');
    expect(document.body.querySelector('[data-testid="backtest-metrics"]')).toBeNull();
  });

  test('详情读取失败后可以重试', async () => {
    let attempts = 0;
    const read = vi.fn(async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('读不到');
      return detail();
    });
    open({ api: fakeApi({ read }), reports: [report()] });
    await flush(async () => { await Promise.resolve(); });

    await flush(async () => {
      button(DICT_ZH['chart.backtest.run'])?.click();
      await Promise.resolve();
    });
    await flush(async () => { await Promise.resolve(); });
    expect(document.body.textContent).toContain('读取这次回测失败：读不到');

    await flush(async () => {
      button(DICT_ZH['chart.backtest.retry'])?.click();
      await Promise.resolve();
    });
    await flush(async () => { await Promise.resolve(); });
    expect(read).toHaveBeenCalledTimes(2);
    expect(document.body.querySelector('[data-testid="backtest-metrics"]')).not.toBeNull();
  });

  test('打开时重新读一次图文档', async () => {
    const readDocument = vi.fn(async () => documentWith([strategyStudy()], [report()]));
    open({ readDocument });
    await flush(async () => { await Promise.resolve(); });
    expect(readDocument).toHaveBeenCalledTimes(1);
  });
});
