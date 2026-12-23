import { expect, test } from '@playwright/test';
import { appUrl, createStrategy, openTrading, unique } from '../../support/trading.ts';
import { dismissStartupGates } from '../../support/gates.ts';

test('perp ticket controls react', async ({ page }) => {
  test.setTimeout(240_000);
  await page.route('**/dsh-invest/catalog/search**', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ ok: true, rows: [{ ticker: 'BTCUSDT', venue: 'binance', market: 'linear-usdt', description: 'BTC / USDT' }] }),
  }));
  await page.goto(appUrl(), { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2200);
  for (let i = 0; i < 4; i += 1) { await dismissStartupGates(page); await page.waitForTimeout(400); }
  await openTrading(page);
  const id = await createStrategy(page, unique('e2e-ctl'), 'E2E Controls');
  await page.getByTestId('session-strategy').selectOption(id);
  await page.locator('#manage-target-paper').click();
  await page.getByTestId('session-paper-executor-paper:binance:linear-usdt').check();
  await page.getByTestId('session-paper-cash').fill('10000');
  const leverage = page.getByTestId('session-paper-leverage');
  if (await leverage.count() > 0) await leverage.fill('20');
  await page.getByTestId('session-risk').selectOption('full-access');
  const created = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/dsh-invest/executor-sessions'));
  const create = page.getByTestId('session-create');
  // 底部一级导航是浮层，多会话时按钮可能被它盖住；直接派发 click，走同一条表单提交路径。
  await create.evaluate((element) => { (element as HTMLButtonElement).click(); });
  await created;
  await expect(page.locator('[data-session-shell]')).toBeVisible({ timeout: 25_000 });
  const dock = page.locator('[data-dock]');
  if ((await dock.getAttribute('data-collapsed')) === 'true') await page.locator('[data-dock-fold]').click();
  await page.locator('[data-dock-tab="order"]').click();
  const ticket = page.locator('[data-ticket]');
  await expect(ticket).toBeVisible({ timeout: 20_000 });
  const picker = ticket.locator('[data-ticket-instrument-picker]');
  if (await picker.count() > 0) {
    await picker.click();
    const dialog = page.getByRole('dialog', { name: /搜索标的|Search symbol/i });
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    // 先点列表行聚焦到该标的，右侧场馆行才会出现。
    await dialog.locator('.dsh-invest-watchlist-add-venue.is-pick').filter({ hasText: 'BTCUSDT' }).click();
    await expect(dialog).toBeHidden({ timeout: 10_000 });
  }
  await page.waitForTimeout(2500);

  const chips = ticket.locator('.dsh-invest-binance-perp-chip');
  const notice = ticket.locator('.dsh-invest-binance-perp-notice');
  await ticket.locator('[data-ticket-margin-select]').selectOption('isolated', { force: true });
  await expect(chips.nth(0)).toContainText('Isolated');
  await ticket.locator('[data-ticket-position-select]').selectOption('hedge', { force: true });
  await expect(chips.nth(2)).toContainText('Hedge');
  await ticket.locator('.dsh-invest-binance-perp-plus').click();
  await expect(notice).toBeVisible();

  const info = ticket.locator('.dsh-invest-binance-perp-type-info');
  await info.click();
  await expect(ticket.locator('.dsh-invest-binance-perp-type-help')).toBeVisible();
  await info.click();
  await expect(ticket.locator('.dsh-invest-binance-perp-type-help')).toBeHidden();

  const typeSelect = ticket.locator('[data-ticket-type-select]');
  await typeSelect.selectOption('market');
  await expect(ticket.locator('[data-ticket-price]')).toHaveCount(0);
  await typeSelect.selectOption('limit');
  await expect(ticket.locator('[data-ticket-price]')).toHaveCount(1);

  const closeTab = ticket.locator('[data-ticket-mode="close"]');
  await closeTab.click();
  await expect(closeTab).toHaveAttribute('aria-pressed', 'true');
  await ticket.locator('[data-ticket-mode="open"]').click();
  await expect(ticket.locator('[data-ticket-mode="open"]')).toHaveAttribute('aria-pressed', 'true');

  const leverageSelect = ticket.locator('[data-ticket-leverage-select]');
  await leverageSelect.selectOption('50');
  await expect(ticket.locator('.dsh-invest-binance-perp-chip-leverage')).toContainText('50x');
  await expect(ticket.locator('.dsh-invest-binance-perp-stats b').first()).toContainText('500,000');

  await ticket.locator('[data-ticket-best-price]').click();
  await expect(ticket.locator('[data-ticket-price]')).not.toHaveValue('');
  await ticket.locator('[data-ticket-percent-stop="50"]').click();
  await expect(ticket.locator('[data-ticket-qty]')).not.toHaveValue('');
  // 50% 按钮按当前价格算出的 BTC 数量未必落在合约 lot size 的整数倍上；
  // 这条故事验证的是控件联动与提交参数，提交前改成合法的最小数量。
  await ticket.locator('[data-ticket-qty]').fill('0.01');
  await expect(ticket.locator('[data-ticket-submit]')).toBeEnabled({ timeout: 15_000 });

  // TPSL 控件已移除（策略里没有这个订单类型）；这里只继续验证一次完整提交。
  await expect(ticket.locator('[data-ticket-tpsl-toggle]')).toHaveCount(0);

  await ticket.locator('.dsh-invest-binance-perp-plus').click();
  await ticket.screenshot({ path: '.tmp/controls.png' });
  const action = page.waitForRequest((request) => request.method() === 'POST' && request.url().includes('/actions'));
  await ticket.locator('[data-ticket-submit]').click();
  const body = (await action).postDataJSON() as { args?: Record<string, unknown> };
  expect(body.args?.['leverage']).toBe(50);
});
