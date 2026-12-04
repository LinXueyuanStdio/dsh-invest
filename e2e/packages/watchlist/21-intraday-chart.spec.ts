/**
 * 用户故事：自选点进详情页，把详情图的 Vela 图切到「分时」。
 *
 * 行为轨迹：种一只贵州茅台到自选 → 点行 → 打开整页详情（`instrument-detail-page`，
 * 不是 dock）→ 详情图顶栏点「分时」→ 分时视图盖住 stage → 截图。
 *
 * dock 面板刻意不画第二张图（主图已经是 K 线），所以这条故事必须走整页详情；
 * 它证明详情图自己的 Vela 顶栏装了动作、事件只落到详情容器、读取带结构化字段。
 */
import { expect, test } from '@playwright/test';
import { openChart } from '../../support/trading.ts';
import { clickRow, openWatchlist, rowOf, seedWatchlist, surface } from '../../support/watchlist.ts';

test.describe('US-22 详情图 · 分时', () => {
  test.beforeEach(async ({ page }) => {
    await openChart(page);
    await seedWatchlist(page, {
      groups: [{ id: 'g-core', name: '核心', parentId: null, order: 0 }],
      items: [{ id: 'i-600519', instrumentId: 'eastmoney.sh.stock:600519', groupId: 'g-core', order: 0, addedAt: 1 }],
    });
    await openWatchlist(page);
  });

  test('点「分时」→ 详情图里画出分时', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const minuteRequests: string[] = [];
    await page.route('**/dsh-invest/router/history*', async (route) => {
      const url = new URL(route.request().url());
      const timeframe = url.searchParams.get('timeframe') ?? '';
      const from = Number(url.searchParams.get('from') ?? '0');
      const to = Number(url.searchParams.get('to') ?? '0');
      if (timeframe !== '1m' && timeframe !== '1d') {
        await route.continue();
        return;
      }
      if (timeframe === '1m') {
        minuteRequests.push(url.toString());
        expect(url.searchParams.get('ticker')).toBe('600519');
        expect(url.searchParams.has('instrument')).toBe(false);
      }
      const bars = timeframe === '1d'
        ? [{ time: from - 2 * 86_400_000, open: 1490, high: 1500, low: 1480, close: 1495, volume: 1e6 }]
        : Array.from({ length: 240 }, (_, index) => {
          const price = 1500 + Math.sin(index / 12) * 12 + index * 0.02;
          return {
            time: from + index * 60_000,
            open: price,
            high: price + 0.5,
            low: price - 0.5,
            close: price,
            volume: 100 + index,
            quoteVolume: (100 + index) * price,
          };
        });
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, asOf: Date.now(), data: { venue: url.searchParams.get('venue') ?? 'eastmoney.sh.stock', bars } }),
      });
    });

    const panel = surface(page);
    await expect(rowOf(page, '600519')).toHaveCount(1);
    await clickRow(page, '600519');

    const detail = page.getByTestId('instrument-detail-page').last();
    await expect(detail).toBeVisible({ timeout: 25_000 });
    const chart = page.getByTestId('instrument-detail-chart').last();
    await expect(chart).toBeAttached({ timeout: 25_000 });
    const block = page.getByTestId('instrument-detail-chart-block').last();
    const action = block.getByRole('button', { name: /^(分时|Intraday)$/u }).last();
    await expect(action).toBeAttached({ timeout: 25_000 });
    await action.evaluate((element) => (element as HTMLElement).click());

    const view = detail.getByTestId('intraday-view').last();
    await expect(view).toBeVisible({ timeout: 30_000 });
    await expect(view).toHaveAttribute('data-status', 'ready', { timeout: 30_000 });
    await expect(view).toContainText(/均价|Avg/);
    const points = await view.locator('.dsh-invest-intraday-price').getAttribute('points');
    expect(points?.trim().split(/\s+/).length ?? 0).toBeGreaterThan(2);
    expect(minuteRequests.length).toBeGreaterThanOrEqual(1);

    for (let i = 0; i < 3; i += 1) {
      const close = page.locator('[data-slot="toast-close"]').first();
      if (!(await close.isVisible().catch(() => false))) break;
      await close.click({ timeout: 3_000 }).catch(() => undefined);
    }
    await page.screenshot({ path: testInfo.outputPath('us22-detail-intraday.png'), fullPage: true });
    await view.screenshot({ path: testInfo.outputPath('us22-detail-intraday-view.png') });
  });
});
