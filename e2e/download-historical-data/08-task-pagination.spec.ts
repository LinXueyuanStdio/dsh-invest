/**
 * 用户故事 S5：任务列表的 50/页、加载更多、搜索（route 注入 120 个标的）。
 *
 * @module e2e/download-historical-data/task-pagination
 */

import { expect, test } from '@playwright/test';
import { closeMembers, openDownloads, openFirstMembers, shot } from './helpers.ts';

const T0 = Date.UTC(2026, 9, 1);
const T1 = Date.UTC(2026, 9, 7);
const symbols = Array.from({ length: 120 }, (_, index) => `SYM${String(index).padStart(3, '0')}USDT`);

function seriesRow(symbol: string) {
  return {
    seriesId: `binance:usdm:${symbol}:trade:1h`,
    venue: 'binance', marketType: 'usdm', symbol, kind: 'trade', tf: '1h',
    firstTs: T0, lastTs: T1, parts: 1, tailRows: 0, bytes: 100,
    segments: [{ from: T0, to: T1, status: 'covered' }],
    wantedBy: [{ intentId: 'in_e2e', from: T0, to: T1, target: 'range' }],
    blockedBy: [],
  };
}

test.describe('US 历史数据下载 · 任务分页', () => {
  test('120 个标的：首屏 50、还有 70、加载到 100、搜索过滤', async ({ page }, testInfo) => {
    test.slow();
    await page.route('**/dsh-invest/lake/intents', (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      return route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({
          readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(),
          intents: [{
            id: 'in_e2e', venue: 'binance', marketType: 'usdm',
            target: { kind: 'range', from: T0, to: T1 },
            selector: { kind: 'list', symbols, frozen: true },
            kinds: ['trade'], tfs: ['1h'], createdAt: T0, startedAt: T0,
            state: 'running', degraded: 0, seriesTotal: 120, seriesDone: 120, coveragePct: 100,
          }],
        }),
      });
    });
    await page.route('**/dsh-invest/lake/series?**', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({
        readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(),
        series: symbols.map(seriesRow), nextCursor: null,
      }),
    }));
    await page.route('**/dsh-invest/lake/suppressions', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ readOnly: false, writerPid: 1, revision: 1, generatedAt: Date.now(), suppressions: [] }),
    }));

    await openDownloads(page);
    // 120 个标的聚合成一张 venue 卡；大组默认收起。
    await expect(page.getByTestId('downloads-venue-list')).toBeVisible();
    await expect(page.locator('[data-task-id]')).toHaveCount(0);
    await openFirstMembers(page);
    await expect(page.locator('[data-testid="downloads-venue-members"] [data-task-id]')).toHaveCount(50, { timeout: 20_000 });
    await expect(page.locator('button[data-action="venue-members-more"]')).toContainText(/还有 70|70 more/);
    await shot(page, testInfo, 's5-list');

    await page.locator('button[data-action="venue-members-more"]').click();
    await expect(page.locator('[data-testid="downloads-venue-members"] [data-task-id]')).toHaveCount(100, { timeout: 20_000 });
    await shot(page, testInfo, 's5-pages');

    await closeMembers(page);
    await page.getByTestId('downloads-task-search').fill('SYM119');
    // 搜索后主列表只剩一个市场；标的仍从抽屉看。
    await openFirstMembers(page);
    await expect(page.locator('[data-testid="downloads-venue-members"] [data-task-id]')).toHaveCount(1);
    await expect(page.locator('[data-testid="downloads-venue-members"] [data-task-id]').first()).toContainText('SYM119USDT');
    await page.getByTestId('downloads-task-search').fill('NO-SUCH');
    await expect(page.getByTestId('downloads-task-nomatch')).toBeVisible();
    await shot(page, testInfo, 's5-search');
  });
});
