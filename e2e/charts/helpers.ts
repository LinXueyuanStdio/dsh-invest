/**
 * 图表标签页故事共用的点击动作。
 *
 * 复用交易故事里的「打开图表」：两个故事面对的是同一个右侧栏、同一份恢复逻辑，
 * 各写一份只会让其中一份先烂掉。这里只补标签条自己的定位器。
 *
 * @module e2e/charts/helpers
 */

import { expect, type Locator, type Page } from '@playwright/test';
import { openChart } from '../trading/helpers.ts';

/**
 * 关掉首启/重载后冒出来的启动门（登录模态、API key 引导、预览说明）。
 *
 * `openChart` 只在进入图表时过一遍；故事中途 `page.reload()` 之后这些门会再来一次，
 * 而遮罩会让后面每一次点击都等满超时。登录模态（`Get started`）是干净 DSH_HOME 的
 * 第一屏，不点掉就一直在，所以它排在最前。
 */
export async function dismissStartupGates(page: Page): Promise<void> {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const login = page.getByRole('dialog', { name: /Get started|开始使用/ });
    if (await login.count()) {
      const close = login.getByRole('button', { name: /^Close$|^关闭$/ }).first();
      if (await close.count()) await close.click({ timeout: 4_000 }).catch(() => {});
      else await page.keyboard.press('Escape');
      await page.waitForTimeout(600);
      continue;
    }
    /*
     * 投资插件的首启欢迎页是**独立于宿主首启门**的另一个模态：干净 DSH_HOME 上
     * 打开图表之后才出现，遮罩会拦下标签条/顶栏的每一次点击。
     */
    const welcome = page.getByRole('dialog', { name: /Welcome to DSH Invest|欢迎使用 DSH Invest/ });
    if (await welcome.count()) {
      const close = welcome.getByRole('button', { name: /^Close$|^关闭$/ }).first();
      if (await close.count()) await close.click({ timeout: 4_000 }).catch(() => {});
      else await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      continue;
    }
    const later = page.getByRole('button', { name: /Configure later|稍后配置/ });
    if (await later.count()) {
      await later.first().click({ timeout: 4_000 }).catch(() => {});
      await page.waitForTimeout(400);
      continue;
    }
    /*
     * 引导页已经改成页面栈里的一整页（不是 dialog），它的 Back 是关掉它的唯一出口；
     * 停在栈里会盖住标签条，后续每次点击都等到超时。
     */
    const onboarding = page.locator('.dsh-invest-page-stack[data-dsh-invest-page-stack] [data-testid="onboarding-page"]');
    if (await onboarding.count()) {
      const back = onboarding.locator('.dsh-invest-page-back').first();
      if (await back.count()) await back.click({ timeout: 4_000 }).catch(() => {});
      else await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      continue;
    }
    const preview = page.getByRole('button', { name: /^Continue$|^继续$/ });
    if (await preview.count()) {
      if (await preview.first().isEnabled().catch(() => false)) {
        await preview.first().click({ timeout: 4_000 }).catch(() => {});
      }
      await page.waitForTimeout(400);
      continue;
    }
    break;
  }
}

/** 打开 DSH 并等到标签条出现。 */
/**
 * 这条 URL 是不是一次 K 线读取。
 *
 * 图表常规时段走 `/router/history`，扩展时段/未映射周期仍走 `/data/:venue/bars`；
 * e2e 不应该再只认后者。
 * @param url - 响应/请求 URL。
 * @returns 是 K 线路径时为 true。
 */
export function isBarsUrl(url: string): boolean {
  return /\/dsh-invest\/(?:router\/history|data\/[^/]+\/bars)(?:[?#]|$)/u.test(url);
}

export async function openChartTabs(page: Page): Promise<Locator> {
  /*
   * 宿主偶尔会把已注册的 tab 渲染成「Nothing here can view this kind of content」
   * （一次性加载失败）。刷新一次能自愈，所以这里最多重试一次；仍失败就把原错误抛出去。
   */
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await openChart(page);
    } catch {
      /* 落到下面的兜底：DSH 恢复到了策略页/其它 tab 时，openChart 找不到「投资」指南入口 */
    }
    await dismissStartupGates(page);
    const strip = page.locator('.dsh-invest-chart-tabs');
    if (await strip.isVisible().catch(() => false)) return strip;
    if (attempt === 0 && await page.getByText(/Nothing here can view this kind of content/).count() > 0) {
      await page.reload({ waitUntil: 'domcontentloaded' });
      continue;
    }
    // 已在图表/策略 tab 之间恢复时，指南入口不存在；直接点右侧栏的「投资」tab。
    const investTab = page.getByRole('tab', { name: /^(投资|Invest)(\s|$)/ }).first();
    if (await investTab.count()) await investTab.click().catch(() => {});
    await expect(strip).toBeVisible({ timeout: 20_000 });
    return strip;
  }
  return expect(page.locator('.dsh-invest-chart-tabs')).toBeVisible({ timeout: 20_000 });
}

/** 标签条上「打开着的」tab。 */
export function tabs(page: Page): Locator {
  return page.locator('.dsh-invest-chart-tabs [role="tab"]');
}

/** 打开布局菜单（标签条最左的触发器）。 */
export async function openMenu(page: Page): Promise<Locator> {
  await page.locator('.dsh-invest-chart-tabs-menu').click();
  const menu = page.locator('.dsh-invest-workspace-popover');
  await expect(menu).toBeVisible({ timeout: 10_000 });
  return menu;
}

/** 布局菜单 →「我的布局」→ 管理弹窗。 */
export async function openAllLayouts(page: Page): Promise<Locator> {
  const menu = await openMenu(page);
  await menu.locator('[data-role="all"]').click();
  const dialog = page.locator('.dsh-invest-layouts');
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  return dialog;
}

/**
 * 在「我的布局」弹窗里点某一行行尾 `…` 菜单里的一项。
 *
 * 菜单由宿主 `Menu` portal 到 `document.body`，所以 locator 必须从 `page` 取，
 * 不能从 `dialog` 里找。
 */
export async function layoutRowAction(
  page: Page,
  dialog: Locator,
  slug: string,
  label: RegExp,
): Promise<void> {
  const row = dialog.locator(`.dsh-invest-all-charts-row[data-slug="${slug}"]`);
  await expect(row).toBeVisible({ timeout: 10_000 });
  await row.locator('.dsh-invest-layouts-more').click();
  await page.getByRole('menuitem', { name: label }).click();
}
