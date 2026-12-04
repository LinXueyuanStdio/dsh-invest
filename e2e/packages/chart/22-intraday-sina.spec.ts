/**
 * 用户故事：真实联网的 A 股分时（新浪 `sina.cn`，1m 带成交额）。
 *
 * 不打 route 替身：`/router/history?timeframe=1m` 真的打到新浪公开端点；1m 的
 * `amount` 映射成 `quoteVolume`，视图用 `vwapOf` 画均价虚线。A 股收盘后显示
 * 当天 09:30–15:00 的最近一场。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { openChartTabs } from '../../support/chart.ts';

const SLUG = 'intraday-sina';
const SYMBOL = 'sina.cn:sh600519';

async function seed(): Promise<void> {
  const root = process.env.DSH_E2E_WORKSPACE;
  if (root === undefined || root === '') throw new Error('DSH_E2E_WORKSPACE 未设置');
  const charts = join(root, '.dsh', 'invest', 'charts');
  const document = {
    schemaVersion: 1,
    revision: 0,
    instrument: { venue: 'sina.cn', ticker: 'sh600519' },
    symbol: SYMBOL,
    timeframe: 'D',
    view: { from: 0, to: 0 },
    studies: [],
    drawings: [],
    reports: [],
    name: 'Intraday Sina',
    workspace: {
      version: 1,
      layout: '1',
      timezone: 'Asia/Shanghai',
      sync: {},
      charts: [{
        id: 'c1',
        symbol: SYMBOL,
        provider: 'sina.cn',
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

test.describe('US-29 真实联网 · A 股分时（新浪）', () => {
  test('真实 1m：分时 + 均价线', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await seed();
    await openChartTabs(page);
    const action = page.getByRole('button', { name: /^(分时|Intraday)$/u }).first();
    await expect(action).toBeVisible({ timeout: 45_000 });
    await action.click();
    const view = page.locator('[data-testid="intraday-view"]');
    await expect(view).toBeVisible({ timeout: 30_000 });
    await expect(view).toHaveAttribute('data-status', 'ready', { timeout: 120_000 });
    const points = await view.locator('.dsh-invest-intraday-price').getAttribute('points');
    expect(points?.trim().split(/\s+/).length ?? 0).toBeGreaterThan(2);
    // 新浪 1m 带 amount → 均价线必须存在。
    await expect(view.locator('.dsh-invest-intraday-average')).toHaveCount(1);
    await expect(view).toContainText(/均价|Avg/);
    await expect(view).not.toContainText(/Avg —|均价 —/);
    for (let i = 0; i < 3; i += 1) {
      const close = page.locator('[data-slot="toast-close"]').first();
      if (!(await close.isVisible().catch(() => false))) break;
      await close.click({ timeout: 3_000 }).catch(() => undefined);
    }
    await page.screenshot({ path: testInfo.outputPath('us29-sina-intraday.png'), fullPage: true });
    await view.screenshot({ path: testInfo.outputPath('us29-sina-intraday-view.png') });
  });
});
