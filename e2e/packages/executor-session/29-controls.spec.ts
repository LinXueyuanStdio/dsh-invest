import { streamPerpBook } from '../../support/perp-book.ts';
import { expect, test } from '@playwright/test';
import { appUrl, createExecutorSession, createStrategy, openTrading, unique } from '../../support/trading.ts';
import { dismissStartupGates } from '../../support/gates.ts';

test('perp ticket controls react', async ({ page }) => {
  test.setTimeout(240_000);
  await streamPerpBook(page);
  await page.route('**/dsh-invest/catalog/search**', (route) => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ ok: true, rows: [{ ticker: 'BTCUSDT', venue: 'binance', market: 'linear-usdt', description: 'BTC / USDT' }] }),
  }));
  await page.goto(appUrl(), { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2200);
  for (let i = 0; i < 4; i += 1) { await dismissStartupGates(page); await page.waitForTimeout(400); }
  await openTrading(page);
  const id = await createStrategy(page, unique('e2e-ctl'), 'E2E Controls');
  await createExecutorSession(
    page,
    'E2E Controls',
    'full-access',
    { executorId: 'paper:binance:linear-usdt', cash: '10000' },
    id,
  );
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
    await dialog.getByTestId('batch-input').fill('BTC');
    await dialog.locator('.dsh-invest-watchlist-add-venue.is-pick').filter({ hasText: /BTC\/?USDT/ }).first().click({ timeout: 10_000 });
    await expect(dialog).toBeHidden({ timeout: 10_000 });
  }
  await expect(ticket.locator('[data-ticket-best-price]')).toBeEnabled({ timeout: 60_000 });

  const chips = ticket.locator('.dsh-invest-binance-perp-chip');
  const notice = ticket.locator('.dsh-invest-binance-perp-notice');
  await ticket.locator('[data-ticket-margin-select]').selectOption('isolated', { force: true });
  await expect(chips.nth(0)).toContainText(/Isolated|逐仓/);
  await ticket.locator('[data-ticket-position-select]').selectOption('hedge', { force: true });
  await expect(chips.nth(2)).toContainText(/Hedge|双向/);
  await ticket.locator('.dsh-invest-binance-perp-plus').click();
  await expect(notice).toBeVisible();

  const info = ticket.locator('.dsh-invest-binance-perp-type-info');
  await info.click();
  const choices = ticket.getByRole('dialog');
  await expect(choices.locator('[data-ticket-type-choice="limit"]')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(choices).toBeHidden();
  await expect(info).toBeFocused();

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
  await ticket.locator('[data-ticket-unit]').selectOption('coin');
  await ticket.locator('[data-ticket-qty]').fill('0.01');
  await expect(ticket.locator('[data-ticket-submit]')).toBeEnabled({ timeout: 15_000 });

  await ticket.locator('[data-ticket-tpsl-toggle]').check();
  const limit = Number(await ticket.locator('[data-ticket-price]').inputValue());
  const tp = String(Math.ceil(limit * 1.1));
  const sl = String(Math.floor(limit * 0.9));
  await ticket.locator('[data-ticket-exit="takeProfit"]').fill(tp);
  await ticket.locator('[data-ticket-exit="stopLoss"]').fill(sl);
  await ticket.locator('[data-ticket-source="stopLossSource"]').click();
  await ticket.locator('[data-ticket-source-choice="mark"]').click();
  await expect(ticket.locator('[data-ticket-submit-short]')).toBeDisabled();
  await expect(ticket.locator('[data-ticket-submit-long]')).toBeEnabled();

  await ticket.locator('.dsh-invest-binance-perp-plus').click();
  await ticket.screenshot({ path: '.tmp/controls.png' });
  const action = page.waitForRequest((request) => request.method() === 'POST' && request.url().includes('/actions'));
  await ticket.locator('[data-ticket-submit]').click();
  const body = (await action).postDataJSON() as { args?: Record<string, unknown> };
  expect(body.args?.['leverage']).toBe(50);
  expect(body.args?.['protection']).toEqual({
    takeProfit: { price: Number(tp), source: 'last' },
    stopLoss: { price: Number(sl), source: 'mark' },
  });
});
