/**
 * 用户故事共用的点击动作。
 *
 * 这里只放“人真的会做的那几步”：打开右侧栏、打开自选、清空、输入代码、点添加。
 * 断言留在具体的故事文件里 —— 读故事时应能直接看到用户看到了什么。
 *
 * @module e2e/helpers/watchlist
 */

import { expect, type Locator, type Page } from '@playwright/test';
import { openChart } from '../trading/helpers.ts';

/** 当前这次运行的、带 token 的 DSH 地址（由 scripts/e2e.mjs 注入）。 */
export function appUrl(): string {
  const url = process.env.DSH_E2E_URL;
  if (url === undefined || url === '') throw new Error('DSH_E2E_URL is not set');
  return url;
}

/** 自选面板（tab 和窗口可能同时存在，默认取最后一个）。 */
export function surface(page: Page): Locator {
  return page.getByTestId('watchlist-surface').last();
}

/**
 * 过首启模态门：登录模态 → API key 引导 → 预览提示。
 *
 * 登录模态（`Get started`）是干净 DSH_HOME 的第一屏，也是唯一**不点掉就永远在**的一个：
 * 它的遮罩会拦下之后每一次点击，Playwright 会一直重试到测试超时（90s），界面上
 * 什么都断言不到。所以它排在最前面，而且循环到门全关为止。
 */
export async function passStartupGates(page: Page): Promise<void> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const login = page.getByRole('dialog', { name: /Get started|开始使用/ });
    if (await login.count()) {
      const close = login.getByRole('button', { name: /^Close$|^关闭$/ }).first();
      if (await close.count()) await close.click({ timeout: 4_000 }).catch(() => {});
      else await page.keyboard.press('Escape');
      // 关闭有动画；遮罩没散尽就点下一处仍是白等。
      await page.waitForTimeout(600);
      continue;
    }
    // ProviderEditor 的取消按钮；模态有遮罩/动画，文案定位 + force。
    const configureLater = page.getByText(/^Configure later$|^稍后配置$/).first();
    if (await configureLater.count()) {
      await configureLater.click({ force: true, timeout: 4_000 }).catch(() => {});
      await page.waitForTimeout(900);
      continue;
    }
    const preview = page.getByRole('button', { name: /^Continue$|^继续$/ });
    if (await preview.count()) {
      // 预览的 Continue 可能被更后面的模态压住而一直是 disabled，点它会等到超时。
      if (await preview.first().isEnabled().catch(() => false)) {
        await preview.first().click({ timeout: 4_000 }).catch(() => {});
      }
      await page.waitForTimeout(900);
      continue;
    }
    break;
  }
}

/**
 * 打开自选：先保证「投资」tab 在前台，再点一级导航的「自选」。
 *
 * 自选不再是独立 tab —— 它与图表/策略一样是投资 tab 内部的页面，所以入口
 * 从「点 tab 条上的自选股」变成了「点导航组」。
 */
export async function openWatchlist(page: Page): Promise<Locator> {
  await openChart(page);
  const nav = page.locator('.dsh-invest-nav-item[data-nav-id="watchlist"]');
  await expect(nav).toBeVisible({ timeout: 20_000 });
  await nav.click();
  const panel = surface(page);
  await expect(panel).toBeVisible({ timeout: 20_000 });
  return panel;
}

/** 清空当前工作区自选，让每个故事从同一状态开始。 */
export async function resetWatchlist(page: Page): Promise<void> {
  const panel = surface(page);
  if (await panel.getByText(/自选为空|watchlist is empty/i).count()) return;
  page.once('dialog', (dialog) => { void dialog.accept(); });
  await panel.getByRole('button', { name: /更多|More/ }).click();
  await page.getByRole('menuitem', { name: /重置自选|Reset watchlist/ }).click();
  // 重置后搜索词还留着会显示「没有匹配」而不是空态；先清搜索。
  const search = panel.locator('input[aria-label*="搜索代码"], input[aria-label*="Search"]').first();
  if (await search.count()) await search.fill('');
  await expect(panel).toContainText(/自选为空|watchlist is empty/i, { timeout: 15_000 });
  await expect(page.locator('tbody tr')).toHaveCount(0);
}

/** 一只票的表格行。 */
export function rowOf(page: Page, symbol: string): Locator {
  return page.locator('tbody tr').filter({ hasText: symbol }).first();
}

