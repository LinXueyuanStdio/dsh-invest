/**
 * 用户故事 S8：市场健康字段、市场空态、存储 loading/合计/压实/按市场。
 *
 * @module e2e/download-historical-data/market-storage-matrix
 */

import { expect, test } from '@playwright/test';
import { openDownloads, shot } from './helpers.ts';

const envelope = { readOnly: false, writerPid: 1, revision: 1 };

const market = {
  venue: 'binance', marketType: 'usdm', label: 'binance · usdm', symbols: 533,
  kinds: ['trade'], timeframes: ['1h', '1d'],
  calendar: { timezone: 'UTC', sessions: [{ open: '00:00', close: '24:00' }], holidays: [] },
  enabled: true,
  health: {
    state: 'error', backoffUntil: Date.now() + 60_000, lastError: 'upstream 503',
    lastClosedBar: Date.now() - 3_600_000, lagMs: 3_600_000, pendingJobs: 2,
    rate: { barsPerMinute: null, requestsPerMinute: null, weightPerMinute: 6000 },
  },
};

test.describe('US 历史数据下载 · 市场与存储矩阵', () => {
  test('市场健康：state/backoff/error/rate', async ({ page }, testInfo) => {
    test.slow();
    await page.route('**/dsh-invest/lake/markets', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ ...envelope, generatedAt: Date.now(), markets: [market] }),
    }));
    await openDownloads(page);
    await page.getByTestId('downloads-page').getByRole('tab', { name: /市场|Markets/ }).click();
    await expect(page.getByTestId('downloads-market-row')).toHaveCount(1);
    await expect(page.getByTestId('downloads-market-backoff')).toContainText(/Backing off|退避/i);
    await expect(page.getByTestId('downloads-market-error')).toContainText('upstream 503');
    await expect(page.getByTestId('downloads-market-rate')).toContainText('6000');
    await shot(page, testInfo, 's8-market-health');
  });

  test('市场空态 + 存储 loading/合计/压实/按市场', async ({ page }, testInfo) => {
    test.slow();
    await page.route('**/dsh-invest/lake/markets', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ ...envelope, generatedAt: Date.now(), markets: [] }),
    }));
    await page.route('**/dsh-invest/lake/storage', async (route) => {
      await new Promise((resolve) => { setTimeout(resolve, 1_200); });
      return route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({
          ...envelope, generatedAt: Date.now(),
          bytes: { parts: 1000, tail: 200, cache: 300, meta: 40, total: 1540 },
          freeBytes: 123456,
          markets: [{ venue: 'binance', marketType: 'usdm', series: 2, bytes: { parts: 1000, tail: 200, total: 1200 }, unknownParts: 1, unindexedSeries: 2 }],
          compaction: { count: 1, tailBytes: 200, candidates: [{ seriesId: 'binance:usdm:BTCUSDT:trade:1h', tailRows: 10, tailBytes: 200, lastCompactedAt: 0 }] },
          cache: { bytes: 300, series: 2 },
          series: { total: 4, indexed: 2, unindexed: 2, unknown: 1 },
        }),
      });
    });
    await openDownloads(page);
    await page.getByTestId('downloads-page').getByRole('tab', { name: /市场|Markets/ }).click();
    await expect(page.getByTestId('downloads-markets-empty')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('downloads-page').getByRole('tab', { name: /存储|Storage/ }).click();
    await expect(page.getByTestId('downloads-storage-loading')).toBeVisible();
    await expect(page.getByTestId('downloads-storage-totals')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('downloads-storage-series')).toContainText(/4|2/);
    await expect(page.getByTestId('downloads-storage-compaction')).toBeVisible();
    await expect(page.getByTestId('downloads-storage-market')).toHaveCount(1);
    await shot(page, testInfo, 's8-storage-matrix');
  });
});
