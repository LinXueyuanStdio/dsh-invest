/**
 * 资产页用户故事共用的点击动作。
 *
 * 这里只放「人真的会做的那几步」:进交易页建 Strategy/Executor Session、回到投资导航组点「资产」。
 *
 * @module e2e/asset/helpers
 */

import { expect, type Locator, type Page } from '@playwright/test';
import { openChart } from '../trading/helpers.ts';

/** 资产页根节点。 */
export function assetsSurface(page: Page): Locator {
  return page.locator('.dsh-invest-asset-root');
}

/**
 * 从任意投资页回到资产页:先保证投资 tab 在前台,再点一级导航的「资产」。
 * @param page - Playwright 页面。
 * @returns 资产页根节点。
 */
export async function openAssets(page: Page): Promise<Locator> {
  await openChart(page);
  const nav = page.locator('.dsh-invest-nav-item[data-nav-id="assets"]');
  await expect(nav).toBeVisible({ timeout: 20_000 });
  await nav.click();
  const root = assetsSurface(page);
  await expect(root).toBeVisible({ timeout: 20_000 });
  return root;
}
