/**
 * 用户故事：在左上角布局菜单里改当前布局的名字。
 *
 * 轨迹：打开布局菜单 → 重命名 → 输入框带着旧名字并全选 → 输入新名字 → 点保存
 * → 标签页与磁盘上的名字一起变；再进一次 → Esc 只退出编辑、菜单还开着。
 *
 * 这条故事盯的是「点了重命名却开始改搜索词」「鼠标找不到保存」「Esc 一下全关掉」
 * 这三类只在真实页面里才看得出来的问题。
 *
 * @module e2e/packages/chart/layout-rename
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { openChartTabs, openMenu } from '../../support/chart.ts';

/** 这次运行的工作区（由 scripts/e2e.mjs 注入）。 */
function workspace(): string {
  const dir = process.env.DSH_E2E_WORKSPACE;
  if (dir === undefined || dir === '') throw new Error('DSH_E2E_WORKSPACE is not set');
  return dir;
}

test.describe('US 布局菜单改名', () => {
  test('重命名：聚焦全选、点保存落盘、Esc 只退出编辑', async ({ page }, testInfo) => {
    await openChartTabs(page);
    const active = page.locator('.dsh-invest-chart-tabs [role="tab"][aria-selected="true"]');
    const slug = await active.getAttribute('data-slug');
    expect(slug).not.toBeNull();
    const oldName = (await active.textContent())?.trim() ?? '';
    expect(oldName).not.toBe('');

    const menu = await openMenu(page);
    await menu.locator('[data-role="rename"]').click();
    const input = menu.locator('[data-role="rename-input"]');
    await expect(input).toBeVisible();
    // 焦点必须在改名输入框里，而不是菜单顶部那个搜索框。
    await expect(input).toBeFocused();
    // 旧名字整段选中：直接敲字就是替换，不用先全选删除。
    const selection = await input.evaluate((element) => {
      const field = element as HTMLInputElement;
      return { start: field.selectionStart, end: field.selectionEnd, length: field.value.length };
    });
    expect(selection.start).toBe(0);
    expect(selection.end).toBe(selection.length);
    await page.screenshot({ path: testInfo.outputPath('charts-menu-rename-editor.png'), fullPage: true });

    const renamed = `E2E 布局改名 ${Date.now()}`;
    await input.fill(renamed);
    await menu.locator('[data-role="rename-save"]').click();

    // 保存即离开菜单；标签页换成新名字。
    await expect(page.locator('.dsh-invest-workspace-popover')).toHaveCount(0, { timeout: 10_000 });
    await expect(active).toContainText(renamed, { timeout: 15_000 });
    await page.screenshot({ path: testInfo.outputPath('charts-menu-rename-saved.png'), fullPage: true });

    // 磁盘上的 chart.json 也改了名字，不只是界面上的一层。
    const raw = await readFile(join(workspace(), '.dsh', 'invest', 'charts', slug!, 'chart.json'), 'utf8');
    expect(JSON.parse(raw).name).toBe(renamed);

    // 再进一次：Esc 只退出编辑，菜单还开着；第二个 Esc 才关菜单。
    const menu2 = await openMenu(page);
    await menu2.locator('[data-role="rename"]').click();
    await expect(menu2.locator('[data-role="rename-input"]')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu2.locator('[data-role="rename-input"]')).toHaveCount(0);
    await expect(menu2).toBeVisible();
    await expect(menu2.locator('[data-role="rename"]')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('.dsh-invest-workspace-popover')).toHaveCount(0, { timeout: 10_000 });

    // 空名字不能保存：按钮是禁用的，不会用一个空名字覆盖掉布局。
    const menu3 = await openMenu(page);
    await menu3.locator('[data-role="rename"]').click();
    await menu3.locator('[data-role="rename-input"]').fill('   ');
    await expect(menu3.locator('[data-role="rename-save"]')).toBeDisabled();
    await page.screenshot({ path: testInfo.outputPath('charts-menu-rename-empty.png'), fullPage: true });
    await menu3.locator('[data-role="rename-cancel"]').click();
    await expect(menu3.locator('[data-role="rename-input"]')).toHaveCount(0);
  });
});

test.describe('US 布局菜单改名 · 深色', () => {
  test.use({ colorScheme: 'dark' });

  test('深色下编辑区与保存按钮仍可读', async ({ page }, testInfo) => {
    await openChartTabs(page);
    await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(true);
    const menu = await openMenu(page);
    await menu.locator('[data-role="rename"]').click();
    const input = menu.locator('[data-role="rename-input"]');
    await expect(input).toBeFocused();

    // 输入框有可见描边（不是透明的一行字），保存按钮的主色与文字色不同。
    const contrast = await input.evaluate((element) => {
      const field = element as HTMLInputElement;
      const save = document.querySelector<HTMLElement>('[data-role="rename-save"]')!;
      const style = getComputedStyle(field);
      return {
        borderWidth: style.borderTopWidth,
        borderColor: style.borderTopColor,
        saveBackground: getComputedStyle(save).backgroundColor,
        saveColor: getComputedStyle(save).color,
      };
    });
    expect(contrast.borderWidth).toBe('1px');
    expect(contrast.borderColor).not.toBe('rgba(0, 0, 0, 0)');
    expect(contrast.saveBackground).not.toBe(contrast.saveColor);
    await page.screenshot({ path: testInfo.outputPath('charts-menu-rename-dark.png'), fullPage: true });
  });
});
