/**
 * 用户故事 8:从「新建策略」向导创建一条策略。
 *
 * 轨迹是真实用户能走的那条:策略列表 → 新建策略 → 提示词 → 名称 → 数据源/账户
 * → 风险确认 → 创建。临时工作区里的 paper 账户没有 dataProviderId,所以第 4 步
 * 的数据源列表是空的 —— 这正好验证「空数据源仍可创建只有账户的策略」这条诚实空态。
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
    const wizard = page.getByTestId('strategy-wizard');
    await expect(wizard).toBeVisible();
    // 默认第 1 步:只选来源,没选之前不能继续。
    await expect(wizard).toContainText(/策略从哪里来|Where does the strategy come from/i);
    await expect(wizard.getByTestId('wizard-next')).toBeDisabled();
    await wizard.getByTestId('wizard-choice-prompt').click();
    await expect(wizard.getByTestId('wizard-next')).toBeEnabled();
    await wizard.getByTestId('wizard-next').click();

    await wizard.getByTestId('wizard-prompt').fill('Buy when the 1h close breaks the prior 20-bar high, stop at the breakout level, risk 1% per trade.');
    await expect(wizard.getByTestId('wizard-next')).toBeEnabled();
    await wizard.getByTestId('wizard-next').click();

    const name = unique('Wizard Strategy');
    await wizard.getByTestId('wizard-name').fill(name);
    // 名称生成 slug,预览必须是真实会落盘的路径。
    await expect(wizard.getByTestId('wizard-path')).toContainText(/strategies\/wizard-strategy-[a-z0-9-]+\/strategy\.md/);
    await wizard.getByTestId('wizard-next').click();

    // 第 4 步:数据源可能为空(paper 账户没有 dataProviderId),但 Next 仍可用。
    await expect(wizard).toContainText(/数据源|Data sources/i);
    await expect(wizard).toContainText(/交易账户|Trading accounts/i);
    await expect(wizard.getByTestId('wizard-next')).toBeEnabled();
    await wizard.getByTestId('wizard-next').click();

    // 第 5 步:风险确认是创建的前提。
    await expect(wizard.getByTestId('wizard-create')).toBeDisabled();
    await wizard.getByTestId('wizard-risk-ack').check();
    await expect(wizard.getByTestId('wizard-create')).toBeEnabled();
    await wizard.getByTestId('wizard-create').click();

    // 成功后向导关闭,列表重读并出现新行(slug 是 id 的一部分,行里同时有名字)。
    await expect(wizard).toBeHidden({ timeout: 20_000 });
    const row = page.locator('.dsh-invest-strategy-row').filter({ hasText: name }).first();
    await expect(row).toBeVisible({ timeout: 20_000 });
    await expect(row).toContainText(/Wizard Strategy|wizard-strategy-/i);
    await page.screenshot({ path: testInfo.outputPath('us8-strategy-wizard.png'), fullPage: true });
  });
});
