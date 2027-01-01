/**
 * 图表标签页的跨套件点击动作（support）。
 *
 * 复用交易故事里的「打开图表」：两个故事面对的是同一个右侧栏、同一份恢复逻辑，
 * 各写一份只会让其中一份先烂掉。这里只补标签条自己的定位器。
 *
 * @module e2e/support/chart
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, type Locator, type Page, type Response } from '@playwright/test';
import { dismissStartupGates } from './gates.ts';
import { openChart, revealRailNav } from './trading.ts';
import { upstreamEvidence } from './upstream.ts';

export { revealRailNav };

export { dismissStartupGates };

/** 搜索面板在出结果前被关闭；图表初始化完成时控制器重挂会销毁它。 */
export class SymbolSearchClosed extends Error {
  constructor() {
    super('标的搜索对话框在出结果前被关闭');
    this.name = 'SymbolSearchClosed';
  }
}

/**
 * 打开图表顶栏的标的搜索（自选插件的搜索面板，不是 Vela 自带的旧 picker）。
 * @param page - 页面。
 * @returns 搜索对话框。
 */
export async function openChartSymbolSearch(page: Page): Promise<Locator> {
  await page.locator('.vela-widget-symbol').first().click();
  const dialog = page.locator('.dsh-invest-watchlist-adddialog');
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  return dialog;
}

/**
 * 用图表顶栏的搜索面板选一只标的。
 *
 * 搜索结果按「一个代码对应多个 venue」分组展示，点的是右侧的具体 venue 行；
 * `ticker` 是源侧 ticker（如 `BTC/USDT`），`venues` 是允许的 venue id 前缀集合。
 * @param page - 页面。
 * @param options - 检索词、源侧 ticker 与允许的 venue。
 */
export async function pickChartSymbol(
  page: Page,
  options: { readonly query: string; readonly ticker: string; readonly venues?: readonly string[] },
): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    const dialog = await openChartSymbolSearch(page);
    const input = dialog.getByTestId('batch-input');
    await expect(input).toBeVisible({ timeout: 15_000 });
    await input.fill(options.query);
    try {
      const target = await findChartSymbolVenue(dialog, options.ticker, options.venues);
      await target.click();
      await expect(dialog).toBeHidden({ timeout: 15_000 });
      return;
    } catch (error) {
      // 面板被页面重渲染关掉就重开一次；其它失败（目录没这行）照常抛。
      if (attempt >= 1 || !(error instanceof SymbolSearchClosed)) throw error;
    }
  }
}

/**
 * 在已打开的标的搜索对话框里找目标 venue 行。
 * @param dialog - 搜索对话框。
 * @param ticker - 源侧 ticker。
 * @param venues - 允许的 venue id；缺省取第一条匹配的。
 * @returns 该 venue 行。
 */
export async function findChartSymbolVenue(
  dialog: Locator,
  ticker: string,
  venues?: readonly string[],
): Promise<Locator> {
  const page = dialog.page();
  const rows = dialog.locator('.dsh-invest-watchlist-add-venue[data-instrument-id]');
  // 目录首次索引/代理慢时 60s 不够；调用方的目录故事本来就是慢慢等。
  const deadline = Date.now() + 180_000;
  let target: Locator | undefined;
  while (Date.now() < deadline && target === undefined) {
    // 图表初始化完成会把搜索面一起销毁；别对着已消失的面板等满 30s。
    if (!await dialog.isVisible().catch(() => false)) throw new SymbolSearchClosed();
    /*
     * 不能直接在可能为空的 rows 上 evaluateAll：Playwright 会等到有元素才求值，
     * 搜索还没回行时会一直等到整个用例超时。dialog 本身一定在，用它一次性查子节点；
     * 索引取回后再核对一次属性，避免列表刚重建时点到别的行。
     */
    const ids = await dialog.evaluate((element) => [...element.querySelectorAll('.dsh-invest-watchlist-add-venue[data-instrument-id]')]
      .map((node) => node.getAttribute('data-instrument-id') ?? ''), undefined, { timeout: 2_000 }).catch(() => []);
    for (let index = 0; index < ids.length; index += 1) {
      const parts = (ids[index] ?? '').split('\u0000');
      const venue = parts[0] ?? '';
      const rowTicker = parts[parts.length - 1] ?? '';
      if (rowTicker !== ticker) continue;
      if (venues !== undefined && !venues.includes(venue)) continue;
      const row = rows.nth(index);
      const current = await row.getAttribute('data-instrument-id', { timeout: 1_000 }).catch(() => null);
      if (current !== ids[index]) continue;
      if (await row.isVisible().catch(() => false)) {
        target = row;
        break;
      }
    }
    if (target === undefined) await page.waitForTimeout(500);
  }
  if (target === undefined) {
    throw new Error(`标的搜索里没有 ${ticker}${venues === undefined ? '' : `（venue: ${venues.join(', ')}）`}`);
  }
  return target;
}

