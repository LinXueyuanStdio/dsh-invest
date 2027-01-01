/**
 * 用户故事：在真实图表页打开 Pine 面板，写策略、运行、看历史、打开结果视图。
 */
import { requireServices } from '../../support/upstream.ts';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openChartSlug, openChartTabs, seedPlainChart } from '../../support/chart.ts';
import { openVelaPanel } from '../../support/vela-panels.ts';

function openPinePanel(page: Page): Promise<Locator> {
  return openVelaPanel(page, 'dsh-invest-pine');
}

async function expectCenteredButtons(panel: Locator): Promise<void> {
  const offsets = await panel.getByTestId('pine-tabs').evaluate(bar => {
    const center = (node: Element) => {
      const box = node.getBoundingClientRect();
      return box.top + box.height / 2;
    };
    const nodes = bar.querySelectorAll('.dsh-invest-pine-create button, .dsh-invest-pine-create path, .dsh-invest-pine-run');
    return Array.from(nodes, node => Math.abs(center(node) - center(bar)));
  });
  expect(offsets).toHaveLength(5);
  expect(Math.max(...offsets)).toBeLessThanOrEqual(0.5);
}

async function replaceSource(page: Page, panel: Locator, source: string): Promise<void> {
  const content = panel.locator('.cm-content');
  await content.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(source, { delay: 1 });
}

const STRATEGY = [
  '//@version=6',
  'strategy("E2E Panel", overlay=true, initial_capital=100000)',
  'length = input.int(20, "Length", minval=1, group="均线")',
  'if bar_index % length == 0',
  '    strategy.entry("L", strategy.long)',
  'if bar_index % 40 == 20',
  '    strategy.close("L")',
].join('\n');

