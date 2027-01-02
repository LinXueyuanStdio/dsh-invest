/**
 * 用户故事：打开「世界」，看一颗由 World Bank 指标着色的地球，悬停联动国家，
 * 进入国家档案，换议题与着色方式，并和其他国家并排比较。
 */
import { routeDataset } from '../../support/dataset-fixture.ts';
import { worldPayload } from '../../../apps/dsh-invest-app-world/tests/client/helpers/world-payloads.ts';
import { expect, test, type Page } from '@playwright/test';
import { investPluginEntry } from '../../support/plugin-navigation.ts';
import { appUrl, clickThroughGates, passModalGates, suppressOnboarding } from '../../support/trading.ts';
import { upstreamEvidence } from '../../support/upstream.ts';
import {
  canvasChecksum,
  openWorld,
  selectWorldCountry,
  waitForWorldData,
  waitForWorldTour,
  worldRoot,
} from '../../support/world.ts';

// 自动轮播可能在启动遮罩消失前已进入汇率或股指场景。先暂停并回到世界概览。
async function pauseAtOverview(page: Page) {
  const root = await openWorld(page);
  const tour = root.getByTestId('world-tour');
  await expect(tour).toBeVisible();
  if (await tour.getAttribute('data-playing') === 'true') await root.getByTestId('world-tour-toggle').click();
  await expect(tour).toHaveAttribute('data-playing', 'false');
  const prev = root.getByTestId('world-tour-prev');
  while (await prev.isEnabled()) await prev.click();
  await expect(tour).toHaveAttribute('data-scene', 'world-gdp');
  return root;
}

async function mockIndicators(page: Page) {
  const mocked = new Set<string>();
  await routeDataset(page, (id, params) => {
    if (id !== 'world:indicator' && id !== 'world:snapshot') return undefined;
    mocked.add(id);
    return worldPayload(id, params);
  });
  return mocked;
}

interface MuxFrame {
  readonly ch?: string;
  readonly kind?: string;
  readonly id?: string | number;
  readonly code?: string;
  readonly message?: string;
  readonly key?: { readonly scene?: boolean; readonly dataset?: string };
}

function parseFrame(payload: unknown): MuxFrame | undefined {
  let text: string;
  if (typeof payload === 'string') text = payload;
  else if (ArrayBuffer.isView(payload)) text = new TextDecoder().decode(payload as unknown as Uint8Array);
  else if (payload instanceof ArrayBuffer) text = new TextDecoder().decode(new Uint8Array(payload));
  else return undefined;
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null ? parsed as MuxFrame : undefined;
  } catch {
    return undefined;
  }
}

/** 记录页面对 world:fx 的订阅错误帧（宿主把数据源失败分类在 code 上）。 */
function watchWorldFx(page: Page) {
  const errors: { readonly code: string; readonly message: string }[] = [];
  page.on('websocket', (socket) => {
    const ids = new Set<string>();
    socket.on('framesent', ({ payload }) => {
      const frame = parseFrame(payload);
      if (frame?.ch === 'sub' && frame.kind === 'dataset' && frame.id !== undefined
        && frame.key?.scene === true && frame.key.dataset === 'world:fx') ids.add(String(frame.id));
    });
    socket.on('framereceived', ({ payload }) => {
      const frame = parseFrame(payload);
      if (frame?.ch === 'err' && frame.id !== undefined && ids.has(String(frame.id))
        && typeof frame.message === 'string') {
        errors.push({ code: String(frame.code ?? ''), message: frame.message });
      }
    });
  });
  return {
    restriction(): string | undefined {
      for (const one of errors) {
        if (!['upstream-error', 'rate-limited', 'timeout'].includes(one.code)) continue;
        const proof = upstreamEvidence(one.message);
        if (proof !== undefined) return `${one.code}(${proof}): ${one.message}`;
      }
      return undefined;
    },
  };
}

