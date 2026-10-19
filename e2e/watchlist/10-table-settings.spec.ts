/**
 * 用户故事 10：表格设置（列 / 外观 / 工具栏 / 自选分组）是一次连贯的调表。
 *
 * 行为轨迹：打开自选 → 加 BTC/ETH → 打开「表格设置」→ 在列里勾上换手/排序
 * → 外观里切单色、全名、symbol 面板、配色 → 工具栏里把「更多」提前再复位
 * → 自选分组里新建分组、选中它、用 Playwright 文件选择器导入 TradingView
 * 列表、设「首先打开」、重开页面、再把分组拖到最前 → 整页截图。
 *
 * 断言看的是**设置之外的界面**：表头真的多/少一列、根节点真的多一个类、
 * 工具栏顺序真的换了、表格里真的出现/只剩那几只票。只改弹层自己状态而没落到
 * 表格上的开关，在这里会立刻红。
 *
 * 行情来自 runner 的行情源；这里只断言「出现/消失/顺序」，不绑定某一刻的价格。
 */

import { expect, test, type Locator, type Page } from '@playwright/test';
import { addSymbol, openWatchlist, resetWatchlist, rowOf, surface } from './helpers.ts';

/** 截图固定落在 artifacts/e2e/（Plan A/B 的验收产物名）。 */
const SHOTS = 'artifacts/e2e';

/** 默认工具栏顺序（与 HOTBAR_KEYS 同序）。 */
const DEFAULT_HOTBAR = ['group', 'search', 'filter', 'rowmode', 'columns', 'more'];

/** 新建分组的名字；只用于测试，不依赖界面语言。 */
const GROUP_NAME = 'E2E TV';

/** 设置弹层（portal 到 body，不在 surface 里）。 */
function dialogOf(page: Page): Locator {
  return page.getByTestId('table-settings');
}

/** 打开设置；已经开着就复用。 */
async function openSettings(page: Page): Promise<Locator> {
  const dialog = dialogOf(page);
  if (!(await dialog.isVisible().catch(() => false))) {
    await page.getByTestId('table-settings-button').last().click();
    await expect(dialog).toBeVisible({ timeout: 15_000 });
  }
  return dialog;
}

/** 打开设置并切到某个分区。 */
async function openPane(
  page: Page,
  pane: 'columns' | 'appearance' | 'hotbar' | 'watchlists',
): Promise<Locator> {
  const dialog = await openSettings(page);
  await dialog.getByTestId(`settings-tab-${pane}`).click();
  await expect(dialog.getByTestId(`settings-pane-${pane}`)).toBeVisible();
  return dialog;
}

/** 关掉设置（没开就什么也不做）。 */
async function closeSettings(page: Page): Promise<void> {
  const dialog = dialogOf(page);
  if (!(await dialog.isVisible().catch(() => false))) return;
  await dialog.getByTestId('settings-close').click();
  await expect(dialog).toBeHidden();
}

/** 某个布尔呈现开关的 input。 */
function toggle(dialog: Locator, key: string): Locator {
  return dialog.getByTestId(`settings-toggle-${key}`).locator('input[type="checkbox"]');
}

/** 工具栏上的键顺序（data-hotbar-key 是顺序表的 DOM 投影）。 */
async function toolbarKeys(page: Page): Promise<string[]> {
  return page.getByTestId('watchlist-toolbar').first().locator('[data-hotbar-key]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-hotbar-key') ?? ''));
}

/** 设置「表格中」列表的列 id 顺序。 */
async function columnRowIds(page: Page): Promise<string[]> {
  return dialogOf(page).locator('.dsh-invest-watchlist-settings-column.is-draggable')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-column-id') ?? ''));
}

/** 表头列 id 顺序。 */
async function headerIds(page: Page): Promise<string[]> {
  return page.locator('thead th[data-column-id]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-column-id') ?? ''));
}

/** 设置里分组行的 id 顺序（= 显示顺序）。 */
async function groupRowIds(page: Page): Promise<string[]> {
  return dialogOf(page).locator('.dsh-invest-watchlist-settings-watchlist')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-group-id') ?? ''));
}

/** 读本地面板偏好（`table-prefs.ts` 的存储键）。 */
async function tablePrefs(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(() => {
    try {
      return JSON.parse(localStorage.getItem('dsh-invest-watchlist:table-prefs') ?? '{}') as
        Record<string, unknown>;
    } catch {
      return {};
    }
  });
}

