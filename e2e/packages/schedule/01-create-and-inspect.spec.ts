/**
 * 自动化任务:空态建两条,进详情页跑一次,看执行历史,暂停后按筛选找回来。
 *
 * @module e2e/packages/schedule/01-create-and-inspect
 */

import { expect, test } from '@playwright/test';
import {
  back,
  openEditor,
  openSchedule,
  openTask,
  resetOwnTasks,
  saveTask,
  scheduleSurface,
  unique,
  useRecommendation,
} from './helpers.ts';

test.describe('US-92 自动化任务:建一条、看详情、跑一次', () => {
  test('空态推荐 → 建任务 → 详情页执行一次 → 历史里多一条 → 暂停', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await openSchedule(page);
    await resetOwnTasks(page);

    const empty = page.getByTestId('schedule-empty');
    await expect(empty).toBeVisible({ timeout: 20_000 });
    await expect(empty).toContainText(/Pre-open check|开盘前检查/);
    await page.waitForTimeout(450);
    await page.screenshot({ path: testInfo.outputPath('schedule-empty.png'), fullPage: true });

    // 推荐项直接进编辑器;保存后回列表。
    const recommended = await useRecommendation(page, 'open');
    await expect(page.locator('.dsh-invest-schedule-row[data-own="true"]', { hasText: recommended }))
      .toBeVisible({ timeout: 20_000 });

    const later = unique('Weekly sync');
    await openEditor(page);
    await saveTask(page, { title: later, expression: '0 6 * * 6' });

    const rows = page.locator('.dsh-invest-schedule-row[data-own="true"]');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText(recommended);
    await expect(rows.nth(1)).toContainText(later);
    // 全页只标一个「下一个」:自定义与内置任务一起比,所以无论落在哪一边,都只有一行。
    await expect(page.locator('.dsh-invest-schedule-row[data-state="next"]')).toHaveCount(1);
    await page.waitForTimeout(450);
    await page.screenshot({ path: testInfo.outputPath('schedule-board.png'), fullPage: true });

    const task = await openTask(page, recommended);
    await expect(task.getByTestId('schedule-next')).toContainText(/Next run|下次触发/);
    await expect(task.getByTestId('schedule-rule')).toContainText('20 9 * * 1-5');
    await expect(task.getByTestId('schedule-countdown')).toContainText(/还有|in/);
    await expect(task.getByTestId('schedule-history')).toContainText(/No runs yet|还没有运行记录/);

    await task.getByRole('button', { name: /^Run now$|^立即执行$/ }).click();
    await expect(task.locator('.dsh-invest-schedule-notice')).toContainText(/Run finished|已执行/, { timeout: 30_000 });
    await expect(task.locator('.dsh-invest-schedule-run')).toHaveCount(1);
    await expect(task.locator('.dsh-invest-schedule-tick')).toHaveCount(1);
    await page.waitForTimeout(450);
    await page.screenshot({ path: testInfo.outputPath('schedule-detail.png'), fullPage: true });

    await task.getByRole('button', { name: /^Pause$|^暂停$/ }).click();
    await expect(task.locator('.dsh-invest-schedule-hero .dsh-invest-schedule-badge'))
      .toHaveText(/Paused|已暂停/, { timeout: 20_000 });

    await back(page);
    await expect(scheduleSurface(page)).toBeVisible();
    await page.locator('.dsh-invest-schedule-filter', { hasText: /^Paused|^已暂停/ }).click();
    await expect(page.locator('.dsh-invest-schedule-row[data-own="true"]', { hasText: recommended }))
      .toContainText(/Paused|已暂停/);
  });
});
