/**
 * 用户故事：真实联网的另一个 provider（Alpaca，美股 1m）。
 *
 * 不打 route 替身；Alpaca 1m 只有 `v`（成交量），没有成交额 —— 视图必须照画价格线、
 * **不画均价**（不拿 volume×price 冒充）。需要 APCA Key；没有就 skip。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { openChartTabs } from '../../support/chart.ts';

const SLUG = 'intraday-alpaca';
const SYMBOL = 'alpaca:AAPL';

async function seed(): Promise<void> {
  const root = process.env.DSH_E2E_WORKSPACE;
  if (root === undefined || root === '') throw new Error('DSH_E2E_WORKSPACE 未设置');
  const charts = join(root, '.dsh', 'invest', 'charts');
  const document = {
    schemaVersion: 1,
    revision: 0,
    instrument: { venue: 'alpaca', ticker: 'AAPL' },
    symbol: SYMBOL,
    timeframe: 'D',
    view: { from: 0, to: 0 },
    studies: [],
    drawings: [],
    reports: [],
    name: 'Intraday Alpaca',
    workspace: {
      version: 1,
      layout: '1',
      timezone: 'America/New_York',
      sync: {},
      charts: [{
        id: 'c1',
        symbol: SYMBOL,
        provider: 'alpaca',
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

test.describe('US-27 真实联网 · Alpaca 分时', () => {
  test('Alpaca 真实 1m：价格线，不伪造均价', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    test.skip(
      (process.env.APCA_API_KEY_ID ?? '') === '' || (process.env.APCA_API_SECRET_KEY ?? '') === '',
      '没有 APCA_API_KEY_ID / APCA_API_SECRET_KEY',
    );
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
    // Alpaca 1m 没有成交额：均价线必须缺席，facts 里是「—」。
    await expect(view.locator('.dsh-invest-intraday-average')).toHaveCount(0);
    await expect(view).toContainText(/均价|Avg/);
    await expect(view).toContainText(/Avg —|均价 —/);
    for (let i = 0; i < 3; i += 1) {
      const close = page.locator('[data-slot="toast-close"]').first();
      if (!(await close.isVisible().catch(() => false))) break;
      await close.click({ timeout: 3_000 }).catch(() => undefined);
    }
    await page.screenshot({ path: testInfo.outputPath('us27-alpaca-intraday.png'), fullPage: true });
    await view.screenshot({ path: testInfo.outputPath('us27-alpaca-intraday-view.png') });
  });
});
