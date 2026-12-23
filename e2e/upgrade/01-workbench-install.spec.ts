/**
 * 把当前源码打成正式版本的工作台与核心，验证它们在 Windows 的干净 profile 里能安装并加载。
 *
 * 运行器以 `DSH_E2E_INSTALL=versioned` 调用：工作台与核心分别加一个补丁版本后打成 tarball，
 * 再由 `dsh plugin add` 像普通包一样安装。这里不覆盖已发布的旧版本。
 */
import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dshHome } from '../support/env.ts';
import { appUrl, clickThroughGates, passModalGates, suppressOnboarding } from '../support/trading.ts';

function installedVersion(home: string, name: string): string | undefined {
  try {
    const manifest = JSON.parse(readFileSync(
      join(home, 'profiles', 'web', 'node_modules', name, 'package.json'),
      'utf8',
    )) as { version?: string };
    return manifest.version;
  } catch {
    return undefined;
  }
}

test.describe('US-118 Windows 工作台版本安装', () => {
  test.describe.configure({ retries: 0 });

  test('当前工作台打成下一补丁版本，能在 Windows 正式安装并加载', async ({ page }, testInfo) => {
    test.skip(process.platform !== 'win32', '只在 Windows 上验证');
    test.skip(process.env.DSH_E2E_INSTALL !== 'versioned', '需要 DSH_E2E_INSTALL=versioned');
    test.setTimeout(300_000);

    const home = dshHome();
    if (home === undefined) throw new Error('DSH_E2E_HOME is not set');
    const expectedWorkbench = process.env.DSH_E2E_VERSIONED_WORKBENCH_VERSION ?? '1.0.4';
    const expectedCore = process.env.DSH_E2E_VERSIONED_CORE_VERSION ?? '0.12.1';
    const workbench = installedVersion(home, 'dsh-invest-workbench');
    const core = installedVersion(home, 'dsh-invest');
    console.log(`[versioned-install] workbench=${String(workbench)} core=${String(core)}`);
    expect(workbench, '工作台应安装为下一补丁版本').toBe(expectedWorkbench);
    expect(core, '核心应安装为下一补丁版本').toBe(expectedCore);

    await suppressOnboarding(page);
    await page.goto(appUrl(), { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1_200);
    await passModalGates(page);

    const health = await page.evaluate(async () => {
      const response = await fetch('/dsh-invest/health');
      return { status: response.status, body: await response.json() as Record<string, unknown> };
    });
    expect(health.status).toBe(200);
    expect(health.body['ok']).toBe(true);
    expect(health.body['name']).toBe('dsh-invest');
    expect(typeof health.body['version']).toBe('string');

    const invest = page.getByRole('button', { name: /^(Invest|投资)$/ }).first();
    await expect(invest).toBeVisible({ timeout: 30_000 });
    await clickThroughGates(page, invest);
    await expect(page.locator('.dsh-invest-home-root, .dsh-invest-chart-root').first())
      .toBeVisible({ timeout: 30_000 });

    await page.screenshot({ path: testInfo.outputPath('versioned-install-loaded.png'), timeout: 15_000 })
      .catch(() => {});

    // 1.0.4 进程里再跑一次真实的 pnpm 包操作；bufferutil 没被加载时才能替换成功。
    const profile = join(home, 'profiles', 'web');
    execFileSync(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', ['add', 'dsh-invest-workbench@1.0.3'], {
      cwd: profile,
      encoding: 'utf8',
      shell: process.platform === 'win32',
      maxBuffer: 32 * 1024 * 1024,
    });
    expect(installedVersion(home, 'dsh-invest-workbench'), '运行中的 1.0.4 进程不应阻止后续 pnpm 包操作').toBe('1.0.3');

    await testInfo.attach('versioned-install.json', {
      body: JSON.stringify({ workbench, core, health: health.body, followUp: 'pnpm add dsh-invest-workbench@1.0.3 → OK' }, null, 2),
      contentType: 'application/json',
    });
  });
});
