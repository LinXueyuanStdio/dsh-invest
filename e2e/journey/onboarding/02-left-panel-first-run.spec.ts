/**
 * 用户故事：从**左栏全局面板**（`pinToSidebar` 默认开）第一次进入投资面板。
 *
 * 这条故事补的是 `01-first-run` 的另一条入口：那条走右侧栏 tab，这条走左栏
 * 「投资」按钮。默认偏好下用户点的是后者 —— 如果首跑弹窗只挂在 tab 席上，
 * 大多数第一次用的人根本看不到引导。
 */

import { expect, test, type Page } from '@playwright/test';
import { dismissHostGates } from '../../support/gates.ts';
import { appUrl } from '../../support/env.ts';
import { forgetOnboarding, onboardingDialog } from '../../support/onboarding.ts';

/**
 * 只越过宿主的启动门，绝不碰被测的插件首跑引导。
 * 「Get started」会在导航后异步重挂，固定次数的重试在满载 runner 上会不够。
 */
async function clickLeftEntry(page: Page): Promise<void> {
  const entry = page.getByRole('button', { name: /^(Invest|投资)$/ }).first();
  await expect(entry).toBeVisible({ timeout: 20_000 });
  for (let attempt = 0; attempt < 12; attempt += 1) {
    await dismissHostGates(page);
    try {
      await entry.click({ timeout: 3_000 });
      return;
    } catch {
      await page.waitForTimeout(400);
    }
  }
  throw new Error('左栏「投资」入口始终被宿主启动门遮挡');
}

test.describe('首次引导（左栏入口）', () => {
  test('从左栏「投资」进入时也会自动弹首跑引导', async ({ page }, testInfo) => {
    await forgetOnboarding();
    await page.goto(appUrl(), { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1_500);
    await dismissHostGates(page);

    // 左栏的全局面板入口：`sidebar.panellist` 的 button，label 跟随界面语言。
    await clickLeftEntry(page);
    await dismissHostGates(page);

    // 工作台起来了（默认落点是首页；老 profile 可能停在图表）。
    await expect(page.locator('.dsh-invest-home-root, .dsh-invest-chart-root').first())
      .toBeVisible({ timeout: 20_000 });

    await expect(onboardingDialog(page)).toBeVisible({ timeout: 20_000 });
    // 宿主的 Get started 门可能在这一刻才盖上来；不先关掉，Esc 关的是它而不是引导。
    await dismissHostGates(page);
    await page.screenshot({ path: testInfo.outputPath('onboarding-left-panel.png') });

    // Esc（等同点遮罩/返回）= 用户跳过：关掉后刷新再进，不应再弹。
    await page.keyboard.press('Escape');
    await expect(onboardingDialog(page)).toHaveCount(0);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1_500);
    await dismissHostGates(page);
    await dismissHostGates(page);
    await clickLeftEntry(page);
    await expect(page.locator('.dsh-invest-home-root, .dsh-invest-chart-root').first())
      .toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1_500);
    await expect(onboardingDialog(page)).toHaveCount(0);
  });
});
