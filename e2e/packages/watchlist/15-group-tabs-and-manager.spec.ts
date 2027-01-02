/**
 * 用户故事 15：自选分组 tablist 与管理页。
 *
 * 直接 seed membership（不依赖 catalog），验证两行 header、分组切换、管理页的
 * 描述/动态标签/浏览天数，以及分享菜单和长图分享浮层。
 */

import { expect, test, type Locator } from '@playwright/test';
import { openChart } from '../../support/trading.ts';
import {
  dataRowCount,
  gridHead,
  openWatchlist,
  seedWatchlist,
  surface,
} from '../../support/watchlist.ts';

const left = (node: Locator) => node.evaluate((el) => el.getBoundingClientRect().left);
const right = (node: Locator) => node.evaluate((el) => el.getBoundingClientRect().right);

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
            sources: ['binance'], lastStatus: 'ok',
          },
        },
      ],
      items: [
        { id: 'i-btc', venue: 'binance', ticker: 'BTCUSDT', family: 'spot', groupId: 'g-core', order: 0, addedAt: 1 },
        { id: 'i-eth', venue: 'binance', ticker: 'ETHUSDT', family: 'spot', groupId: 'g-trend', order: 0, addedAt: 1 },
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
    await expect(page.getByRole('dialog').filter({ has: manager })).toHaveCSS('opacity', '1');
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
    await expect(page.getByRole('dialog').filter({ has: image })).toHaveCSS('opacity', '1');
    await expect(image.locator('canvas')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us15-share-image.png'), fullPage: true });

    await page.keyboard.press('Escape');
    await expect(image).toHaveCount(0);
    await expect(manager).toBeVisible();
    await page.getByTestId('group-manager-close').click();
    await expect(manager).toHaveCount(0);
  });

  test('表格设置内直接管理分组，分享返回后仍能编辑，独立弹窗同步显示', async ({ page }, testInfo) => {
    const panel = surface(page);
    await panel.getByTestId('table-settings-button').click();
    await page.getByTestId('settings-tab-watchlists').click();
    const pane = page.getByTestId('settings-pane-watchlists');
    const manager = pane.getByTestId('group-manager');
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(manager).toContainText(/动态|Dynamic/);
    await expect(manager).toContainText(/天浏览|days viewed/);
    await expect(manager.getByTestId('group-manager-close')).toHaveCount(0);
    await expect(pane.getByTestId('settings-open-group')).toBeVisible();
    await expect(pane.getByTestId('settings-create-group')).toBeVisible();
    const row = manager.getByTestId('group-manager-row-g-core');
    await row.getByRole('button', { name: /绿|Green/ }).click();
    await expect(row.getByRole('button', { name: /绿|Green/ })).toHaveAttribute('aria-pressed', 'true');
    await row.getByTestId('group-share-g-core').click();
    await page.getByRole('menuitem', { name: /分享图片|Share image/ }).click();
    await expect(page.getByTestId('group-share-image').locator('canvas')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('group-share-image')).toHaveCount(0);
    await row.getByRole('button', { name: /描述|Description/ }).click();
    await row.getByRole('textbox').fill('长期跟踪');
    await row.getByRole('button', { name: /保存|Save/ }).click();
    await expect(row).toContainText('长期跟踪');
    await page.getByTestId('table-settings').screenshot({ path: testInfo.outputPath('group-settings.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('settings-tab-watchlists')).toBeInViewport({ ratio: 0.95 });
    await expect.poll(() => pane.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath('group-settings-mobile.png') });
    await pane.getByTestId('settings-close').click();
    await panel.getByTestId('group-manage').click();
    const standalone = page.getByTestId('group-manager-row-g-core');
    await expect(standalone).toContainText('长期跟踪');
    await expect(standalone.getByRole('button', { name: /绿|Green/ })).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('group-manager-close').click();
  });

  test('加号跟随最后一组，齿轮打开偏好设置', async ({ page }) => {
    const row = surface(page).getByTestId('group-tabs');
    const tabs = row.getByRole('tablist');
    const create = row.getByTestId('group-create');
    const preferences = row.getByTestId('watchlist-preferences');
    expect(await left(create) - await right(tabs.getByRole('tab').last())).toBeLessThan(6);
    expect(await left(preferences) - await right(create)).toBeGreaterThan(20);
    await preferences.click();
    const dialog = page.locator('.dsh-invest-dialog');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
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

  test('新建分组走宿主弹窗,创建后切到新分组', async ({ page }, testInfo) => {
    const panel = surface(page);
    await panel.getByTestId('group-create').click();
    await page.getByRole('menuitem', { name: /新建分组|New group/ }).click();

    const dialog = page.getByRole('dialog', { name: /新建分组|New group/ });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveCSS('opacity', '1');
    const input = dialog.getByTestId('group-dialog-input');
    await expect(input).toBeFocused();
    await input.fill('弹窗分组');
    await page.screenshot({ path: testInfo.outputPath('us15-group-dialog.png') });
    await dialog.getByTestId('group-dialog-create').click();
    await expect(dialog).toBeHidden();
    await expect(panel.getByTestId('group-tabs')).toContainText('弹窗分组');
  });
  test('390px 窄屏列自适应:成交额让位,表不被裁', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const panel = surface(page);
    await expect(panel.getByTestId('group-tabs')).toBeVisible();
    const headers = gridHead(page);
    await expect(headers).toContainText(/名称|Name/);
    await expect(headers).toContainText(/Change \/ Price|最新价|Price/);
    await expect(headers).toContainText(/走势|Trend/);
    await expect(headers).not.toContainText(/24H 成交额|24H VOL/i);
    // 表格横向滚动由 canvas 自己接管；面板本身不能被表格撑出横向溢出。
    const overflow = await panel.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(overflow).toBeLessThanOrEqual(2);
    await page.screenshot({ path: testInfo.outputPath('us15-narrow-columns.png'), fullPage: true });
  });

});

test.describe('US-15 触屏分组栏', () => {
  test.use({ hasTouch: true, colorScheme: 'dark', viewport: { width: 390, height: 844 } });

  test('横向滚动时加号固定在偏好设置左侧，分组管理可纵向滚动', async ({ page }, testInfo) => {
    await openChart(page);
    await seedWatchlist(page, {
      groups: Array.from({ length: 12 }, (_, order) => ({
        id: `g-${order}`, name: `消费电子与半导体设备材料观察分组 ${order}`, order, parentId: null,
      })),
      items: [],
    });
    await openWatchlist(page);
    const row = surface(page).getByTestId('group-tabs');
    const tabs = row.getByRole('tablist');
    const create = row.getByTestId('group-create');
    const preferences = row.getByTestId('watchlist-preferences');
    await expect(row.getByTestId('group-tab-g-11')).toHaveCount(1);
    for (const button of [row.getByTestId('group-manage'), create, preferences]) {
      const box = await button.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(40);
      expect(box?.height).toBeGreaterThanOrEqual(40);
    }
    const x = await left(create);
    const settingsX = await left(preferences);
    const gap = settingsX - await right(create);
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThanOrEqual(12);
    await tabs.evaluate((el) => { el.scrollLeft = el.scrollWidth; });
    expect(await tabs.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    expect(await left(create)).toBe(x);
    expect(await left(preferences)).toBe(settingsX);
    expect(await right(tabs.getByRole('tab').last())).toBeLessThanOrEqual(x);
    await page.screenshot({ path: testInfo.outputPath('us15-overflow.png'), animations: 'disabled' });
    await row.getByTestId('group-manage').click();
    const manager = page.getByTestId('group-manager');
    await expect(page.getByRole('dialog').filter({ has: manager })).toHaveCSS('opacity', '1');
    const list = manager.locator('.dsh-invest-watchlist-manager-list');
    expect(await list.evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight > el.clientHeight)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('us15-narrow-manager.png') });
  });
});
