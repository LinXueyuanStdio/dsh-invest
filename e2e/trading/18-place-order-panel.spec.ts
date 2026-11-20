import { expect, test, type Locator, type Page } from '@playwright/test';
import { seedChartSymbol } from '../stock-detail/helpers.ts';
import { createPaperRun, openChart, unique } from './helpers.ts';

// 参考图是 590×1072 的长图；这里给同一个面板一个接近的画布，截图才好逐块比。
test.use({ viewport: { width: 1440, height: 1100 } });

/**
 * 下单面板的形态回归：对照 `docs/trading/place_order_panel`。
 *
 * 这条故事只做“用户能点到的形态”这一件事：建一条 paper Executor Session 看现货布局，再建一个
 * 永续账户看保证金/杠杆胶囊与「调整杠杆」弹层。截图都是面板元素本身，便于和参考
 * 图逐块对比；深色是 Binance 参考图的底色，所以先把宿主切到深色再截。
 *
 * 永续账户用真实的 `POST /trading/accounts` 建（不带 Key）：这条轨迹在真实界面里
 * 也有（账户可以先建、Key 后补），只是设置页的表单要求 Key，所以测试从 API 建，
 * 之后所有面板操作仍然是真实点击。paper 账户则随 Executor Session 生成，不在设置页。
 */

/** 打开右侧栏里的图表，并把宿主切到深色（Vela 会跟着 setTheme 重建一次）。 */
async function openDarkChart(page: Page): Promise<void> {
  await openChart(page);
  // 收起图表底部的交易面板，给右侧下单面板留出参考图那样的纵向空间。
  // 面板默认折叠,所以只在它已经被展开时才点。
  const tradingPanel = page.getByTestId('chart-trading-panel');
  const collapse = page.getByTestId('chart-trading-collapse');
  if (!(await tradingPanel.evaluate((node) => node.classList.contains('is-collapsed')).catch(() => true))) {
    await collapse.click();
  }
  await page.evaluate(() => { document.body.setAttribute('data-ds-dark-theme', 'dark'); });
  await page.waitForTimeout(1600);
  await expect(page.locator('.dsh-invest-chart-root')).toBeVisible({ timeout: 20_000 });
}

/** 把侧栏拉到 590px（用户也能拖到这个宽度；面板 maxWidth 是 640）。 */
async function widenPanel(page: Page): Promise<void> {
  await page.evaluate(() => {
    const panel = document.querySelector('.dsh-invest-order-panel');
    if (panel instanceof HTMLElement) panel.style.setProperty('--vela-panel-w', '590px');
  });
  await page.waitForTimeout(500);
}

/** 让截图里没有输入框的黄色焦点环。 */
async function blur(page: Page): Promise<void> {
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); });
  await page.waitForTimeout(150);
}

/** 打开（或复用）Vela 的订单侧栏，返回面板根节点。 */
async function openOrderPanel(page: Page): Promise<Locator> {
  const panel = page.locator('.dsh-invest-order');
  const toggle = page.locator('.vela-widget-panel-dsh-invest-orders');
  await expect(toggle).toBeVisible({ timeout: 20_000 });
  if (!(await panel.isVisible().catch(() => false))) {
    await toggle.click();
    await expect(panel).toBeVisible({ timeout: 20_000 });
  }
  return panel;
}

/** 直接用 host 路由建一个没有 Key 的永续账户（杠杆 20x / 全仓）。 */
async function createPerpAccount(page: Page, label: string): Promise<string> {
  const id = unique('e2e-perp');
  const result = await page.evaluate(async ({ id: accountId, label: accountLabel }) => {
    const state = await (await fetch('/dsh-invest/trading/state')).json() as { accounts?: { revision?: number } };
    const response = await fetch('/dsh-invest/trading/accounts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        id: accountId,
        label: accountLabel,
        executorId: 'testnet:binance:usdm',
        mode: 'testnet',
        defaultRiskRuleId: 'full-access',
        leverage: 20,
        marginMode: 'cross',
        baseRevision: state.accounts?.revision ?? 0,
      }),
    });
    return { status: response.status, body: await response.json() as unknown };
  }, { id, label });
  expect(result.status, JSON.stringify(result.body)).toBe(200);
  return id;
}

/** 让面板重读账户并选中指定账户。 */
async function selectAccount(page: Page, panel: Locator, accountId: string): Promise<void> {
  await panel.getByTestId('order-panel-refresh').click();
  const select = panel.getByTestId('order-panel-account');
  await expect(select).toBeVisible({ timeout: 20_000 });
  await expect(select.locator(`option[value="${accountId}"]`)).toHaveCount(1, { timeout: 20_000 });
  await select.selectOption(accountId);
  await page.waitForTimeout(800);
}

