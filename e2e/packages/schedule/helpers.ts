/**
 * 自动化任务页的用户故事共用动作。
 *
 * 入口与「我的」其他二级页相同:一级导航「我的」→ 条目 `schedule`。
 * 列表 → 任务详情 → 编辑器是三页页面栈,所以这里也按「压栈 / 回栈」来动作。
 *
 * @module e2e/packages/schedule/helpers
 */

import { expect, type Locator, type Page } from '@playwright/test';
import { openMe, openMeEntry } from '../../support/me.ts';
import { appUrl, unique, workspaceDir } from '../../support/env.ts';

export { appUrl, unique, workspaceDir };

/** 列表页(发车板)。 */
export function scheduleSurface(page: Page): Locator {
  // 全屏切换时宿主会同时挂新旧两棵页面树,取最后挂上的那棵。
  return page.locator('[data-testid="schedule-page"]').last();
}

/** 任务详情页。 */
export function taskSurface(page: Page): Locator {
  return page.locator('[data-testid="schedule-task-page"]').last();
}

/** 编辑器页。 */
export function editorSurface(page: Page): Locator {
  return page.locator('[data-testid="schedule-editor-page"]').last();
}

/**
 * 打开「我的 → 自动化任务」列表页。
 * @param page - Playwright 页面。
 * @returns 列表页根节点。
 */
export async function openSchedule(page: Page): Promise<Locator> {
  await openMe(page);
  await openMeEntry(page, 'schedule');
  const surface = scheduleSurface(page);
  await expect(surface).toBeVisible({ timeout: 20_000 });
  return surface;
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

/** 编辑器里的表单(编辑器页只有一份)。 */
export function formOf(page: Page): Locator {
  return page.getByTestId('schedule-form');
}

/** 点页头「新建」进编辑器。 */
export async function openEditor(page: Page): Promise<Locator> {
  await page.getByTestId('schedule-new').click();
  const editor = editorSurface(page);
  await expect(editor).toBeVisible({ timeout: 20_000 });
  return editor;
}

/** 从列表点一行进详情页。 */
export async function openTask(page: Page, title: string): Promise<Locator> {
  const row = page.locator('.dsh-invest-schedule-row[data-own="true"]', { hasText: title }).first();
  await expect(row).toBeVisible({ timeout: 20_000 });
  await row.click();
  const task = taskSurface(page);
  await expect(task).toBeVisible({ timeout: 20_000 });
  return task;
}

/** 回栈:点当前页页头的返回键。 */
export async function back(page: Page): Promise<void> {
  await page.locator('.dsh-invest-schedule-root .dsh-invest-page-back').last().click();
}

/**
 * 填完编辑器表单并保存,等回到上一页。
 *
 * 事件订阅是目前唯一有内置表单的处理器；传 `query` 时按事件表单保存，
 * 否则仍按「标题 + cron」填（供只读/内置任务的故事用）。
 * @param page - Playwright 页面。
 * @param options - 标题、查询与事件字段。
 */
export async function saveTask(
  page: Page,
  options: {
    readonly title: string;
    readonly query?: string;
    readonly expression?: string;
    readonly handler?: string;
    readonly everyMinutes?: string;
    readonly lookbackMinutes?: string;
    readonly sources?: readonly string[];
    readonly keywords?: string;
    readonly prompt?: string;
    readonly delivery?: 'inbox' | 'host';
  },
): Promise<void> {
  const editor = editorSurface(page);
  await expect(editor).toBeVisible({ timeout: 20_000 });
  await editor.locator('[data-field="title"]').fill(options.title);
  if (options.handler !== undefined) {
    await editor.locator(`[data-handler="${options.handler}"]`).click();
  }
  const workspace = editor.locator('[data-field="workspace"]');
  if ((await workspace.inputValue()) === '') {
    await workspace.fill(workspaceDir());
  }
  if (options.query !== undefined) {
    await editor.locator('[data-field="query"]').fill(options.query);
    if (options.everyMinutes !== undefined) {
      await editor.locator('[data-field="event-every"]').fill(options.everyMinutes);
    }
    if (options.lookbackMinutes !== undefined) {
      await editor.locator('[data-field="event-lookback"]').fill(options.lookbackMinutes);
    }
    for (const source of options.sources ?? []) {
      await editor.locator(`[data-source="${source}"]`).click();
    }
    if (options.keywords !== undefined) {
      await editor.locator('[data-field="keywords"]').fill(options.keywords);
    }
    if (options.prompt !== undefined) {
      await editor.locator('[data-field="judge-prompt"]').fill(options.prompt);
    }
    if (options.delivery !== undefined) {
      await editor.locator(`[data-delivery="${options.delivery}"]`).click();
    }
  } else if (options.expression !== undefined) {
    await editor.locator('[data-field="expression"]').fill(options.expression);
  }
  await editor.getByRole('button', { name: /^Save$|^保存$/ }).click();
  await expect(editor).toHaveCount(0, { timeout: 20_000 });
}
