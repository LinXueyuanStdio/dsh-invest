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
  const [request] = await Promise.all([
    page.waitForRequest(req => req.method() === 'POST' && new URL(req.url()).pathname === endpoint(scene, 'choices')),
    gesture === 'hold' ? longPress(trigger) : gesture === 'tap' ? trigger.tap()
      : trigger.click({ button: gesture === 'right' ? 'right' : 'left' }),
  ]);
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
