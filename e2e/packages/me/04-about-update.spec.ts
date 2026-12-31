import { expect, test } from '@playwright/test';
import { openMe, openMeEntry } from '../../support/me.ts';

test('关于页海岸插画随系统减少动态效果设置切换', async ({ page }, testInfo) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'no-preference' });
  await page.route('**/dsh-invest/update-check*', route => route.fulfill({ json: {
    check: { state: 'up-to-date', bundle: { name: 'dsh-invest-workbench', installed: '0.2.0' } },
    channel: 'latest', checkedAt: Date.now(), cached: false,
  } }));
  const me = await openMe(page);
  await expect(me.locator('[data-entry-id="about"]')).toContainText(/已是最新版本|Up to date/);
  const stack = await openMeEntry(page, 'about');
  const coast = stack.locator('.dsh-invest-me-coast');
  await expect(coast).toBeVisible();
  const positions = () => coast.evaluate(svg =>
    ['swell', 'boat', 'bird', 'beam'].map(part =>
      getComputedStyle(svg.querySelector('.dsh-invest-me-coast-' + part)!).transform));
  const start = await positions();
  await expect.poll(async () => (await positions()).every((value, i) => value !== start[i])).toBe(true);
  await stack.screenshot({ path: testInfo.outputPath('about-coast.png') });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(() => coast.evaluate(svg => svg.getAnimations({ subtree: true }).length)).toBe(0);
  await expect(coast).toBeVisible();
});

test('关于页在窄屏可取消更新，检查失败后能重试', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const bundle = { name: 'dsh-invest-workbench', installed: '0.2.0' };
  const latest = '0.2.1-next.20261231.123456';
  let forceChecks = 0;
  await page.route('**/dsh-invest/update-check*', async route => {
    if (new URL(route.request().url()).searchParams.get('force') === '1') forceChecks++;
    const check = forceChecks === 0 ? { state: 'available', bundle, latest }
      : forceChecks === 1 ? { state: 'error', bundle, code: 'network', message: 'Network timeout while checking for updates' }
      : { state: 'up-to-date', bundle };
    await route.fulfill({ json: { check, channel: 'next', checkedAt: Date.now(), cached: false } });
  });
  await openMe(page);
  const stack = await openMeEntry(page, 'about');
  const update = stack.getByRole('button', { name: /更新到 v|Update to v/ });
  const check = stack.getByRole('button', { name: /检查更新|Check for updates/ });
  const status = stack.getByRole('status');
  const capture = async (name: string) => {
    expect(await stack.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    await stack.screenshot({ path: testInfo.outputPath(name) });
  };
  await expect(update).toContainText(latest);
  await expect(stack.getByRole('button', { name: 'next', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await capture('about-available.png');
  await update.click();
  const cancel = stack.getByRole('button', { name: /取消|Cancel/ });
  await expect(cancel).toBeFocused();
  await expect(stack.getByRole('button', { name: 'latest' })).toBeDisabled();
  await capture('about-confirm.png');
  await cancel.click();
  await expect(update).toBeFocused();
  await check.click();
  await expect(status).toContainText('Network timeout');
  await expect(update).toHaveCount(0);
  await capture('about-error.png');
  await check.click();
  await expect(status).toContainText(/已是最新版本|Up to date/);
});
