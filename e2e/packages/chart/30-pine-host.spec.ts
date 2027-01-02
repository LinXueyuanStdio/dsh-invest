/** Pine 插件和核心在隔离的 DSH 中走实际动作路由，使用 Binance 的 BTC 现货行情。 */
import { expect, test } from '@playwright/test';
import { seedPlainChart } from '../../support/chart.ts';
import { unique } from '../../support/env.ts';
import { hostAction } from '../../support/host-action.ts';

async function seed() {
  const chart = unique('pine-host');
  await seedPlainChart(chart);
  return chart;
}

const signal = [
  '//@version=6',
  'indicator("Typed outputs", overlay=true)',
  'factor = input.int(2, "Factor")',
  'scaled = factor * 7',
  'plot(scaled, "Scaled")',
  'plotshape(scaled == 21, title="Buy")',
  'alertcondition(scaled == 21, "Entry", "breakout")',
  'if barstate.islast',
  '    label.new(bar_index, close, "last")',
].join('\n');

test('Pine 宿主按名称选取布尔输出并按需返回变量、告警和绘图', async () => {
  const chart = await seed();
  const summary = await hostAction('chart.run_script', { chartSlug: chart, scriptSource: signal, lastBars: 2 });
  expect(summary).toMatchObject({ ok: true, result: {
    series: [{ title: 'Scaled', tail: [14, 14] }, { title: 'Buy', style: 'shape', tail: [false, false] }],
  } });
  expect(summary.result).not.toHaveProperty('drawings');
  expect(summary.result).not.toHaveProperty('alerts');
  const detailed = await hostAction('chart.run_script', {
    chartSlug: chart, scriptSource: signal, lastBars: 2, outputNames: ['Buy'], inputs: { factor: 3 },
    include: ['alerts', 'variables', 'drawings'],
  });
  expect(detailed).toMatchObject({ ok: true, result: {
    series: [{ title: 'Buy', style: 'shape', tail: [true, true] }],
    variables: { scaled: 21 },
    alertConditions: ['Entry'],
    alerts: [{ title: 'Entry', message: 'breakout' }, { title: 'Entry', message: 'breakout' }],
    drawings: { __labels__: [expect.objectContaining({ text: 'last' })] },
  } });
});

test('Pine 策略属性从上图、文档到原生回测账本保持一致', async () => {
  const chart = await seed();
  const source = '//@version=6\nstrategy("Capital", initial_capital=1000)\nplot(close, "Price")';
  const props = { initial_capital: 24680 };
  const applied = await hostAction('chart.apply_script', { chartSlug: chart, scriptSource: source, props });
  expect(applied).toMatchObject({ ok: true, result: { studyId: expect.any(String) } });
  const study = (applied.result as { studyId: string }).studyId;
  const saved = await hostAction('chart.get_state', { chartSlug: chart, detail: 'full' });
  expect(saved).toMatchObject({ ok: true, result: { document: { studies: [{ studyId: study, scriptSource: source, props }] } } });
  const report = await hostAction('chart.backtest.run', { chartSlug: chart, studyId: study, wait: true, waitMs: 60000 });
  expect(report).toMatchObject({ ok: true, result: { metrics: { finalEquity: 24680, trades: 0 } } });
});

test('Pine 在 BTC 小时图上读取 ETH 四小时行情并按收盘周期对齐', async () => {
  const chart = await seed();
  const source = [
    '//@version=6',
    'indicator("Secondary")',
    'stamp = request.security("binance:spot:ETH/USDT", "240", close > 0 ? time : na)',
    'plot(stamp, "ETH time")',
  ].join('\n');
  const response = await hostAction('chart.run_script', { chartSlug: chart, scriptSource: source, lastBars: 13 });
  expect(response, String(response.message)).toMatchObject({ ok: true, result: { series: [{ title: 'ETH time' }] } });
  const { series } = response.result as { series: [{ tail: number[] }] };
  // 最后一根可能仍在交易，未收盘的 ETH 四小时价格不能参与历史对齐断言。
  const stamps = series[0].tail.slice(0, -1);
  expect(stamps).toHaveLength(12);
  const step = 4 * 60 * 60 * 1000;
  for (const [i, stamp] of stamps.entries()) {
    expect(stamp, JSON.stringify(stamps)).toBeGreaterThan(0);
    expect(stamp % step).toBe(0);
    if (i >= 4) expect(stamp - stamps[i - 4]!).toBe(step);
  }
});

test('Pine 跨标的高周期行情不可用时禁止上图和生成回测报告', async () => {
  const chart = await seed();
  const source = [
    '//@version=6',
    'strategy("Missing secondary")',
    'other = request.security("missingvenue:spot:BTC/USDT", "240", close)',
    'if na(other)',
    '    strategy.entry("invalid", strategy.long)',
  ].join('\n');
  for (const name of ['chart.apply_script', 'chart.backtest.run']) {
    const failed = await hostAction(name, { chartSlug: chart, scriptSource: source });
    expect(failed, name).toMatchObject({ ok: false, code: 'data-unavailable', message: expect.stringContaining('missingvenue') });
  }
  const saved = await hostAction('chart.get_state', { chartSlug: chart, detail: 'full' });
  expect(saved).toMatchObject({ ok: true, result: { document: { studies: [], reports: [] } } });
});

test('Pine 历史逐笔缺失时阻止 footprint 策略回测', async () => {
  const chart = await seed();
  const source = [
    '//@version=6',
    'strategy("Footprint history")',
    'fp = request.footprint(1)',
    'if not na(fp) and fp.delta() > 0',
    '    strategy.entry("Buy", strategy.long)',
  ].join('\n');
  const failed = await hostAction('chart.backtest.run', { chartSlug: chart, scriptSource: source, wait: true, waitMs: 60000 });
  expect(failed).toMatchObject({ ok: false, code: 'data-unavailable', message: expect.stringContaining('订单流') });
  const state = await hostAction('chart.get_state', { chartSlug: chart, detail: 'full' });
  expect(state).toMatchObject({ ok: true, result: { document: { reports: [] } } });
});
