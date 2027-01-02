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

/**
 * 选完设置等宿主的写入真的落地，再做下一步（例如刷新）。
 *
 * 界面是乐观回显；点完立即刷新会中止仍在传输中的 `POST /api/settings/mutate`，
 * 刷新后回到旧值。等到这个响应成功，才证明偏好已经写进宿主。
 */
export async function chooseSettingSaved(page: Page, trigger: Locator, name: string | RegExp): Promise<void> {
  const saved = page.waitForResponse((response) => (
    response.request().method() === 'POST' && response.url().endsWith('/api/settings/mutate')
  ));
  await chooseSetting(page, trigger, name);
  expect((await saved).ok()).toBe(true);
}
