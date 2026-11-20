/**
 * US-17 面包屑下拉的长列表:限高、内部滚动、超过 20 个时可按文字过滤。
 *
 * 21 个策略/21 条 Executor Session 用 host 路由直接种 —— 这不是本故事要证明的界面行为,
 * 之后的每一步(返回列表、打开策略/Executor Session、点开下拉、输入搜索、选中)都是真实点击。
 *
 * @module e2e/trading/19-breadcrumb-menu-search
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import { openTrading, unique } from './helpers.ts';

/** 种完之后要打开的那条策略与 Executor Session。 */
interface SeededLists {
  readonly strategyId: string;
  readonly executorSessionId: string;
}

/**
 * 直接走 host 路由造 21 个策略,并给最后一个策略造 21 条回测 Executor Session。
 *
 * 回测 Executor Session 不占账户,所以不需要先建 21 个 paper 账户;这里要的只是「Executor Session 列表很长」。
 * @param page - 已打开 DSH 的页面。
 * @returns 目标策略与目标 Executor Session 的 id。
 */
async function seedLongLists(page: Page, sessionId: string | undefined): Promise<SeededLists> {
  const prefix = unique('e2e-breadcrumb');
  const ids = Array.from({ length: 21 }, (_, index) => `${prefix}-s${index}`);
  const names = Array.from({ length: 21 }, (_, index) => `Long Strategy ${index}`);
  return page.evaluate(async ({ ids: strategyIds, names: strategyNames, prefix: seedPrefix, session }) => {
    /*
     * Host 按会话解析交易运行时:不带这个头时请求会落到另一个运行时实例,
     * 而 Executor Session 只在内存里 —— 策略(文件)看得见,Executor Session 却是空的。
     */
    const headers = {
      'content-type': 'application/json',
      ...(session === undefined ? {} : { 'x-dsh-invest-session': session }),
    };
    const read = async (response: Response): Promise<Record<string, unknown>> => {
      const body = await response.json() as Record<string, unknown>;
      if (!response.ok) throw new Error(`HTTP ${String(response.status)}: ${JSON.stringify(body)}`);
      return body;
    };
    const state = await read(await fetch('/dsh-invest/trading/state', { headers })) as {
      strategies: { revision: number };
    };
    let revision = state.strategies.revision;
    for (let index = 0; index < strategyIds.length; index += 1) {
      const body = await read(await fetch('/dsh-invest/trading/strategies', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          id: strategyIds[index],
          slug: strategyIds[index],
          name: strategyNames[index],
          riskRuleId: 'full-access',
          baseRevision: revision,
        }),
      }));
      revision = Number(body['revision']);
    }
    const targetStrategyId = strategyIds[20]!;
    const executorSessionIds: string[] = [];
    for (let index = 0; index < 21; index += 1) {
      const body = await read(await fetch('/dsh-invest/trading/sessions', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          strategyId: targetStrategyId,
          name: `Executor Session ${index}`,
          slug: `${seedPrefix}-session-${index}`,
          execution: { kind: 'backtest', initialCash: 10_000 },
          riskRuleId: 'full-access',
        }),
      }));
      const executorSession = body['executorSession'] as { id?: unknown } | undefined;
      if (typeof executorSession?.id !== 'string') throw new Error(`executorSession id missing: ${JSON.stringify(body)}`);
      executorSessionIds.push(executorSession.id);
    }
    return { strategyId: targetStrategyId, executorSessionId: executorSessionIds[20]! };
  }, { ids, names, prefix, session: sessionId });
}

/**
 * 捕获界面自己发出的交易请求上的会话头。
 *
 * 必须在打开交易页之前挂监听:标题栏的请求已经发出去之后再拦就晚了。
 * @param page - 当前页面。
 * @returns 头值;界面没带这个头时 undefined。
 */
function watchTradingSession(page: Page): Promise<string | undefined> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => { resolve(undefined); }, 20_000);
    page.on('request', (request) => {
      if (!request.url().includes('/dsh-invest/trading/')) return;
      const value = request.headers()['x-dsh-invest-session'];
      if (value === undefined) return;
      clearTimeout(timer);
      resolve(value);
    });
  });
}

/**
 * 打开下拉,返回菜单卡片。
 * @param page - 当前页面。
 * @param testId - 触发段按钮的 testid。
 * @returns 弹层卡片。
 */
async function openMenu(page: Page, testId: 'trading-strategy-segment' | 'trading-session-segment'): Promise<Locator> {
  await page.getByTestId(testId).click({ timeout: 8_000 });
  const menu = page.locator('.dsh-invest-workspace-menu-card');
  await expect(menu).toBeVisible({ timeout: 8_000 });
  return menu;
}

/**
 * 证明菜单被限高,且列表在卡片内部滚动、搜索框贴顶。
 * @param menu - 菜单卡片。
 * @param search - 顶部搜索框。
 */
