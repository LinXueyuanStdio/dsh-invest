import { expect, type Locator, type Page } from '@playwright/test';
import { longPress } from './touch.ts';

function endpoint(scene: string, action: 'choices' | 'pin') {
  return `/dsh-invest/scenes/${encodeURIComponent(scene)}/${action}`;
}

const automatic = (page: Page) => page.getByRole('menuitem', { name: /自动选择|Automatic/ });

/** 先监听目标场景的候选请求，再以真实手势打开宿主菜单。 */
export async function openSourceMenu(
  trigger: Locator, scene: string, gesture: 'click' | 'right' | 'hold' | 'tap' = 'click',
) {
  const page = trigger.page();
  const target = endpoint(scene, 'choices');
  let request: Awaited<ReturnType<Page['waitForRequest']>> | undefined;
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) {
      await page.keyboard.press('Escape').catch(() => undefined);
      await page.waitForTimeout(200);
    }
    const pending = page.waitForRequest(req => req.method() === 'POST' && new URL(req.url()).pathname === target,
      { timeout: 8_000 });
    try {
      if (gesture === 'hold') await longPress(trigger);
      else if (gesture === 'tap') await trigger.tap();
      else await trigger.click({ button: gesture === 'right' ? 'right' : 'left' });
      request = await pending;
      break;
    } catch (error) {
      lastError = error;
      // 手势可能落在布局移动上；菜单没开或请求没发出时，下一轮再试。
      void pending.catch(() => undefined);
    }
  }
  if (request === undefined) throw lastError ?? new Error('选源菜单没有发出 choices 请求');
  await expect(automatic(page)).toBeVisible();
  return request.postDataJSON();
}

/** 自动选择也要验证 PUT 的显式 null。其他场景的写入不能满足本次等待。 */
export async function chooseSource(page: Page, scene: string, choice: { name: RegExp; source: string } | null) {
  const auto = automatic(page);
  const item = choice ? page.getByRole('menuitem', { name: choice.name }) : auto;
  const [saved] = await Promise.all([
    page.waitForResponse(res => res.request().method() === 'PUT' && new URL(res.url()).pathname === endpoint(scene, 'pin')),
    item.click(),
  ]);
  expect(saved.request().postDataJSON()).toEqual({ source: choice?.source ?? null });
  expect(saved.ok(), `${scene} pin HTTP ${saved.status()}`).toBe(true);
  await expect(auto).toBeHidden();
}
