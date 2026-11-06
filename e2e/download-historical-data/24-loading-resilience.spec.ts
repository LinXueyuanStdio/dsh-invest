/**
 * 用户故事 S9：读请求慢/挂住时，页面必须在预算内离开「正在读取下载任务…」，
 * 把慢读降级成可重试提示，而不是永久转圈。
 *
 * @module e2e/download-historical-data/loading-resilience
 */

import { expect, test } from '@playwright/test';
import { openDownloads, shot } from './helpers.ts';

const T0 = Date.UTC(2026, 9, 1);
const T1 = T0 + 7 * 86_400_000;

function intent(id: string, symbol: string) {
  return {
    id, venue: 'binance', marketType: 'usdm',
    target: { kind: 'range', from: T0, to: T1 },
    selector: { kind: 'list', symbols: [symbol], frozen: true },
    kinds: ['trade'], tfs: ['1h'], createdAt: T0, startedAt: T0,
    state: 'done', degraded: 0, seriesTotal: 1, seriesDone: 1, coveragePct: 100,
  };
}

function row(symbol: string, intentId: string) {
  return {
    seriesId: `binance:usdm:${symbol}:trade:1h`,
    venue: 'binance', marketType: 'usdm', symbol, kind: 'trade', tf: '1h',
    firstTs: T0, lastTs: T1, parts: 1, tailRows: 0, bytes: 100,
    segments: [{ from: T0, to: T1, status: 'covered' }],
    wantedBy: [{ intentId, from: T0, to: T1, target: 'range' }],
    blockedBy: [],
  };
}

test.describe('US 历史数据下载 · 慢读不卡死', () => {
  test('markets 挂住：5s 后任务区出现，市场错误可重试', async ({ page }, testInfo) => {
    test.slow();
    await page.route('**/dsh-invest/lake/markets', async (route) => {
      await new Promise((resolve) => { setTimeout(resolve, 7_000); });
      return route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(), markets: [] }),
      });
    });
    await openDownloads(page);
    await expect(page.getByTestId('downloads-task-loading')).toBeVisible();
    await expect(page.getByTestId('downloads-task-list')).toBeVisible({ timeout: 12_000 });
    await expect(page.getByTestId('downloads-task-loading')).toHaveCount(0);
    await expect(page.getByTestId('downloads-markets-error')).toBeVisible();
    await shot(page, testInfo, 's9-slow-markets');
  });

  test('一条 series 挂住：8s 后 skipped，另一条卡可见', async ({ page }, testInfo) => {
    test.slow();
    await page.route('**/dsh-invest/lake/intents', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({
        readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(),
        intents: [intent('in_fast', 'AAAUSDT'), intent('in_slow', 'BBBUSDT')],
      }),
    }));
    await page.route('**/dsh-invest/lake/series?**', async (route) => {
      const url = new URL(route.request().url());
      if (url.searchParams.get('intentId') === 'in_slow') {
        await new Promise((resolve) => { setTimeout(resolve, 10_000); });
        return route.fulfill({
          status: 200, contentType: 'application/json',
          body: JSON.stringify({ readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(), series: [row('BBBUSDT', 'in_slow')], nextCursor: null }),
        });
      }
      return route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(), series: [row('AAAUSDT', 'in_fast')], nextCursor: null }),
      });
    });
    await page.route('**/dsh-invest/lake/suppressions', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(), suppressions: [] }),
    }));

    await openDownloads(page);
    await expect(page.locator('[data-task-id]').filter({ hasText: 'AAAUSDT' })).toHaveCount(1, { timeout: 15_000 });
    await expect(page.getByTestId('downloads-skipped')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('downloads-task-loading')).toHaveCount(0);
    await shot(page, testInfo, 's9-slow-series');
  });
});