async function expectCappedAndScrollable(menu: Locator, search: Locator): Promise<void> {
  const box = await menu.boundingBox();
  expect(box, '菜单没有矩形').not.toBeNull();
  expect(box!.height, '菜单卡片超过 420px 的上限').toBeLessThanOrEqual(422);

  const viewport = menu.locator('[role="presentation"]').first();
  const metrics = await viewport.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
  }));
  expect(metrics.scrollHeight, '21 行没有把列表撑出滚动').toBeGreaterThan(metrics.clientHeight);

  await viewport.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  const menuBox = await menu.boundingBox();
  const searchBox = await search.boundingBox();
  expect(menuBox, '滚动后菜单没有矩形').not.toBeNull();
  expect(searchBox, '滚动后搜索框没有矩形').not.toBeNull();
  // sticky:滚到底之后搜索框仍贴住卡片顶部,而不是跟着列表一起滚走。
  expect(searchBox!.y - menuBox!.y, '滚到底后搜索框离开了卡片顶部').toBeLessThan(20);
}

test.describe('US-17 面包屑下拉的长列表', () => {
  test('策略/Executor Session 超过 20 个时限高可滚,并能按文字过滤', async ({ page }, testInfo) => {
    // 21 个策略 + 21 条 Executor Session 的种数据 + 两次真实点开/过滤;默认 90s 对本地足够,
    // 但慢机器上留一点余量。
    test.setTimeout(180_000);

    const sessionId = watchTradingSession(page);
    await openTrading(page);
    const seeded = await seedLongLists(page, await sessionId);

    // 管理工作区的「返回策略」会重读状态;API 刚种下的 21 个策略这时才进界面。
    await page.getByRole('button', { name: /返回策略|Back to strategies/i }).click({ timeout: 8_000 });
    const list = page.locator('.dsh-invest-strategy-list');
    await expect(list).toBeVisible({ timeout: 20_000 });

    // 打开最后一个策略(它的 Executor Session 也有 21 条)。
    await page.getByTestId(`strategy-open-${seeded.strategyId}`).click({ timeout: 20_000 });
    await expect(page.getByTestId('trading-strategy-segment')).toBeVisible({ timeout: 20_000 });

    // ---- 策略下拉 ----
    const strategyMenu = await openMenu(page, 'trading-strategy-segment');
    const strategySearch = page.getByTestId('trading-menu-search');
    await expect(strategySearch).toBeVisible();
    await expect(strategySearch).toBeFocused();
    // 故事共享工作区:前面故事可能已经留下策略;这里只要求「至少 21 条」。
    await expect.poll(async () => strategyMenu.getByRole('menuitem').count()).toBeGreaterThanOrEqual(21);
    // 先截未滚动的顶部(搜索框 + 前几项),再滚到底证明 sticky 与内部滚动。
    await page.screenshot({ path: testInfo.outputPath('us17-strategy-menu.png') });
    await expectCappedAndScrollable(strategyMenu, strategySearch);
    await strategyMenu.screenshot({ path: testInfo.outputPath('us17-strategy-menu-scrolled.png') });

    await strategySearch.fill('Long Strategy 20');
    await expect(strategyMenu.getByRole('menuitem')).toHaveCount(1, { timeout: 8_000 });
    await expect(strategyMenu).toContainText('Long Strategy 20');
    await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); });
    await page.waitForTimeout(150);
    await strategyMenu.screenshot({ path: testInfo.outputPath('us17-strategy-menu-filtered.png') });
    await strategyMenu.getByRole('menuitem').click();
    await expect(strategyMenu).toBeHidden({ timeout: 8_000 });

    // ---- Executor Session 下拉 ----
    await page.getByTestId(`detail-session-${seeded.executorSessionId}`).click({ timeout: 20_000 });
    await expect(page.getByTestId('trading-session-segment')).toBeVisible({ timeout: 20_000 });

    const sessionMenu = await openMenu(page, 'trading-session-segment');
    const sessionSearch = page.getByTestId('trading-menu-search');
    await expect(sessionSearch).toBeVisible();
    await expect(sessionSearch).toBeFocused();
    await expect(sessionMenu.getByRole('menuitem')).toHaveCount(21);
    await page.screenshot({ path: testInfo.outputPath('us17-session-menu.png') });
    await expectCappedAndScrollable(sessionMenu, sessionSearch);
    await sessionMenu.screenshot({ path: testInfo.outputPath('us17-session-menu-scrolled.png') });

    await sessionSearch.fill('Executor Session 20');
    await expect(sessionMenu.getByRole('menuitem')).toHaveCount(1, { timeout: 8_000 });
    await expect(sessionMenu).toContainText('Executor Session 20');
    await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); });
    await page.waitForTimeout(150);
    await sessionMenu.screenshot({ path: testInfo.outputPath('us17-session-menu-filtered.png') });
    await sessionMenu.getByRole('menuitem').click();
    await expect(sessionMenu).toBeHidden({ timeout: 8_000 });
    await expect(page.getByTestId('trading-session-segment')).toContainText('Executor Session 20');
  });
});
