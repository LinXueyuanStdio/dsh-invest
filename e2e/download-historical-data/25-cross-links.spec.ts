/**
 * 用户故事 S7/S8：覆盖与存储互相跳转、Intent 反查任务详情。
 *
 * @module e2e/download-historical-data/cross-links
 */

import { expect, test } from '@playwright/test';
import { openDownloads, shot } from './helpers.ts';

const T0 = Date.UTC(2026, 9, 1);
const T1 = T0 + 7 * 86_400_000;
const envelope = { readOnly: false, writerPid: 1, revision: 1 };

function intent() {
  return {
    id: 'in_link', venue: 'binance', marketType: 'usdm',
    target: { kind: 'range', from: T0, to: T1 },
    selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true },
    kinds: ['trade'], tfs: ['1h'], createdAt: T0, startedAt: T0,
    state: 'running', degraded: 0, seriesTotal: 1, seriesDone: 0, coveragePct: 50,
  };
}

function series() {
  return {
    seriesId: 'binance:usdm:BTCUSDT:trade:1h', venue: 'binance', marketType: 'usdm',
    symbol: 'BTCUSDT', kind: 'trade', tf: '1h', firstTs: T0, lastTs: T1,
    parts: 1, tailRows: 10, bytes: 2048,
    segments: [
      { from: T0, to: T0 + 3 * 86_400_000, status: 'covered' },
      { from: T0 + 3 * 86_400_000, to: T1, status: 'missing' },
    ],
    wantedBy: [{ intentId: 'in_link', from: T0, to: T1, target: 'range' }],
    blockedBy: [],
  };
}

async function install(page: import('@playwright/test').Page): Promise<void> {
  await page.route('**/dsh-invest/lake/intents', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ ...envelope, generatedAt: Date.now(), intents: [intent()] }),
  }));
  await page.route('**/dsh-invest/lake/series?**', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ ...envelope, generatedAt: Date.now(), series: [series()], nextCursor: null }),
  }));
  await page.route('**/dsh-invest/lake/suppressions', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ ...envelope, generatedAt: Date.now(), suppressions: [] }),
  }));
  await page.route('**/dsh-invest/lake/storage', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({
      ...envelope, generatedAt: Date.now(),
      bytes: { parts: 2048, tail: 100, cache: 50, meta: 10, total: 2208 }, freeBytes: 1_000_000,
      markets: [{ venue: 'binance', marketType: 'usdm', series: 1, bytes: { parts: 2048, tail: 100, total: 2148 }, unknownParts: 0, unindexedSeries: 0 }],
      compaction: { count: 1, tailBytes: 100, candidates: [{ seriesId: 'binance:usdm:BTCUSDT:trade:1h', tailRows: 10, tailBytes: 100, lastCompactedAt: 0 }] },
      cache: { bytes: 50, series: 1 },
      series: { total: 1, indexed: 1, unindexed: 0, unknown: 0, wanted: 1 },
    }),
  }));
}

test.describe('US 历史数据下载 · 覆盖↔存储联动', () => {
  test('存储市场 → 覆盖过滤；覆盖行 → Intent → 任务详情', async ({ page }, testInfo) => {
    await install(page);
    await openDownloads(page);
    await page.getByTestId('downloads-page').getByRole('tab', { name: /存储|Storage/ }).click();
    const market = page.getByTestId('downloads-storage-market').first();
    await expect(market).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('downloads-storage-series')).toContainText(/wanted|当前下载/);
    await market.click();
    await expect(page.getByTestId('downloads-page').getByRole('tab', { name: /覆盖|Coverage/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('downloads-coverage-filter')).toBeVisible();
    await shot(page, testInfo, 's8-storage-to-coverage');

    await page.getByTestId('downloads-coverage-row').first().click();
    const modal = page.getByTestId('downloads-coverage-dialog');
    await expect(modal).toBeVisible();
    await modal.locator('button[data-action="coverage-intent"]').first().click();
    await expect(page.getByTestId('downloads-page').getByRole('tab', { name: /安装|Install/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('downloads-task-detail')).toBeVisible();
    await shot(page, testInfo, 's7-coverage-to-task');
    await page.getByTestId('downloads-detail-row').first().click();
    await expect(page.getByTestId('downloads-coverage-filter')).toContainText('binance:usdm:BTCUSDT:trade:1h');
    await shot(page, testInfo, 's7-task-to-coverage');
  });

  test('压实候选 → 覆盖只看该序列', async ({ page }, testInfo) => {
    await install(page);
    await openDownloads(page);
    await page.getByTestId('downloads-page').getByRole('tab', { name: /存储|Storage/ }).click();
    await page.getByTestId("downloads-storage-compaction").locator("[data-series-id=\"binance:usdm:BTCUSDT:trade:1h\"]").first().click();
    await expect(page.getByTestId('downloads-coverage-filter')).toContainText('binance:usdm:BTCUSDT:trade:1h');
    await shot(page, testInfo, 's8-candidate-to-coverage');
  });
});
