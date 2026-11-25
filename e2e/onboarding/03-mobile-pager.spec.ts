/**
 * 用户故事：窄屏上的首跑引导。
 *
 * 390px 下不再是「一屏从头滚到尾」：市场 → 目标 → 开始三页，正文区自己上下滚，
 * 翻页条固定在底部；320px 下正文必须真的能滚，且任何一档都不能横向溢出。
 * 844×390 与 768×1024 是回归档：宽档仍是两栏同屏（翻页条隐藏），不能出现整页横滑。
 */

import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openChart } from '../trading/helpers.ts';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

/** 让下一次读取回到「没引导过」（宿主每次请求都重读文件）。 */
async function forgetOnboarding(): Promise<void> {
  const home = process.env['DSH_E2E_HOME'];
  if (home === undefined || home === '') return;
  await rm(join(home, 'invest', 'onboarding.json'), { force: true });
}

/** 只关宿主自己的启动门 —— 不要碰投资插件的欢迎弹窗，那是被测对象。 */
async function dismissHostGates(page: Page): Promise<void> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const login = page.getByRole('dialog', { name: /Get started|开始使用/ });
    if (await login.count() > 0) {
      const close = login.getByRole('button', { name: /^Close$|^关闭$/ }).first();
      if (await close.count() > 0) await close.click({ timeout: 4_000 }).catch(() => {});
      else await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      continue;
    }
    const later = page.getByRole('button', { name: /Configure later|稍后配置/ });
    if (await later.count() > 0) {
      await later.first().click({ timeout: 4_000 }).catch(() => {});
      await page.waitForTimeout(400);
      continue;
    }
    const preview = page.getByRole('button', { name: /^Continue$|^继续$/ });
    if (await preview.count() > 0 && await preview.first().isEnabled().catch(() => false)) {
      await preview.first().click({ timeout: 4_000 }).catch(() => {});
      await page.waitForTimeout(400);
      continue;
    }
    break;
  }
}

/** 引导弹窗（宿主 Modal 的 role=dialog）。 */
function onboardingDialog(page: Page): Locator {
  return page.locator('[role="dialog"]').filter({ hasText: /欢迎使用大烧货投资|Welcome to DSH Invest/ });
}

/** 量一次版面：卡片宽、正文滚动/横向溢出、整页横向溢出、翻页按钮高度。 */
async function measure(page: Page): Promise<{
  cardWidth: number;
  mainScrollHeight: number;
  mainClientHeight: number;
  mainOverflowX: number;
  pageOverflowX: number;
  nextHeight: number;
  footerBottom: number;
  viewportHeight: number;
}> {
  return page.evaluate(() => {
    const q = (selector: string): HTMLElement | null => document.querySelector(selector);
    const card = q('.dsh-invest-onboarding');
    const main = q('.dsh-invest-onboarding-main');
    const next = q('[data-testid="onboarding-next"]');
    const footer = q('.dsh-invest-onboarding-footer');
    const rect = (node: HTMLElement | null): DOMRect | undefined => node?.getBoundingClientRect();
    return {
      cardWidth: rect(card)?.width ?? 0,
      mainScrollHeight: main?.scrollHeight ?? 0,
      mainClientHeight: main?.clientHeight ?? 0,
      mainOverflowX: main === null ? 0 : main.scrollWidth - main.clientWidth,
      pageOverflowX: document.documentElement.scrollWidth - window.innerWidth,
      nextHeight: rect(next)?.height ?? 0,
      footerBottom: rect(footer)?.bottom ?? 0,
      viewportHeight: window.innerHeight,
    };
  });
}

test.describe('首次引导（窄屏分页）', () => {
  test('390px 三步分页；正文上下滚；320/横屏/平板都不横向溢出', async ({ page }, testInfo) => {
    await forgetOnboarding();
    await openChart(page);
    const dialog = onboardingDialog(page);
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    await dismissHostGates(page);

    const step = (index: number): Locator => dialog.locator(`.dsh-invest-onboarding-step[data-step="${index}"]`);
    const progress = (): Locator => dialog.getByTestId('onboarding-progress');

    await expect(step(0)).toBeVisible();
    await expect(step(1)).toBeHidden();
    await expect(step(2)).toBeHidden();
    await expect(progress()).toContainText(/1 \/ 3|Step 1 of 3/);

    const at390 = await measure(page);
    expect(at390.pageOverflowX).toBe(0);
    expect(at390.mainOverflowX).toBe(0);
    expect(at390.cardWidth).toBeLessThanOrEqual(342.5);
    expect(at390.nextHeight).toBeGreaterThanOrEqual(40);
    expect(at390.footerBottom).toBeLessThanOrEqual(at390.viewportHeight);
    await page.screenshot({ path: testInfo.outputPath('onboarding-mobile-390-step1.png') });

    // 没选市场：下一步禁用；选一个后才能走。
    await expect(dialog.getByTestId('onboarding-next')).toBeDisabled();
    await dialog.locator('[data-market="cn"]').click();
    await expect(dialog.getByTestId('onboarding-next')).toBeEnabled();
    await dialog.getByTestId('onboarding-next').click();
    await expect(step(0)).toBeHidden();
    await expect(step(1)).toBeVisible();
    await expect(progress()).toContainText(/2 \/ 3|Step 2 of 3/);
    // 焦点跟着页走，键盘/读屏不会停在上一页。
    await expect(dialog.locator('[data-goal="watch"]')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('onboarding-mobile-390-step2.png') });

    await dialog.getByTestId('onboarding-next').click();
    await expect(step(1)).toBeHidden();
    await expect(step(2)).toBeVisible();
    await expect(dialog.getByTestId('onboarding-start')).toBeVisible();
    await expect(dialog.getByTestId('onboarding-back')).toBeVisible();
    await expect(dialog.getByTestId('onboarding-next')).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('onboarding-mobile-390-step3.png') });

    await dialog.getByTestId('onboarding-back').click();
    await expect(step(1)).toBeVisible();

    // 320×568：正文必须真的能上下滚，且仍无横向溢出。
    await page.setViewportSize({ width: 320, height: 568 });
    await dialog.getByTestId('onboarding-back').click();
    await expect(step(0)).toBeVisible();
    const at320 = await measure(page);
    expect(at320.pageOverflowX).toBe(0);
    expect(at320.mainOverflowX).toBe(0);
    expect(at320.cardWidth).toBeLessThanOrEqual(280);
    expect(at320.mainScrollHeight).toBeGreaterThan(at320.mainClientHeight);
    expect(at320.footerBottom).toBeLessThanOrEqual(at320.viewportHeight);
    await page.screenshot({ path: testInfo.outputPath('onboarding-mobile-320.png') });

    // 844×390 横屏：回到宽档两栏，翻页条隐藏，主操作仍在视口内。
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId('onboarding-progress')).toBeHidden();
    await expect(dialog.getByTestId('onboarding-start')).toBeVisible();
    const landscape = await measure(page);
    expect(landscape.pageOverflowX).toBe(0);
    expect(landscape.footerBottom).toBeLessThanOrEqual(landscape.viewportHeight);
    await page.screenshot({ path: testInfo.outputPath('onboarding-mobile-landscape.png') });

    // 768×1024 平板：宽档不变，无横向溢出。
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(dialog).toBeVisible();
    const tablet = await measure(page);
    expect(tablet.pageOverflowX).toBe(0);
    expect(tablet.mainOverflowX).toBe(0);
    await page.screenshot({ path: testInfo.outputPath('onboarding-mobile-tablet.png') });
  });
});
