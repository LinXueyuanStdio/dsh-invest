/**
 * 自动化任务:新建表单的校验与 RRULE 切换。
 *
 * 校验失败留在表单里(错误行贴着保存键),不把页面顶部的提示条当表单错误。
 *
 * @module e2e/schedule/03-form-validation
 */

import { expect, test } from '@playwright/test';
import { formOf, openSchedule, resetOwnTasks } from './helpers.ts';

test.describe('US-94 自动化任务:表单校验', () => {
  test('空表单保存给出表单内错误,切到 RRULE 换成文本域', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await openSchedule(page);
    await resetOwnTasks(page);
    await page.getByTestId('schedule-new').click();

    const form = formOf(page);
    await expect(form).toBeVisible({ timeout: 20_000 });
    await form.locator('[data-field="workspace"]').fill('/tmp/dsh-invest-e2e-workspace');
    await form.getByRole('button', { name: /^Save$|^保存$/ }).click();
    const error = form.locator('.dsh-invest-schedule-form-error');
    await expect(error).toBeVisible();
    await expect(error).toContainText(/required|必填/);
    await page.screenshot({ path: testInfo.outputPath('schedule-form-error.png'), fullPage: true });

    await form.locator('[data-kind="rrule"]').click();
    await expect(form.locator('[data-field="rrule"]')).toBeVisible();
    await expect(form.locator('[data-field="expression"]')).toHaveCount(0);

    await form.getByRole('button', { name: /^Cancel$|^取消$/ }).click();
    await expect(form).toHaveCount(0);
    await expect(page.getByTestId('schedule-board')).toBeVisible();
  });
});
