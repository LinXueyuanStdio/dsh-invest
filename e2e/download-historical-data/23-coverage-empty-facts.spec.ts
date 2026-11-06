/**
 * 用户故事 S7：覆盖空态、segbar 与弹窗 facts（真实事实，不是只有状态）。
 *
 * @module e2e/download-historical-data/coverage-empty-facts
 */

import { expect, test } from '@playwright/test';
import { openDownloads, shot } from './helpers.ts';

const T0 = Date.UTC(2026, 9, 1);
const T1 = T0 + 7 * 86_400_000;
const envelope = { readOnly: false, writerPid: 1, revision: 1 };

function install(page: import('@playwright/test').Page, series: unknown[]): Promise<void>[] {
  return [
    page.route('**/dsh-invest/lake/intents', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ ...envelope, generatedAt: Date.now(), intents: series.length === 0 ? [] : [{
        id: 'in_cov', venue: 'binance', marketType: 'usdm',
        target: { kind: 'range', from: T0, to: T1 },
        selector: { kind: 'list', symbols: ['BTCUSDT'], frozen: true },
        kinds: ['trade'], tfs: ['1h'], createdAt: T0, startedAt: T0,
        state: 'running', degraded: 0, seriesTotal: 1, seriesDone: 0, coveragePct: 0,
      }] }),
    })),
    page.route('**/dsh-invest/lake/series?**', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ ...envelope, generatedAt: Date.now(), series, nextCursor: null }),
    })),
    page.route('**/dsh-invest/lake/suppressions', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ ...envelope, generatedAt: Date.now(), suppressions: [] }),
    })),
  ];
}

test.describe('US 历史数据下载 · 覆盖空态与 facts', () => {
  test('空事实：coverage-empty', async ({ page }, testInfo) => {
    await Promise.all(install(page, []));
    await openDownloads(page);
    await page.getByTestId('downloads-page').getByRole('tab', { name: /覆盖|Coverage/ }).click();
    await expect(page.getByTestId('downloads-coverage-empty')).toBeVisible({ timeout: 20_000 });
    await shot(page, testInfo, 's7-coverage-empty');
  });

  test('全绿默认隐藏，切到全部后行是中文数据族与解码标的', async ({ page }, testInfo) => {
    const symbol = '%E5%B8%81%E5%AE%89%E4%BA%BA%E7%94%9F%2FU';
    await Promise.all(install(page, [{
      seriesId: `binance:usdm:${symbol}:trade:1h`,
      venue: 'binance', marketType: 'usdm', symbol, kind: 'trade', tf: '1h',
      firstTs: T0, lastTs: T1, parts: 1, tailRows: 0, bytes: 100,
      segments: [{ from: T0, to: T1, status: 'verified-empty' }],
      wantedBy: [{ intentId: 'in_cov', from: T0, to: T1, target: 'range' }],
      blockedBy: [],
    }]));
    await openDownloads(page);
    await page.getByTestId('downloads-page').getByRole('tab', { name: /覆盖|Coverage/ }).click();
    await expect(page.getByTestId('downloads-coverage-all-green')).toBeVisible();
    await page.locator('button[data-action="coverage-toggle-issues"]').click();
    const row = page.getByTestId('downloads-coverage-row').first();
    await expect(row).toContainText('币安人生/U');
    await expect(row).toContainText(/行情|Market data/);
    await expect(row).not.toContainText('%E5');
    await shot(page, testInfo, 's7-coverage-all-green');
  });

  test('有事实：segbar、行、弹窗 facts', async ({ page }, testInfo) => {
    await Promise.all(install(page, [{
      seriesId: 'binance:usdm:BTCUSDT:trade:1h',
      venue: 'binance', marketType: 'usdm', symbol: 'BTCUSDT', kind: 'trade', tf: '1h',
      firstTs: T0, lastTs: T1, parts: 2, tailRows: 5, bytes: 999,
      segments: [
        { from: T0, to: T0 + 3 * 86_400_000, status: 'covered' },
        { from: T0 + 3 * 86_400_000, to: T1, status: 'missing' },
      ],
      wantedBy: [{ intentId: 'in_cov', from: T0, to: T1, target: 'range' }],
      blockedBy: [],
    }]));
    await openDownloads(page);
    await page.getByTestId('downloads-page').getByRole('tab', { name: /覆盖|Coverage/ }).click();
    await expect(page.getByTestId('downloads-segbar')).toBeVisible();
    await page.getByTestId('downloads-coverage-row').first().click();
    const modal = page.getByTestId('downloads-coverage-dialog');
    await expect(modal).toBeVisible();
    await expect(modal.getByTestId('downloads-coverage-facts')).toContainText(/2|5|999/);
    await shot(page, testInfo, 's7-coverage-facts');
  });
});
