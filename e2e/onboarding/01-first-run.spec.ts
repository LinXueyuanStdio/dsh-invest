/**
 * 用户故事：第一次打开投资面板。
 *
 * 这条故事证明：删掉引导状态后，真实 DSH 页面里弹窗会出现、问卷可选、
 * 「稍后」之后刷新不再弹，窄屏布局仍是单列。
 *
 * ⚠️ 点「开始引导」之后的 **prompt 预填** 暂时是 `test.fixme`：`uiWorkspace.startSession`
 * 在真实页面里不报错，但输入框是空的（`requestDraftInitialization` 在宿主内部
 * 静默失败）。这是上游行为，不是本插件的断言能绕过的；等宿主修好再把 fixme 打开。
 * 会话创建本身由这条 fixme 用例的截图与 trace 留证。
 */

import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { openChart, passModalGates } from '../trading/helpers.ts';

/** 让下一次打开面板回到「没引导过」。 */
async function forgetOnboarding(): Promise<void> {
  const home = process.env['DSH_E2E_HOME'];
  if (home === undefined || home === '') return;
  await rm(join(home, 'invest', 'onboarding.json'), { force: true });
}

/** 引导弹窗（宿主 Modal 的 role=dialog）。 */
function onboardingDialog(page: import('@playwright/test').Page) {
  return page.locator('[role="dialog"]').filter({ hasText: /欢迎使用大烧货投资|Welcome to DSH Invest/ });
}

test.describe('首次引导', () => {
  test('首开弹窗、问卷可选、稍后后刷新不再弹、窄屏单列', async ({ page }, testInfo) => {
    await forgetOnboarding();
    await openChart(page);

    const dialog = onboardingDialog(page);
    await expect(dialog).toBeVisible({ timeout: 20_000 });

    // 视觉：宽屏先截一张。
    await page.screenshot({ path: testInfo.outputPath('onboarding-wide.png') });

    await dialog.locator('[data-market="cn"]').click();
    await dialog.locator('[data-market="crypto"]').click();
    await expect(dialog.locator('[data-market="cn"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.getByRole('button', { name: /开始引导|Start guide/ })).toBeEnabled();

    // 「稍后」写 dismissed：刷新后不再自动弹。
    await dialog.getByRole('button', { name: /稍后|Later/ }).click();
    await expect(dialog).toBeHidden();
    await page.reload();
    await passModalGates(page);
    await openChart(page);
    await expect(onboardingDialog(page)).toHaveCount(0, { timeout: 10_000 });

    // 窄屏：删掉状态、缩小视口，确认单列布局与市场选项仍在。
    await forgetOnboarding();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await openChart(page);
    const narrow = onboardingDialog(page);
    await expect(narrow).toBeVisible({ timeout: 20_000 });
    // 只关宿主的「Get started / API key」门；`passModalGates` 会把引导弹窗也一并关掉。
    const gate = page.getByRole('dialog', { name: /Get started|开始使用/ });
    if (await gate.count() > 0) {
      await gate.getByRole('button', { name: /^Close$|^关闭$/ }).first().click({ timeout: 4000 }).catch(() => {});
    }
    await narrow.locator('.dsh-invest-onboarding-footer').scrollIntoViewIfNeeded();
    await narrow.screenshot({ path: testInfo.outputPath('onboarding-narrow-dialog.png') });
    await expect(narrow.locator('[data-market="cn"]')).toBeVisible();
  });

  test('开始引导后要么预填进 composer，要么给出可复制的兜底', async ({ page }) => {
    await forgetOnboarding();
    await openChart(page);
    const dialog = onboardingDialog(page);
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    await dialog.locator('[data-market="cn"]').click();
    await dialog.getByRole('button', { name: /开始引导|Start guide/ }).click();

    const composer = page.locator('[data-input-scroll] [contenteditable="true"]').first();
    const fallback = page.getByText(/会话已经打开，但引导内容没有自动填进输入框|The conversation opened, but the guide text did not land/);
    await expect(composer).toBeVisible({ timeout: 30_000 });

    // 两条合法结局：prompt 真的进了输入框，或者弹窗给出可复制的兜底。
    await expect.poll(async () => {
      const landed = ((await composer.textContent()) ?? '').includes('dsh-invest-onboarding');
      return landed || await fallback.count() > 0;
    }, { timeout: 20_000 }).toBe(true);

    if (await fallback.count() > 0) {
      const textarea = page.locator('.dsh-invest-onboarding-fallback-text');
      await expect(textarea).toHaveValue(/dsh-invest-onboarding/);
      await dialog.getByRole('button', { name: /完成|Done/ }).click();
      await expect(dialog).toBeHidden();
    } else {
      await expect(composer).toContainText('dsh-invest-onboarding');
    }

    // 两种结局都会写 started（兜底由用户点「完成」确认），刷新后不再弹。
    await page.reload();
    await passModalGates(page);
    await openChart(page);
    await expect(onboardingDialog(page)).toHaveCount(0, { timeout: 10_000 });
  });
});
