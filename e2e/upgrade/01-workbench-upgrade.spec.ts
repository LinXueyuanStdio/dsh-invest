/**
 * 复现 Windows 上 dsh-invest-workbench 从 1.0.2 升级 1.0.3 的真实更新链路。
 *
 * 运行器以 `DSH_E2E_INSTALL=mirror` + `DSH_E2E_MIRROR_VERSION=1.0.2` 装已发布的旧版；
 * 走 DSH 宿主自己的插件页「更新到 1.0.3」，由插件管理器真的执行 updateBundle。
 */
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dshHome } from '../support/env.ts';
import { appUrl, clickThroughGates, passModalGates, suppressOnboarding } from '../support/trading.ts';

function profileState(home: string): { dependency?: string; installed?: string } {
  const profile = join(home, 'profiles', 'web');
  let dependency: string | undefined;
  try {
    const manifest = JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    dependency = manifest.dependencies?.['dsh-invest-workbench'];
  } catch {
    dependency = undefined;
  }
  let installed: string | undefined;
  try {
    const manifest = JSON.parse(readFileSync(join(profile, 'node_modules', 'dsh-invest-workbench', 'package.json'), 'utf8')) as {
      version?: string;
    };
    installed = manifest.version;
  } catch {
    installed = undefined;
  }
  return { ...(dependency === undefined ? {} : { dependency }), ...(installed === undefined ? {} : { installed }) };
}

test.describe('US-118 Windows 工作台升级', () => {
  test.describe.configure({ retries: 0 });

  test('从 v1.0.2 升级到 v1.0.3：真实安装链路', async ({ page }, testInfo) => {
    test.skip(process.platform !== 'win32', '只在 Windows 上复现');
    test.skip(process.env.DSH_E2E_INSTALL !== 'mirror', '需要 DSH_E2E_INSTALL=mirror 安装已发布的旧版工作台');
    test.setTimeout(1_800_000);

    const home = dshHome();
    if (home === undefined) throw new Error('DSH_E2E_HOME is not set');
    const before = profileState(home);
    console.log(`[upgrade-repro] before: ${JSON.stringify(before)}`);
    expect(before.dependency ?? '', '启动时应安装 1.0.2').toContain('1.0.2');
    expect(before.installed ?? '', '启动时磁盘上的工作台版本应是 1.0.2').toBe('1.0.2');

    await suppressOnboarding(page);
    await page.goto(appUrl(), { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1_200);
    await passModalGates(page);

    const plugins = page.getByRole('button', { name: /^Plugins$|^插件$/ }).first();
    await clickThroughGates(page, plugins);

    const card = page.locator('[data-plugin-package="dsh-invest-workbench"]').first();
    await expect(card).toBeVisible({ timeout: 30_000 });
    await clickThroughGates(page, card.locator('button').first(), { timeout: 10_000 });
    const detail = page.locator('[data-plugin-detail="dsh-invest-workbench"]');
    await expect(detail).toBeVisible({ timeout: 20_000 });

    const updateButton = detail.getByRole('button', { name: /^(更新到 1\.0\.3|Update to 1\.0\.3)$/ }).first();
    await expect(updateButton).toBeVisible({ timeout: 120_000 });
    await page.screenshot({ path: testInfo.outputPath('upgrade-detail-before.png'), timeout: 15_000 });
    await clickThroughGates(page, updateButton, { timeout: 10_000 });

    const updateBody = page.locator('[data-plugin-update]');
    await expect(updateBody).toHaveAttribute('data-plugin-update', 'confirm', { timeout: 30_000 });
    const confirm = page.getByRole('button', { name: /^(更新|Update)$/ }).last();
    await expect(confirm).toBeVisible({ timeout: 10_000 });
    await page.screenshot({ path: testInfo.outputPath('upgrade-confirm.png'), timeout: 15_000 });
    await clickThroughGates(page, confirm, { timeout: 10_000 });
    console.log('[upgrade-repro] 已点击插件页的真实更新，等待插件管理器结果…');

    await expect(updateBody).toHaveAttribute('data-plugin-update', 'done', { timeout: 1_500_000 });
    const dialog = page.getByRole('dialog').last();
    const outputToggle = page.getByRole('button', { name: /安装输出|installation output/i }).first();
    let output = '';
    if (await outputToggle.isVisible().catch(() => false)) {
      await outputToggle.click().catch(() => {});
      await page.waitForTimeout(300);
      output = await page.locator('pre').last().innerText({ timeout: 5_000 }).catch(() => '');
    }
    const dialogText = await dialog.innerText().catch(() => '');
    const after = profileState(home);
    const snapshot = JSON.stringify({ dialogText, output, before, after }, null, 2);
    console.log(`[upgrade-repro] result: ${snapshot}`);
    await testInfo.attach('upgrade-result.json', { body: snapshot, contentType: 'application/json' });
    await page.screenshot({ path: testInfo.outputPath('upgrade-after.png'), timeout: 15_000 }).catch(() => {});

    expect(after.installed ?? '', snapshot).toBe('1.0.3');
  });
});
