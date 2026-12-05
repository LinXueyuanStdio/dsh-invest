/**
 * 自动化任务:事件订阅的结构化输入与编辑回填。
 *
 * @module e2e/packages/schedule/04-event-fields
 */

import { expect, test } from '@playwright/test';
import {
  editorSurface,
  formOf,
  openEditor,
  openSchedule,
  openTask,
  resetOwnTasks,
  unique,
  workspaceDir,
} from './helpers.ts';

test.describe('US-95 自动化任务:事件订阅字段', () => {
  test('节奏 / 回看 / 来源 / 判定 / 投递 → 保存 → 编辑回填', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await openSchedule(page);
    await resetOwnTasks(page);

    const title = unique('Macro watch');
    await openEditor(page);
    const form = formOf(page);
    await form.locator('[data-field="title"]').fill(title);
    await form.locator('[data-field="query"]').fill('美国 CPI');
    await form.locator('[data-field="event-every"]').fill('30');
    await form.locator('[data-field="event-lookback"]').fill('120');
    await form.locator('[data-source="e2e:fake"]').click();
    await form.locator('[data-field="keywords"]').fill('CPI，通胀');
    await form.locator('[data-field="judge-prompt"]').fill('这是不是一条美国 CPI 数据');
    await form.locator('[data-delivery="inbox"]').click();
    const workspace = form.locator('[data-field="workspace"]');
    if ((await workspace.inputValue()) === '') await workspace.fill(workspaceDir());
    await page.waitForTimeout(300);
    await page.screenshot({ path: testInfo.outputPath('schedule-form-event.png'), fullPage: true });
    await form.getByRole('button', { name: /^Save$|^保存$/ }).click();
    await expect(editorSurface(page)).toHaveCount(0, { timeout: 20_000 });

    const detail = await openTask(page, title);
    await expect(detail.getByTestId('schedule-rule')).toContainText(/Every 30 min|每 30 分钟/);
    await page.waitForTimeout(300);
    await page.screenshot({ path: testInfo.outputPath('schedule-detail-event.png'), fullPage: true });

    await detail.getByTestId('schedule-task-edit').click();
    const edit = formOf(page);
    await expect(edit.locator('[data-field="query"]')).toHaveValue('美国 CPI');
    await expect(edit.locator('[data-field="event-every"]')).toHaveValue('30');
    await expect(edit.locator('[data-field="event-lookback"]')).toHaveValue('120');
    await expect(edit.locator('[data-field="keywords"]')).toHaveValue('CPI，通胀');
    await expect(edit.locator('[data-field="judge-prompt"]')).toHaveValue('这是不是一条美国 CPI 数据');
    await expect(edit.locator('[data-delivery="inbox"]')).toHaveAttribute('aria-pressed', 'true');
    await edit.getByRole('button', { name: /^Cancel$|^取消$/ }).click();
    await expect(page.locator('[data-testid="schedule-detail"]').last()).toBeVisible();
  });
});
