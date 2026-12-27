/**
 * 用户故事：A 股单标的的十年日线。
 *
 * 这是「全市场近十年」窗口形状的验收：480 天窗口、跨 2016–2026 的休市日历、
 * 上市前的首根对齐。全市场那条不进 CI（5224 只 × 8 个窗口约两天）。
 *
 * @module e2e/packages/download/08-a-share-history
 */

import { expect, test, type Page } from '@playwright/test';
import {
  dayAgo,
  expectIntentDone,
  expectSeriesComplete,
  expectSeriesData,
  intentSeries,
  openLedger,
  openManager,
  submitCase,
  symbolsMatching,
  waitForMarket,
  waitIntentsSettled,
} from './helpers.ts';

async function openStockLedger(page: Page, ticker: string) {
  await page.route('**/dsh-invest/catalog/**', (route) => route.abort());
  const manager = await openManager(page);
  const market = await waitForMarket(page, 'tencent:stock');
  // 注册市场早于目录就绪。精确等到目标代码可搜，避免通用选标器回退到第一行。
  const matches = () => symbolsMatching(page, 'tencent', 'stock', ticker);
  if (!(await matches()).includes(ticker)) {
    const refresh = await page.request.post(new URL('/dsh-invest/catalog/refresh', page.url()).href, {
      data: { targets: [{ venue: 'tencent' }] },
    });
    expect(refresh.ok()).toBe(true);
    await expect.poll(matches, { timeout: 120_000, intervals: [1_000, 2_000] }).toContain(ticker);
  }
  await openLedger(page, manager, 'tencent:stock');
  return market;
}

test('000001 从 2016-12-06 到最近的日线全部下完', async ({ page }, testInfo) => {
  test.setTimeout(900_000);
  const market = await openStockLedger(page, '000001');

  const id = await submitCase(page, 'tencent::stock', {
    id: 'ten-year',
    action: 'static',
    from: '2016-12-06',
    to: dayAgo(1),
    tfs: ['1d'],
    symbols: ['000001'],
  });
  const settled = await waitIntentsSettled(page, [id], 600_000);
  const done = settled.get(id)!;
  expectIntentDone(done);
  expect(done.selector.symbols).toEqual(['000001']);

  const rows = await intentSeries(page, id);
  expectSeriesComplete(rows, done.selector.symbols.length, done.tfs.length);
  const window = {
    from: done.target.from,
    ...(done.target.to === undefined ? {} : { to: done.target.to }),
  };
  for (const row of rows) await expectSeriesData('tencent:stock', row, window, market);

  /*
   * 十年 ≈ 2400 个交易日的完整性由 expectSeriesData 的日历校验 + 首根时间证明；
   * 不能看 tailRows —— 湖缓存的段被压实进 part 之后，tailRows 恒为 0。
   */
  expect(rows[0]!.firstTs).toBeLessThanOrEqual(Date.parse('2016-12-09T00:00:00Z'));
  await page.screenshot({ path: testInfo.outputPath('a-share-ten-year.png'), fullPage: true });
});

test('2016 年后上市的 300750：上市前窗口收敛成 verified-empty，下载仍 done', async ({ page }) => {
  test.setTimeout(900_000);
  const market = await openStockLedger(page, '300750');

  const id = await submitCase(page, 'tencent::stock', {
    id: 'ten-year-late-listing',
    action: 'static',
    from: '2016-12-06',
    to: dayAgo(1),
    tfs: ['1d'],
    symbols: ['300750'],
  });
  const settled = await waitIntentsSettled(page, [id], 600_000);
  const done = settled.get(id)!;
  expectIntentDone(done);
  expect(done.selector.symbols).toEqual(['300750']);

  const rows = await intentSeries(page, id);
  expectSeriesComplete(rows, done.selector.symbols.length, done.tfs.length);
  const window = {
    from: done.target.from,
    ...(done.target.to === undefined ? {} : { to: done.target.to }),
  };
  for (const row of rows) await expectSeriesData('tencent:stock', row, window, market);

  // 宁德时代 2018-06-11 上市；首根不会早于这一天，上市前的窗口不能算 missing。
  expect(rows[0]!.firstTs).toBeGreaterThanOrEqual(Date.parse('2018-06-11T00:00:00Z'));
  expect(rows[0]!.segments.every((segment) => segment.status !== 'missing')).toBe(true);
});
