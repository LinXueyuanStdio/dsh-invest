/**
 * 用户故事：第一次打开投资面板。
 *
 * 这条故事走**右侧栏 tab**：在 1440 的布局里 tab 只有 ~670px，属于窄档，
 * 所以引导是页面栈整页（不是 Modal）。宽档的弹窗由 02（左栏全局面板，
 * 中间整页 >720）覆盖。
 *
 * 证明：删掉引导状态后整页会出现、问卷可选、「稍后」之后刷新不再弹；
 * 390 下仍是整页；「开始引导」要么预填 composer，要么给可复制兜底。
 */

import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openChart, passModalGates } from '../trading/helpers.ts';

/** 让下一次打开面板回到「没引导过」。 */
async function forgetOnboarding(): Promise<void> {
  const home = process.env['DSH_E2E_HOME'];
  if (home === undefined || home === '') return;
  await rm(join(home, 'invest', 'onboarding.json'), { force: true });
}

/** 窄档引导整页。 */
function onboardingPage(page: Page): Locator {
  return page.locator('[data-testid="onboarding-page"]');
}

test.describe('首次引导', () => {
  test('首开整页、问卷可选、返回后刷新不再弹、390 仍是整页', async ({ page }, testInfo) => {
    await forgetOnboarding();
    await openChart(page);

    const onboarding = onboardingPage(page);
    await expect(onboarding).toBeVisible({ timeout: 20_000 });
    // 投资 tab 在 1440 下是窄侧栏，引导应是整页而不是 Modal。
    await expect(page.locator('[role="dialog"]').filter({ hasText: /欢迎使用大烧货投资|Welcome to DSH Invest/ }))
      .toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('onboarding-tab-page.png') });

    await onboarding.locator('[data-market="cn"]').click();
    await onboarding.locator('[data-market="crypto"]').click();
    await expect(onboarding.locator('[data-market="cn"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(onboarding.getByTestId('onboarding-start')).toBeVisible();

    // 页面 header 的返回就是关闭：写 dismissed 后退栈，刷新后不再出现。
    await onboarding.locator('.dsh-invest-page-back').click();
    await expect(onboarding).toBeHidden();
    await page.reload();
    await passModalGates(page);
    await openChart(page);
    await expect(onboardingPage(page)).toHaveCount(0, { timeout: 10_000 });

    // 390：删掉状态与本地兜底、缩小视口，确认仍是整页、市场选项在。
    await forgetOnboarding();
    await page.evaluate(() => { try { localStorage.removeItem('dsh-invest:onboarding:done:v1'); } catch { /* ignore */ } });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await openChart(page);
    const narrow = onboardingPage(page);
    await expect(narrow).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[role="dialog"]').filter({ hasText: /欢迎使用大烧货投资|Welcome to DSH Invest/ }))
      .toHaveCount(0);
    // 只关宿主的「Get started / API key」门；它不是被测对象。
    const gate = page.getByRole('dialog', { name: /Get started|开始使用/ });
    if (await gate.count() > 0) {
      await gate.getByRole('button', { name: /^Close$|^关闭$/ }).first().click({ timeout: 4_000 }).catch(() => {});
    }
    await narrow.locator('.dsh-invest-onboarding-footer').scrollIntoViewIfNeeded();
    await narrow.screenshot({ path: testInfo.outputPath('onboarding-narrow-page.png') });
    await expect(narrow.locator('[data-market="cn"]')).toBeVisible();
  });

  test('开始引导后要么预填进 composer，要么给出可复制的兜底', async ({ page }) => {
    await forgetOnboarding();
    await openChart(page);
    const onboarding = onboardingPage(page);
    await expect(onboarding).toBeVisible({ timeout: 20_000 });
    await expect(onboarding.getByTestId('onboarding-start')).toBeVisible();
    await onboarding.locator('[data-market="cn"]').click();
    await onboarding.getByTestId('onboarding-start').click();

    const composer = page.locator('[data-input-scroll] [contenteditable="true"]').first();
    const fallback = page.getByText(/会话已经打开，但引导内容没有自动填进输入框|The conversation opened, but the guide text did not land/);
    await expect(composer).toBeVisible({ timeout: 30_000 });

    // 两条合法结局：prompt 真的进了输入框，或者页面给出可复制的兜底。
    await expect.poll(async () => {
      const landed = ((await composer.textContent()) ?? '').includes('dsh-invest-onboarding');
      return landed || await fallback.count() > 0;
    }, { timeout: 20_000 }).toBe(true);

    if (await fallback.count() > 0) {
      const textarea = page.locator('.dsh-invest-onboarding-fallback-text');
      await expect(textarea).toHaveValue(/dsh-invest-onboarding/);
      await onboarding.getByRole('button', { name: /完成|Done/ }).click();
      await expect(onboarding).toBeHidden();
    } else {
      await expect(composer).toContainText('dsh-invest-onboarding');
    }

    // 两种结局都会写 started（兜底由用户点「完成」确认），刷新后不再出现。
    await page.reload();
    await passModalGates(page);
    await openChart(page);
    await expect(onboardingPage(page)).toHaveCount(0, { timeout: 10_000 });
  });
});
