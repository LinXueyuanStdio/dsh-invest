/**
 * 首页用户故事共用的点击动作。
 *
 * 首页是投资 tab 的默认落点(order 0),所以从别的页面回来时只要点一级导航的
 * 「首页」;从冷启动进来则先借 `openChart` 把投资 tab 打开。
 *
 * @module e2e/home/helpers
 */

import { expect, type Locator, type Page } from '@playwright/test';
import { dismissStartupGates } from '../charts/helpers.ts';
import { openChart } from '../trading/helpers.ts';

/** 首页根节点。 */
export function homeRoot(page: Page): Locator {
  return page.locator('.dsh-invest-home-root');
}

/**
 * 关掉投资插件的首启引导（`Welcome to DSH Invest`）。
 *
 * 干净 profile 第一次打开投资 tab 时它会自己挂上来，遮罩会吃掉之后每一次点击；
 * `openChart` 的启动门只认宿主自己的登录/预览弹窗，不认这一张。它属于投资插件，
 * 所以放在首页的 helpers 里，而不是改跨套件共用的 `charts/helpers`。
 * @param page - Playwright 页面。
 */
async function dismissInvestOnboarding(page: Page): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const dialog = page.getByRole('dialog', { name: /Welcome to DSH Invest|欢迎使用大烧货投资/ });
    if (await dialog.count() > 0) {
      const close = dialog.getByRole('button', { name: /^Close$|^关闭$/ }).first();
      if (await close.count() > 0) await close.click({ timeout: 4_000 }).catch(() => undefined);
      else await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      continue;
    }
    /*
     * 这一版的首跑引导是页面栈里的一页(D-18),不是弹窗:它盖住整个投资面板,
     * 一级导航的点击会被它拦下。返回键与 Esc 走同一条「写 dismissed」的路。
     */
    const guide = page.locator('[data-testid="onboarding-page"]');
    if (await guide.count() === 0) return;
    await guide.locator('.dsh-invest-page-back').click({ timeout: 4_000 }).catch(() => undefined);
    await guide.waitFor({ state: 'detached', timeout: 5_000 }).catch(() => undefined);
    await page.waitForTimeout(400);
  }
}

/**
 * 打开首页。
 * @param page - Playwright 页面。
 * @returns 首页根节点。
 */
/** 关掉所有会盖住导航的启动门:宿主自己的 Get started/预览,与投资插件的首启引导。 */
async function dismissGates(page: Page): Promise<void> {
  await dismissStartupGates(page);
  await dismissInvestOnboarding(page);
}

export async function openHome(page: Page): Promise<Locator> {
  await openChart(page);
  const nav = page.locator('.dsh-invest-nav-item[data-nav-id="home"]');
  await expect(nav).toBeVisible({ timeout: 20_000 });
  /*
   * `openChart` 在图表已经可见时会提前返回,不会走它自己的启动门流程;而页面刚
   * reload 完时 Get started / 首启引导会在之后才挂上来,遮罩会吃掉这一次点击。
   * 所以每次点击前清一遍,被拦住就等下一帧再清、再点。
   */
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await dismissGates(page);
    try {
      await nav.click({ timeout: 5_000 });
      break;
    } catch (error) {
      if (attempt === 3) throw error;
      await page.waitForTimeout(600);
    }
  }
  await dismissGates(page);
  const root = homeRoot(page);
  await expect(root).toBeVisible({ timeout: 20_000 });
  return root;
}

/**
 * 打开首页并停在「发现」页,等到布局首帧与卡片网格出现。
 *
 * 布局走核心的控制 dataset(WS 推送),所以「网格出现」比「首页根可见」晚一步:
 * 首帧之前外壳只画占位。这里把「点发现 tab + 等 ready」收成一处,三个发现页故事
 * 用同一条轨迹。
 * @param page - Playwright 页面。
 * @returns 首页根节点。
 */
export async function openDiscover(page: Page): Promise<Locator> {
  const root = await openHome(page);
  const tab = root.getByRole('tab', { name: /发现|Discover/ }).first();
  await expect(tab).toBeVisible({ timeout: 20_000 });
  if (await tab.getAttribute('aria-selected') !== 'true') await tab.click();
  await expect(root.locator('.dsh-invest-home-discover'))
    .toHaveAttribute('data-layout-status', 'ready', { timeout: 30_000 });
  await expect(root.locator('.dsh-invest-home-masonry')).toBeVisible({ timeout: 20_000 });
  return root;
}
