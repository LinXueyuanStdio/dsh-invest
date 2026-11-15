/**
 * 历史数据下载故事共用的点击动作。
 *
 * 入口在策略页的 header 上；不能走图表那条「返回图表」路径，
 * 因为策略 tab 是 page 级固定页面（见 invest-tab.tsx 的 page 说明）。
 *
 * @module e2e/download-historical-data/helpers
 */

import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import { openChart, passModalGates } from '../trading/helpers.ts';

/** 当前故事的工作区；脚本由 scripts/e2e.mjs 注入。 */
export function workspace(): string {
  const dir = process.env.DSH_E2E_WORKSPACE;
  if (dir === undefined || dir === '') throw new Error('DSH_E2E_WORKSPACE is not set');
  return dir;
}

/**
 * 本次运行的湖根。
 *
 * `lakeRoot` 的规则：工作区里已有 `.dsh/invest/lake` 才用它，否则落到
 * `DSH_HOME/invest/lake`。新工作区通常还没有这个目录，所以真实湖在临时 HOME 下。
 * `DSH_E2E_WORKSPACE` 形如 `<home>/documents/deepseek-harness/default-workspace`。
 */
export function lakeDir(): string {
  const local = join(workspace(), '.dsh', 'invest', 'lake');
  if (existsSync(local)) return local;
  return join(workspace(), '..', '..', '..', 'invest', 'lake');
}

/**
 * 截图：写进本次运行的产物目录并 attach 到报告。
 *
 * 不能用固定路径：那会覆盖上一次的图，还会把派生证据写进工作区。
 * `testInfo.outputPath` 落在 `artifacts/e2e/results-<RUN_ID>/`（已 gitignore），
 * 截图由 CI 作为 artifact 上传。
 */
/** 通过宿主 API 读 lake 意图（文件布局已不再是对外契约）。 */
export async function lakeIntents(page: Page): Promise<readonly {
  readonly id: string;
  readonly venue: string;
  readonly marketType: string;
  readonly target: { readonly kind: string; readonly to?: number };
}[]> {
  return await page.evaluate(async (root) => {
    const response = await fetch('/dsh-invest/lake/intents', {
      headers: { 'x-dsh-invest-workspace': root },
    });
    const body = await response.json() as { intents?: unknown };
    return Array.isArray(body.intents) ? body.intents as never : [];
  }, workspace());
}

export async function shot(page: Page, testInfo: TestInfo, name: string, fullPage = true): Promise<void> {
  const png = await page.screenshot({ fullPage });
  await writeFile(testInfo.outputPath(`${name}.png`), png);
  await testInfo.attach(name, { body: png, contentType: 'image/png' });
}

/**
 * 打开策略页，再点 header 的「下载历史数据」。
 *
 * `openTrading` 已经处理了启动门、右侧栏 guide、策略工作区恢复；这里只负责
 * 进入下载页并等它自己的根节点出现。
 */
export async function openDownloads(page: Page, advanced = true): Promise<Locator> {
  /*
   * 不要走 openTrading：它的 enterTrading 会点「管理」，进入 legacy 的 StrategyManage
   * （没有下载入口）。这里走「图表 → 交易」，落到新的策略工作区 header。
   */
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const root = page.getByTestId('downloads-page');
    if (await root.isVisible().catch(() => false)) return root;

    await passModalGates(page);
    const entryNow = page.locator('button[data-action="downloads"]').first();
    if (await entryNow.isVisible().catch(() => false)) {
      await passModalGates(page);
      /*
       * header 在策略页恢复时会重挂，locator 解析出来的元素可能在点击前被替换
       * （Playwright 报 `element was detached from the DOM`）。每次点击重新解析，
       * 失败只重试这一下，不刷新整页 —— 刷新会丢掉已经恢复好的策略状态。
       */
      for (let click = 0; click < 3; click += 1) {
        try {
          await page.locator('button[data-action="downloads"]').first().click({ timeout: 5_000 });
          break;
        } catch (error) {
          if (click === 2) throw error;
          await page.waitForTimeout(300);
        }
      }
      await expect(root).toBeVisible({ timeout: 20_000 });
      // 产品默认是新安装页；历史下载故事统一从高级维护进入旧面板。
      const advancedButton = page.locator('button[data-action="advanced-maintenance"]').first();
      if (advanced && await advancedButton.isVisible().catch(() => false)) {
        await advancedButton.click();
        await expect(root).toBeVisible({ timeout: 20_000 });
      }
      return root;
    }

    // 宿主偶尔把已注册 tab 渲染成空壳（一次性加载失败）；刷新一次自愈。
    if (await page.getByText(/Nothing here can view this kind of content/).count() > 0) {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1_000);
      continue;
    }

    try {
      await openChart(page);
      const trade = page.locator('.dsh-invest-nav-item[data-nav-id="strategy"]').first();
      await expect(trade).toBeVisible({ timeout: 20_000 });
      await trade.click();
      await page.waitForTimeout(500);
    } catch {
      await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
      await page.waitForTimeout(1_000);
    }
  }

  const entry = page.locator('button[data-action="downloads"]').first();
  await expect(entry).toBeVisible({ timeout: 20_000 });
  await passModalGates(page);
  await entry.click();
  const pageRoot = page.getByTestId('downloads-page');
  await expect(pageRoot).toBeVisible({ timeout: 20_000 });
  return pageRoot;
}


