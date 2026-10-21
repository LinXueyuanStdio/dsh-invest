/**
 * 用户故事 7:策略详情里跑一次真实回测,结果落成一条 Run 并能再次打开。
 *
 * 策略由**新建向导**创建,但账户不绑在策略上(见 ui.md 0.2.1):回测只校验策略
 * 自己的数据源;执行账户在「运行新实例」弹窗里选。
 *
 * 行情用 Playwright route 替身(测试环境不保证能出网),但引擎发现、回测执行、
 * Run 持久化与结果渲染都走真实 HTTP/后端。
 */

import { expect, test } from '@playwright/test';
import { closeSettings, createPaperAccount, enterTrading, openTrading, unique } from './helpers.ts';

test.describe('US-7 策略回测', () => {
  test('跑完回测后关闭弹窗,从策略详情重新打开这条 Run 仍能看到期末权益', async ({ page }, testInfo) => {
    await openTrading(page, { accounts: true });
    const account = await createPaperAccount(page);
    await closeSettings(page);
    await enterTrading(page);

    // enterTrading 会停在旧的平铺工作区;向导与列表都在新策略列表上。
    await page.locator('.dsh-invest-workspace-legacy-bar button').click();
    const list = page.locator('.dsh-invest-strategy-list');
    await expect(list).toBeVisible({ timeout: 15_000 });

    const barsUrls: string[] = [];
    await page.route('**/dsh-invest/data/binance/bars**', async (route) => {
      barsUrls.push(route.request().url());
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          asOf: 1,
          bars: [
            { time: 1, open: 100, high: 110, low: 90, close: 105 },
            { time: 2, open: 105, high: 115, low: 100, close: 110 },
          ],
        }),
      });
    });

    const name = unique('Backtest Strategy');
    await page.getByTestId('trading-new-strategy').click();
    const disclaimer = page.locator('.dsh-invest-disclaimer');
    if (await disclaimer.isVisible().catch(() => false)) {
      await page.getByTestId('disclaimer-ack').check();
      await page.getByTestId('disclaimer-confirm').click();
      await expect(disclaimer).toBeHidden();
    }
    const wizard = page.getByTestId('strategy-wizard');
    await expect(wizard).toBeVisible();
    await wizard.getByTestId('wizard-choice-prompt').click();
    await wizard.getByTestId('wizard-prompt').fill('Buy when the 1h close breaks the prior 20-bar high; risk 1% per trade.');
    await wizard.getByTestId('wizard-next').click();
    await wizard.getByTestId('wizard-name').fill(name);
    const path = (await wizard.getByTestId('wizard-path').textContent()) ?? '';
    const slug = /strategies\/([^/]+)\/strategy\.md/.exec(path)?.[1];
    expect(slug).toBeTruthy();
    await wizard.getByTestId('wizard-next').click();

    // 第 3 步只有数据源;账户在执行时选,不绑在策略上。
    const source = wizard.getByTestId('wizard-source-binance');
    if (await source.isVisible().catch(() => false)) await source.check();
    await expect(wizard.getByTestId('wizard-bindings-summary')).toContainText(/观察|watches/i);
    await wizard.getByTestId('wizard-next').click();
    // 第 4 步风控默认 human approval;第 5 步确认后创建。
    await expect(wizard.getByTestId('wizard-rule-human-approval')).toHaveAttribute('aria-checked', 'true');
    // 硬上限与白名单在规则配置里;回测只需要标的能通过启动器的校验。
    await wizard.getByTestId('wizard-allowlist').fill('BTC/USDT');
    await wizard.getByTestId('wizard-next').click();
    await wizard.getByTestId('wizard-create').click();
    await expect(wizard).toBeHidden({ timeout: 20_000 });

    await expect(list.locator(`[data-testid="strategy-row-${slug}"]`)).toBeVisible({ timeout: 20_000 });
    await list.locator(`[data-testid="strategy-open-${slug}"]`).click();
    await expect(page.locator('.dsh-invest-strategy-detail')).toBeVisible();

    await page.getByTestId('trading-run-strategy').click();
    // 弹窗是双模式的;默认停在「实时 / 模拟盘」,回测要显式选。
    const dialog = page.getByRole('dialog', { name: /运行|Run|回测|Backtest/i });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('[data-mode="live"]')).toHaveAttribute('aria-pressed', 'true');
    // 工作区里可能有别的故事留下的账户:显式选中本故事创建的那个。
    const accountChip = dialog.locator(`.dsh-invest-run-account[data-account="${account}"]`);
    await expect(accountChip).toBeVisible({ timeout: 15_000 });
    await accountChip.click();
    await expect(accountChip).toHaveAttribute('data-active', 'true');
    await dialog.locator('[data-mode="backtest"]').click();
    await expect(dialog.locator('[data-mode="backtest"]')).toHaveAttribute('aria-pressed', 'true');

    // 数据源/账户来自策略配置,弹窗里不再重新选择;开始按钮在 footer。
    await dialog.locator('.dsh-invest-run-start').click();

    // 回测成功后弹窗关闭,页面直接打开刚建出来的 Run。
    await expect(dialog).toBeHidden({ timeout: 20_000 });
    // 回测取 K 线是历史读取:必须带 observe=0,不能把最后一根收盘价喂给实盘运行时。
    expect(barsUrls).toHaveLength(1);
    expect(new URL(barsUrls[0]!).searchParams.get('observe')).toBe('0');
    const runPage = page.locator('.dsh-invest-run-page');
    await expect(runPage).toBeVisible({ timeout: 15_000 });
    await expect(runPage).toContainText(/Final equity|期末权益/i, { timeout: 15_000 });
    // 期末权益 = 10,967.05;PnL 967.05 在同一个数字块里。
    await expect(runPage).toContainText(/10,?967\.05/);
    await expect(runPage).toContainText(/967\.05/);
    // 回测 Run 在身份条上有自己的 tag,而不是被读成一条 paper 实盘 Run。
    await expect(runPage.locator('[data-tag="backtest"]')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us7-backtest-run.png'), fullPage: true });

    // 回到策略详情,从 Runs 表里打开同一条 Run:结果来自 result.json,不是弹窗里的临时值。
    await page.getByTestId('trading-breadcrumb-root').click();
    await expect(list).toBeVisible();
    await list.locator(`[data-testid="strategy-open-${slug}"]`).click();
    await expect(page.locator('.dsh-invest-strategy-detail')).toBeVisible();
    const createdRun = page.locator('.dsh-invest-strategy-row').filter({ hasText: /Backtest \d+/ }).last();
    await expect(createdRun).toBeVisible({ timeout: 15_000 });
    await createdRun.click();
    await expect(page.locator('.dsh-invest-run-page')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.dsh-invest-run-page')).toContainText(/Final equity|期末权益/i, { timeout: 15_000 });
    await expect(page.locator('.dsh-invest-run-page')).toContainText(/10,?967\.05/);
  });
});
