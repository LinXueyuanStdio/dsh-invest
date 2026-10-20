/**
 * 图表标签页故事共用的点击动作。
 *
 * 复用交易故事里的「打开图表」：两个故事面对的是同一个右侧栏、同一份恢复逻辑，
 * 各写一份只会让其中一份先烂掉。这里只补标签条自己的定位器。
 *
 * @module e2e/charts/helpers
 */

import { expect, type Locator, type Page } from '@playwright/test';
import { openChart } from '../trading/helpers.ts';

/** 打开 DSH 并等到标签条出现。 */
export async function openChartTabs(page: Page): Promise<Locator> {
  await openChart(page);
  const strip = page.locator('.dsh-invest-chart-tabs');
  await expect(strip).toBeVisible({ timeout: 20_000 });
  return strip;
}

/** 标签条上「打开着的」tab。 */
export function tabs(page: Page): Locator {
  return page.locator('.dsh-invest-chart-tabs [role="tab"]');
}

/** 打开布局菜单（标签条最左的触发器）。 */
export async function openMenu(page: Page): Promise<Locator> {
  await page.locator('.dsh-invest-chart-tabs-menu').click();
  const menu = page.locator('.dsh-invest-workspace-popover');
  await expect(menu).toBeVisible({ timeout: 10_000 });
  return menu;
}