/**
 * 清掉当前湖里的下载意图（只删意图，不删已下载数据）。
 *
 * 故事共用同一个临时 DSH_HOME；02/03/07 都会创建 BTCUSDT，如果不清，
 * 后一条会看到前一条的卡片，断言「恰好一张」就假了。
 */
export async function resetDownloads(page: Page): Promise<void> {
  await openDownloads(page);
  // 前面的流故事可能留下暂停/占用中的湖；恢复后再建下载。
  await page.evaluate(async () => { await fetch('/dsh-invest/lake/resume', { method: 'POST' }); });
  const ids = await page.evaluate(async () => {
    const body = await (await fetch('/dsh-invest/lake/intents')).json() as { intents?: Array<{ id: string }> };
    return (body.intents ?? []).map((one) => one.id);
  });
  for (const id of ids) {
    await page.evaluate(async (intentId: string) => {
      await fetch(`/dsh-invest/lake/intents/${encodeURIComponent(intentId)}`, { method: 'DELETE' });
    }, id);
  }
  await page.reload({ waitUntil: 'domcontentloaded' });
  await openDownloads(page);
}

/** 当前选中的下载 tab。 */
export function activeTab(page: Page): Locator {
  return page.getByRole('tab', { selected: true });
}

/** 主列表是市场卡；标的在抽屉里。打开第一个可见市场的标的抽屉。 */
export async function openFirstMembers(page: Page): Promise<void> {
  // 优先点进行中市场里的按钮；没有时再点已完成折叠区里的（openDoneMembers 会先展开）。
  const active = page.locator('[data-testid="downloads-venue-list"] button[data-action="venue-members"]:visible').first();
  const button = (await active.count()) > 0
    ? active
    : page.locator('button[data-action="venue-members"]:visible').first();
  await button.click();
  await expect(page.getByTestId('downloads-venue-members')).toBeVisible({ timeout: 20_000 });
}

/** 关闭标的抽屉，回到市场列表。 */
export async function closeMembers(page: Page): Promise<void> {
  const close = page.locator('button[data-action="venue-members-close"]:visible').first();
  if (await close.count() > 0) {
    await close.click();
    await expect(page.getByTestId('downloads-venue-members')).toBeHidden({ timeout: 10_000 });
  }
}

/** 全部完成的场景：先展开「已完成」市场折叠区，再打开第一个市场标的。 */
export async function openDoneMembers(page: Page): Promise<void> {
  const settled = page.getByTestId('downloads-task-settled');
  if (await settled.count() > 0) {
    // 原生 details.open 比点 summary 更确定；某些布局下 summary 点击被行内元素吞掉。
    await settled.evaluate((element) => {
      if (element instanceof HTMLDetailsElement) element.open = true;
    });
    await page.waitForTimeout(100);
  }
  await openFirstMembers(page);
}

/** 展开已完成市场，点第一个市场的「详情」。 */
export async function openDoneDetail(page: Page): Promise<void> {
  const settled = page.getByTestId('downloads-task-settled');
  await settled.evaluate((element) => {
    if (element instanceof HTMLDetailsElement) element.open = true;
  });
  await page.locator('button[data-action="done-detail"]').first().click({ force: true });
  await expect(page.getByTestId('downloads-task-detail')).toBeVisible({ timeout: 20_000 });
}
