/**
 * 自动化任务:编辑器里的校验与规则切换。
 *
 * 校验失败留在表单里(错误行贴着保存键),不把页面顶部的提示条当表单错误。
 *
 * @module e2e/packages/schedule/03-form-validation
 */

import { expect, test } from '@playwright/test';
import { editorSurface, openEditor, openSchedule, scheduleSurface } from './helpers.ts';

test.describe('US-94 自动化任务:表单校验', () => {
  test('空表单保存给出表单内错误,切到 RRULE 换成文本域', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await openSchedule(page);
    const editor = await openEditor(page);

    await editor.getByRole('button', { name: /^Save$|^保存$/ }).click();
    const error = editor.locator('.dsh-invest-schedule-form-error');
    await expect(error).toBeVisible();
    await expect(error).toContainText(/required|必填/);
    await page.screenshot({ path: testInfo.outputPath('schedule-form-error.png'), fullPage: true });

    await editor.locator('[data-kind="rrule"]').click();
    await expect(editor.locator('[data-field="rrule"]')).toBeVisible();
    await expect(editor.locator('[data-field="expression"]')).toHaveCount(0);

    await editor.getByRole('button', { name: /^Cancel$|^取消$/ }).click();
    await expect(editorSurface(page)).toHaveCount(0);
    await expect(scheduleSurface(page)).toBeVisible();
  });
});
