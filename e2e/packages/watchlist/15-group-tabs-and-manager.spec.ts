/**
 * 用户故事 15：自选分组 tablist 与管理页。
 *
 * 直接 seed membership（不依赖 catalog），验证两行 header、分组切换、管理页的
 * 描述/动态标签/浏览天数，以及分享菜单和长图分享浮层。
 */

import { expect, test } from '@playwright/test';
import { openChart } from '../../support/trading.ts';
import {
  dataRowCount,
  gridHead,
  gridLayout,
  openWatchlist,
  seedWatchlist,
  surface,
} from '../../support/watchlist.ts';

function today(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

test.describe('US-15 自选分组 tablist 与管理页', () => {
  test.beforeEach(async ({ page }) => {
    await openChart(page);
    await seedWatchlist(page, {
      groups: [
        { id: 'g-core', name: '核心持仓', parentId: null, order: 0, color: 'accent', description: '核心持仓', views: { [today()]: 2, '2026-01-01': 1 } },
        {
          id: 'g-trend', name: '趋势', parentId: null, order: 1, color: 'blue',
          dynamic: {
            prompt: '成交额前 5', provider: 'deepseek-account', model: 'deepseek-flash',
            sources: ['binance'], autoRefresh: false, intervalSec: 3600, lastStatus: 'ok',
          },
        },
      ],
      items: [
        { id: 'i-btc', instrumentId: 'binance:BTCUSDT', groupId: 'g-core', order: 0, addedAt: 1 },
        { id: 'i-eth', instrumentId: 'binance:ETHUSDT', groupId: 'g-trend', order: 0, addedAt: 1 },
      ],
    });
    await openWatchlist(page);
  });

  test('分组 tablist / 管理页 / 分享菜单 / 长图浮层', async ({ page }, testInfo) => {
    const panel = surface(page);
    const tabs = panel.getByTestId('group-tabs');
    await expect(tabs).toBeVisible();
    await expect(panel.getByTestId('group-tab-g-core')).toContainText('核心持仓');
    await expect(panel.getByTestId('group-tab-g-trend')).toContainText('趋势');
    // 第二行是原来的工具栏，不再与分组下拉挤在一行。
    await expect(panel.locator('input[type="search"]')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us15-group-tabs.png'), fullPage: true });

    await panel.getByTestId('group-tab-g-core').click();
    await expect.poll(() => dataRowCount(page)).toBe(1);
    await expect(panel.getByTestId('watchlist-grid').last().locator('table[role="grid"] tbody tr')).toContainText('BTC');

    await panel.getByTestId('group-manage').click();
    const manager = page.getByTestId('group-manager');
    await expect(manager).toBeVisible();
    await expect(manager).toContainText('核心持仓');
    await expect(manager).toContainText(/动态|Dynamic/);
    await expect(manager).toContainText(/天浏览|days viewed/);
    await page.screenshot({ path: testInfo.outputPath('us15-group-manager.png'), fullPage: true });

    // 分享 Menu：复制 Markdown + 分享图片。
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await manager.getByTestId('group-share-g-core').click();
    // 菜单 portal 到 body:卡片不在管理页的 DOM 里。
    const shareMenu = page.getByRole('menu').last();
    await expect(shareMenu).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us15-share-menu.png'), fullPage: true });
    await shareMenu.getByRole('menuitem', { name: /复制 Markdown|Copy Markdown/ }).click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain('# 核心持仓');
    expect(copied).toContain('BTCUSDT');

    await manager.getByTestId('group-share-g-core').click();
    await page.getByRole('menuitem', { name: /分享图片|Share image/ }).click();
    const image = page.getByTestId('group-share-image');
    await expect(image).toBeVisible();
    await expect(image.locator('canvas')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us15-share-image.png'), fullPage: true });

    await page.getByTestId('group-share-close').click();
    await expect(image).toHaveCount(0);
    await page.getByTestId('group-manager-close').click();
    await expect(manager).toHaveCount(0);
  });

  test('创建分组 Menu 在 tablist 末尾展开', async ({ page }, testInfo) => {
    const panel = surface(page);
    await panel.getByTestId('group-create').click();
    const menu = page.locator('.dsh-invest-watchlist-grouptabsmenu');
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /新建分组|New group/ })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /动态|dynamic/i })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us15-create-menu.png'), fullPage: true });
  });
  test('390px 窄屏列自适应:成交额让位,表不被裁', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const panel = surface(page);
    await expect(panel.getByTestId('group-tabs')).toBeVisible();
    const headers = gridHead(page);
    await expect(headers).toContainText(/名称|Name/);
    await expect(headers).toContainText(/Change \/ Price|最新价|Price/);
    await expect(headers).toContainText(/走势|Trend/);
    await expect(headers).not.toContainText(/24H 成交额|24H VOL/);
    // 表格按可用宽度收列:所有可见列的宽度和不超出表宽(否则就是被裁)。
    const layout = await gridLayout(page);
    const gridWidth = await panel.getByTestId('watchlist-grid').evaluate((element) => element.getBoundingClientRect().width);
    const columnsWidth = layout.columns.reduce((sum, column) => sum + column.width, 0);
    expect(columnsWidth).toBeLessThanOrEqual(Math.ceil(gridWidth) + 2);
    await page.screenshot({ path: testInfo.outputPath('us15-narrow-columns.png'), fullPage: true });
  });

});