/**
 * 这条 URL 是不是一次 K 线读取。
 *
 * 图表常规时段走 `/router/history`，扩展时段/未映射周期仍走 `/data/:venue/bars`；
 * e2e 不应该再只认后者。
 * @param url - 响应/请求 URL。
 * @returns 是 K 线路径时为 true。
 */
export function isBarsUrl(url: string): boolean {
  return /\/dsh-invest\/(?:router\/history|data\/[^/]+\/bars)(?:[?#]|$)/u.test(url);
}

/**
 * 收起导航悬停浮层。
 *
 * 点一级导航后指针留在导航项上，图表快速切换浮层会继续展开并盖住页面；
 * 后续点面板里的控件会被它拦截，而故事还没做好切走的动作。Escape 只收起
 * 浮层，不触发 mouseenter，所以不会立刻重新打开。
 */
export async function dismissNavPopover(page: Page): Promise<void> {
  const popover = page.locator('.dsh-invest-nav-popover');
  if (!(await popover.isVisible().catch(() => false))) return;
  await page.keyboard.press('Escape');
  await expect(popover).toBeHidden({ timeout: 5_000 });
}

export async function openChartTabs(page: Page): Promise<Locator> {
  /*
   * 宿主偶尔会把已注册的 tab 渲染成「Nothing here can view this kind of content」
   * （一次性加载失败）。刷新一次能自愈，所以这里最多重试一次；仍失败就把原错误抛出去。
   */
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await openChart(page);
    } catch {
      /* 落到下面的兜底：DSH 恢复到了策略页/其它 tab 时，openChart 找不到「投资」指南入口 */
    }
    await dismissStartupGates(page);
    const strip = page.locator('.dsh-invest-chart-tabs');
    if (await strip.isVisible().catch(() => false)) {
      await dismissNavPopover(page);
      return strip;
    }
    if (attempt === 0 && await page.getByText(/Nothing here can view this kind of content/).count() > 0) {
      await page.reload({ waitUntil: 'domcontentloaded' });
      continue;
    }
    // 已在图表/策略 tab 之间恢复时，指南入口不存在；直接点右侧栏的「投资」tab。
    const investTab = page.getByRole('tab', { name: /^(投资|Invest)(\s|$)/ }).first();
    if (await investTab.count()) await investTab.click().catch(() => {});
    await expect(strip).toBeVisible({ timeout: 20_000 });
    await dismissNavPopover(page);
    return strip;
  }
  const strip = page.locator('.dsh-invest-chart-tabs');
  await expect(strip).toBeVisible({ timeout: 20_000 });
  await dismissNavPopover(page);
  return strip;
}

/** 标签条上「打开着的」tab。 */
export function tabs(page: Page): Locator {
  return page.locator('.dsh-invest-chart-tabs [role="tab"]');
}

/**
 * 打开一张落盘好的图并让它成为当前标签。
 *
 * tablist 按 agent session 分桶；测试在磁盘上种 chart.json 时拿不到页面那串
 * session id，不能写死 `index.json` 的 open —— 那样会清掉别的会话的桶，新会话
 * 也只能得到「全部打开」的默认顺序。这里从「我的全部布局」里真正打开它。
 * @param page - 页面。
 * @param slug - 已写盘的图表目录名。
 */