test.describe('US-15 Pine 面板', () => {
  test('写策略、运行、历史、结果视图、新建与关闭标签', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    if (!(await requireServices('spotData'))) return;
    await page.setViewportSize({ width: 1440, height: 900 });
    const slug = 'pine-editor-e2e';
    await seedPlainChart(slug);
    await openChartSlug(page, slug);
    await expect(page.locator('.dsh-invest-chart-root[data-chart-state="ready"]')).toHaveCount(1, { timeout: 60_000 });

    const panel = await openPinePanel(page);
    await expect(panel.getByTestId('pine-editor')).toBeVisible();
    await expect(panel.getByTestId('pine-tabs')).toBeVisible();
    await expectCenteredButtons(panel);
    await expect(page.locator('[data-action-id="dsh-invest.backtest"]')).toHaveCount(0);
    const status = panel.getByTestId('pine-status');
    await expect(status).toContainText(/Ln|行/);
    await expect(status).toContainText(/Ready|就绪/);
    await expect(panel.locator('.dsh-invest-pine-tab')).toHaveCount(1);

    const drawer = panel.getByTestId('pine-drawer');
    await expect(drawer).toHaveClass(/is-closed/);
    const bottomGap = await page.evaluate(() => {
      const panelEl = document.querySelector('.vela-panel.vela-panel-dsh-invest-pine');
      const headEl = document.querySelector('.dsh-invest-pine-drawer-head');
      if (panelEl === null || headEl === null) return Number.POSITIVE_INFINITY;
      return Math.abs(panelEl.getBoundingClientRect().bottom - headEl.getBoundingClientRect().bottom);
    });
    expect(bottomGap).toBeLessThan(1);
    const panelHandle = panel.locator('.dsh-invest-pine-panel-resizer');
    await expect(panelHandle).toBeVisible({ timeout: 20_000 });

    const panelBefore = await panel.boundingBox();
    const handleBox = await panelHandle.boundingBox();
    expect(panelBefore).not.toBeNull();
    expect(handleBox).not.toBeNull();
    await page.mouse.move(handleBox!.x + handleBox!.width / 2, handleBox!.y + 3);
    await page.mouse.down();
    await page.mouse.move(handleBox!.x + handleBox!.width / 2, handleBox!.y - 70, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => (await panel.boundingBox())?.height ?? 0)
      .toBeGreaterThan(panelBefore!.height + 30);

    const header = panel.locator('.vela-panel-header');
    await expect(panel.locator('.vela-panel-title')).toBeHidden();
    await expect(header.getByTestId('pine-tabs')).toHaveCount(1);
    await expect(header.getByTestId('pine-run-top')).toHaveCount(1);
    const runBox = await panel.getByTestId('pine-run-top').boundingBox();
    const maxBox = await panel.locator('.vela-panel-max').boundingBox();
    const panelBox = await panel.boundingBox();
    expect(runBox).not.toBeNull();
    expect(maxBox).not.toBeNull();
    expect(panelBox).not.toBeNull();
    expect(panelBox!.x + panelBox!.width - (runBox!.x + runBox!.width)).toBeGreaterThanOrEqual(4);
    const runToMax = maxBox!.x - (runBox!.x + runBox!.width);
    expect(runToMax).toBeGreaterThanOrEqual(0);
    expect(runToMax).toBeLessThan(12);
    const headerBox = await header.boundingBox();
    expect(headerBox).not.toBeNull();
    expect(Math.round(headerBox!.height)).toBe(32);
    expect(runBox!.height).toBeLessThanOrEqual(26);
    const activeTabBox = await panel.locator('.dsh-invest-pine-tab.is-active').boundingBox();
    expect(activeTabBox).not.toBeNull();
    expect(Math.round(activeTabBox!.height)).toBe(30);

    await panel.locator('.cm-line').nth(2).click();
    await expect(status).toContainText(/Ln 3|行 3/);

    const tabStyles = await page.evaluate(() => {
      const tab = document.querySelector('.dsh-invest-pine-tab.is-active');
      const editor = document.querySelector('.dsh-invest-pine-editor');
      const bar = document.querySelector('.dsh-invest-pine-tabs');
      const header = document.querySelector('.dsh-invest-pine-panel-header');
      const drawerHead = document.querySelector('.dsh-invest-pine-drawer-head');
      if (tab === null || editor === null || bar === null || header === null || drawerHead === null) return null;
      const tabStyle = getComputedStyle(tab);
      return {
        tabBg: tabStyle.backgroundColor,
        editorBg: getComputedStyle(editor).backgroundColor,
        headerBg: getComputedStyle(header).backgroundColor,
        tabsBg: getComputedStyle(bar).backgroundColor,
        drawerHeadBg: getComputedStyle(drawerHead).backgroundColor,
        borderTop: tabStyle.borderTopWidth,
        borderBottom: tabStyle.borderBottomWidth,
        headerShadow: getComputedStyle(header).boxShadow,
      };
    });
    expect(tabStyles?.tabBg).toBe(tabStyles?.editorBg);
    expect(tabStyles?.tabsBg).toBe(tabStyles?.headerBg);
    expect(tabStyles?.drawerHeadBg).toBe(tabStyles?.headerBg);
    expect(tabStyles?.borderTop).toBe('1px');
    expect(tabStyles?.borderBottom).toBe('0px');
    expect(tabStyles?.headerShadow).toContain('inset');
    await page.screenshot({ path: testInfo.outputPath('pine-panel-collapsed.png'), fullPage: true });

    const storedPanel = await page.evaluate(() => Object.entries(localStorage)
      .filter(([key]) => key.startsWith('dsh-invest:pine:') && key.endsWith(':panel-height')));
    expect(storedPanel).toHaveLength(1);

    // 默认策略脚本:点右上角 Run 自动展平底部运行抽屉并写入回测历史。
    // 在真实回测请求发出后暂缓放行，确保焦点切换时仍处于运行中。
    let release!: () => void;
    const running = new Promise<void>((resolve) => { release = resolve; });
    await page.route('**/dsh-invest/charts/*/backtests', async (route) => {
      await running;
      await route.continue();
    }, { times: 1 });
    try {
      await panel.getByTestId('pine-run-top').click();
      await expect(drawer).not.toHaveClass(/is-closed/);
      const runSpinner = panel.getByTestId('pine-run-top').locator('.dsh-invest-pine-spin');
      await expect(runSpinner).toBeVisible({ timeout: 20_000 });
      await runSpinner.evaluate((node) => { (node as HTMLElement).dataset.stable = '1'; });
      const bottomSpinner = panel.getByTestId('pine-run').locator('.dsh-invest-pine-spin');
      await expect(bottomSpinner).toBeVisible({ timeout: 20_000 });
      await bottomSpinner.evaluate((node) => { (node as HTMLElement).dataset.stable = '1'; });
      await panel.locator('.cm-content').click();
      await expect(runSpinner).toHaveAttribute('data-stable', '1', { timeout: 1000 });
      await expect(bottomSpinner).toHaveAttribute('data-stable', '1', { timeout: 1000 });
    } finally {
      release();
    }
    await expect(panel.getByTestId('pine-history-row').first()).toBeVisible({ timeout: 120_000 });
    await expect(panel.getByTestId('pine-history-row').first()).toContainText(/%/);
    await panel.getByTestId('pine-history-row').first().click();
    await expect(panel.getByTestId('pine-result')).toBeVisible({ timeout: 30_000 });
    await expect(panel.locator('.dsh-invest-pine-rtab')).toHaveCount(4);
    await panel.locator('[data-pp="back"]').click();
    await expect(panel.getByTestId('pine-run')).toBeVisible();
    await expect(panel.getByTestId('pine-drawer-head').locator('.dsh-invest-pine-dtab svg')).toHaveCount(3);
    for (const tab of await panel.locator('.dsh-invest-pine-dtab').all()) {
      await expect(tab.locator('svg')).toHaveCount(1);
      // 返回编辑器时抽屉会重绘，在同一帧量图标和文字，避免跨两次渲染比较。
      await expect.poll(() => tab.evaluate((node) => {
        const icon = node.querySelector('.icon')?.getBoundingClientRect();
        const label = node.querySelector('.label')?.getBoundingClientRect();
        if (!icon?.height || !label?.height) return Infinity;
        return Math.abs((icon.y + icon.height / 2) - (label.y + label.height / 2));
      })).toBeLessThan(1);
    }
    const topRunLabel = await panel.getByTestId('pine-run-top').innerText();
    const bottomRunLabel = await panel.getByTestId('pine-run').innerText();
    expect(bottomRunLabel).toBe(topRunLabel);
    await expect(panel.getByTestId('pine-run-top')).toBeEnabled();
    await expect(panel.getByTestId('pine-run')).toBeEnabled();

    const head = panel.getByTestId('pine-drawer-head');
    const firstHeadBox = await head.boundingBox();
    expect(firstHeadBox).not.toBeNull();
    await head.click({ position: { x: firstHeadBox!.width - 8, y: 18 } });
    await expect(drawer).toHaveClass(/is-closed/);
    const closedHeadBox = await head.boundingBox();
    expect(closedHeadBox).not.toBeNull();
    await head.click({ position: { x: closedHeadBox!.width - 8, y: 18 } });
    await expect(drawer).not.toHaveClass(/is-closed/);

    const drawerBefore = await drawer.boundingBox();
    const drawerHandle = panel.locator('.dsh-invest-pine-resizer');
    const drawerHandleBox = await drawerHandle.boundingBox();
    expect(drawerBefore).not.toBeNull();
    expect(drawerHandleBox).not.toBeNull();
    await page.mouse.move(drawerHandleBox!.x + drawerHandleBox!.width / 2, drawerHandleBox!.y + 2);
    await page.mouse.down();
    await page.mouse.move(drawerHandleBox!.x + drawerHandleBox!.width / 2, drawerHandleBox!.y - 40, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => (await drawer.boundingBox())?.height ?? 0)
      .toBeGreaterThan(drawerBefore!.height + 12);
    const storedDrawer = await page.evaluate(() => Object.entries(localStorage)
      .filter(([key]) => key.startsWith('dsh-invest:pine:') && key.endsWith(':drawer-height')));
    expect(storedDrawer).toHaveLength(1);

    await panel.locator('[data-pp="toggle-drawer"]').click();
    await expect(drawer).toHaveClass(/is-closed/);
    await panel.locator('[data-pp="toggle-drawer"]').click();
    await expect(drawer).not.toHaveClass(/is-closed/);

    const drawerTabStyles = await page.evaluate(() => {
      const tab = document.querySelector('.dsh-invest-pine-dtab.is-active');
      const drawer = document.querySelector('.dsh-invest-pine-drawer');
      const head = document.querySelector('.dsh-invest-pine-drawer-head');
      if (tab === null || drawer === null || head === null) return null;
      const tabStyle = getComputedStyle(tab);
      return {
        tabBg: tabStyle.backgroundColor,
        drawerBg: getComputedStyle(drawer).backgroundColor,
        borderTop: tabStyle.borderTopWidth,
        borderBottom: tabStyle.borderBottomWidth,
        headShadow: getComputedStyle(head).boxShadow,
      };
    });
    expect(drawerTabStyles?.tabBg).toBe(drawerTabStyles?.drawerBg);
    expect(drawerTabStyles?.borderTop).toBe('1px');
    expect(drawerTabStyles?.borderBottom).toBe('0px');
    expect(drawerTabStyles?.headShadow).toContain('inset');

    await replaceSource(page, panel, STRATEGY);
    const lengthField = panel.locator('[data-pp-input="length"]');
    await expect(lengthField).toBeVisible({ timeout: 20_000 });
    await lengthField.fill('30');
    await lengthField.press('Enter');
    await expect(panel.getByTestId('pine-run-top')).toBeEnabled({ timeout: 20_000 });
    await page.screenshot({ path: testInfo.outputPath('pine-panel-ready.png'), fullPage: true });
    await panel.getByTestId('pine-run-top').click();

    const history = panel.getByTestId('pine-history-row');
    await expect(history.first()).toBeVisible({ timeout: 120_000 });
    await expect(panel.getByTestId('pine-status')).toContainText(/Run complete|运行完成/);
    await expect(history.first()).toContainText(/%/);
    await page.screenshot({ path: testInfo.outputPath('pine-panel-history.png'), fullPage: true });

    await history.first().click();
    await expect(panel.getByTestId('pine-result')).toBeVisible({ timeout: 30_000 });
    await expect(panel).toContainText(/Overview|概览/);
    await expect(panel).toContainText(/Trades|成交/);
    const resultEditorBox = await panel.getByTestId('pine-editor').boundingBox();
    expect(resultEditorBox?.height ?? 0).toBeLessThan(16);
    await page.screenshot({ path: testInfo.outputPath('pine-result-overview.png'), fullPage: true });

    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(true);
    const darkBackground = await panel.evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(darkBackground).not.toBe('rgb(255, 255, 255)');
    await page.screenshot({ path: testInfo.outputPath('pine-panel-dark.png'), fullPage: true });
    await page.emulateMedia({ colorScheme: 'light' });

    await panel.locator('.dsh-invest-pine-rtab').filter({ hasText: /Settings|设置/ }).click();
    await expect(panel).toContainText('30');
    await panel.locator('.dsh-invest-pine-rtab').filter({ hasText: /Trades|成交/ }).click();
    await expect(panel.locator('.dsh-invest-pine-trade th').first()).toBeVisible();
    await expect(panel.locator('.dsh-invest-pine-trade tbody tr')).not.toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath('pine-result-trades.png'), fullPage: true });

    await panel.locator('[data-pp="back"]').click();
    await expect(panel.getByTestId('pine-run')).toBeVisible();

    await panel.locator('[data-pp="new"]').click();
    await expect(panel.locator('.dsh-invest-pine-tab')).toHaveCount(2);
    const closeButton = panel.locator('.dsh-invest-pine-tab .close').last();
    await expect(closeButton).toBeVisible();
    await expect.poll(async () => (await closeButton.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(18);
    await panel.locator('.cm-content').click();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type('\n// dirty');
    await expect(panel.getByTestId('pine-run-top')).toBeEnabled({ timeout: 20_000 });
    await closeButton.click();
    await expect(panel.getByTestId('pine-close-confirm')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('pine-close-confirm.png'), fullPage: true });
    await panel.getByTestId('pine-close-cancel').click();
    await expect(panel.locator('.dsh-invest-pine-tab')).toHaveCount(2);
    await closeButton.click();
    await panel.getByTestId('pine-close-confirm-ok').click();
    await expect(panel.locator('.dsh-invest-pine-tab')).toHaveCount(1);

    await page.waitForTimeout(800);
    await page.reload();
    await openChartTabs(page);
    const reopened = await openPinePanel(page);
    await expect(reopened.locator('.dsh-invest-pine-tab')).toHaveCount(1, { timeout: 20_000 });
    await expect(reopened.getByTestId('pine-drawer')).toHaveClass(/is-closed/);
    await expect.poll(async () => (await reopened.boundingBox())?.height ?? 0)
      .toBeGreaterThan(panelBefore!.height + 30);
    await reopened.locator('[data-pp="toggle-drawer"]').click();
    const reopenedDrawer = await reopened.getByTestId('pine-drawer').boundingBox();
    expect(reopenedDrawer).not.toBeNull();
    expect(Math.abs(reopenedDrawer!.height - Number(storedDrawer[0]![1]))).toBeLessThan(5);
  });
});

