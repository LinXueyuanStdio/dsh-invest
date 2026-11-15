/**
 * 用户故事 18：在「设置 → 提供商配置」里改一个全局 API Key。
 *
 * 这条故事证明三件事：
 *  1. provider 注册的配置出现在宿主界面里（不是只有某个 provider 自己的页面）；
 *  2. 保存后界面只留掩码，完整值不回显；
 *  3. 值真的写进 **DSH 官方凭据域**（临时 DSH_HOME 的 `.credentials.yaml`），
 *     工作区里不再有 `credentials.json`。
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { openProviderSettings, unique } from './helpers.ts';

test.describe('US-18 提供商配置写入官方凭据域', () => {
  test('保存 Kraken 全局 Key：界面只剩掩码，值进 DSH 凭据域', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await openProviderSettings(page);

    /*
     * CCXT 的几百个交易所都在选择器里：发现完成后刷新一次，确认选项数量确实
     * 长过了 curated 的五个。这一步也证明「不是把几百张卡一次画出来」——
     * 未配置的只在选择器里，列表只画已配置项。
     */
    const select = page.getByTestId('provider-config-id');
    await page.getByTestId('provider-config-refresh').click();
    await expect.poll(async () => select.locator('option').count(), { timeout: 30_000 }).toBeGreaterThan(50);
    await select.selectOption('ccxt-kraken');

    const apiKey = unique('e2e-kraken-key');
    const apiSecret = `${unique('e2e-kraken-secret')}-suffix`;
    const keyInput = page.getByTestId('provider-config-form-apiKey');
    const secretInput = page.getByTestId('provider-config-form-apiSecret');
    await expect(keyInput).toBeVisible();
    await keyInput.fill(apiKey);
    await secretInput.fill(apiSecret);
    await page.getByTestId('provider-config-form-save').click();

    await expect(page.getByTestId('provider-config-form-notice')).toContainText(/已保存|Saved/);
    // 表单里的密码框清空，占位符只给掩码；完整值不在页面文字里。
    await expect(keyInput).toHaveValue('');
    await expect(keyInput).toHaveAttribute('placeholder', /••••/);
    const card = page.getByTestId('provider-config-card-ccxt-kraken');
    await expect(card).toBeVisible();
    await expect(card).toContainText(/CCXT · Kraken/);
    await expect(card).toContainText(/••••/);
    expect(await page.locator('[data-testid="provider-config"]').innerText()).not.toContain(apiSecret);

    // 官方凭据域：临时 DSH_HOME 下的 .credentials.yaml。
    const home = process.env.DSH_E2E_HOME;
    if (home === undefined || home === '') throw new Error('DSH_E2E_HOME is not set');
    const credentialsPath = join(home, '.credentials.yaml');
    let text = '';
    for (let attempt = 0; attempt < 25; attempt += 1) {
      try {
        text = await readFile(credentialsPath, 'utf8');
        if (text.includes(apiKey)) break;
      } catch {
        /* 文件可能还没落盘；等一拍再读。 */
      }
      await page.waitForTimeout(200);
    }
    expect(text).toContain(apiKey);
    expect(text).toContain(apiSecret);

    // 旧的「核心自己存密钥」文件不应该再出现。
    const workspace = process.env.DSH_E2E_WORKSPACE;
    if (workspace === undefined || workspace === '') throw new Error('DSH_E2E_WORKSPACE is not set');
    await expect(readFile(join(workspace, '.dsh-invest', 'credentials.json'), 'utf8'))
      .rejects.toMatchObject({ code: 'ENOENT' });

    // 已配置卡片在表单下方：滚到它，证明「默认折叠 + 只在已配置列表里出现」。
    const configured = page.getByTestId('provider-config-configured');
    await configured.scrollIntoViewIfNeeded();
    await expect(configured).toContainText(/CCXT · Kraken/);
    await page.screenshot({ path: testInfo.outputPath('us18-provider-config-configured.png'), fullPage: true });

    // 同一个 tab 里还合并了交易所连接（探针 / 派生卡片），滚到底看它仍在。
    const connections = page.locator('.dsh-invest-exchange');
    await connections.scrollIntoViewIfNeeded();
    await expect(connections.getByTestId('exchange-id')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('us18-provider-config-connections.png'), fullPage: true });
  });
});
