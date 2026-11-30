/**
 * 自动化任务:从空态建两条任务,看发车板的顺序,执行、暂停、筛选。
 *
 * @module e2e/schedule/01-create-and-inspect
 */

import { expect, test } from '@playwright/test';
import { openSchedule, resetOwnTasks, openTask, saveTask, unique, useRecommendation } from './helpers.ts';

test.describe('US-92 自动化任务:建一条、看下一次、跑一次', () => {
  test('空态推荐 → 建任务 → 时刻表按下次触发排 → 执行与暂停', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await openSchedule(page);
    await resetOwnTasks(page);

    const empty = page.getByTestId('schedule-empty');
    await expect(empty).toBeVisible({ timeout: 20_000 });
    await expect(empty).toContainText(/Pre-open check|开盘前检查/);
    await page.waitForTimeout(450);
    await page.screenshot({ path: testInfo.outputPath('schedule-empty.png'), fullPage: true });

    // 推荐项预填标题与表达式;保存后落在列表里。
    const recommended = await useRecommendation(page, 'open');

    // 再手建一条更晚的任务,发车板要把它排在后面。
    const later = unique('Weekly sync');
    await page.getByTestId('schedule-new').click();
    await saveTask(page, { title: later, expression: '0 6 * * 6' });

    const back = page.locator('.dsh-invest-schedule-back');
    if (await back.isVisible()) await back.click();
    const rows = page.locator('.dsh-invest-schedule-row[data-own="true"]');
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText(recommended);
    await expect(rows.nth(1)).toContainText(later);
    // 全页只标一个「下一个」:自定义与内置任务一起比,所以无论落在哪一边,都只有一行。
    await expect(page.locator('.dsh-invest-schedule-row[data-state="next"]')).toHaveCount(1);
    await page.waitForTimeout(450);
    await page.screenshot({ path: testInfo.outputPath('schedule-board.png'), fullPage: true });

    const detail = await openTask(page, recommended);
    await expect(detail.getByTestId('schedule-next')).toContainText(/Next run|下次触发/);
    await expect(detail.getByTestId('schedule-rule')).toContainText('20 9 * * 1-5');
    await expect(detail.getByTestId('schedule-rule')).toContainText('Asia/Shanghai');

    await detail.getByRole('button', { name: /^Run now$|^立即执行$/ }).click();
    await expect(page.locator('.dsh-invest-schedule-notice[data-tone="ok"]')).toContainText(/Run finished|已执行/, { timeout: 30_000 });
    await expect(detail.locator('.dsh-invest-schedule-run')).toHaveCount(1);
    await page.waitForTimeout(450);
    await page.screenshot({ path: testInfo.outputPath('schedule-detail.png'), fullPage: true });

    await detail.getByRole('button', { name: /^Pause$|^暂停$/ }).click();
    await expect(detail.locator('.dsh-invest-schedule-badge')).toHaveText(/Paused|已暂停/, { timeout: 20_000 });

    if (await back.isVisible()) await back.click();
    await page.locator('.dsh-invest-schedule-filter', { hasText: /^Paused|^已暂停/ }).click();
    await expect(page.locator('.dsh-invest-schedule-row[data-own="true"]', { hasText: recommended })).toHaveCount(1);
    await expect(page.locator('.dsh-invest-schedule-row[data-own="true"]', { hasText: recommended }))
      .toContainText(/Paused|已暂停/);
  });
});