test.describe('US-15 Pine 面板 · 手机', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('390 下打开面板,页面不横向溢出', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await openChartTabs(page);
    const panel = await openPinePanel(page);
    await expect(panel.getByTestId('pine-tabs')).toBeVisible({ timeout: 20_000 });
    await expect(panel.getByTestId('pine-status')).toBeVisible();
    await page.keyboard.press('Escape');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await page.screenshot({ path: testInfo.outputPath('pine-panel-narrow.png'), fullPage: true });
  });

  test('320 下不横向溢出', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 320, height: 844 });
    await openChartTabs(page);
    const panel = await openPinePanel(page);
    await expect(panel.getByTestId('pine-tabs')).toBeVisible({ timeout: 20_000 });
    await page.keyboard.press('Escape');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await expectCenteredButtons(panel);
    await page.screenshot({ path: testInfo.outputPath('pine-panel-320.png'), fullPage: true });
    await panel.getByTestId('pine-templates').tap();
    const menu = page.getByRole('menu').filter({ hasText: /放量突破|Volume breakout/ });
    await expect(menu).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath('pine-templates-320.png'), fullPage: true });
    await menu.getByRole('menuitem', { name: /MACD/ }).tap();
    await expect(panel.getByRole('tab', { name: /MACD/ }).last()).toHaveClass(/is-active/);
    await expect(panel.getByTestId('pine-run-top')).toBeEnabled();
  });
});