test('下单面板对照参考图:现货、永续与调整杠杆', async ({ page }, testInfo) => {
  await openDarkChart(page);

  // 先在交易页建一条 paper Executor Session（执行器 + 起始资金），回图表后从面板选它的 paper 账户。
  const paperId = await createPaperRun(page, unique('E2E Design Paper'));
  await openChart(page);
  await page.evaluate(() => { document.body.setAttribute('data-ds-dark-theme', 'dark'); });
  await page.waitForTimeout(800);
  const panel = await openOrderPanel(page);
  await widenPanel(page);
  await selectAccount(page, panel, paperId);

  await panel.getByTestId('order-panel-price').fill('83238.1');
  await panel.getByTestId('order-panel-qty').fill('0.05');
  await expect(panel.getByTestId('order-panel-submit')).toBeEnabled({ timeout: 15_000 });
  await panel.locator('.dsh-invest-order-scroll').evaluate((el) => { el.scrollTop = 0; });
  await blur(page);
  await panel.screenshot({ path: testInfo.outputPath('impl-spot-limit.png') });

  // 市价：价格卡消失、生效时间行消失。
  await panel.getByTestId('order-panel-market').click();
  await expect(panel.locator('.dsh-invest-order-price-field')).toBeHidden();
  await blur(page);
  await panel.screenshot({ path: testInfo.outputPath('impl-spot-market.png') });
  await panel.getByTestId('order-panel-limit').click();

  // 条件委托菜单：当前执行器只支持限价/市价入场，项全部置灰。
  await panel.getByTestId('order-panel-advanced').click();
  await expect(panel.getByTestId('order-panel-advanced-menu')).toBeVisible();
  await blur(page);
  await panel.screenshot({ path: testInfo.outputPath('impl-advanced-menu.png') });
  await page.keyboard.press('Escape');

  // 先成交一笔，让「止盈 / 止损」有持仓可挂（它挂的是当前持仓的 OCO 保护单）。
  await panel.getByTestId('order-panel-price').fill('100');
  await panel.getByTestId('order-panel-qty').fill('0.5');
  await panel.getByTestId('order-panel-submit').click();
  await expect(panel.getByTestId('order-panel-status')).toContainText(/订单已成交|Order filled/);

  // 止盈止损展开后滚到底部，看选项/统计/动作区的整体关系。
  await panel.getByTestId('order-panel-tpsl').click();
  await expect(panel.getByTestId('order-panel-tpsl-panel')).toBeVisible();
  await panel.locator('.dsh-invest-order-scroll').evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await page.waitForTimeout(300);
  await blur(page);
  await panel.screenshot({ path: testInfo.outputPath('impl-spot-tpsl.png') });

  // 永续账户：从 API 建（没有 Key），面板里手动选中。
  const perpId = await createPerpAccount(page, unique('E2E Design Perp'));
  await selectAccount(page, panel, perpId);
  await panel.getByTestId('order-panel-price').fill('83256.1');
  await panel.getByTestId('order-panel-qty').fill('0.05');
  await expect(panel.getByTestId('order-panel-margin-mode')).toHaveText(/全仓|Cross/);
  await expect(panel.getByTestId('order-panel-leverage')).toHaveText('20x');
  await expect(panel.getByTestId('order-panel-side-sell')).toHaveText(/平仓|Close/);
  await expect(panel.getByTestId('order-panel-submit')).toHaveText(/开多|Long/);
  await panel.locator('.dsh-invest-order-scroll').evaluate((el) => { el.scrollTop = 0; });
  await page.waitForTimeout(300);
  await blur(page);
  await panel.screenshot({ path: testInfo.outputPath('impl-perp-limit.png') });

  // 滚到底：强平价/保证金/可开/手续费与两个动作按钮的关系。
  await panel.locator('.dsh-invest-order-scroll').evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await page.waitForTimeout(300);
  await blur(page);
  await panel.screenshot({ path: testInfo.outputPath('impl-perp-bottom.png') });
  await panel.locator('.dsh-invest-order-scroll').evaluate((el) => { el.scrollTop = 0; });

  // 调整杠杆弹层（参考图 2）。
  await panel.getByTestId('order-panel-leverage').click();
  const dialog = panel.getByTestId('order-panel-leverage-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.dsh-invest-order-leverage-value')).toHaveText('20x');
  await blur(page);
  await panel.screenshot({ path: testInfo.outputPath('impl-perp-leverage.png') });
  await panel.getByTestId('order-panel-leverage-plus').click();
  await panel.getByTestId('order-panel-leverage-plus').click();
  await expect(dialog.locator('.dsh-invest-order-leverage-value')).toHaveText('22x');
  await blur(page);
  await panel.screenshot({ path: testInfo.outputPath('impl-perp-leverage-22x.png') });
  await panel.getByTestId('order-panel-leverage-confirm').click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
  await expect(panel.getByTestId('order-panel-leverage')).toHaveText('22x');
  await page.waitForTimeout(500);
  await blur(page);
  await panel.screenshot({ path: testInfo.outputPath('impl-perp-after-leverage.png') });

  // 平仓：底部动作换成平空/平多，只减仓进入下单入参（这里只验形态）。
  await panel.getByTestId('order-panel-side-sell').click();
  await expect(panel.getByTestId('order-panel-submit')).toHaveText(/平多|Close long/);
  await expect(panel.getByTestId('order-panel-submit-alt')).toHaveText(/平空|Close short/);
  await blur(page);
  await panel.screenshot({ path: testInfo.outputPath('impl-perp-close.png') });
});
