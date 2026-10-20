/**
 * 用户故事：多张 chart.json 的标签页。
 *
 * 行为轨迹：打开图表 → `+` 新建 → 切回第一张 → 菜单里改名 → 关掉一个 tab（文件还在）
 * → 「我的全部布局」里重新打开 → 导入朋友发的 chart.json → 看到确认页 → 导入
 * → 删除它（进回收站）→ 刷新，上次看的那张还在。
 *
 * 这条故事回答单元测试回答不了的问题：**在真的 DSH 页面里点，磁盘真的变了吗。**
 * 所以除了界面断言，还用 `DSH_E2E_WORKSPACE` 直接读 `.dsh-invest/charts/`。
 *
 * @module e2e/charts/tabs
 */

import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { openChartTabs, openMenu, tabs } from './helpers.ts';

/** 这次运行的工作区（由 scripts/e2e.mjs 注入）。 */
function workspace(): string {
  const dir = process.env.DSH_E2E_WORKSPACE;
  if (dir === undefined || dir === '') throw new Error('DSH_E2E_WORKSPACE is not set');
  return dir;
}

/** `charts/` 下的 slug 目录（点开头跳过）。 */
async function chartSlugs(): Promise<string[]> {
  const entries = await readdir(join(workspace(), '.dsh-invest', 'charts'), { withFileTypes: true });
  return entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith('.')).map((entry) => entry.name);
}

test.describe('US 图表标签页', () => {
  test('建/切/改/关/重开/导入/删除，刷新后 active 还在', async ({ page }, testInfo) => {
    await openChartTabs(page);
    const before = await tabs(page).count();
    expect(before).toBeGreaterThanOrEqual(1);
    const firstSlug = await tabs(page).first().getAttribute('data-slug');
    expect(firstSlug).not.toBeNull();
    await page.waitForTimeout(1_500);
    await page.screenshot({ path: testInfo.outputPath('charts-tabs.png'), fullPage: true });

    // 新建：多一个 tab，且它成为当前。
    await page.locator('.dsh-invest-chart-tabs-new').click();
    await expect(tabs(page)).toHaveCount(before + 1, { timeout: 20_000 });
    await expect(tabs(page).last()).toHaveAttribute('aria-selected', 'true');
    const newSlug = await tabs(page).last().getAttribute('data-slug');
    expect(newSlug).not.toBeNull();
    await page.screenshot({ path: testInfo.outputPath('charts-tabs-created.png'), fullPage: true });

    // 切回第一张：aria-selected 跟着走，图表标题回到它自己的标的。
    await tabs(page).first().click();
    await expect(tabs(page).first()).toHaveAttribute('aria-selected', 'true');

    // 改名：菜单 → 重命名 → 输入 → Enter。
    const menu = await openMenu(page);
    await menu.locator('[data-role="rename"]').click();
    const rename = menu.locator('[data-role="rename-input"]');
    await rename.fill('E2E 改名后的图');
    await rename.press('Enter');
    await expect(tabs(page).first()).toContainText('E2E 改名后的图', { timeout: 15_000 });

    // 关 tab ≠ 删文件：目录还在。
    const renamedSlug = await tabs(page).first().getAttribute('data-slug');
    await tabs(page).first().locator('.dsh-invest-chart-tab-close').click();
    await expect(tabs(page)).toHaveCount(before, { timeout: 15_000 });
    expect(await chartSlugs()).toContain(renamedSlug);

    // 「我的全部布局」里重新打开：它回到标签条上。
    const all = await openMenu(page);
    await all.locator('[data-role="all"]').click();
    const dialog = page.locator('.dsh-invest-all-charts');
    await expect(dialog).toBeVisible();
    await dialog.locator(`.dsh-invest-all-charts-row[data-slug="${renamedSlug}"] .dsh-invest-all-charts-open`).click();
    await expect(tabs(page)).toHaveCount(before + 1, { timeout: 15_000 });

    // 导入朋友的 chart.json：确认页必须先说清会跑几个脚本。
    const menu2 = await openMenu(page);
    await menu2.locator('[data-role="import"]').click();
    const importDialog = page.locator('.dsh-invest-charts-import');
    await expect(importDialog).toBeVisible();
    await importDialog.locator('.dsh-invest-charts-import-input').setInputFiles(
      join(process.cwd(), 'e2e', 'charts', 'fixtures', 'friend-chart.json'),
    );
    await expect(importDialog).toContainText('friend chart', { timeout: 15_000 });
    await expect(importDialog).toContainText(/脚本指标|Script indicators/);
    await expect(importDialog).toContainText(/会在你的浏览器里运行|run in your browser/);
    await page.screenshot({ path: testInfo.outputPath('charts-import-confirm.png'), fullPage: true });
    await importDialog.locator('.dsh-invest-charts-import-confirm').click();
    await expect(tabs(page)).toHaveCount(before + 2, { timeout: 20_000 });
    expect(await chartSlugs()).toContain('friend-chart');

    // 删除导入的那张：进回收站，标签条上消失。
    const menu3 = await openMenu(page);
    await menu3.locator('[data-role="all"]').click();
    const dialog2 = page.locator('.dsh-invest-all-charts');
    const row = dialog2.locator('.dsh-invest-all-charts-row[data-slug="friend-chart"]');
    await row.locator('.dsh-invest-all-charts-delete').click();
    await expect(row.locator('.dsh-invest-all-charts-confirm')).toContainText(/\.trash/);
    await row.locator('.dsh-invest-all-charts-confirmed').click();
    await expect(page.locator('.dsh-invest-all-charts-row[data-slug="friend-chart"]')).toHaveCount(0, { timeout: 20_000 });
    const trash = await readdir(join(workspace(), '.dsh-invest', 'charts', '.trash'));
    expect(trash.some((name) => name.startsWith('friend-chart-'))).toBe(true);

    // 刷新：上次看的那张（改名后重新打开的那张）仍是 active。
    await page.reload({ waitUntil: 'domcontentloaded' });
    await openChartTabs(page);
    await expect(tabs(page)).not.toHaveCount(0, { timeout: 20_000 });
    // aria-selected 在 tab 自己身上，所以必须直接选它（filter({ has }) 只找后代）。
    await expect(page.locator(`.dsh-invest-chart-tabs [role="tab"][data-slug="${renamedSlug}"]`))
      .toHaveAttribute('aria-selected', 'true', { timeout: 20_000 });
    await page.screenshot({ path: testInfo.outputPath('charts-after-reload.png'), fullPage: true });
  });
});
