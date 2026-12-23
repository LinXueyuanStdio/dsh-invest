/**
 * 复现 Windows 上 dsh-invest-workbench 从 1.0.2 升级 1.0.3 的真实更新链路。
 *
 * 运行器以 `DSH_E2E_INSTALL=mirror` + `DSH_E2E_MIRROR_VERSION=1.0.2` 装已发布的旧版，
 * 页面点击首页更新按钮后由 DSH 插件管理器真的执行 updateBundle。
 */
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dshHome } from '../support/env.ts';
import { openHome } from '../support/home.ts';

interface UpdateReceipt {
  outcome: string;
  message?: string;
  restored?: boolean;
  from?: string;
  to?: string;
}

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

async function waitForReceipt(page: Page, timeoutMs: number): Promise<UpdateReceipt | undefined> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const found = await page.evaluate(() => {
        const captured = (() => {
          try {
            const raw = sessionStorage.getItem('__e2e_update_receipts');
            const list = raw === null ? [] : JSON.parse(raw) as unknown[];
            return Array.isArray(list) && list.length > 0 ? list[list.length - 1] : undefined;
          } catch {
            return undefined;
          }
        })();
        if (captured !== undefined && captured !== null) return captured;
        const raw = sessionStorage.getItem('dsh-invest:update:receipt:v1');
        if (raw === null) return undefined;
        return JSON.parse(raw) as unknown;
      });
      if (found !== undefined) return found as UpdateReceipt;
    } catch {
      // 更新可能把当前页面/工作台拆掉，等下一个已经重新挂载的页面再读。
    }
    await page.waitForTimeout(2000);
  }
  return undefined;
}

test.describe('US-118 Windows 工作台升级', () => {
  test('从 v1.0.2 升级到 v1.0.3：真实安装链路', async ({ page }, testInfo) => {
    test.skip(process.platform !== 'win32', '只在 Windows 上复现');
    test.skip(process.env.DSH_E2E_INSTALL !== 'mirror', '需要 DSH_E2E_INSTALL=mirror 安装已发布的旧版工作台');
    test.setTimeout(900_000);

    const home = dshHome();
    if (home === undefined) throw new Error('DSH_E2E_HOME is not set');
    const before = profileState(home);
    console.log(`[upgrade-repro] before: ${JSON.stringify(before)}`);
    expect(before.dependency ?? '', '启动时应安装 1.0.2').toContain('1.0.2');
    expect(before.installed ?? '', '启动时磁盘上的工作台版本应是 1.0.2').toBe('1.0.2');

    await page.addInitScript(() => {
      window.addEventListener('dsh-invest:update-result', (event) => {
        const detail = (event as CustomEvent<{ receipt?: unknown }>).detail;
        if (detail?.receipt === undefined) return;
        try {
          const key = '__e2e_update_receipts';
          const list = JSON.parse(sessionStorage.getItem(key) ?? '[]') as unknown[];
          list.push(detail.receipt);
          sessionStorage.setItem(key, JSON.stringify(list));
        } catch {
          /* 存储不可用时仍然可以靠页面状态判断 */
        }
      });
    });

    // 固定检查结论，让更新按钮无需等 registry 检查；确认后的 updateBundle 是真实调用。
    await page.route('**/dsh-invest/update-check*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          check: {
            state: 'available',
            bundle: { name: 'dsh-invest-workbench', title: { zh: '大烧货投资', en: 'Invest workbench' }, installed: '1.0.2' },
            latest: '1.0.3',
          },
          checkedAt: Date.now(),
          cached: false,
        }),
      });
    });

    const root = await openHome(page);
    const button = root.locator('.dsh-invest-home-update');
    await expect(button).toBeVisible({ timeout: 90_000 });
    await expect(button).toContainText(/新版本|Update/);
    await button.click();
    const dialog = page.locator('.dsh-invest-home-update-dialog');
    await expect(dialog).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('upgrade-confirm.png') });

    await dialog.locator('button[data-primary="true"]').click();
    console.log('[upgrade-repro] 已点击真实更新，等待插件管理器结果…');

    const receipt = await waitForReceipt(page, 780_000);
    const after = profileState(home);
    const snapshot = JSON.stringify({ receipt, before, after }, null, 2);
    console.log(`[upgrade-repro] result: ${snapshot}`);
    await testInfo.attach('upgrade-result.json', { body: snapshot, contentType: 'application/json' });
    await page.screenshot({ path: testInfo.outputPath('upgrade-after.png') }).catch(() => {});

    expect(receipt, '没有等到更新结果').toBeDefined();
    expect(receipt?.outcome, snapshot).toMatch(/^(applied|restart-required)$/);
    await expect.poll(() => profileState(home).installed, { timeout: 60_000 }).toBe('1.0.3');
  });
});
