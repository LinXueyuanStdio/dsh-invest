/**
 * 用户故事 8:从「新建策略」向导创建一条策略。
 *
 * 轨迹是真实用户能走的那条:策略列表 → 新建策略 → 提示词 → 名称 → 数据源/账户
 * → 风险确认 → 创建。第 3 步会经「添加交易账户」打开既有设置对话框就地建一个
 * paper 账户,关掉后要求它出现在向导的账户列表里 —— 这一条验证设置与向导之间的
 * 状态同步,而不是只验证按钮存在。
 */

import { expect, test } from '@playwright/test';
import { openTrading, unique } from './helpers.ts';

test.describe('US-8 创建策略向导', () => {
  test('用提示词创建策略并出现在列表里', async ({ page }, testInfo) => {
    await openTrading(page);
    // openTrading 会停在旧的「管理工作区」(E2E 的其它故事从这里建 Portfolio);
    // 向导在策略列表上,所以先返回列表。
    const back = page.locator('.dsh-invest-workspace-legacy-bar button');
    if (await back.isVisible().catch(() => false)) await back.click();
    await expect(page.locator('.dsh-invest-strategy-list')).toBeVisible({ timeout: 15_000 });

    await page.getByTestId('trading-new-strategy').click();
    // 第一次新建先过会话级免责提示;不勾选不能继续。
    const disclaimer = page.locator('.dsh-invest-disclaimer');
    await expect(disclaimer).toBeVisible();
    await expect(page.getByTestId('disclaimer-confirm')).toBeDisabled();
    await page.getByTestId('disclaimer-ack').check();
    await page.getByTestId('disclaimer-confirm').click();
    await expect(disclaimer).toBeHidden();

    const wizard = page.getByTestId('strategy-wizard');
    await expect(wizard).toBeVisible();
    // 第 1 步:来源与内容在同一步,选提示词后仍要写出正文。
    await expect(wizard).toContainText(/策略从哪里来|Where does the strategy come from/i);
    await expect(wizard.getByTestId('wizard-next')).toBeDisabled();
    // 出口始终在视口里:这是布局回归的判据,而不是「元素存在」。
    await expect(wizard.getByTestId('wizard-next')).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath('us8-1-source.png') });
    await wizard.getByTestId('wizard-choice-prompt').click();
    await expect(wizard.getByTestId('wizard-next')).toBeDisabled();
    await expect(wizard.getByTestId('wizard-prompt-path')).toContainText(/strategies\/.*\/strategy\.md/);
    await wizard.getByTestId('wizard-prompt').fill('Buy when the 1h close breaks the prior 20-bar high, stop at the breakout level, risk 1% per trade.');
    // 提示词一填,预览路径就跟着换(名称在第 2 步才定)。
    await expect(wizard.getByTestId('wizard-prompt-path')).toContainText(/strategies\/buy-when-the\/strategy\.md/);
    await expect(wizard.getByTestId('wizard-next')).toBeEnabled();
    await page.screenshot({ path: testInfo.outputPath('us8-1-prompt.png') });
    await wizard.getByTestId('wizard-next').click();

    const name = unique('Wizard Strategy');
    await wizard.getByTestId('wizard-name').fill(name);
    // 名称生成 slug,预览必须是真实会落盘的路径。
    await expect(wizard.getByTestId('wizard-path')).toContainText(/strategies\/wizard-strategy-[a-z0-9-]+\/strategy\.md/);
    await page.screenshot({ path: testInfo.outputPath('us8-2-name.png') });
    await wizard.getByTestId('wizard-next').click();

    // 第 3 步:数据源可能为空(paper 账户没有 dataProviderId),但 Next 仍可用。
    await expect(wizard).toContainText(/数据源|Data sources/i);
    await expect(wizard).toContainText(/交易账户|Trading accounts/i);
    await expect(wizard.getByTestId('wizard-next')).toBeEnabled();

    // 第 3 步的缺口由设置补:按钮打开同一个设置对话框,并停在对应页签。
    await wizard.getByTestId('wizard-add-account').click();
    const settings = page.locator('.dsh-invest-dialog');
    await expect(settings).toBeVisible();
    await expect(settings.getByRole('tab', { name: /交易账户|Trading accounts/i })).toHaveAttribute('aria-selected', 'true');
    await page.screenshot({ path: testInfo.outputPath('us8-3-settings.png') });
    const accountLabel = unique('Wizard Account');
    await settings.getByTestId('provider-paper-connect').click();
    const accountForm = settings.locator('.dsh-invest-trade-account-create');
    await accountForm.getByTestId('account-label').fill(accountLabel);
    await expect(accountForm.getByTestId('account-create')).toBeEnabled({ timeout: 15_000 });
    await accountForm.getByTestId('account-create').click();
    await expect(settings.locator('.dsh-invest-account-row').filter({ hasText: accountLabel })).toBeVisible({ timeout: 20_000 });

    // 关掉设置回到向导:第 3 步没被卸载,新账户已经出现在列表里。
    await settings.getByRole('button', { name: /^(关闭|Close)$/i }).first().click();
    await expect(settings).toBeHidden({ timeout: 10_000 });
    await expect(wizard).toBeVisible();
    const accountCheck = wizard.locator('label.dsh-invest-wizard-check').filter({ hasText: accountLabel }).locator('input[type="checkbox"]');
    await expect(accountCheck).toBeVisible({ timeout: 20_000 });
    await accountCheck.check();

    // 「添加数据源」指向设置的「数据」页;关掉之后向导仍停在第三步。
    await wizard.getByTestId('wizard-add-source').click();
    await expect(settings).toBeVisible();
    await expect(settings.getByRole('tab', { name: /数据|Data/i })).toHaveAttribute('aria-selected', 'true');
    await settings.getByRole('button', { name: /^(关闭|Close)$/i }).first().click();
    await expect(settings).toBeHidden({ timeout: 10_000 });
    await expect(wizard.getByTestId('wizard-next')).toBeVisible();

    await page.screenshot({ path: testInfo.outputPath('us8-3-bindings.png') });
    await wizard.getByTestId('wizard-next').click();

    // 第 4 步:风控模式与硬上限;默认 human-approval。
    await expect(wizard.getByTestId('wizard-risk-human')).toHaveAttribute('aria-checked', 'true');
    await expect(wizard.getByTestId('wizard-max-order')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us8-4-risk.png') });
    await wizard.getByTestId('wizard-next').click();

    // 第 5 步:确认摘要之后才能创建。
    await expect(wizard.getByTestId('wizard-confirm-path')).toContainText(/strategies\/wizard-strategy-[a-z0-9-]+\/strategy\.md/);
    await expect(wizard.getByTestId('wizard-create')).toBeEnabled();
    await expect(wizard.getByTestId('wizard-create')).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath('us8-5-confirm.png') });

    // 矮视口:正文滚动、动作条不动。卡片整体滚动时正是这里会把出口推出屏幕。
    await page.setViewportSize({ width: 900, height: 560 });
    await expect(wizard.getByTestId('wizard-create')).toBeInViewport();
    await expect(wizard.getByTestId('wizard-step-title')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us8-5-small.png') });
    await page.setViewportSize({ width: 1440, height: 900 });
    await wizard.getByTestId('wizard-create').click();

    // 成功后向导关闭,列表重读并出现新行(slug 是 id 的一部分,行里同时有名字)。
    await expect(wizard).toBeHidden({ timeout: 20_000 });
    const row = page.locator('.dsh-invest-strategy-row').filter({ hasText: name }).first();
    await expect(row).toBeVisible({ timeout: 20_000 });
    await expect(row).toContainText(/Wizard Strategy|wizard-strategy-/i);
    // 第 3 步在设置里建的账户随创建一起落进策略(列表的账户列显示它)。
    await expect(row).toContainText(accountLabel);
    await page.screenshot({ path: testInfo.outputPath('us8-strategy-wizard.png'), fullPage: true });
  });
});
