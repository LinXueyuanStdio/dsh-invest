/**
 * 文档截图套件的公共动作。
 *
 * 每条故事只负责说明「这张图要证明哪一页」，导航与等待都收在这里；
 * 图片同时写进本次 e2e 产物与 `apps/docs/content/_screenshots/`，
 * 后者是 Blume 的内容资源目录，会被 `./_screenshots/<编号>-<slug>.png` 引用。
 *
 * @module e2e/docs/helpers
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { expect, type Page, type TestInfo } from '@playwright/test';
import { openChartTabs } from '../packages/chart/helpers.ts';
import { openHome } from '../packages/home/helpers.ts';
import { openManager } from '../packages/download/helpers.ts';
import { envelope, mockDetail, openDetail, seedTencentSymbol } from '../packages/stock-detail/helpers.ts';
import {
  createStrategy,
  openChart,
  openExchangeTab,
  openProviderSettings,
  openTrading,
  passModalGates,
} from '../packages/executor-session/helpers.ts';
import { openWatchlist, seedWatchlist, surface } from '../packages/watchlist/helpers.ts';
import { appUrl } from '../support/env.ts';

const DOCS_DIR = resolve(process.cwd(), 'apps/docs/content/_screenshots');

/** 写一张文档图：本次产物 + 内容资源目录。 */
export async function docShot(page: Page, testInfo: TestInfo, name: string, fullPage = true): Promise<void> {
  await page.waitForTimeout(500);
  const png = await page.screenshot({ fullPage });
  await mkdir(DOCS_DIR, { recursive: true });
  await writeFile(join(DOCS_DIR, `${name}.png`), png);
  await writeFile(testInfo.outputPath(`${name}.png`), png);
  await testInfo.attach(name, { body: png, contentType: 'image/png' });
}

