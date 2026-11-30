/**
 * 用户故事 40:策略行 →「执行会话」打开运行启动器。
 *
 * 两条轨迹各盯一半:
 *  · 默认的「实时 / 模拟盘」——选一个本地模拟盘市场就够启动,「本次运行」只补
 *    目标区看不到的两件事实(标的、风控);
 *  · 「历史回测」——先给区间/资金/周期,再由预检说这一条回测能不能跑,费用与滑点
 *    来自引擎估算(拿不到就是 —,不是 0);
 *  · 实盘 + 全权风控的确认闸门 —— 没有勾选就不能启动。账户由 `page.route` 播进
 *    trading state(隔离工作区里没有真实 Key),闸门本身与按钮禁用都是真逻辑。
 *
 * @module e2e/trading/40-session-launcher
 */

import { expect, test } from '@playwright/test';
import { openTrading, unique } from './helpers.ts';

/** 从策略列表建一条带 binance 数据源的策略(回测才有引擎覆盖这组源)。 */
async function createStrategy(page: import('@playwright/test').Page, name: string): Promise<void> {
  await page.getByTestId('trading-new-strategy').click();
  const disclaimer = page.locator('.dsh-invest-disclaimer');
  if (await disclaimer.isVisible().catch(() => false)) {
    await page.getByTestId('disclaimer-ack').check();
    await page.getByTestId('disclaimer-confirm').click();
  }
  const wizard = page.getByTestId('strategy-wizard');
  await expect(wizard).toBeVisible({ timeout: 20_000 });
  await wizard.getByTestId('wizard-choice-prompt').click();
  await wizard.getByTestId('wizard-prompt').fill('Buy when the 1h close breaks the prior 20-bar high.');
  await wizard.getByTestId('wizard-next').click();
  await wizard.getByTestId('wizard-name').fill(name);
  await wizard.getByTestId('wizard-next').click();
  const source = wizard.getByTestId('wizard-source-binance');
  if (await source.isVisible().catch(() => false)) await source.check();
  await wizard.getByTestId('wizard-next').click();
  await wizard.getByTestId('wizard-allowlist').fill('BTC/USDT');
  await wizard.getByTestId('wizard-next').click();
  await wizard.getByTestId('wizard-create').click();
  await expect(wizard).toBeHidden({ timeout: 30_000 });
}

/** 打开某条策略的执行会话弹窗。 */
async function openLauncher(page: import('@playwright/test').Page, name: string): Promise<void> {
  const row = page.locator('tr.dsh-invest-strategy-row').filter({ hasText: name }).first();
  await expect(row).toBeVisible({ timeout: 20_000 });
  // 行尾的执行会话按钮;展开按钮的 aria-label 也含「执行会话」,所以按类名取。
  await row.locator('button.dsh-invest-strategy-session').click();
  await expect(page.locator('.dsh-invest-session-dialog')).toBeVisible({ timeout: 20_000 });
}

/** 进到策略列表(旧平铺工作区上多一步「返回策略」)。 */
async function openStrategyList(page: import('@playwright/test').Page): Promise<void> {
  await openTrading(page);
  const legacy = page.locator('.dsh-invest-workspace-legacy-bar button');
  if (await legacy.isVisible().catch(() => false)) await legacy.click();
  await expect(page.locator('.dsh-invest-strategy-list')).toBeVisible({ timeout: 20_000 });
}