export async function selectChartSlug(page: Page, slug: string): Promise<void> {
  await openChartTabs(page);
  const tab = page.locator(`.dsh-invest-chart-tabs [role="tab"][data-slug="${slug}"]`);
  if (await tab.count() === 0) {
    const dialog = await openAllLayouts(page);
    await layoutRowAction(page, dialog, slug, /打开|Open/);
  } else if (await tab.getAttribute('aria-selected') !== 'true') {
    await tab.click();
  }
  await expect(tab).toHaveAttribute('aria-selected', 'true', { timeout: 20_000 });
}

/** 选中图表并等到首屏历史就绪。 */
export async function openChartSlug(page: Page, slug: string): Promise<void> {
  await selectChartSlug(page, slug);
  // 标签已选中不代表新图的文档已经读完：等新 ChartPage（按 slug 定身份）真正 ready。
  // mirror 套件装在 npm 上的旧版本还没有 data-chart-slug，退回旧的全局 root 判据。
  const slugged = page.locator('.dsh-invest-chart-root[data-chart-slug]');
  const root = await slugged.count() > 0
    ? page.locator(`.dsh-invest-chart-root[data-chart-slug="${slug}"]`)
    : page.locator('.dsh-invest-chart-root');
  await expect(root).toHaveCount(1, { timeout: 60_000 });
  await expect(root).toHaveAttribute('data-chart-state', 'ready', { timeout: 60_000 });
  await dismissNavPopover(page);
}

/**
 * 打开图表并等到首屏 ready；首屏取数被上游拒绝时返回受限证据，其余失败照常抛错。
 *
 * 图表的行情走浏览器里的 `/dsh-invest/router/history`；监听要装在打开之前，
 * 因为响应可能先于 `data-chart-state` 变成 unavailable 落地。
 *
 * @param page - 页面。
 * @param slug - 已写盘的图表目录名。
 * @returns 已验证的上游受限证据；undefined 表示图表 ready。
 */
export async function openChartSlugOrUpstream(page: Page, slug: string): Promise<string | undefined> {
  const failures: string[] = [];
  const onResponse = (response: Response): void => {
    if (!response.url().includes('/dsh-invest/router/history')) return;
    const status = response.status();
    if (status !== 429 && status !== 502) return;
    void response.json().then((body: { code?: string; message?: string }) => {
      const message = body.message?.trim() ?? '';
      const proof = upstreamEvidence(message);
      if (proof !== undefined) failures.push(`${String(status)} ${body.code ?? 'missing'} ${proof}`);
    }).catch(() => undefined);
  };
  page.on('response', onResponse);
  try {
    await selectChartSlug(page, slug);
    const slugged = page.locator('.dsh-invest-chart-root[data-chart-slug]');
    const root = await slugged.count() > 0
      ? page.locator(`.dsh-invest-chart-root[data-chart-slug="${slug}"]`)
      : page.locator('.dsh-invest-chart-root');
    await expect(root).toHaveCount(1, { timeout: 60_000 });
    const deadline = Date.now() + 60_000;
    let state = '';
    while (Date.now() < deadline) {
      state = (await root.getAttribute('data-chart-state')) ?? '';
      if (state === 'ready') break;
      if (state === 'unavailable' && failures.length > 0) break;
      await page.waitForTimeout(250);
    }
    await dismissNavPopover(page);
    if (state === 'ready') return undefined;
    if (state === 'unavailable' && failures.length > 0) {
      // 受限时产品必须给可重试的空态，不能只是空白画布。
      await expect(root.getByRole('button', { name: /重试|Retry/i }).first()).toBeVisible({ timeout: 10_000 });
      return failures[0];
    }
    throw new Error(`图表未就绪 data-chart-state=${state || 'missing'}`);
  } finally {
    page.off('response', onResponse);
  }
}

/**
 * 打开顶栏标的搜索并切到 Predictions。源清单在图表首帧之后才到齐时，
 * 第一次打开可能还没有这个 tab；关掉重开让面板重新读一次 `/sources`。
 */