/** 打开 Plugins → 投资详情页。 */
async function openPlugin(page: Page): Promise<void> {
  await page.goto(appUrl(), { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  await passModalGates(page);
  const plugins = page.getByRole('button', { name: /^Plugins$|^插件$/ }).first();
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await passModalGates(page);
    if (await plugins.click({ timeout: 3_000 }).then(() => true, () => false)) break;
    await page.waitForTimeout(500);
  }
  const card = page.getByRole('button', { name: /^(View|查看) (投资|Invest)$/ }).first();
  await expect(card).toBeVisible({ timeout: 20_000 });
  await card.click({ timeout: 10_000 });
  await expect(page.getByTestId('settings-board')).toBeVisible({ timeout: 20_000 });
  // 插件元数据是异步读的，骨架屏会拍成一张只有灰条的图。
  await page.getByText(/Get started|开始使用/).first().waitFor({ state: 'visible', timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(800);
}

/** 打开设置对话框并切到某个分区。 */
async function openSettingsTab(page: Page, tab: RegExp): Promise<void> {
  await openChart(page);
  const dialog = page.locator('.dsh-invest-dialog');
  if (!(await dialog.isVisible().catch(() => false))) {
    await page.locator('.dsh-invest-chart-settings').click({ timeout: 8_000 });
  }
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  await dialog.getByRole('tab', { name: tab }).first().click();
  await page.waitForTimeout(400);
}

/** 图表页：等 K 线画出来再截。 */
async function prepareChart(page: Page): Promise<void> {
  await openChartTabs(page);
  await expect(page.locator('.dsh-invest-chart-root')).toBeVisible({ timeout: 20_000 });
  // 首屏 chart.json 恢复、选源、bars 到达是异步的；空画布会拍成一张只剩工具栏的图。
  await page.locator('canvas').first().waitFor({ state: 'visible', timeout: 30_000 }).catch(() => {});
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(8000);
}

/** 自选：先写两条 membership，再打开面板。 */
async function prepareWatchlist(page: Page): Promise<void> {
  await openChart(page);
  await seedWatchlist(page, {
    groups: [{ id: 'g-doc', name: '核心', parentId: null, order: 0, color: 'accent' }],
    items: [
      { id: 'i-btc', instrumentId: 'binance:BTCUSDT', groupId: 'g-doc', order: 0, addedAt: 1 },
      { id: 'i-eth', instrumentId: 'binance:ETHUSDT', groupId: 'g-doc', order: 1, addedAt: 1 },
    ],
  });
  const panel = await openWatchlist(page);
  await expect(panel.locator('tbody tr')).toHaveCount(2, { timeout: 20_000 });
  // 等报价真的回来；「Waiting for quotes / —」不是可用的文档图。
  await expect(panel).not.toContainText(/Waiting for quotes|等待行情/, { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(2500);
}

/** 各页面要拍的界面。 */
export type DocsSurface =
  | 'home' | 'chart' | 'watchlist' | 'trading'
  | 'providers-form' | 'providers-list' | 'accounts' | 'plugin' | 'plugin-channel'
  | 'symbol-search' | 'detail' | 'downloads'
  | 'settings-general' | 'settings-about';

/** 打开并等待某个界面稳定。 */
export async function prepareSurface(page: Page, surfaceName: DocsSurface): Promise<void> {
  switch (surfaceName) {
    case 'home':
      await openHome(page);
      await page.waitForTimeout(2500);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1200);
      await openHome(page);
      await page.waitForTimeout(2500);
      return;
    case 'chart':
      await prepareChart(page);
      return;
    case 'watchlist':
      await prepareWatchlist(page);
      return;
    case 'trading':
      await openTrading(page);
      await createStrategy(page, 'btc-momentum', 'BTC 动量策略');
      await page.waitForTimeout(800);
      return;
    case 'providers-form':
    case 'providers-list': {
      const list = await openProviderSettings(page);
      await expect(list).toBeVisible({ timeout: 20_000 });
      const trigger = page.getByTestId('provider-config-picker-trigger');
      for (let attempt = 0; attempt < 12; attempt += 1) {
        if (await trigger.isVisible().catch(() => false)) break;
        const retry = page.getByRole('button', { name: /重试|Retry/i }).first();
        if (await retry.count()) await retry.click().catch(() => {});
        await page.waitForTimeout(1000);
      }
      await expect(trigger).toBeVisible({ timeout: 30_000 });
      await trigger.click();
      const search = page.getByTestId('provider-config-search');
      await expect(search).toBeVisible({ timeout: 10_000 });
      await search.fill('binance');
      const option = page.getByTestId('provider-config-picker-option-binance');
      await expect(option).toBeVisible({ timeout: 20_000 });
      if (surfaceName === 'providers-form') {
        await option.click();
        await expect(page.getByTestId('provider-config-form-apiKey')).toBeVisible({ timeout: 20_000 });
      }
      await page.waitForTimeout(500);
      return;
    }
    case 'accounts':
      await openExchangeTab(page);
      await page.waitForTimeout(600);
      return;
    case 'plugin':
      await openPlugin(page);
      await page.waitForTimeout(600);
      return;
    case 'plugin-channel': {
      await openPlugin(page);
      const row = page.getByTestId('settings-general-channel');
      await expect(row).toBeVisible({ timeout: 20_000 });
      await row.scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      return;
    }
    case 'symbol-search': {
      await prepareChart(page);
      await page.locator('.vela-widget-symbol').first().click();
      await expect(page.locator('.vela-sp-input')).toBeVisible({ timeout: 10_000 });
      await page.waitForTimeout(800);
      return;
    }
    case 'detail': {
      await mockDetail(page, 'news', envelope('news', {
        items: [{ id: 'n1', title: '示例资讯', source: '示例源', publishedAt: Date.now(), url: 'https://example.com' }],
      }));
      await mockDetail(page, 'profile', envelope('profile', {
        title: '贵州茅台',
        subtitle: '600519 · 白酒',
        sections: [{ id: 'overview', title: '公司概况', kind: 'facts', facts: [{ label: '公司全称', value: '贵州茅台酒股份有限公司' }] }],
      }));
      await seedTencentSymbol(page, '600519');
      await openDetail(page);
      await page.waitForTimeout(800);
      return;
    }
    case 'downloads': {
      const manager = await openManager(page);
      await expect(manager).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(600);
      return;
    }
    case 'settings-general':
      await openSettingsTab(page, /通用|General/);
      return;
    case 'settings-about':
      await openSettingsTab(page, /关于|About/);
      return;
  }
}
