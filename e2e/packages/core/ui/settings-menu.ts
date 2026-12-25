import { expect, type Locator, type Page } from '@playwright/test';
import { passModalGates } from '../../../support/gates.ts';

/** 迟到的登录弹窗会收起宿主菜单，关闭弹窗后需要重新打开菜单。 */
export async function chooseSetting(page: Page, trigger: Locator, name: string | RegExp): Promise<void> {
  const item = page.getByRole('menuitem', { name, exact: true });
  await expect(async () => {
    await passModalGates(page);
    if (!await item.isVisible()) await trigger.click({ timeout: 3_000 });
    await item.click({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
}
