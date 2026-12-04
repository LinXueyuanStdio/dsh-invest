/**
 * 用户故事：真实联网的 A 股分时（TuShare `stk_mins`，带成交额 → 均价线）。
 *
 * 不打 route 替身：`/router/history?timeframe=1m` 真的打到 TuShare，分钟数据带
 * `amount`；宿主把它映射成 `quoteVolume`，视图用 `vwapOf` 画均价虚线。
 * 需要 `TUSHARE_TOKEN`；没有就明确 skip。分钟接口需要单独权限，没权限时上游
 * 回 40203，故事会失败并说明，而不是伪造。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { openChartTabs } from '../../support/chart.ts';

const SLUG = 'intraday-tushare';
const SYMBOL = 'tushare.sh.stock:600519';

async function seed(): Promise<void> {
  const root = process.env.DSH_E2E_WORKSPACE;
  if (root === undefined || root === '') throw new Error('DSH_E2E_WORKSPACE 未设置');
  const charts = join(root, '.dsh', 'invest', 'charts');
  const document = {
    schemaVersion: 1,
    revision: 0,
    instrument: { venue: 'tushare.sh.stock', ticker: '600519' },
    symbol: SYMBOL,
    timeframe: 'D',
    view: { from: 0, to: 0 },
    studies: [],
    drawings: [],
    reports: [],
    name: 'Intraday TuShare',
    workspace: {
      version: 1,
      layout: '1',
      timezone: 'Asia/Shanghai',
      sync: {},
      charts: [{
        id: 'c1',
        symbol: SYMBOL,
        provider: 'tushare.sh.stock',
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

test.describe('US-26 真实联网 · A 股分时（TuShare）', () => {
  test('真实 1m：分时 + 均价线', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    test.skip((process.env.TUSHARE_TOKEN ?? '') === '', '没有 TUSHARE_TOKEN');
    // TuShare `stk_mins` 的免费/低档权限是 1 次/小时；默认不跑，避免拖垮整条 e2e。
    test.skip(process.env.TUSHARE_MINS_E2E !== '1', 'TuShare stk_mins 限流 1 次/小时，只在 TUSHARE_MINS_E2E=1 时手动跑');
    await seed();
    await openChartTabs(page);
    const action = page.getByRole('button', { name: /^(分时|Intraday)$/u }).first();
    await expect(action).toBeVisible({ timeout: 30_000 });
    await action.click();
    const view = page.locator('[data-testid="intraday-view"]');
    await expect(view).toBeVisible({ timeout: 30_000 });
    await expect(view).toHaveAttribute('data-status', 'ready', { timeout: 120_000 });
    const points = await view.locator('.dsh-invest-intraday-price').getAttribute('points');
    expect(points?.trim().split(/\s+/).length ?? 0).toBeGreaterThan(2);
    // TuShare 的 1m 带 amount，宿主映射成 quoteVolume，所以均价线必须存在。
    await expect(view.locator('.dsh-invest-intraday-average')).toHaveCount(1);
    await expect(view).toContainText(/均价|Avg/);
    await expect(view).not.toContainText(/Avg —|均价 —/);
    for (let i = 0; i < 3; i += 1) {
      const close = page.locator('[data-slot="toast-close"]').first();
      if (!(await close.isVisible().catch(() => false))) break;
      await close.click({ timeout: 3_000 }).catch(() => undefined);
    }
    await page.screenshot({ path: testInfo.outputPath('us26-tushare-intraday.png'), fullPage: true });
    await view.screenshot({ path: testInfo.outputPath('us26-tushare-intraday-view.png') });
  });
});
