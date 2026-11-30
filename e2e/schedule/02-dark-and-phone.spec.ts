/**
 * 自动化任务:深色主题与 390px 窄屏。
 *
 * 窄容器里检查器替代列表(同一份 DOM),返回键把列表换回来;这条故事钉住
 * 这个交换真的发生,而不是把详情塞在列表下面。
 *
 * @module e2e/schedule/02-dark-and-phone
 */

import { expect, test } from '@playwright/test';
import { openSchedule, resetOwnTasks, openTask, saveTask, unique } from './helpers.ts';

test.describe('US-93 自动化任务:深色与窄屏', () => {
  test('深色下建任务,390px 下检查器与列表互相替换', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ colorScheme: 'dark' });
    await openSchedule(page);
    await resetOwnTasks(page);

    const title = unique('Nightly review');
    await page.getByTestId('schedule-new').click();
    await saveTask(page, { title, expression: '10 22 * * 1-5', handler: 'review.judge' });

    // 保存后自动选中,窄容器里应该直接落在检查器上。
    const detail = page.getByTestId('schedule-detail');
    await expect(detail).toBeVisible({ timeout: 20_000 });
    await expect(detail).toContainText(title);
    await expect(detail.getByTestId('schedule-next')).toBeVisible();
    await page.waitForTimeout(450);
    await page.screenshot({ path: testInfo.outputPath('schedule-dark-detail.png'), fullPage: true });

    // 全屏面板是这一页唯一能拿到宽容器的地方:两栏同时在场。
    await page.locator('[data-sidebar-right-mode="fullscreen"]').click();
    await page.waitForTimeout(500);
    await expect(page.getByTestId('schedule-board')).toBeVisible();
    await expect(page.getByTestId('schedule-inspector')).toBeVisible();
    await page.mouse.move(10, 10);
    await page.waitForTimeout(300);
    await page.screenshot({ path: testInfo.outputPath('schedule-wide.png'), fullPage: true });
    await page.locator('[data-sidebar-right-mode="push"]').click();
    await page.waitForTimeout(350);

    await page.setViewportSize({ width: 390, height: 900 });
    await page.waitForTimeout(350);
    const board = page.getByTestId('schedule-board');
    const back = page.locator('.dsh-invest-schedule-back');
    await expect(board).toBeHidden();
    await expect(back).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('schedule-phone-detail.png'), fullPage: true });

    await back.click();
    await expect(board).toBeVisible();
    await expect(page.getByTestId('schedule-inspector')).toBeHidden();
    await expect(page.locator('.dsh-invest-schedule-row[data-own="true"]', { hasText: title })).toBeVisible();
    await page.waitForTimeout(350);
    await page.screenshot({ path: testInfo.outputPath('schedule-phone-board.png'), fullPage: true });

    // 表单在窄屏同样替代列表,不再需要滚到列表下面。
    await openTask(page, title);
    await page.getByRole('button', { name: /^Edit$|^编辑$/ }).click();
    const form = page.getByTestId('schedule-form');
    await expect(form).toBeVisible({ timeout: 20_000 });
    await expect(board).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath('schedule-phone-form.png'), fullPage: true });
  });
});
