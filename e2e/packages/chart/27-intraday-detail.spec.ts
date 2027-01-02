/**
 * 用户故事：进入分时，宽屏自动露出右侧标的详情。
 *
 * 轨迹：宽屏打开贵州茅台 → 点顶栏「分时」→ 详情面板自己出现 → 点「K线」退出，
 * 面板仍留着 → 中等宽度（900）不进详情 → 390 宽的窄屏在底栏「更多」里点「分时」
 * 也不进详情。宽屏判据是图表容器宽度，不是 Vela 的 desktop/mobile 两档。
 * 画法菜单进入分时（与宿主动作 `chart.open_intraday` 同一条 `priceStyle:change`
 * 路径）也自动打开详情。
 *
 * @module e2e/packages/chart/intraday-detail
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { openChartSlugOrUpstream } from '../../support/chart.ts';
import { unique, workspaceDir } from '../../support/env.ts';

const SYMBOL = 'sina.cn:sh600519';
const INSTRUMENT = { venue: 'sina.cn', ticker: 'sh600519' };

/** 种一张可以进分时的贵州茅台日线图。 */
async function seedIntradayChart(slug: string): Promise<void> {
  const charts = join(workspaceDir(), '.dsh', 'invest', 'charts');
  const document = {
    schemaVersion: 2,
    revision: 0,
    instrument: INSTRUMENT,
    timeframe: '60',
    view: { from: 0, to: 0 },
    studies: [],
    drawings: [],
    reports: [],
    name: 'Intraday Detail',
    workspaceInstruments: { c1: INSTRUMENT },
    workspace: {
      version: 1,
      layout: '1',
      timezone: 'Asia/Shanghai',
      sync: {},
      charts: [{
        id: 'c1',
        symbol: SYMBOL,
        provider: 'sina.cn',
        timeframe: '60',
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
  await mkdir(join(charts, slug), { recursive: true });
  await writeFile(join(charts, slug, 'chart.json'), JSON.stringify(document, null, 2));
}

/** 打开种子图，等图和标的都就绪；上游拒绝首屏时返回受限证据。 */
async function openSeeded(page: Page, slug: string): Promise<string | undefined> {
  await seedIntradayChart(slug);
  const upstream = await openChartSlugOrUpstream(page, slug);
  if (upstream !== undefined) return upstream;
  await expect(page.locator('.vela-widget-symbol').first()).toContainText(/600519|贵州茅台|Kweichow/i, {
    timeout: 60_000,
  });
  return undefined;
}

function detailPanel(page: Page) {
  return page.locator('.vela-panel.vela-panel-dsh-invest-stock-detail');
}

function chartRoot(page: Page, slug: string) {
  return page.locator(`.dsh-invest-chart-root[data-chart-slug="${slug}"]`);
}

/** 点全屏把 Invest 页撑开；默认右侧栏约 660px，不是宽屏。 */
async function goFullscreen(page: Page): Promise<void> {
  const fullscreen = page.getByRole('button', { name: /^(Fullscreen|全屏)$/ }).first();
  await expect(fullscreen).toBeVisible({ timeout: 10_000 });
  await fullscreen.click();
}

async function leaveFullscreen(page: Page): Promise<void> {
  const exit = page.getByRole('button', { name: /^(Exit fullscreen|退出全屏)$/ }).first();
  if (await exit.isVisible().catch(() => false)) await exit.click();
}

test.describe('US 分时自动打开标的详情', () => {
  test('宽屏点分时出现详情；退出分时不强行关', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    const slug = unique('intraday-detail-wide');
    const upstream = await openSeeded(page, slug);
    if (upstream !== undefined) {
      testInfo.annotations.push({ type: 'upstream-restriction', description: upstream });
      return;
    }
    await goFullscreen(page);
    await expect.poll(async () => (await chartRoot(page, slug).boundingBox())?.width ?? 0, {
      timeout: 15_000,
    }).toBeGreaterThan(1000);

    const detail = detailPanel(page);
    await expect(detail).toBeHidden();

    const enter = page.locator('[data-action-id="dsh-invest.intraday"]').first();
    await expect(enter).toBeVisible({ timeout: 60_000 });
    await enter.click();
    await expect(page.locator('[data-action-id="dsh-invest.kline"]').first()).toBeVisible({ timeout: 15_000 });
    await expect(detail).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: testInfo.outputPath('intraday-detail-wide.png') });

    const exit = page.locator('[data-action-id="dsh-invest.kline"]').first();
    await expect(exit).toBeVisible({ timeout: 15_000 });
    await exit.click();
    await expect(page.locator('[data-action-id="dsh-invest.intraday"]').first()).toBeVisible({ timeout: 15_000 });
    await expect(detail).toBeVisible({ timeout: 15_000 });
    await page.screenshot({ path: testInfo.outputPath('intraday-detail-after-exit.png') });
    await leaveFullscreen(page);
  });

  test('中等宽度点分时不开详情', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 900, height: 900 });
    const slug = unique('intraday-detail-medium');
    const upstream = await openSeeded(page, slug);
    if (upstream !== undefined) {
      testInfo.annotations.push({ type: 'upstream-restriction', description: upstream });
      return;
    }
    await goFullscreen(page);
    await expect.poll(async () => (await chartRoot(page, slug).boundingBox())?.width ?? 0, {
      timeout: 15_000,
    }).toBeGreaterThan(860);
    await expect.poll(async () => (await chartRoot(page, slug).boundingBox())?.width ?? 0, {
      timeout: 15_000,
    }).toBeLessThanOrEqual(1000);

    const enter = page.locator('[data-action-id="dsh-invest.intraday"]').first();
    await expect(enter).toBeVisible({ timeout: 60_000 });
    await enter.click();
    await expect(page.locator('[data-action-id="dsh-invest.kline"]').first()).toBeVisible({ timeout: 15_000 });
    await expect(detailPanel(page)).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath('intraday-detail-medium.png') });
    await leaveFullscreen(page);
  });

  test('窄屏点分时不开详情', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 390, height: 844 });
    const slug = unique('intraday-detail-narrow');
    const upstream = await openSeeded(page, slug);
    if (upstream !== undefined) {
      testInfo.annotations.push({ type: 'upstream-restriction', description: upstream });
      return;
    }

    await expect(page.locator('.dsh-invest-chart-canvas .vela-workspace')).toHaveAttribute('data-layout', 'mobile', {
      timeout: 30_000,
    });
    const bar = page.locator('.vela-mobilebar');
    await expect(bar).toBeVisible({ timeout: 20_000 });
    await bar.getByRole('button', { name: /更多|More/ }).click();
    const enter = page.locator('.vela-md-row').filter({ hasText: /^(分时|Intraday)$/ });
    await expect(enter).toHaveCount(1, { timeout: 15_000 });
    await enter.click();

    await bar.getByRole('button', { name: /更多|More/ }).click();
    await expect(page.locator('.vela-md-row').filter({ hasText: /^(K线|Candles)$/ })).toHaveCount(1, {
      timeout: 20_000,
    });
    await expect(detailPanel(page)).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(page.locator('.vela-md-list')).toBeHidden({ timeout: 5_000 });
    await page.screenshot({ path: testInfo.outputPath('intraday-detail-narrow.png'), fullPage: true });
  });

  test('画法菜单进入分时（与 chart.open_intraday 同一事件路径）也自动打开详情', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    const slug = unique('intraday-detail-action');
    const upstream = await openSeeded(page, slug);
    if (upstream !== undefined) {
      testInfo.annotations.push({ type: 'upstream-restriction', description: upstream });
      return;
    }
    await goFullscreen(page);
    await expect.poll(async () => (await chartRoot(page, slug).boundingBox())?.width ?? 0, {
      timeout: 15_000,
    }).toBeGreaterThan(1000);
    const detail = detailPanel(page);
    await expect(detail).toBeHidden();
    await page.locator(`.dsh-invest-chart-root[data-chart-slug="${slug}"] .vela-widget-style`).first().click();
    const menu = page.locator('.vela-menu:visible').last();
    await expect(menu).toBeVisible({ timeout: 10_000 });
    await menu.locator('.vela-menu-item').filter({ hasText: /^(分时|Intraday)$/ }).click();
    await expect(page.locator('[data-action-id="dsh-invest.kline"]').first()).toBeVisible({ timeout: 20_000 });
    await expect(detail).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: testInfo.outputPath('intraday-detail-style.png') });
    await leaveFullscreen(page);
  });
});
