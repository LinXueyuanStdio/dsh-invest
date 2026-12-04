/**
 * 用户故事：真实联网的 1m 分时（美股 Tiingo，收盘后显示上一场）。
 *
 * 不打任何 route 替身：`/router/history` 真的打到 provider，再由 provider 打
 * Tiingo。需要 `TIINGO_API_KEY`（e2e 从 .env 传给宿主）；没有就明确 skip。
 * 当前是美股收盘后，视图显示最近一场（上一交易日）的 1m。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { openChartTabs } from '../../support/chart.ts';

const SLUG = 'intraday-real';
const SYMBOL = 'TIINGO:AAPL';

async function seed(): Promise<void> {
  const root = process.env.DSH_E2E_WORKSPACE;
  if (root === undefined || root === '') throw new Error('DSH_E2E_WORKSPACE 未设置');
  const charts = join(root, '.dsh', 'invest', 'charts');
  const document = {
    schemaVersion: 1,
    revision: 0,
    instrument: { venue: 'tiingo', ticker: 'AAPL' },
    symbol: SYMBOL,
    timeframe: 'D',
    view: { from: 0, to: 0 },
    studies: [],
    drawings: [],
    reports: [],
    name: 'Intraday Real',
    workspace: {
      version: 1,
      layout: '1',
      timezone: 'America/New_York',
      sync: {},
      charts: [{
        id: 'c1',
        symbol: SYMBOL,
        provider: 'tiingo',
        timeframe: 'D',
        priceStyle: 'candles',
        bars: 300,
        watermark: true,
        replayWatermark: true,
        indicatorTitles: true,
        indicatorValues: true,
        statuslineParts: { logo: true, name: true, market: true, ohlc: true, change: true },
        drawings: { version: 1, drawings: [] },
        indicators: { manifest: [], natives: [] },
      }],
      activeCellId: 'c1',
      timeframeFavorites: ['1', '15', '60', '240', 'D', 'W'],
      panels: { open: '' },
    },
  };
  await mkdir(join(charts, SLUG), { recursive: true });
  await writeFile(join(charts, SLUG, 'chart.json'), JSON.stringify(document, null, 2));
  await writeFile(join(charts, 'index.json'), JSON.stringify({ schemaVersion: 1, open: [SLUG], active: SLUG }, null, 2));
}

test.describe('US-24 真实联网 · 分时', () => {
  test('Tiingo 真实 1m：上一场分时画出', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    test.skip((process.env.TIINGO_API_KEY ?? '') === '', '没有 TIINGO_API_KEY');
    await seed();
    await openChartTabs(page);
    const action = page.getByRole('button', { name: /^(分时|Intraday)$/u }).first();
    await expect(action).toBeVisible({ timeout: 30_000 });
    await action.click();
    const view = page.locator('[data-testid="intraday-view"]');
    await expect(view).toBeVisible({ timeout: 30_000 });
    await expect(view).toHaveAttribute('data-status', 'ready', { timeout: 90_000 });
    const points = await view.locator('.dsh-invest-intraday-price').getAttribute('points');
    expect(points?.trim().split(/\s+/).length ?? 0).toBeGreaterThan(2);
    await expect(view).toContainText(/均价|Avg/);
    for (let i = 0; i < 3; i += 1) {
      const close = page.locator('[data-slot="toast-close"]').first();
      if (!(await close.isVisible().catch(() => false))) break;
      await close.click({ timeout: 3_000 }).catch(() => undefined);
    }
    await page.screenshot({ path: testInfo.outputPath('us24-real-intraday.png'), fullPage: true });
    await view.screenshot({ path: testInfo.outputPath('us24-real-intraday-view.png') });
  });
});
