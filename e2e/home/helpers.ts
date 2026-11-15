/**
 * 首页用户故事共用的点击动作。
 *
 * 首页是投资 tab 的默认落点(order 0),所以从别的页面回来时只要点一级导航的
 * 「首页」;从冷启动进来则先借 `openChart` 把投资 tab 打开。
 *
 * @module e2e/home/helpers
 */

import { expect, type Locator, type Page } from '@playwright/test';
import { openChart } from '../trading/helpers.ts';

/** 首页根节点。 */
export function homeRoot(page: Page): Locator {
  return page.locator('.dsh-invest-home-root');
}

/**
 * 打开首页。
 * @param page - Playwright 页面。
 * @returns 首页根节点。
 */
export async function openHome(page: Page): Promise<Locator> {
  await openChart(page);
  const nav = page.locator('.dsh-invest-nav-item[data-nav-id="home"]');
  await expect(nav).toBeVisible({ timeout: 20_000 });
  await nav.click();
  const root = homeRoot(page);
  await expect(root).toBeVisible({ timeout: 20_000 });
  return root;
}