/** 通过底部输入框添加一只票，并等到行情行出现。 */
export async function addSymbol(page: Page, symbol: string): Promise<Locator> {
  const panel = surface(page);
  // 底部的单行输入已经移除;添加统一走工具栏「+」的多选器。
  await panel.getByTestId('batch-add-button').click();
  const dialog = page.getByTestId('batch-dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByTestId('batch-input').fill(symbol);
  // 结果行的主文案是 base(如 BTC),不是完整 BTCUSDT;用前三个字母定位。
  const ticker = symbol.includes(':') ? symbol.slice(symbol.indexOf(':') + 1) : symbol;
  const base = ticker.replace(/(USDT|USD|-USD)$/i, '').slice(0, 3);
  const row = dialog.locator('.dsh-invest-watchlist-add-row').filter({ hasText: base }).first();
  await expect(row).toBeVisible({ timeout: 20_000 });
  await row.locator('input[type="checkbox"]').check();
  await dialog.getByTestId('batch-submit').click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
  const added = rowOf(page, symbol);
  await expect(added).toBeVisible({ timeout: 20_000 });
  await expect(added).not.toContainText('—', { timeout: 20_000 });
  return added;
}

/** 当前所有行文本（用于断言顺序/唯一性）。 */
export async function rowTexts(page: Page): Promise<string[]> {
  return page.locator('tbody tr').evaluateAll((rows) => rows.map((row) =>
    (row.textContent ?? '').replace(/\s+/g, ' ').trim()));
}

/** 把列菜单里的某一列勾选/取消。 */
export async function setColumn(page: Page, title: string | RegExp, checked: boolean): Promise<void> {
  const panel = surface(page);
  const columns = panel.getByRole('button', { name: /^列$|^Columns$/ });
  if (await panel.locator('.dsh-invest-watchlist-columns').count() === 0) await columns.click();
  const entry = panel.locator('.dsh-invest-watchlist-check').filter({ hasText: title }).first();
  const box = entry.locator('input[type="checkbox"]');
  // 受控 checkbox 在服务端写回前不会立即翻转；点击后等状态/视图落定，不要用 check()。
  await box.click();
  await page.waitForTimeout(900);
  await page.keyboard.press('Escape');
}

/**
 * 打开宿主的设置。
 *
 * 侧栏那个入口不是每个宿主版本都渲染:2026-11-04 的 CI 上,DOM 快照里侧栏只有
 * New session / Plugins / Automation tasks / More / Account menu —— 没有任何设置
 * 按钮,于是按文本、按 role、按 aria-label 全都等不到元素,US-5 与 US-9 卡满 90s;
 * 同一份代码在本机(1440 宽、dsh@next 的另一版)却能点到。
 *
 * 所以这里分两步:入口在就点它;不在就**明确 skip**,并说清是宿主的能力差异 ——
 * 一条讲"窄屏"的故事不该因为"这台机器的宿主把设置入口收起来了"而红 90 秒。
 * @param page - 页面。
 * @param test - 当前用例(用于 skip)。
 */
export async function openSettings(page: Page, test?: { skip(condition: boolean, description: string): void }): Promise<void> {
  const entry = page.getByRole('button', { name: /^(设置|Settings)$/ }).first();
  if (await entry.count() === 0) {
    test?.skip(true, '这个宿主版本的侧栏没有设置入口(CI 的 DOM 里只有 Account menu),语言/主题切换无从点起');
    return;
  }
  await entry.click();
  await page.getByRole('dialog').first().waitFor({ state: 'visible', timeout: 10_000 });
}

/** 把界面恢复成干净 profile 的默认：英文 + 浅色（失败时也尽量恢复）。 */
export async function restorePreferences(page: Page): Promise<void> {
  try {
    const entry = page.getByRole('button', { name: /^(设置|Settings)$/ }).first();
    if (await entry.count() === 0) return;
    await entry.click();
    const dialog = page.getByRole('dialog');
    const lang = dialog.getByRole('button', { name: /中文|English/ }).first();
    if (await lang.count()) {
      const label = (await lang.textContent())?.trim();
      // 当前按钮显示“中文”说明界面正处中文；切回 English。
      if (label === '中文') {
        await lang.click();
        await page.getByText('English', { exact: true }).first().click();
      }
    }
    const light = dialog.getByRole('button', { name: /浅色|Light/ }).first();
    if (await light.count()) await light.click();
    await page.keyboard.press('Escape');
  } catch {
    // 恢复失败不应盖住真正的断言错误。
  }
}

/**
 * 直接写一份自选文档（绕开目录/添加弹窗）。
 *
 * 只用于验证「表格/分组」界面：行情与列表都靠这份 membership，不依赖 catalog。
 * 必须在页面已经加载之后调用（页面里的 fetch 才带得上宿主的 token/工作区）。
 */
export async function seedWatchlist(
  page: Page,
  seed: { groups: unknown[]; items: unknown[] },
): Promise<void> {
  const workspace = process.env.DSH_E2E_WORKSPACE ?? '';
  await page.evaluate(async ({ groups, items, workspace }) => {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      ...(workspace === '' ? {} : { 'x-dsh-invest-workspace': workspace }),
    };
    const read = await fetch('/dsh-invest/watchlist', { headers });
    const payload = await read.json() as {
      revision?: number;
      document?: Record<string, unknown>;
    };
    const baseRevision = typeof payload.revision === 'number'
      ? payload.revision
      : (payload.document?.['revision'] as number | undefined) ?? 0;
    const document = {
      schemaVersion: 2,
      createdAt: 1,
      updatedAt: Date.now(),
      labels: {},
      view: { sort: { key: 'order', dir: 'asc' }, columns: [] },
      ...payload.document,
      revision: baseRevision,
      groups,
      items,
    };
    const response = await fetch('/dsh-invest/watchlist', {
      method: 'PUT',
      headers,
      body: JSON.stringify({ document, baseRevision }),
    });
    if (!response.ok) {
      throw new Error(`seed watchlist failed: ${response.status} ${await response.text()}`);
    }
  }, { groups: seed.groups, items: seed.items, workspace });
}