test.describe('US-10 表格设置与自选分组', () => {
  test.beforeEach(async ({ page }) => {
    await openWatchlist(page);
    await resetWatchlist(page);
  });

  test('四个分区都真的改变表格、工具栏与分组', async ({ page }) => {
    test.setTimeout(180_000);
    await addSymbol(page, 'BTCUSDT');
    await addSymbol(page, 'ETHUSDT');

    const panel = surface(page);
    const grid = page.getByTestId('watchlist-grid');

    /* ── 列：分组、可拖列宽、显隐与排序 ─────────────────────────── */
    let dialog = await openPane(page, 'columns');
    await dialog.screenshot({ path: `${SHOTS}/settings-columns-final.png` });

    // 「添加列」按 Symbol / Price / Volume / Trend / Status 分组（小标题被样式转大写）。
    const addGroupTitles = (await dialog
      .locator('.dsh-invest-watchlist-settings-column-group h5').allInnerTexts()).join('|');
    expect(addGroupTitles).toMatch(/symbol|代码/i);
    expect(addGroupTitles).toMatch(/price|价格/i);
    expect(addGroupTitles).toMatch(/volume|成交量/i);
    expect(addGroupTitles).toMatch(/trend|走势/i);
    expect(addGroupTitles).toMatch(/status|状态/i);

    // 可拖动列宽：默认开，Grid 真的画了 resizer；关掉后 resizer 消失。
    const resizable = toggle(dialog, 'resizable');
    await expect(resizable).toBeChecked();
    const resizers = page.locator('[data-testid="watchlist-grid"] .hcg-column-resizer');
    await expect(resizers.first()).toBeAttached({ timeout: 15_000 });
    await resizable.click();
    await expect(resizers).toHaveCount(0, { timeout: 15_000 });
    await resizable.click();
    await expect(resizers.first()).toBeAttached({ timeout: 15_000 });

    // 换手列默认隐藏：勾上后表头出现，取消后消失。
    const turnoverId = 'dsh-invest-watchlist:turnover';
    const turnoverToggle = dialog
      .locator(`.dsh-invest-watchlist-settings-column.is-add[data-column-id="${turnoverId}"] input`)
      .first();
    await expect(turnoverToggle).not.toBeChecked();
    await turnoverToggle.click();
    await expect(turnoverToggle).toBeChecked();
    const turnoverHeader = page.locator(`thead th[data-column-id="${turnoverId}"]`);
    await expect(turnoverHeader).toHaveCount(1, { timeout: 15_000 });
    await expect(turnoverHeader).toContainText(/Turnover|换手/);
    await turnoverToggle.click();
    await expect(turnoverToggle).not.toBeChecked();
    await expect(turnoverHeader).toHaveCount(0, { timeout: 15_000 });

    // Alt+↑ 把「走势」挪到「24H」前面：设置列表与真实表头都要跟着换。
    const sparkId = 'dsh-invest-watchlist:spark';
    const pctId = 'dsh-invest-watchlist:pct';
    const beforeColumns = await columnRowIds(page);
    expect(beforeColumns.indexOf(sparkId)).toBeGreaterThan(beforeColumns.indexOf(pctId));
    const beforeHeaders = await headerIds(page);
    expect(beforeHeaders).toContain(sparkId);
    expect(beforeHeaders).toContain(pctId);
    expect(beforeHeaders.indexOf(sparkId)).toBeGreaterThan(beforeHeaders.indexOf(pctId));

    await dialog.locator(`.dsh-invest-watchlist-settings-column.is-draggable[data-column-id="${sparkId}"]`).focus();
    await page.keyboard.press('Alt+ArrowUp');
    await expect.poll(async () => {
      const ids = await columnRowIds(page);
      return ids.indexOf(sparkId) < ids.indexOf(pctId);
    }).toBe(true);
    const afterHeaders = await headerIds(page);
    expect(afterHeaders.indexOf(sparkId)).toBeLessThan(afterHeaders.indexOf(pctId));

    /* ── 外观：图标、全名、详情、配色 ───────────────────────────── */
    dialog = await openPane(page, 'appearance');
    await dialog.screenshot({ path: `${SHOTS}/settings-appearance-final.png` });

    // 单色图标作用到 surface 根，而不是只亮一下分段按钮。
    await dialog.getByTestId('settings-icon-monochrome').click();
    await expect(dialog.getByTestId('settings-icon-monochrome')).toHaveClass(/is-active/);
    await expect(panel).toHaveClass(/is-monochrome-icons/);

    // 全名：本地偏好真的落盘。行情源的 name 与 ticker 相同（BTCUSDT），
    // 没有「长名字」可显示，所以这里按约定断言控件与持久化；有名字时断言代码行。
    const fullNames = toggle(dialog, 'fullNames');
    await expect(fullNames).not.toBeChecked();
    await fullNames.click();
    await expect(fullNames).toBeChecked();
    expect((await tablePrefs(page))['fullNames']).toBe(true);
    const namedRows = panel.locator('.dsh-invest-watchlist-symbol[title]');
    if (await namedRows.count() > 0) {
      const longName = await namedRows.first().getAttribute('title');
      expect(longName).toBeTruthy();
      await expect(panel.locator('.dsh-invest-watchlist-code').first()).toContainText(longName as string);
    }

    // Symbol 面板：默认显示「选中一行看详情」的提示，关掉后提示消失。
    const symbolPanel = toggle(dialog, 'symbolPanel');
    await expect(symbolPanel).toBeChecked();
    await expect(panel.getByTestId('detail-hint')).toBeVisible();
    await symbolPanel.click();
    await expect(panel.getByTestId('detail-hint')).toHaveCount(0);
    await symbolPanel.click();
    await expect(panel.getByTestId('detail-hint')).toBeVisible();

    // 四个配色开关都在；K 线配色落到表根类；现货没有资金费率时开关禁用并有注解。
    for (const key of ['colorBySign', 'colorStrength', 'redNegativeFunding', 'candleColors']) {
      await expect(dialog.getByTestId(`settings-toggle-${key}`)).toBeAttached();
    }
    await expect(toggle(dialog, 'colorBySign')).toBeChecked();
    const candleColors = toggle(dialog, 'candleColors');
    await candleColors.click();
    await expect(grid).toHaveClass(/is-candle-colors/, { timeout: 15_000 });
    await candleColors.click();
    await expect(grid).not.toHaveClass(/is-candle-colors/, { timeout: 15_000 });

    await expect(toggle(dialog, 'redNegativeFunding')).toBeDisabled();
    await expect(dialog.getByTestId('settings-note-redNegativeFunding'))
      .toContainText(/Requires a provider|需要数据源/);

    /* ── 工具栏：预览、排序、真实工具栏顺序、复位 ───────────────── */
    dialog = await openPane(page, 'hotbar');
    await dialog.screenshot({ path: `${SHOTS}/settings-hotbar-final.png` });
    await expect(dialog.getByTestId('hotbar-preview')).toBeVisible();
    await expect(dialog.locator('.dsh-invest-watchlist-settings-hotbar-row[data-hotbar-key="rowmode"]'))
      .toBeVisible();
    expect(await dialog.getByTestId('hotbar-preview').locator('[data-hotbar-key]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-hotbar-key'))))
      .toEqual(DEFAULT_HOTBAR);

    // Alt+↑ 把「更多」提到「列」前面，关掉弹层看真实工具栏。
    await dialog.locator('.dsh-invest-watchlist-settings-hotbar-row[data-hotbar-key="more"]').focus();
    await page.keyboard.press('Alt+ArrowUp');
    await expect.poll(async () => (await dialog
      .getByTestId('hotbar-preview').locator('[data-hotbar-key]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-hotbar-key')))))
      .toEqual(['group', 'search', 'filter', 'rowmode', 'more', 'columns']);
    await closeSettings(page);
    expect(await toolbarKeys(page)).toEqual(['group', 'search', 'filter', 'rowmode', 'more', 'columns']);

    // 复位：预览与真实工具栏一起回到默认顺序。
    dialog = await openPane(page, 'hotbar');
    await dialog.getByTestId('settings-reset-hotbar').click();
    await expect.poll(async () => toolbarKeys(page)).toEqual(DEFAULT_HOTBAR);
    await expect.poll(async () => (await dialog
      .getByTestId('hotbar-preview').locator('[data-hotbar-key]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-hotbar-key')))))
      .toEqual(DEFAULT_HOTBAR);

    /* ── 自选分组：新建、导入、首先打开、排序 ─────────────────── */
    dialog = await openPane(page, 'watchlists');
    await dialog.screenshot({ path: `${SHOTS}/settings-watchlists-final.png` });

    // 用现有表单新建分组。
    await dialog.getByTestId('settings-new-group-name').fill(GROUP_NAME);
    await dialog.getByTestId('settings-create-group').click();
    const groupRow = dialog.locator('.dsh-invest-watchlist-settings-watchlist')
      .filter({ hasText: GROUP_NAME });
    await expect(groupRow).toHaveCount(1, { timeout: 15_000 });
    const groupId = await groupRow.getAttribute('data-group-id');
    expect(groupId).toBeTruthy();

    // 选中新分组，后续导入落到它里面（导入写当前分组）。
    await closeSettings(page);
    await panel.getByTestId('group-select').click();
    const groupItem = page.locator(`.dsh-invest-watchlist-group-menu-item[data-group-id="${groupId}"]`);
    await expect(groupItem).toBeVisible();
    await groupItem.click();
    await expect(panel.getByTestId('group-select')).toContainText(GROUP_NAME);
    await expect(page.locator('tbody tr')).toHaveCount(0);

    // 走 Playwright 的文件选择器导入 TradingView 纯文本：2 只可报价、1 只跳过。
    dialog = await openPane(page, 'watchlists');
    const chooserPromise = page.waitForEvent('filechooser');
    await dialog.getByTestId('settings-import-tradingview').click();
    const chooser = await chooserPromise;
    await chooser.setFiles({
      name: 'tradingview-watchlist.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('BINANCE:SOLUSDT\nBINANCE:XRPUSDT\nNASDAQ:AAPL\n', 'utf8'),
    });
    // 一条断言覆盖两个计数，避免提示 3 秒后自动消失时读第二次读空。
    await expect(page.locator('.dsh-invest-watchlist-toast')).toHaveText(
      /(2 added|新增 2 个).*(1 lines skipped|跳过 1 行)/,
      { timeout: 20_000 },
    );
    await expect(rowOf(page, 'SOLUSDT')).toBeVisible({ timeout: 20_000 });
    await expect(rowOf(page, 'XRPUSDT')).toBeVisible({ timeout: 20_000 });
    await expect(rowOf(page, 'AAPL')).toHaveCount(0);
    await expect(page.locator('tbody tr')).toHaveCount(2, { timeout: 20_000 });

    // 「首先打开」指向新分组，并真的落进本地偏好。
    await dialog.getByTestId('settings-open-group').selectOption(groupId as string);
    await expect(dialog.getByTestId('settings-open-group')).toHaveValue(groupId as string);
    expect((await tablePrefs(page))['openGroupId']).toBe(groupId);

    // 重新打开页面：仍然先选中这个分组，表里还是导入的那两只。
    await openWatchlist(page);
    const reopened = surface(page);
    await expect(reopened.getByTestId('group-select')).toContainText(GROUP_NAME, { timeout: 20_000 });
    await expect(page.locator('tbody tr')).toHaveCount(2, { timeout: 20_000 });
    await expect(rowOf(page, 'SOLUSDT')).toBeVisible();
    await expect(rowOf(page, 'XRPUSDT')).toBeVisible();

    // 分组排序：Alt+↑ 把新分组挪到最前，列表顺序真的变了。
    dialog = await openPane(page, 'watchlists');
    const orderBefore = await groupRowIds(page);
    expect(orderBefore.indexOf(groupId as string)).toBeGreaterThan(0);
    await dialog.locator(`.dsh-invest-watchlist-settings-watchlist[data-group-id="${groupId}"]`).focus();
    await page.keyboard.press('Alt+ArrowUp');
    await expect.poll(async () => (await groupRowIds(page)).indexOf(groupId as string)).toBe(0);
    const orderAfter = await groupRowIds(page);
    expect(orderAfter).not.toEqual(orderBefore);
    expect(orderAfter[0]).toBe(groupId);

    /* ── 收尾：整页截图 ─────────────────────────────────────────── */
    await closeSettings(page);
    await expect(panel).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/settings-final.png`, fullPage: true });
  });
});
