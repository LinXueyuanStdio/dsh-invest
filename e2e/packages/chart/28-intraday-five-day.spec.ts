/**
 * 用户故事：5 日分时用现有 5m 历史拼最近 5 场，并在分时里接入已有的副图指标。
 *
 * route 替身喂最近 5 场的 5m/1m 与 1d 历史（按真实 venue 时钟生成，不依赖上游）：
 * 点顶栏「5日」→ 5m 请求带窗口覆盖 5 场、画布记 5 个交易日分段 → 截图；
 * 再从已有「指标」入口添加 MACD → 出现独立副图 pane 与 MACD 图例 → 截图；
 * 切回「分时」再点「K线」退出，原周期恢复。
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { openChartSlug } from '../../support/chart.ts';
import { mockHistory, seed, SLUG } from './fixtures/intraday.ts';

async function closeDetailPanel(page: Page): Promise<void> {
  const close = page.locator('.vela-panel.vela-panel-dsh-invest-stock-detail .vela-panel-close').first();
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.waitForTimeout(300);
}

test.describe('US-32 Vela 分时 · 5 日与副图指标', () => {
  test('5日 → 已有指标入口加 MACD 副图 → 分时 → K线', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const requests = await mockHistory(page);
    await seed();
    await openChartSlug(page, SLUG);
    await expect(page.locator('.vela-widget-symbol').first()).toContainText(/600519|贵州茅台/i, { timeout: 60_000 });
    const root = page.locator('.dsh-invest-chart-root');
    await expect(root).toHaveAttribute('data-chart-state', 'ready', { timeout: 60_000 });

    const fiveDay = page.locator('[data-action-id="dsh-invest.intraday5d"]').first();
    await expect(fiveDay).toBeVisible({ timeout: 30_000 });
    await expect(fiveDay).toContainText(/5日|5D/);
    await fiveDay.click();

    await expect(page.locator('[data-action-id="dsh-invest.kline"]').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[data-action-id="dsh-invest.intraday5d"]')).toHaveCount(0);
    // 先到的可能是初始小时线，等五日分时自己的请求再核对窗口。
    await expect.poll(() => requests.urls.some(value =>
      new URL(value).searchParams.get('timeframe') === '5m'), { timeout: 30_000 }).toBe(true);
    const minuteRequests = requests.urls.map((value) => new URL(value))
      .filter((url) => url.searchParams.get('timeframe') === '5m');
    const froms = minuteRequests.map((url) => Number(url.searchParams.get('from'))).filter(Number.isFinite);
    const tos = minuteRequests.map((url) => Number(url.searchParams.get('to'))).filter(Number.isFinite);
    expect(froms.length).toBeGreaterThan(0);
    expect(Math.min(...froms)).toBeLessThanOrEqual(requests.span.from);
    expect(Math.max(...tos)).toBeGreaterThanOrEqual(requests.span.to);
    await expect(page.locator('canvas[data-intraday-mode="5d"]').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('canvas[data-intraday-days="5"]').first()).toBeVisible({ timeout: 30_000 });
    await closeDetailPanel(page);
    await page.waitForTimeout(300);
    await page.screenshot({ path: testInfo.outputPath('intraday-five-day.png') });

    // 副图指标走图表已有的「指标」选择器与 Vela 的独立 pane 机制。
    await expect(page.locator('[data-vela-pane^="pane-"]')).toHaveCount(0);
    const trigger = page.locator('[data-action-id="dsh-invest-indicator--picker"]:visible').first();
    await expect(trigger).toBeVisible({ timeout: 20_000 });
    await trigger.click();
    const dialog = page.locator('.dsh-invest-indicator-dialog');
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    const search = dialog.getByRole('combobox', { name: /搜索指标|Search indicators/ });
    await search.fill('macd');
    const row = dialog.locator('.dsh-invest-indicator-row').filter({ hasText: /MACD/i }).first();
    await expect(row).toBeVisible({ timeout: 20_000 });
    await row.click();
    await row.locator('.dsh-invest-indicator-add').click();
    await expect(row.locator('[data-action="remove"]')).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    await expect(page.locator('[data-vela-pane^="pane-"]')).toHaveCount(1, { timeout: 20_000 });
    await expect(root).toContainText('MACD', { timeout: 20_000 });
    await expect(page.locator('canvas[data-intraday-mode="5d"]').first()).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: testInfo.outputPath('intraday-five-day-macd.png') });

    // 回 1 日分时再退出：K线动作两种分时都有。
    await page.locator('[data-action-id="dsh-invest.intraday"]').first().click();
    await expect(page.locator('[data-action-id="dsh-invest.intraday5d"]').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('canvas[data-intraday-days="1"]').first()).toBeVisible({ timeout: 20_000 });
    await page.locator('[data-action-id="dsh-invest.kline"]').first().click();
    await expect(page.locator('[data-action-id="dsh-invest.intraday5d"]').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-action-id="dsh-invest.kline"]')).toHaveCount(0);
    await expect(root).toHaveAttribute('data-chart-state', 'ready', { timeout: 30_000 });
  });

  test('折线 → 分时 → 五日 → 15 分钟 → 分时 → K 线样式，周期与交互锁跟随最后选择', async ({ page }) => {
    await mockHistory(page);
    const slug = SLUG + '-switch-style';
    await seed('kline', slug);
    await openChartSlug(page, slug);
    const root = page.locator('.dsh-invest-chart-root');
    const style = root.locator('.vela-widget-style').first();
    const tf = root.locator('.vela-widget-tf[aria-current="true"]').first();
    const one = root.locator('[data-action-id="dsh-invest.intraday"]').first();
    const five = root.locator('[data-action-id="dsh-invest.intraday5d"]').first();
    const select = async (label: RegExp) => {
      await style.click();
      await page.locator('.vela-menu:visible').last().locator('.vela-menu-item').filter({ hasText: label }).click();
    };
    await expect(one).toBeVisible({ timeout: 60_000 });
    await expect(root.locator('.vela-sl-ohlc').first()).toBeVisible();
    await select(/^(折线|Line)$/);
    await one.click();
    await expect(root.locator('[data-dsh-intraday]').first()).toBeVisible();
    await five.click();
    await expect(tf).toHaveText(/^5(m|分)/);
    await root.locator('.vela-widget-tf').filter({ hasText: /^15(m|分)/ }).click();
    await expect(tf).toHaveText(/^15(m|分)/);
    await expect(style).toHaveAttribute('aria-label', /折线|Line/);
    await expect(root.locator('[data-dsh-intraday]')).toHaveCount(0);
    await one.click();
    await expect(root.locator('[data-dsh-intraday]').first()).toBeVisible();
    await select(/^(K线|Candles)$/);
    await expect(root).toHaveAttribute('data-chart-state', 'ready');
    await expect(tf).toHaveText(/^1(m|分)/);
    await expect(style).toHaveAttribute('aria-label', /K线|Candles/);
    await expect(root.locator('[data-dsh-intraday]')).toHaveCount(0);
    // 从样式菜单移回绘图区，核对退出分时后十字线能读到真实的 K 线数值。
    await root.hover();
    const readout = root.locator('.vela-sl-ohlc').first();
    await expect(readout).toBeVisible();
    await expect(readout).toContainText(/\d/);
    const file = join(process.env.DSH_E2E_WORKSPACE!, '.dsh', 'invest', 'charts', slug, 'chart.json');
    await expect.poll(async () => {
      const saved = JSON.parse(await readFile(file, 'utf8'));
      return [saved.priceStyle, saved.timeframe, saved.intradayPrevious];
    }).toEqual(['candles', '1', undefined]);
  });

  test('文档已记 5 日分时 → 重开按最近 5 场恢复', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await mockHistory(page);
    await seed('fiveDay');
    await openChartSlug(page, SLUG);
    const root = page.locator('.dsh-invest-chart-root');
    await expect(root).toHaveAttribute('data-chart-state', 'ready', { timeout: 60_000 });
    await expect(page.locator('[data-action-id="dsh-invest.kline"]').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('canvas[data-intraday-mode="5d"]').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('canvas[data-intraday-days="5"]').first()).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: testInfo.outputPath('intraday-five-day-restored.png') });
    await root.locator('[data-action-id="dsh-invest.kline"]').first().click();
    await expect(root.locator('.vela-widget-style').first()).toHaveAttribute('aria-label', /折线|Line/);
    await expect(root.locator('.vela-widget-tf[aria-current="true"]').first()).toHaveText(/^15(m|分)/);
  });
});
