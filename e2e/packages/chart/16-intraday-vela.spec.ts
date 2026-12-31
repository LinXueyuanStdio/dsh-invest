/**
 * 用户故事：分时在 Vela workspace 内（chart type + renderer layer）。
 *
 * 真实联网的新浪 A 股：seed `sina.cn:sh600519`，点顶栏「分时」→ priceStyle 切到
 * `dsh-intraday`、周期 1m；layer 画价格线/均价/昨收/量柱/左轴/事实条。
 * 原生右侧价格轴由动作改成涨跌幅（这里只截图，人眼确认）。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { openChartSlugOrUpstream } from '../../support/chart.ts';

const SLUG = 'intraday-vela';
const SYMBOL = 'sina.cn:sh600519';

async function seed(mode: 'kline' | 'intraday' = 'kline'): Promise<void> {
  const root = process.env.DSH_E2E_WORKSPACE;
  if (root === undefined || root === '') throw new Error('DSH_E2E_WORKSPACE 未设置');
  const charts = join(root, '.dsh', 'invest', 'charts');
  const intraday = mode === 'intraday';
  const document = {
    schemaVersion: 1,
    revision: 0,
    instrument: { venue: 'sina.cn', ticker: 'sh600519' },
    symbol: SYMBOL,
    timeframe: intraday ? '1' : '60',
    ...(intraday
      ? { priceStyle: 'dsh-intraday', intradayPrevious: { priceStyle: 'candles', timeframe: '60' } }
      : {}),
    view: { from: 0, to: 0 },
    studies: [],
    drawings: [],
    reports: [],
    name: 'Intraday Vela',
    workspace: {
      version: 1,
      layout: '1',
      timezone: 'Asia/Shanghai',
      sync: {},
      charts: [{
        id: 'c1', symbol: SYMBOL, provider: 'sina.cn', timeframe: '60', priceStyle: 'candles',
        bars: 300, watermark: true, replayWatermark: true, indicatorTitles: true, indicatorValues: true,
        statuslineParts: { logo: true, name: true, market: true, ohlc: true, change: true },
        drawings: { version: 1, drawings: [] },
        indicators: { manifest: [], natives: [] },
      }],
      activeCellId: 'c1',
      timeframeFavorites: ['1', '15', '60', '240', 'D', 'W'],
      panels: { open: '' },
    },
  };
  await mkdir(join(charts, SLUG), { recursive: true });
  await writeFile(join(charts, SLUG, 'chart.json'), JSON.stringify(document, null, 2));
}

test.describe('US-31 Vela 原生分时 · 真实联网（新浪）', () => {
  test('点分时 → priceStyle/1m，K线动作出现', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await seed();
    const upstream = await openChartSlugOrUpstream(page, SLUG);
    if (upstream !== undefined) {
      testInfo.annotations.push({ type: 'upstream-restriction', description: upstream });
      return;
    }
    await expect(page.locator('.vela-widget-symbol').first()).toContainText(/600519|贵州茅台|Kweichow/i, { timeout: 60_000 });
    const root = page.locator('.dsh-invest-chart-root');
    await expect(root).toHaveAttribute('data-chart-state', 'ready', { timeout: 60_000 });

    const enter = page.locator('[data-action-id="dsh-invest.intraday"]').first();
    await expect(enter).toBeVisible({ timeout: 60_000 });
    await enter.click();

    const exit = page.locator('[data-action-id="dsh-invest.kline"]').first();
    await expect(exit).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[data-action-id="dsh-invest.intraday"]')).toHaveCount(0);
    // 分时进入是异步的：价格样式先切，随后才装上交互锁。等锁装好再截图与验证。
    const locked = root.locator('[data-dsh-intraday="1"]').first();
    await expect(locked).toHaveCount(1, { timeout: 30_000 });
    await page.waitForTimeout(2_500);
    await page.screenshot({ path: testInfo.outputPath('us31-intraday-vela.png') });
    await page.screenshot({ path: testInfo.outputPath('us31-intraday-vela-canvas.png'), clip: await root.boundingBox() ?? undefined });

    // hover 截图，供人工核对十字线/数据窗
    const hoverBox = await root.boundingBox();
    if (hoverBox !== null) {
      await page.mouse.move(hoverBox.x + hoverBox.width * 0.55, hoverBox.y + hoverBox.height * 0.42);
      await page.waitForTimeout(500);
      await page.screenshot({
        path: testInfo.outputPath('us31-intraday-hover.png'),
        clip: { x: hoverBox.x + 6, y: hoverBox.y + 95, width: hoverBox.width - 12, height: hoverBox.height - 180 },
      });
    }

    /*
     * 交互锁：拖拽和滚轮在画布父元素的捕获阶段被拦下（preventDefault + 停传播），
     * Vela 收不到它们，可见范围就不会被改。用真实鼠标操作验证：锁生效时
     * pointerdown / wheel 不会冒泡到 window。截图比对会受实时 tick 自动缩放影响，不作判据。
     */
    await page.evaluate(() => {
      const counts = { pointerdown: 0, wheel: 0 };
      (window as unknown as { __dshIntradayLeaks?: typeof counts }).__dshIntradayLeaks = counts;
      window.addEventListener('pointerdown', () => { counts.pointerdown += 1; });
      window.addEventListener('wheel', () => { counts.wheel += 1; });
    });
    await page.mouse.move(700, 700);
    await page.waitForTimeout(200);
    const box = await locked.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + box!.width * 0.75, box!.y + box!.height * 0.45);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width * 0.35, box!.y + box!.height * 0.45, { steps: 10 });
    await page.mouse.up();
    await page.mouse.move(box!.x + box!.width * 0.5, box!.y + box!.height * 0.45);
    await page.mouse.wheel(0, -300);
    await page.mouse.move(700, 700);
    await page.waitForTimeout(300);
    const leaks = await page.evaluate(
      () => (window as unknown as { __dshIntradayLeaks?: { pointerdown: number; wheel: number } }).__dshIntradayLeaks,
    );
    expect(leaks).toEqual({ pointerdown: 0, wheel: 0 });

    // 退出：K线动作出现、分时动作消失，图表仍 ready。
    await exit.click();
    await expect(page.locator('[data-action-id="dsh-invest.intraday"]').first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[data-action-id="dsh-invest.kline"]')).toHaveCount(0);
    await expect(root).toHaveAttribute('data-chart-state', 'ready');
  });

  test('文档已记分时(宿主动作写的)→ 打开图表就是分时', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await seed('intraday');
    const upstream = await openChartSlugOrUpstream(page, SLUG);
    if (upstream !== undefined) {
      testInfo.annotations.push({ type: 'upstream-restriction', description: upstream });
      return;
    }
    const root = page.locator('.dsh-invest-chart-root');
    await expect(root).toHaveAttribute('data-chart-state', 'ready', { timeout: 60_000 });

    // K线动作只在 priceStyle 已经是 dsh-intraday 时出现:它就是「打开即分时」的证据。
    await expect(page.locator('[data-action-id="dsh-invest.kline"]').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('[data-action-id="dsh-invest.intraday"]')).toHaveCount(0);
    await page.waitForTimeout(2_500);
    await page.screenshot({ path: testInfo.outputPath('us31-intraday-restored.png') });
  });
});