test.describe('US-41 世界：一颗可探索的发展地球', () => {
  test('真实 World Bank 横截面和全球趋势出数，上游受限时展示可重试状态', async ({ page }, testInfo) => {
    test.setTimeout(210_000);
    const root = await pauseAtOverview(page);
    await root.getByTestId('world-tour-open').click();
    await expect(root).toHaveAttribute('data-panel-kind', 'data');
    for (const [section, content] of [
      ['world-overview', 'world-overview-stats'],
      ['world-pulse', 'world-pulse-NY.GDP.MKTP.CD'],
    ] as const) {
      const panel = root.getByTestId(section);
      const data = panel.getByTestId(content);
      const alert = panel.getByRole('alert');
      await expect(data.or(alert)).toBeVisible({ timeout: 45_000 });
      if (await alert.isVisible()) {
        const retry = alert.getByRole('button', { name: /Retry|重试/ });
        await expect(retry).toBeEnabled();
        await retry.click();
        await expect(data.or(alert)).toBeVisible({ timeout: 45_000 });
        if (await alert.isVisible()) {
          await expect(retry).toBeEnabled();
          // 缺 provider、参数错误、连接断开等必须报错，不能凭 Retry 按钮就算通过。
          const code = await root.getAttribute(`data-${section}-error`);
          expect(code).toMatch(/^(rate-limited|upstream-error|timeout)$/);
          testInfo.annotations.push({ type: 'upstream', description: `${section} ${code}: ${await alert.innerText()}` });
          continue;
        }
      }
      await expect(data).toContainText(/\d/);
    }
  });

  test('世界导览自动切换，暂停后保持当前场景', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await mockIndicators(page);
    await openWorld(page);
    const root = worldRoot(page);
    const tour = root.getByTestId('world-tour');
    await expect(tour).toBeVisible({ timeout: 20_000 });
    await expect(root).toHaveAttribute('data-tour-active', 'true');
    // 慢机器在宿主启动门消失前可能已经播过第一幕。悬停暂停，沿真实历史回到起点。
    await expect(tour).toHaveAttribute('data-playing', 'true');
    await tour.hover();
    const prev = root.getByTestId('world-tour-prev');
    while (await prev.isEnabled()) await prev.click();
    await expect(tour).toHaveAttribute('data-scene', 'world-gdp');
    await waitForWorldTour(page);
    await expect(tour).toContainText(/全球|World/);

    await page.mouse.move(4, 4);
    await expect(tour).not.toHaveAttribute('data-scene', 'world-gdp', { timeout: 60_000 });
    await tour.hover();
    await expect(root).toHaveAttribute('data-selected-country', /^[A-Z]{3}$/, { timeout: 20_000 });
    await expect(root).not.toHaveAttribute('data-indicator', 'NY.GDP.PCAP.CD');
    await expect(tour).toHaveAttribute('data-loading', 'false', { timeout: 90_000 });
    const nextIndicator = await root.getAttribute('data-indicator');

    await root.getByTestId('world-tour-toggle').click();
    await expect(root.getByTestId('world-tour-toggle')).toHaveAttribute('aria-pressed', 'false');
    const pausedScene = await tour.getAttribute('data-scene');
    await page.waitForTimeout(9_000);
    await expect(tour).toHaveAttribute('data-scene', pausedScene!);
    await expect(root).toHaveAttribute('data-indicator', nextIndicator!);
    await expect(tour).toContainText('∞');
    const body = root.locator('.dsh-invest-world-body');
    expect(await body.evaluate(element => element.scrollTop)).toBe(0);
    await page.screenshot({ path: testInfo.outputPath('world-06-autoplay-paused.png'), fullPage: true });
  });

  test('概览与全屏模式下打开和关闭数据面板', async ({ page }, testInfo) => {
    await mockIndicators(page);
    const root = await pauseAtOverview(page);
    await waitForWorldData(page);
    await expect(root).toHaveAttribute('data-indicator', 'NY.GDP.PCAP.CD');
    await expect(root.getByTestId('world-globe-canvas')).toHaveAttribute('data-globe-rendered', 'true', { timeout: 30_000 });
    await expect(root.getByTestId('world-legend')).toContainText(/World Bank|世界银行/);
    await expect(root.getByTestId('world-pulse-NY.GDP.MKTP.CD')).toContainText(/\d/);
    await expect(root.locator('.dsh-invest-world-rank-row').first()).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('world-01-overview.png'), fullPage: true });

    await expect(root.locator('.dsh-invest-world-header-tools').getByTestId('world-deck-toggle')).toHaveCount(0);
    const dismiss = root.getByTestId('world-side-dismiss');
    await expect(root.getByTestId('world-side').getByTestId('world-side-dismiss')).toBeVisible();
    await dismiss.click();
    await expect(root).toHaveAttribute('data-deck-open', 'false');
    await page.waitForTimeout(400);
    await page.screenshot({ path: testInfo.outputPath('world-01-immersive.png'), fullPage: true });

    const fullscreen = root.getByTestId('world-fullscreen-toggle');
    await expect(fullscreen).toBeEnabled();
    await fullscreen.click();
    await expect(root).toHaveAttribute('data-fullscreen', 'true');
    await page.waitForTimeout(350);
    await page.screenshot({ path: testInfo.outputPath('world-01-fullscreen.png'), fullPage: true });
    await root.getByTestId('world-deck-toggle').click();
    await expect(root).toHaveAttribute('data-deck-open', 'true');
    await page.waitForTimeout(400);
    await page.screenshot({ path: testInfo.outputPath('world-01-fullscreen-data.png'), fullPage: true });
    await dismiss.click();
    await expect(root).toHaveAttribute('data-deck-open', 'false');
    await page.evaluate(async () => { await document.exitFullscreen(); });
    await expect(root).toHaveAttribute('data-fullscreen', 'false');
  });

  test('数据着色、悬停联动、国家档案与对比', async ({ page }, testInfo) => {
    // 这条故事要等 World Bank 画像/趋势的慢读与两次对比轮询，Windows runner 上
    // 曾刚好用满 240s；留出余量，断言本身不变。
    test.setTimeout(420_000);
    const mocked = await mockIndicators(page);
    const root = await pauseAtOverview(page);
    await waitForWorldData(page);
    const dismiss = root.getByTestId('world-side-dismiss');
    await dismiss.click();
    await expect(root).toHaveAttribute('data-deck-open', 'false');
    const canvas = root.getByTestId('world-globe-canvas');
    await expect(canvas).toHaveAttribute('data-globe-rendered', 'true');
    const webgl = await page.evaluate(() => {
      const context = document.createElement('canvas').getContext('webgl2');
      context?.getExtension('WEBGL_lose_context')?.loseContext();
      return context !== null;
    });
    if (webgl) await expect(canvas).toHaveAttribute('data-renderer', 'three');
    const autoRotate = root.getByTestId('world-autorotate');
    await expect(autoRotate).toBeEnabled();
    if ((await autoRotate.getAttribute('aria-pressed')) !== 'true') await autoRotate.click();
    await page.mouse.move(4, 4);
    await page.waitForTimeout(1_000);
    const turning = await canvasChecksum(canvas);
    await expect.poll(async () => canvasChecksum(canvas), {
      timeout: 30_000,
      intervals: [500, 800],
    }).not.toBe(turning);

    // 选国后镜头会飞到中国；先停掉自转，避免等待定位的慢拍把其它国家转到球心。
    await autoRotate.click();
    await expect(autoRotate).toHaveAttribute('aria-pressed', 'false');
    await selectWorldCountry(root, 'China', 'CHN');
    await expect(root.getByTestId('world-dossier')).toContainText(/中国|China/);
    // 让定位动画落定，随后把指针放到球心（中国）—— 这同时暂停自转。
    await page.waitForTimeout(1_200);
    await canvas.scrollIntoViewIfNeeded();
    const box = await canvas.boundingBox();
    if (box === null) throw new Error('globe canvas has no bounding box');
    const hud = await root.locator('.dsh-invest-world-hud').boundingBox();
    const panel = await root.getByTestId('world-side').boundingBox();
    if (!hud || !panel) throw new Error('missing globe framing elements');
    // 在底部面板上方的可视区域中心拾取，验证相机和反投影共同让位。
    const centerY = (hud.y + hud.height + panel.y) / 2;
    expect(centerY).toBeLessThan(box.y + box.height / 2 - 40);
    const tooltip = root.getByTestId('world-hover-card');
    const center = { x: box.x + box.width / 2, y: centerY };
    /*
     * 镜头飞向中国要一段动画。中途就把指针放进去，拾取可能落在海上或别的国家，
     * 而指针不动时不会再触发 picking（自转也会被悬停暂停）。先把指针放进球面暂停
     * 自转；之后每轮只在画面静止（镜头停稳）时轻推一次指针重新拾取，直到指向中国。
     */
    await page.mouse.move(center.x, center.y);
    await expect(async () => {
      const still = await canvasChecksum(canvas);
      await page.waitForTimeout(200);
      expect(await canvasChecksum(canvas), '镜头还在动').toBe(still);
      await page.mouse.move(center.x + 2, center.y + 2);
      await page.mouse.move(center.x, center.y);
      await expect(tooltip).toBeVisible({ timeout: 2_000 });
      await expect(tooltip).toContainText(/中华人民共和国|中国|China/, { timeout: 2_000 });
    }).toPass({ timeout: 30_000, intervals: [300, 500, 800] });
    await expect(root.getByTestId('world-profile-metric-NY.GDP.PCAP.PP.CD')).toContainText(/\$/, { timeout: 90_000 });
    await expect(root.locator('[data-testid^="world-profile-metric-"]')).toHaveCount(12);
    await expect(root.getByTestId('world-profile-metric-SG.GEN.PARL.ZS')).toBeVisible();
    await expect(root.getByTestId('world-selected-trend').locator('svg')).toBeVisible();
    await expect(root.getByTestId('world-dossier').locator('.dsh-invest-world-measure-value')).toContainText(/[\d$]/);

    await expect(tooltip).toContainText(/发展画像|Development profile/);
    // 镜头定位、选择脉冲和地球着色会在悬停后继续收尾。要求连续一秒静止。
    await expect(async () => {
      await expect(tooltip).toBeVisible();
      const paused = await canvasChecksum(canvas);
      await page.waitForTimeout(1_000);
      expect(await canvasChecksum(canvas)).toBe(paused);
    }).toPass({ timeout: 12_000 });
    await page.screenshot({ path: testInfo.outputPath('world-02-china-hover.png'), fullPage: true });
    expect(await root.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    await root.getByTestId('world-dossier').screenshot({ path: testInfo.outputPath('world-02b-dossier.png') });
    await root.getByTestId('world-profile').screenshot({ path: testInfo.outputPath('world-02c-profile.png') });

    const modeToggle = root.getByTestId('world-mode-toggle');
    await modeToggle.click();
    await expect(root).toHaveAttribute('data-mode', 'change');
    await expect(modeToggle).toContainText(/年度变化|Annual change/);
    await expect(root.getByTestId('world-legend')).toContainText(/较上期变化|Change from previous period/);
    await root.getByTestId('world-lens-trigger').click();
    await expect(root.getByTestId('world-lens-menu')).toBeVisible();
    await expect(root).toHaveAttribute('data-deck-open', 'false');
    await page.screenshot({ path: testInfo.outputPath('world-07-lens-menu.png'), fullPage: true });
    await root.getByTestId('world-lens-health').click();
    await expect(root.getByTestId('world-lens-trigger')).toHaveAttribute('aria-expanded', 'false');
    await expect(root).toHaveAttribute('data-indicator', 'SH.DYN.MORT');
    await modeToggle.click();
    await expect(root).toHaveAttribute('data-mode', 'level');
    await expect(modeToggle).toContainText(/水平|Level/);
    await root.getByTestId('world-metric-trigger').click();
    await expect(root.getByTestId('world-metric-menu')).toBeVisible();
    await expect(root.getByTestId('world-metric-SH.DYN.MORT')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('world-08-metric-menu.png'), fullPage: true });
    await page.keyboard.press('Escape');
    await expect(root.getByTestId('world-metric-menu')).toBeHidden();
    await root.getByTestId('world-deck-toggle').click();
    await expect(root).toHaveAttribute('data-deck-open', 'true');

    const compare = root.getByTestId('world-compare-toggle');
    await compare.click();
    await expect(root.getByTestId('world-compare')).toBeVisible();
    await selectWorldCountry(root, 'United States', 'USA');
    await compare.click();
    await expect(root.getByTestId('world-compare')).toContainText(/中国|China/);
    await expect(root.getByTestId('world-compare')).toContainText(/美国|United States/);
    await expect(root.getByTestId('world-compare')).not.toContainText(
      /正在读取对比国家|Reading the comparison countries/,
      { timeout: 90_000 },
    );
    await expect.poll(async () => {
      const text = await root.getByTestId('world-compare-row-NY.GDP.PCAP.PP.CD').textContent();
      return (text ?? '').match(/\$/g)?.length ?? 0;
    }, { timeout: 90_000, intervals: [500, 1_000] }).toBeGreaterThanOrEqual(2);
    expect(mocked).toEqual(new Set(['world:indicator', 'world:snapshot']));
    await page.screenshot({ path: testInfo.outputPath('world-03-compare.png'), fullPage: true });

    const lightBackground = await root.evaluate((element) => getComputedStyle(element).backgroundColor);
    await page.evaluate(() => { document.body.setAttribute('data-ds-dark-theme', ''); });
    await expect.poll(async () => root.evaluate((element) => getComputedStyle(element).backgroundColor))
      .not.toBe(lightBackground);
    await page.waitForTimeout(250);
    await page.screenshot({ path: testInfo.outputPath('world-05-dark-theme.png'), fullPage: true });
    await page.evaluate(() => { document.body.removeAttribute('data-ds-dark-theme'); });

    await dismiss.click();
    await expect(root).toHaveAttribute('data-deck-open', 'false');
    await root.getByTestId('world-table-toggle').click();
    await expect(root).toHaveAttribute('data-deck-open', 'true');
    await expect(root).toHaveAttribute('data-panel-kind', 'table');
    await expect(root.getByTestId('world-table-panel')).toBeVisible();
    await expect(root.getByTestId('world-table-panel')).toContainText(/国家数据表|Country data table/);
    await expect(root.getByTestId('world-table-toggle')).toHaveCount(0);
    await expect(root.getByTestId('world-table-row-USA')).toBeAttached();
    await page.screenshot({ path: testInfo.outputPath('world-09-country-table.png'), fullPage: true });

    const tableRow = root.getByTestId('world-table-row-USA');
    const tableHoverCard = root.getByTestId('world-hover-card');
    /*
     * 悬停预览会被表格滚动清掉再按指针恢复;一次 hover 后可能正好落在清空窗口。
     * 每次都先把指针移开再移回目标行,直到预览国家与行的选中高亮同时立住。
     */
    await expect(async () => {
      await page.mouse.move(4, 4);
      await tableRow.hover();
      await expect(root).toHaveAttribute('data-preview-country', 'USA', { timeout: 3_000 });
      await expect(root.getByTestId('world-table-row-USA')).toHaveClass(/is-active/, { timeout: 3_000 });
      await expect(tableHoverCard).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 60_000, intervals: [500, 1_000] });
    await expect(tableHoverCard).toContainText(/美国|United States/);
    await expect(tableHoverCard).toContainText(/发展画像|Development profile/);
    await page.waitForTimeout(700);
    await page.screenshot({ path: testInfo.outputPath('world-10-table-hover.png'), fullPage: true });
    await page.evaluate(() => { document.body.setAttribute('data-ds-dark-theme', ''); });
    // 整页截图与换主题都会重排，表格预览可能被滚动清理掉；暗色下重新悬停再确认卡片。
    await expect(async () => {
      await page.mouse.move(4, 4);
      await tableRow.hover();
      await expect(tableHoverCard).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 30_000, intervals: [500, 1_000] });
    await page.waitForTimeout(250);
    await expect(tableHoverCard).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('world-11-table-hover-dark.png'), fullPage: true });
    await page.evaluate(() => { document.body.removeAttribute('data-ds-dark-theme'); });
    await page.waitForTimeout(150);

    await tableRow.click();
    await expect(root).toHaveAttribute('data-selected-country', 'USA');
    await expect(root).toHaveAttribute('data-panel-kind', 'data');
    await expect(root.getByTestId('world-dossier')).toBeVisible();
    await expect(root.getByTestId('world-table-panel')).toHaveCount(0);

    await dismiss.click();
    await expect(root).toHaveAttribute('data-deck-open', 'false');
    await page.waitForTimeout(350);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(450);
    await expect(root.getByTestId('world-globe-canvas')).toHaveAttribute('data-globe-rendered', 'true', { timeout: 30_000 });
    expect(await root.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath('world-04-narrow-immersive.png'), fullPage: true });
    await root.getByTestId('world-deck-toggle').click();
    await expect(root).toHaveAttribute('data-deck-open', 'true');
    await page.waitForTimeout(400);
    await page.screenshot({ path: testInfo.outputPath('world-04-narrow-data.png'), fullPage: true });

    await dismiss.click();
    await expect(root).toHaveAttribute('data-deck-open', 'false');
    await root.getByTestId('world-table-toggle').click();
    await expect(root).toHaveAttribute('data-panel-kind', 'table');
    await expect(root.getByTestId('world-table-panel')).toBeVisible();
    expect(await root.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    await page.waitForTimeout(300);
    const firstRow = root.locator('.dsh-invest-world-country-row').first();
    await firstRow.hover();
    await expect(firstRow).toHaveClass(/is-active/);
    await expect(root.getByTestId('world-hover-card')).toBeHidden();
    await page.waitForTimeout(800);
    await page.screenshot({ path: testInfo.outputPath('world-04-narrow-table.png'), fullPage: true });

    const sheet = root.getByTestId('world-side');
    const scroll = sheet.locator('.dsh-invest-world-table-scroll');
    const originalHeight = await sheet.evaluate(element => element.clientHeight);
    await scroll.hover();
    await page.mouse.wheel(0, 130);
    await expect(sheet).toHaveAttribute('data-expanded', 'true');
    await expect.poll(() => sheet.evaluate(element => element.clientHeight)).toBeGreaterThan(originalHeight + 100);
    await root.getByTestId('world-sort-change').click();
    await expect(sheet.locator('th[aria-sort="descending"]')).toContainText(/变化|Change/);
    await sheet.locator('.dsh-invest-world-table-filter [role="tab"]').nth(1).click();
    await expect.poll(() => scroll.evaluate(element => element.scrollTop)).toBe(0);
    expect(await scroll.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    await page.waitForTimeout(350);
    await page.screenshot({ path: testInfo.outputPath('world-12-expanded.png'), fullPage: true });
    await sheet.locator('.dsh-invest-world-panel-tabs [role="tab"]').first().click();
    await expect(root).toHaveAttribute('data-panel-kind', 'data');
    await expect(sheet).toHaveAttribute('data-expanded', 'true');
    await sheet.getByTestId('world-side-expand').click();
    await expect(sheet).toHaveAttribute('data-expanded', 'false');
  });

  test('行情独立加载，窄屏切换汇率、宽屏定位股指', async ({ page }, testInfo) => {
    test.setTimeout(200_000);
    // 必须在首次导航前挂监听：页面打开时 mux WebSocket 就已建立，
    // 之后再挂 page.on('websocket') 收不到这个连接上的订阅与错误帧。
    const fxWatch = watchWorldFx(page);
    const root = await pauseAtOverview(page);
    const sheet = root.getByTestId('world-side');
    const dismiss = sheet.getByTestId('world-side-dismiss');
    const fullscreen = root.getByTestId('world-fullscreen-toggle');
    await page.setViewportSize({ width: 390, height: 844 });
    await root.getByTestId('world-markets-toggle').click();
    await expect(root.getByTestId('world-markets')).toHaveAttribute('data-market', 'indices');
    await expect(root.locator('.dsh-invest-world-market-row').first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: testInfo.outputPath('world-13-indices.png'), fullPage: true });
    await root.getByTestId('world-kind-fx').click();
    const usd = root.getByTestId('world-market-USD');
    let restricted: string | undefined;
    const waitFx = async (timeoutMs: number): Promise<string> => {
      let outcome = '';
      await expect.poll(async () => {
        if (await usd.isVisible().catch(() => false)) { outcome = 'data'; return true; }
        if (fxWatch.restriction() !== undefined) { outcome = 'restricted'; return true; }
        return false;
      }, { timeout: timeoutMs, intervals: [2_500, 5_000] }).toBe(true).catch(() => undefined);
      return outcome;
    }; 
    try {
      // 客户端 25 秒首帧超时会先显示“No fixing available”；此时订阅还在，别再点刷新重启宿主的慢读取。
      const first = await waitFx(90_000);
      if (first === 'restricted') {
        restricted = fxWatch.restriction();
      } else if (first === '') {
        if (await sheet.getByText(/No fixing available|中间价暂不可用/).isVisible()) {
          await sheet.getByRole('button', { name: /Refresh quotes|刷新行情/ }).click();
          if (await waitFx(45_000) === 'restricted') restricted = fxWatch.restriction();
        }
      }
    } catch (error) {
      /*
       * 中间价文件偶尔读不出来:宿主 22s 超时后会让场景报 upstream-error。页面上只显示
       * 「中间价暂不可用」,真正的分类在 mux 的错误帧里;证实是上游限制后按受限结束。
       */
      restricted = fxWatch.restriction();
      if (restricted === undefined) throw error;
    }
    if (restricted !== undefined) {
      testInfo.annotations.push({ type: 'upstream-restriction', description: `world:fx ${restricted}` });
      await page.screenshot({ path: testInfo.outputPath('world-13-fx-restricted.png'), fullPage: true });
      return;
    }
    await expect(usd).toContainText('USD/CNY');
    await root.getByTestId('world-market-JPY').click();
    await expect(root).toHaveAttribute('data-selected-country', 'JPN');
    await page.waitForTimeout(900);
    await page.screenshot({ path: testInfo.outputPath('world-14-fx.png'), fullPage: true });
    await root.getByTestId('world-market-sort').click();
    expect(await sheet.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 1440, height: 900 });
    await fullscreen.click();
    await expect(root).toHaveAttribute('data-fullscreen', 'true');
    await root.getByTestId('world-kind-indices').click();
    await root.getByTestId('world-market-sp500').click();
    await expect(root).toHaveAttribute('data-selected-country', 'USA');
    await page.waitForTimeout(1200);
    await page.screenshot({ path: testInfo.outputPath('world-15-markets-wide.png'), fullPage: true });
    await page.evaluate(async () => { await document.exitFullscreen(); });
    await dismiss.click();
    await expect(root).toHaveAttribute('data-market', '');
  });

  test('宿主涨跌配色同步到行情和地球色阶', async ({ page }, testInfo) => {
    test.setTimeout(160_000);
    await suppressOnboarding(page);
    await page.goto(appUrl(), { waitUntil: 'domcontentloaded' });
    await passModalGates(page);
    const html = page.locator('html');
    const trigger = page.getByTestId('settings-board').getByRole('button', { name: /^(Up.down colors|涨跌配色):/ });
    const settings = async () => {
      await clickThroughGates(page, page.getByRole('button', { name: /^(Plugins|插件)$/ }).first());
      if (!await trigger.isVisible()) {
        await clickThroughGates(page, investPluginEntry(page));
      }
      await expect(trigger).toBeEnabled({ timeout: 15_000 });
    };
    const change = async (scheme: 'cn' | 'intl') => {
      if (await html.getAttribute('data-dsh-invest-color-scheme') === scheme) return;
      await clickThroughGates(page, trigger);
      const name = scheme === 'cn' ? /^(Red up|红涨绿跌)/ : /^(Green up|绿涨红跌)/;
      // 配色会先乐观回显。等宿主保存成功，避免此时切走插件页中断请求。
      const pending = page.waitForResponse((response) => response.url().endsWith('/api/settings/mutate')
        && response.request().postDataJSON()?.payload?.args?.ns === 'dsh-invest');
      await page.getByRole('menuitem', { name }).click();
      const { result } = await (await pending).json();
      expect(result.ok).toBe(true);
      await expect(html).toHaveAttribute('data-dsh-invest-color-scheme', scheme);
    };
    await settings();
    const original = await html.getAttribute('data-dsh-invest-color-scheme');
    try {
      for (const scheme of ['intl', 'cn'] as const) {
        await change(scheme);
        // 重新从工作台入口进入，验证持久化的配色，避开同名的插件详情按钮。
        await page.goto(appUrl(), { waitUntil: 'domcontentloaded' });
        const root = await openWorld(page);
        await expect(root).toHaveAttribute('data-color-scheme', scheme, { timeout: 10_000 });
        if (await root.getAttribute('data-panel-kind') !== 'markets') await root.getByTestId('world-markets-toggle').click();
        const breadth = root.locator('.dsh-invest-world-market-breadth');
        await expect(breadth).toBeVisible({ timeout: 25_000 });
        await page.evaluate(dark => { document.body.toggleAttribute('data-ds-dark-theme', dark); }, scheme === 'cn');
        const legend = root.locator('.dsh-invest-world-legend-directions');
        const up = scheme === 'cn' ? 'rgb(246, 70, 93)' : 'rgb(14, 203, 129)';
        const down = scheme === 'cn' ? 'rgb(14, 203, 129)' : 'rgb(246, 70, 93)';
        await expect(legend.locator('.is-up')).toHaveCSS('color', up);
        await expect(legend.locator('.is-down')).toHaveCSS('color', down);
        await expect(breadth.locator('.is-up')).not.toHaveCSS('color', await breadth.locator('.is-down').evaluate(el => getComputedStyle(el).color));
        await page.waitForTimeout(900);
        await root.screenshot({ path: testInfo.outputPath(`world-${scheme}.png`) });
        await page.evaluate(() => { document.body.removeAttribute('data-ds-dark-theme'); });
        if (scheme === 'intl') await settings();
      }
    } finally {
      if (!page.isClosed() && await html.getAttribute('data-dsh-invest-color-scheme') !== original) {
        if (!await trigger.isVisible()) await settings();
        await change(original === 'intl' ? 'intl' : 'cn');
      }
    }
  });
});
