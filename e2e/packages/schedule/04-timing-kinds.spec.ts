/**
 * 自动化任务:六种时间规则里的结构化输入(每天 / 间隔)与编辑回填。
 *
 * @module e2e/packages/schedule/04-timing-kinds
 */

import { expect, test } from '@playwright/test';
import {
  back,
  editorSurface,
  formOf,
  openEditor,
  openSchedule,
  openTask,
  resetOwnTasks,
  scheduleSurface,
  unique,
  workspaceDir,
} from './helpers.ts';

test.describe('US-95 自动化任务:结构化时间规则', () => {
  test('每天 → 保存 → 详情与编辑仍是「每天」;间隔只需分钟数', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await openSchedule(page);
    await resetOwnTasks(page);

    const title = unique('Daily check');
    await openEditor(page);
    const form = formOf(page);
    await form.locator('[data-field="title"]').fill(title);
    const workspace = form.locator('[data-field="workspace"]');
    if ((await workspace.inputValue()) === '') await workspace.fill(workspaceDir());
    await form.locator('[data-kind="daily"]').click();
    await form.locator('[data-field="time"]').fill('09:20');
    await form.locator('[data-field="zone"]').fill('Asia/Shanghai');
    await page.waitForTimeout(300);
    await page.screenshot({ path: testInfo.outputPath('schedule-form-daily.png'), fullPage: true });
    await form.getByRole('button', { name: /^Save$|^保存$/ }).click();
    await expect(editorSurface(page)).toHaveCount(0, { timeout: 20_000 });

    const detail = await openTask(page, title);
    await expect(detail.getByTestId('schedule-rule')).toContainText(/Daily 09:20|每天 09:20/);
    await page.waitForTimeout(300);
    await page.screenshot({ path: testInfo.outputPath('schedule-detail-daily.png'), fullPage: true });

    await detail.getByTestId('schedule-task-edit').click();
    const edit = formOf(page);
    await expect(edit.locator('[data-kind="daily"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(edit.locator('[data-field="time"]')).toHaveValue('09:20');
    await edit.getByRole('button', { name: /^Cancel$|^取消$/ }).click();
    await expect(page.locator('[data-testid="schedule-detail"]').last()).toBeVisible();

    // 间隔:只要分钟数,不再填 cron。
    await back(page);
    await expect(scheduleSurface(page)).toBeVisible();
    const everyTitle = unique('Every five');
    await openEditor(page);
    const everyForm = formOf(page);
    await everyForm.locator('[data-field="title"]').fill(everyTitle);
    const everyWorkspace = everyForm.locator('[data-field="workspace"]');
    if ((await everyWorkspace.inputValue()) === '') await everyWorkspace.fill(workspaceDir());
    await everyForm.locator('[data-kind="every"]').click();
    await everyForm.locator('[data-field="every"]').fill('5');
    await everyForm.getByRole('button', { name: /^Save$|^保存$/ }).click();
    await expect(editorSurface(page)).toHaveCount(0, { timeout: 20_000 });

    const everyDetail = await openTask(page, everyTitle);
    await expect(everyDetail.getByTestId('schedule-rule')).toContainText(/Every 5 min|每 5 分钟/);
  });
});
