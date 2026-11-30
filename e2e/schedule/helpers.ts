/**
 * 自动化任务页的用户故事共用动作。
 *
 * 入口与「我的」其他二级页相同:一级导航「我的」→ 条目 `schedule`。
 * 断言留在故事里。
 *
 * @module e2e/schedule/helpers
 */

import { expect, type Locator, type Page } from '@playwright/test';
import { openMe, openMeEntry } from '../me/helpers.ts';
import { appUrl, unique, workspaceDir } from '../support/env.ts';

export { appUrl, unique, workspaceDir };

/** 页面根节点。 */
export function scheduleSurface(page: Page): Locator {
  return page.locator('.dsh-invest-schedule-root');
}

/**
 * 打开「我的 → 自动化任务」。
 * @param page - Playwright 页面。
 * @returns 页面栈里当前这一页。
 */
export async function openSchedule(page: Page): Promise<Locator> {
  await openMe(page);
  const stack = await openMeEntry(page, 'schedule');
  await expect(stack.locator('[data-testid="schedule-board"]')).toBeVisible({ timeout: 20_000 });
  return stack;
}

/**
 * 清掉自己建的任务,让每条故事从空板开始(重跑时也不受上一条故事影响)。
 * 内置任务不归本包管,不动。
 * @param page - Playwright 页面。
 */
export async function resetOwnTasks(page: Page): Promise<void> {
  const ids = await page.evaluate(async () => {
    const response = await fetch('/dsh-invest-schedule/tasks?status=all');
    if (!response.ok) return [];
    const body = await response.json() as { value?: { tasks?: readonly { id: string }[] } };
    return (body.value?.tasks ?? []).map((task) => task.id);
  });
  for (const id of ids) {
    await page.evaluate(async (taskId: string) => {
      await fetch(`/dsh-invest-schedule/tasks/${encodeURIComponent(taskId)}`, { method: 'DELETE' });
    }, id);
  }
}

/** 新建任务表单。 */
export function formOf(page: Page): Locator {
  return page.getByTestId('schedule-form');
}

/** 选中列表里的某一项,等检查器出现。 */
export async function openTask(page: Page, title: string): Promise<Locator> {
  const row = page.locator('.dsh-invest-schedule-row[data-own="true"]', { hasText: title }).first();
  await expect(row).toBeVisible({ timeout: 20_000 });
  await row.click();
  const detail = page.getByTestId('schedule-detail');
  await expect(detail).toBeVisible({ timeout: 20_000 });
  return detail;
}

/**
 * 填完表单并保存;工作区为空时用本次运行的工作区兜底。
 * @param page - Playwright 页面。
 * @param options - 标题与 cron 表达式。
 */
export async function saveTask(
  page: Page,
  options: { readonly title: string; readonly expression: string; readonly handler?: string },
): Promise<void> {
  const form = formOf(page);
  await expect(form).toBeVisible({ timeout: 20_000 });
  const title = form.locator('[data-field="title"]');
  await title.fill(options.title);
  if (options.handler !== undefined) {
    await form.locator(`[data-handler="${options.handler}"]`).click();
  }
  const workspace = form.locator('[data-field="workspace"]');
  if ((await workspace.inputValue()) === '') {
    await workspace.fill(workspaceDir());
  }
  await form.locator('[data-field="expression"]').fill(options.expression);
  await form.getByRole('button', { name: /^Save$|^保存$/ }).click();
  await expect(page.getByTestId('schedule-form')).toHaveCount(0, { timeout: 20_000 });
  // 新建后自动选中;窄容器里直接落在检查器上,所以这里只等详情。
  await expect(page.getByTestId('schedule-detail')).toContainText(options.title, { timeout: 20_000 });
}

/** 从推荐项直接建一条;推荐项会预填标题与表达式。 */
export async function useRecommendation(page: Page, id: 'open' | 'review' | 'alert'): Promise<string> {
  const recommendation = page.getByTestId(`schedule-recommendation-${id}`);
  await expect(recommendation).toBeVisible({ timeout: 20_000 });
  const title = (await recommendation.locator('.dsh-invest-schedule-rec-title').innerText()).trim();
  await recommendation.getByRole('button', { name: /^Use$|^使用$/ }).click();
  await expect(formOf(page)).toBeVisible({ timeout: 20_000 });
  const workspace = formOf(page).locator('[data-field="workspace"]');
  if ((await workspace.inputValue()) === '') {
    await workspace.fill(workspaceDir());
  }
  await formOf(page).getByRole('button', { name: /^Save$|^保存$/ }).click();
  await expect(page.getByTestId('schedule-form')).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByTestId('schedule-detail')).toContainText(title, { timeout: 20_000 });
  return title;
}
