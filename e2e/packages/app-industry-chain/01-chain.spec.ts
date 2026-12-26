import { expect, test } from '@playwright/test';
import { openChart } from '../../support/trading.ts';
import { dismissStartupGates } from '../../support/gates.ts';

test.use({ locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });

test('产业链：工艺图联动公司、原料与展开面板', async ({ page }, info) => {
  test.setTimeout(120_000);
  await openChart(page);
  await dismissStartupGates(page);
  await page.locator('.dsh-invest-nav-item[data-nav-id="chain"]').click();
  const root = page.locator('.dsh-invest-chain').last();
  await expect(root.locator('.ic-anchor')).toHaveCount(8);
  await root.locator('[data-node="foil"]').hover();
  await expect(root.locator('h2')).toHaveText(/锂电铜箔|Copper foil/);
  await root.locator('[data-node="foil"]').click();
  await root.locator('.ic-bar').hover();
  await expect(root.locator('.ic-firms')).toContainText('688388');
  await expect(root.locator('.ic-status .ic-source')).not.toHaveAttribute('data-state', 'loading', { timeout: 25_000 });
  await expect.poll(() => root.evaluate(node => {
    const edge = node.querySelector('.ic-sheet')!.getBoundingClientRect().top;
    return [...node.querySelectorAll('.ic-tag')].every(tag => tag.getBoundingClientRect().bottom <= edge);
  })).toBe(true);
  await expect(root.locator('.ic-spark, .ic-placeholder [data-state=error], .ic-placeholder [data-state=ready]').first())
    .toBeAttached({ timeout: 25_000 });
  await page.screenshot({ path: info.outputPath('chain.png') });
  await root.getByRole('tab', { name: /公司|Stocks/ }).click();
  await root.getByRole('searchbox').fill('300750');
  await expect(root.locator('tbody tr')).toHaveCount(1);
  await root.locator('tbody tr button').click();
  await expect(root.locator('h2')).toHaveText(/锂电池|Li-ion cells/);
  await root.getByRole('button', { name: /^(全屏|Fullscreen)$/ }).click();
  await expect(root).toHaveJSProperty('clientWidth', page.viewportSize()!.width);
  await root.locator('.ic-bar button').last().click();
  await expect(root.locator('.ic-sheet')).toHaveAttribute('data-level', '-1');
  await root.locator('.ic-handle').click();
  await expect(root.locator('.ic-sheet')).toHaveAttribute('data-level', '1');
  await root.getByRole('tab', { name: /原料|Inputs/ }).click();
  await expect(root.locator('.ic-contracts')).toHaveCount(2);
  await expect(root.locator('footer [data-state=loading]')).toHaveCount(0, { timeout: 25_000 });
  info.annotations.push({ type: 'scenes', description: await root.locator('footer').innerText() });
  await page.screenshot({ path: info.outputPath('settlements.png') });
  await root.locator('.ic-bar').getByRole('button', { name: /收起面板|Collapse/ }).last().click();
  await expect(root.locator('.ic-sheet')).toHaveAttribute('data-level', '0');
  await expect(root.locator('.ic-spark, .ic-placeholder [data-state=error], .ic-placeholder [data-state=ready]').first())
    .toBeAttached({ timeout: 25_000 });
  await expect(root.locator('.ic-sheet')).toHaveCSS('height', '192px');
  await expect(root.locator('.ic-summary [data-state=loading]')).toHaveCount(0, { timeout: 25_000 });
  await page.screenshot({ path: info.outputPath('full.png') });
  await root.getByRole('button', { name: /成交占比|Value share/ }).click();
  await expect(root.locator('.ic-metrics button').last()).toHaveAttribute('aria-pressed', 'true');
  await root.locator('.ic-switch button').nth(1).click();
  await expect(root.locator('[data-node="module"]')).toBeVisible();
});
