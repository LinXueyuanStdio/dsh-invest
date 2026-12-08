/**
 * 用户故事 12：真实模型调用 + 周期自动刷新。
 *
 * 这个用例**必须**有宿主模型凭据：
 *   DSH_E2E_REAL_MODEL=1 DSH_E2E_REUSE_CREDENTIALS=1 \
 *   DSH_E2E_PATH=e2e/packages/watchlist/12-dynamic-model-cycle.spec.ts pnpm run e2e:run
 *
 * 它先用真实模型把一个问句翻译成 SQL 并创建分组，再把 intervalSec 改成 60、
 * lastRunAt 拨到过期，证明自动更新会重跑 SQL；手动刷新也走同一条路径。
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { openWatchlist, surface } from '../../support/watchlist.ts';

interface Doc {
  groups: Array<{
    id: string;
    name: string;
    dynamic?: {
      lastRunAt?: number;
      intervalSec?: number;
      autoRefresh?: boolean;
      lastStatus?: string;
      sql?: string;
    };
  }>;
  items: Array<{ groupId: string; venue: string; ticker: string }>;
}

function workspaceFile(): string {
  const workspace = process.env.DSH_E2E_WORKSPACE;
  if (workspace === undefined || workspace === '') throw new Error('DSH_E2E_WORKSPACE is not set');
  return join(workspace, '.dsh', 'invest', 'watchlist.json');
}

function readDoc(): Doc {
  return JSON.parse(readFileSync(workspaceFile(), 'utf8')) as Doc;
}

async function chooseDynamic(page: import('@playwright/test').Page, groupId: string): Promise<void> {
  const panel = surface(page);
  const item = panel.locator(`[data-group-id="${groupId}"]`);
  await expect(item).toBeVisible();
  await item.click();
  await expect(panel.getByTestId('dynamic-bar')).toBeVisible();
}

test.describe('US-12 动态分组模型与周期更新', () => {
  test.skip(process.env.DSH_E2E_REAL_MODEL !== '1', '需要真实模型凭据;设置 DSH_E2E_REAL_MODEL=1');
  test.setTimeout(260_000);

  test('真实模型创建分组;周期到期自动跑一次;手动刷新再跑一次', async ({ page }, testInfo) => {
    await openWatchlist(page);
    const panel = surface(page);
    // 新 HOME 的目录是后台预热的；先等 Binance 现货有行，再让模型生成的 SQL 去查。
    await expect.poll(async () => page.evaluate(async () => {
      const response = await fetch('/dsh-invest/catalog/slots');
      const body = await response.json() as { slots?: Array<{ id?: string; rows?: number }> };
      return body.slots?.find((slot) => slot.id === 'binance:spot')?.rows ?? 0;
    }), { timeout: 150_000, intervals: [1_000] }).toBeGreaterThan(0);

    // 1. 用真实宿主模型创建动态分组。
    await panel.getByTestId('group-create').click();
    await page.getByRole('menuitem', { name: /动态|dynamic/i }).click();
    const dialog = page.getByTestId('dynamic-dialog');
    await expect(dialog).toBeVisible();

    await dialog.getByTestId('dynamic-prompt').fill('从币安现货里选出代号为 BTC/USDT、ETH/USDT 的标的');
    // 模型是一个宿主 Menu:按供应商分组,优先选有凭据的 deepseek-account 那一组。
    const model = dialog.getByTestId('dynamic-model');
    await expect(model).toBeEnabled({ timeout: 15_000 });
    await model.click();
    const menu = page.getByRole('menu');
    const accountHeading = menu.getByText('deepseek-account', { exact: true });
    if (await accountHeading.count()) {
      await accountHeading.locator('xpath=following-sibling::div[1]//button[@role="menuitem"]').first().click();
    } else {
      await menu.getByRole('menuitem').first().click();
    }
    await expect(page.getByTestId('dynamic-create')).toBeEnabled({ timeout: 60_000 });
    const auto = dialog.getByRole('switch');
    if (await auto.getAttribute('aria-checked') !== 'true') await auto.click();
    await expect(auto).toHaveAttribute('aria-checked', 'true');
    await page.getByTestId('dynamic-create').click();
    await expect(dialog).toBeHidden({ timeout: 120_000 });

    await expect(panel.getByTestId('dynamic-bar')).toBeVisible();
    const afterCreate = readDoc();
    const group = afterCreate.groups.find((one) => one.dynamic !== undefined);
    expect(group).toBeDefined();
    expect(group!.dynamic?.lastStatus).toBe('ok');
    expect(group!.name.trim().length).toBeGreaterThan(0);
    expect(group!.dynamic?.sql).toContain('screen_instrument');
    expect(afterCreate.items.filter((item) => item.groupId === group!.id).length).toBeGreaterThan(0);

    // 2. 把周期改成 60 秒、lastRunAt 拨到 2 分钟前；打开面板时应立即自动跑一次。
    const scheduledAt = Date.now() - 120_000;
    const doc = readDoc();
    const target = doc.groups.find((one) => one.id === group!.id)!;
    target.dynamic = {
      ...target.dynamic,
      autoRefresh: true,
      intervalSec: 60,
      lastRunAt: scheduledAt,
    };
    writeFileSync(workspaceFile(), `${JSON.stringify(doc, null, 2)}\n`);

    await openWatchlist(page);
    await chooseDynamic(page, group!.id);
    await expect.poll(() => readDoc().groups.find((one) => one.id === group!.id)?.dynamic?.lastRunAt ?? 0, {
      timeout: 90_000,
      intervals: [1_000],
    }).toBeGreaterThan(scheduledAt);
    await expect(panel.getByTestId('dynamic-refresh')).toBeEnabled({ timeout: 90_000 });

    // 3. 手动刷新也必须真的再调一次模型。
    const afterAuto = readDoc().groups.find((one) => one.id === group!.id)?.dynamic?.lastRunAt ?? 0;
    await panel.getByTestId('dynamic-refresh').click();
    await expect(panel.getByTestId('dynamic-refresh')).toBeEnabled({ timeout: 90_000 });
    await expect.poll(() => readDoc().groups.find((one) => one.id === group!.id)?.dynamic?.lastRunAt ?? 0, {
      timeout: 90_000,
      intervals: [1_000],
    }).toBeGreaterThan(afterAuto);

    await page.screenshot({ path: testInfo.outputPath('us12-dynamic-model-cycle.png') });
  });
});