export async function openPredictionSearch(page: Page): Promise<Locator> {
  const symbolButton = page.locator('.vela-widget-symbol').first();
  await expect(symbolButton).toBeVisible({ timeout: 20_000 });
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await symbolButton.click();
    const dialog = page.getByTestId('batch-dialog');
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    const tab = dialog.getByRole('button', { name: /预测|Predict/i }).first();
    if (await tab.waitFor({ state: 'visible', timeout: 5_000 }).then(() => true, () => false)) {
      await tab.click();
      return dialog;
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden({ timeout: 10_000 });
    await page.waitForTimeout(500);
  }
  throw new Error('标的搜索里没有 Predictions 标签：/sources 没有就绪');
}

/**
 * 种一张干净的 Binance 图，默认 BTC/USDT 现货。
 *
 * Pine 测试要一个「一定能取到 K 线」的标的面；前面的故事可能把当前标签换成了
 * 预测市场/分时/别的 venue，默认脚本在那个标的上验证会被判错。此文件每次覆盖，
 * 连 workspace（Pine 面板的脚本与历史）一起回到干净的初始状态。
 * @param slug - 图表目录名。
 * @param ticker - Binance 现货或合约的规范交易对。
 * @param timeframe - Vela 周期。
 * @param market - 对应的市场键，例如 linear-usdt。
 */
export async function seedPlainChart(slug: string, ticker = 'BTC/USDT', timeframe = '60', market = 'spot'): Promise<void> {
  const root = process.env.DSH_E2E_WORKSPACE;
  if (root === undefined || root === '') throw new Error('DSH_E2E_WORKSPACE 未设置');
  const charts = join(root, '.dsh', 'invest', 'charts');
  const instrument = { venue: 'binance', market, ticker };
  const document = {
    schemaVersion: 2,
    revision: 0,
    instrument,
    timeframe,
    view: { from: 0, to: 0 },
    studies: [],
    drawings: [],
    reports: [],
    name: 'Pine E2E',
    workspaceInstruments: { c1: instrument },
    workspace: {
      version: 1,
      layout: '1',
      timezone: 'Asia/Shanghai',
      sync: {},
      charts: [{
        id: 'c1',
        symbol: 'binance:' + market + ':' + ticker,
        provider: 'binance',
        timeframe,
        priceStyle: 'candles',
        bars: 300,
        watermark: true,
        replayWatermark: true,
        indicatorTitles: true,
        indicatorValues: true,
        statuslineParts: { logo: true, name: true, market: true, ohlc: true, change: true },
        drawings: { version: 1, drawings: [] },
        indicators: { manifest: [], natives: [] },
      }],
      activeCellId: 'c1',
      timeframeFavorites: ['15', '60', '240', 'D', 'W'],
      panels: { open: '' },
    },
  };
  await mkdir(join(charts, slug), { recursive: true });
  await writeFile(join(charts, slug, 'chart.json'), JSON.stringify(document, null, 2));
}

/** 打开布局菜单（标签条最左的触发器）。 */
export async function openMenu(page: Page): Promise<Locator> {
  await page.locator('.dsh-invest-chart-tabs-menu').click();
  const menu = page.locator('.dsh-invest-workspace-popover');
  await expect(menu).toBeVisible({ timeout: 10_000 });
  return menu;
}

/** 布局菜单 →「我的布局」→ 管理弹窗。 */
export async function openAllLayouts(page: Page): Promise<Locator> {
  const menu = await openMenu(page);
  await menu.locator('[data-role="all"]').click();
  const dialog = page.locator('.dsh-invest-layouts');
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  return dialog;
}

/**
 * 在「我的布局」弹窗里点某一行行尾 `…` 菜单里的一项。
 *
 * 菜单由宿主 `Menu` portal 到 `document.body`，所以 locator 必须从 `page` 取，
 * 不能从 `dialog` 里找。
 */
export async function layoutRowAction(
  page: Page,
  dialog: Locator,
  slug: string,
  label: RegExp,
): Promise<void> {
  const row = dialog.locator(`.dsh-invest-all-charts-row[data-slug="${slug}"]`);
  await expect(row).toBeVisible({ timeout: 10_000 });
  await row.locator('.dsh-invest-layouts-more').click();
  await page.getByRole('menuitem', { name: label }).click();
}
