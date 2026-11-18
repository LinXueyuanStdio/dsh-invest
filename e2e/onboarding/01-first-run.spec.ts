/**
 * 用户故事：第一次打开投资面板。
 *
 * 断言的是三件事：落点在首页、弹窗真的出现且能回答问题、点「开始引导」之后
 * 主列出现一个**预填好 prompt** 的新会话；刷新后不再弹。
 *
 * 这条故事会先删掉隔离 HOME 里的 `invest/onboarding.json`，所以不依赖它在
 * 其它故事之前/之后跑（e2e 共享一个 DSH_HOME）。
 */

import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
/**
 * 只把投资面板打开，不主动切到图表页：落点断言要看默认是不是首页。
 * 面板已经开着但停在别的页时，点一级导航的「首页」。
 */
async function openInvestPanel(page: import('@playwright/test').Page): Promise<void> {
  const strip = page.locator('[data-dockkit-strip]').first();
  const tab = strip.getByRole('tab', { name: /^(投资|Invest)(\s|$)/ }).first();
  if (await tab.count() > 0) await tab.click({ timeout: 8_000 }).catch(() => {});
  const homeNav = page.locator('.dsh-invest-nav-item[data-nav-id="home"]');
  if (await homeNav.isVisible().catch(() => false)) {
    const home = page.locator('.dsh-invest-home-root');
    if (!await home.isVisible().catch(() => false)) await homeNav.click({ timeout: 8_000 }).catch(() => {});
  }
}

/** 让下一次打开面板回到「没引导过」。 */
async function forgetOnboarding(): Promise<void> {
  const home = process.env['DSH_E2E_HOME'];
  if (home === undefined || home === '') return;
  await rm(join(home, 'invest', 'onboarding.json'), { force: true });
}

test.describe('首次引导', () => {
  test('落在首页、回答问题、开始后预填会话、刷新不再弹', async ({ page }, testInfo) => {
    await forgetOnboarding();
    await openInvestPanel(page);

    // 落点：首页（核心图表页只是 fail-open 的兜底）。
    await expect(page.locator('.dsh-invest-home-root')).toBeVisible({ timeout: 20_000 });

    const dialog = page.getByRole('dialog').last();
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    await expect(dialog).toContainText(/欢迎使用大烧货投资|Welcome to DSH Invest/);

    // 视觉：宽屏先截一张，再选市场。
    await page.screenshot({ path: testInfo.outputPath('onboarding-wide.png') });
    await dialog.locator('[data-market="cn"]').click();
    await dialog.locator('[data-market="crypto"]').click();
    await expect(dialog.locator('[data-market="cn"]')).toHaveAttribute('aria-pressed', 'true');

    const start = dialog.getByRole('button', { name: /开始引导|Start guide/ });
    await expect(start).toBeEnabled();
    await start.click();

    // 主列切到新会话，prompt 已经预填在 composer 里（不是自动发送）。
    const composer = page.locator('[data-input-scroll] [contenteditable="true"]').first();
    await expect(composer).toBeVisible({ timeout: 30_000 });
    await expect(composer).toContainText('dsh-invest-onboarding', { timeout: 20_000 });

    // 刷新后不再弹；落点仍是上次那一页（首页）。
    await page.reload();
    await openInvestPanel(page);
    await expect(page.locator('.dsh-invest-nav-item[data-nav-id="home"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('dialog').filter({ hasText: /欢迎使用大烧货投资|Welcome to DSH Invest/ }))
      .toHaveCount(0, { timeout: 10_000 });

    // 窄屏再来一次：删掉状态、缩小视口，确认布局单列且按钮仍在。
    await forgetOnboarding();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await openInvestPanel(page);
    const narrow = page.getByRole('dialog').last();
    await expect(narrow).toBeVisible({ timeout: 20_000 });
    await page.screenshot({ path: testInfo.outputPath('onboarding-narrow.png') });
    await expect(narrow.locator('[data-market="cn"]')).toBeVisible();
    await narrow.getByRole('button', { name: /稍后|Later/ }).click();
    await expect(narrow).toBeHidden();
  });
});