test.describe('US-40 新建执行会话弹窗', () => {
  test('选本地模拟盘市场即可启动;切回测后预检给出就绪与估算', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await openStrategyList(page);
    const name = unique('Launcher');
    await createStrategy(page, name);
    await openLauncher(page, name);

    const dialog = page.locator('.dsh-invest-session-dialog');
    await expect(dialog.getByRole('tab', { name: /实时|live/i })).toHaveAttribute('aria-selected', 'true');

    // 实时 / 模拟盘:选一个模拟盘市场 → 起始资金出现,收据补上标的与风控。
    const paper = page.getByTestId('session-paper');
    await expect(paper).toBeVisible({ timeout: 30_000 });
    await expect(paper.locator('[data-paper-executor]').first()).toBeVisible();
    await paper.locator('[data-paper-executor]').first().click();
    await expect(page.getByTestId('session-paper-cash')).toBeVisible();
    const receipt = dialog.locator('.dsh-invest-session-receipt');
    await expect(receipt).toContainText(/BTC\/USDT/);
    await expect(receipt).toContainText(/人类审批|Human approval/);
    await expect(dialog.locator('.dsh-invest-session-start')).toBeEnabled();
    await dialog.screenshot({ path: testInfo.outputPath('us40-live.png') });

    // 历史回测:先给参数,再读预检;引擎/数据源/标的/区间全部来自策略配置。
    await dialog.getByRole('tab', { name: /历史回测|backtest/i }).click();
    await expect(dialog.getByTestId('backtest-start')).toBeVisible();
    await expect(receipt).toContainText(/BINANCE|Binance/i);
    await expect(receipt).toContainText(/BTC\/USDT/);
    await expect(receipt).toContainText(/就绪|Ready/);
    await expect(dialog.locator('[data-metric="fee"]')).not.toContainText('—');
    await expect(dialog.locator('.dsh-invest-session-start')).toBeEnabled();
    await dialog.screenshot({ path: testInfo.outputPath('us40-backtest.png') });

    // 深色与手机宽度:同一份内容不靠视口媒体查询重排。
    await page.evaluate(() => { document.body.setAttribute('data-ds-dark-theme', 'dark'); });
    await page.waitForTimeout(300);
    await dialog.screenshot({ path: testInfo.outputPath('us40-backtest-dark.png') });
    await page.evaluate(() => { document.body.removeAttribute('data-ds-dark-theme'); });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await expect(dialog.getByTestId('backtest-start')).toBeInViewport();
    await dialog.screenshot({ path: testInfo.outputPath('us40-backtest-390.png') });
  });

  test('实盘 + 全权风控:不勾选确认就不能启动', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    // 播一张实盘账户进 trading state,并让策略风控退回账户默认值(全权)。
    await page.route('**/dsh-invest/trading/state', async (route) => {
      const response = await route.fetch();
      const body = await response.json() as {
        accounts?: { items?: unknown[] };
        strategies?: { items?: Array<Record<string, unknown>> };
      };
      body.accounts?.items?.push({
        id: 'us40-live', label: 'Binance live', executorId: 'binance:spot', mode: 'live',
        defaultRiskRuleId: 'full-access', createdAt: 1, updatedAt: 1,
      });
      for (const entry of body.strategies?.items ?? []) delete entry['riskRuleId'];
      await route.fulfill({ response, json: body });
    });

    await openStrategyList(page);
    const name = unique('Launcher Live');
    await createStrategy(page, name);
    await openLauncher(page, name);

    const dialog = page.locator('.dsh-invest-session-dialog');
    await dialog.locator('[data-account="us40-live"]').click();
    const gate = page.getByTestId('session-live-approval');
    await expect(gate).toBeVisible();
    await expect(gate).toContainText(/自动模式立即下单|places orders automatically/);
    const start = dialog.locator('.dsh-invest-session-start');
    await expect(start).toBeDisabled();
    await dialog.screenshot({ path: testInfo.outputPath('us40-live-gate.png') });

    await gate.locator('input[type="checkbox"]').click();
    await expect(start).toBeEnabled();
    await page.evaluate(() => { document.body.setAttribute('data-ds-dark-theme', 'dark'); });
    await page.waitForTimeout(300);
    await dialog.screenshot({ path: testInfo.outputPath('us40-live-gate-dark.png') });
    await page.evaluate(() => { document.body.removeAttribute('data-ds-dark-theme'); });
  });
});
