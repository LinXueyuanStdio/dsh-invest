/**
 * 先卡住两笔历史，切到 15 分钟后倒序返回空数据。随后连续随机点击，
 * 每一步只等按钮和交互锁更新，不等行情。可用 DSH_SWITCH_SEED 复现其它序列。
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openChartSlug, selectChartSlug } from '../../support/chart.ts';
import { openChart } from '../../support/trading.ts';
import { clickRow, openWatchlist, seedWatchlist } from '../../support/watchlist.ts';
import { mockHistory, seed } from './fixtures/intraday.ts';

const slug = 'intraday-switch';
// 恢复主图时会预热历史。详情图独用另一只标的，确保 1m / 5m 都要发请求。
const detailTicker = 'sh600036';
const mainRoot = (page: Page) => page.locator(`.dsh-invest-chart-root[data-chart-slug="${slug}"]`);
const switchSeed = Number(process.env.DSH_SWITCH_SEED ?? 20261226);

async function openDetail(page: Page): Promise<Locator> {
  // Playwright 重试沿用同一工作区，重试也从默认日线开始。
  await page.route(`**/dsh-invest/detail-chart/sina.cn/${detailTicker}*`, (route) => route.fulfill({ status: 404 }), { times: 1 });
  await openChart(page);
  await seedWatchlist(page, {
    groups: [{ id: 'g-core', name: '核心', parentId: null, order: 0 }],
    items: [{ id: 'i-600036', venue: 'sina.cn', ticker: detailTicker, family: 'stock', groupId: 'g-core', order: 0, addedAt: 1 }],
  });
  await openWatchlist(page);
  const detail = page.getByTestId('instrument-detail-chart').last();
  const grid = page.getByTestId('watchlist-grid').last();
  /*
   * 点行后详情要等一帧才挂载；这期间指标条/报价晚到让表格再挪一段时，按旧坐标
   * 落下的点击就没了反应。详情还没出现、列表仍可见时重新量坐标再点。
   */
  await expect(async () => {
    if (!(await detail.isVisible().catch(() => false)) && await grid.isVisible().catch(() => false)) {
      await clickRow(page, /600036|招商银行/);
    }
    await expect(detail).toBeVisible({ timeout: 4_000 });
  }).toPass({ timeout: 30_000, intervals: [400, 800, 1_200] });
  return detail;
}

async function openMain(page: Page): Promise<Locator> {
  await seed('kline', slug);
  await openChartSlug(page, slug);
  return mainRoot(page);
}

const labels = { line: /折线|Line/, candles: /K线|Candles/, area: /面积图|Area/ };
const styleLabels = { ...labels, intraday: /Intraday|分时/, intraday5d: /5-Day|5日/ };
const periods = { '1': '1m', '5': '5m', '15': '15m', '60': '1h', D: '1D' };
type Style = keyof typeof styleLabels;
type Period = keyof typeof periods;
type Choice = Style | Period | 'kline';

function controls(root: Locator) {
  const button = (id: string) => root.locator(`[data-action-id="dsh-invest.${id}"]`).first();
  const style = root.locator('.vela-widget-style').first();
  const tf = root.locator('.vela-widget-tf[aria-current="true"]').first();
  async function click(next: Choice) {
    const options = { timeout: 5000 };
    if (next in labels) {
      const name = labels[next as keyof typeof labels].source;
      await style.click(options);
      await root.page().locator('.vela-menu:visible').last().locator('.vela-menu-item')
        .filter({ hasText: new RegExp(`^(${name})$`) }).click(options);
    } else if (next in periods) {
      await root.locator('.vela-widget-tf').filter({ hasText: new RegExp('^' + periods[next as Period] + '$') }).click(options);
    } else {
      await button(next).click(options);
    }
  }
  return { button, style, tf, click };
}

for (const surface of ['主图', '详情图']) {
  test(`${surface} 连续切换期间历史请求乱序落地（种子 ${switchSeed}）`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    let detailUrl = '';
    page.on('request', (request) => {
      if (request.method() === 'PUT' && request.url().includes(`/detail-chart/sina.cn/${detailTicker}`)) detailUrl = request.url();
    });
    const main = surface === '主图';
    const ticker = main ? 'sh600519' : detailTicker;
    const held = new Map<string, () => void>();
    let delay = false;
    await mockHistory(page, async (tf) => {
      if (delay && ['1m', '5m'].includes(tf) && !held.has(tf)) {
        await new Promise<void>((resolve) => { held.set(tf, resolve); });
        return 'empty';
      }
      if (delay) {
        await new Promise((resolve) => setTimeout(resolve, 350));
      }
    }, ticker);
    const root = await (main ? openMain(page) : openDetail(page));
    const { button, tf, click, style } = controls(root);
    const status = main ? 'data-chart-state' : 'data-status';
    await expect(root).toHaveAttribute(status, 'ready');
    await expect(button('intraday')).toBeVisible();
    let period: Period = main ? '60' : 'D';
    let kind: Style = 'candles';
    let previous: { period: Period; kind: Style } = { period, kind };
    const check = async () => {
      const options = { timeout: 2500 };
      await expect(tf).toHaveText(periods[period], options);
      await expect(style).toHaveAttribute('aria-label', styleLabels[kind], options);
      await expect(root.locator('[data-dsh-intraday]')).toHaveCount(kind in labels ? 0 : 1, options);
    };
    const choose = async (next: Choice) => test.step(`${kind} / ${period} → ${next}`, async () => {
      await click(next);
      if (next === 'intraday' || next === 'intraday5d') {
        if (kind in labels) previous = { period, kind };
        kind = next;
        period = next === 'intraday' ? '1' : '5';
      } else if (next === 'kline') {
        ({ period, kind } = previous);
      } else if (next in periods) {
        period = next as Period;
        if (!(kind in labels)) kind = previous.kind;
      } else {
        kind = next as Style;
      }
      await check();
    });
    const ready = async () => {
      await expect(root).toHaveAttribute(status, 'ready', { timeout: 5000 });
      if (!main) {
        await expect(root).toHaveAttribute('data-period', period, { timeout: 5000 });
        await expect(root).not.toHaveAttribute('data-switching', 'true', { timeout: 5000 });
        await expect(page.getByTestId('instrument-detail-chart-switch-error')).toHaveCount(0);
      }
      await check();
    };
    const saved = async () => {
      const priceStyle = kind === 'intraday' ? 'dsh-intraday' : kind === 'intraday5d' ? 'dsh-intraday-5d' : kind;
      await expect.poll(async () => {
        if (main) {
          const file = join(process.env.DSH_E2E_WORKSPACE!, '.dsh', 'invest', 'charts', slug, 'chart.json');
          const doc = JSON.parse(await readFile(file, 'utf8'));
          return [doc.timeframe, doc.priceStyle, doc.intradayPrevious];
        }
        if (!detailUrl) return [];
        const res = await page.request.get(detailUrl);
        if (!res.ok()) return [res.status()];
        const chart = (await res.json()).state.charts[0];
        return [chart.timeframe, chart.priceStyle, undefined];
      }, { timeout: 5000 }).toEqual([period, priceStyle, main && !(kind in labels) ? { timeframe: previous.period, priceStyle: previous.kind } : undefined]);
    };
    await choose('line');
    delay = true;
    try {
      await choose('intraday');
      await expect.poll(() => held.has('1m'), { timeout: 5000 }).toBe(true);
      await choose('intraday5d');
      await expect.poll(() => held.has('5m'), { timeout: 5000 }).toBe(true);
      await choose('15');
      await ready();
      for (const key of ['5m', '1m']) {
        const response = page.waitForResponse((r) => r.url().includes('/router/history')
          && new URL(r.url()).searchParams.get('ticker') === ticker
          && new URL(r.url()).searchParams.get('timeframe') === key, { timeout: 5000 });
        held.get(key)!();
        await (await response).finished();
      }
      // 等两次绘制，让最后一条响应导致的状态更新也进入 DOM。
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      await ready();
      let random = switchSeed;
      for (let i = 0; i < 30; i++) {
        const choices: Choice[] = ['intraday', 'intraday5d', 'line', 'candles', 'area', '1', '15', '60', 'D'];
        if (!(kind in labels)) choices.push('kline');
        const available = choices.filter((c) => c !== period && c !== kind);
        random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
        await choose(available[random % available.length]!);
      }
      if (await button('intraday5d').isVisible()) await choose('intraday5d');
      await ready();
      await expect(root.locator('canvas[data-intraday-days="5"]').first()).toBeVisible({ timeout: 5000 });
      await saved();
      await choose('intraday');
      await ready();
      await expect(root.locator('canvas[data-intraday-days="1"]').first()).toBeVisible({ timeout: 5000 });
      await choose('kline');
      await ready();
      await saved();
    } finally {
      delay = false;
      for (const release of held.values()) release();
    }
    await page.screenshot({ path: testInfo.outputPath('switched.png') });
    expect(errors).toEqual([]);
  });
}

for (const surface of ['主图', '详情图']) {
  test(surface + ' 首屏历史还在加载时可以连续切换分时', async ({ page }) => {
    const main = surface === '主图';
    const initial = main ? '1h' : '1d';
    // 详情图同时卡住日线首屏和昨收请求，分钟线本身可以先到。
    const gate = Promise.withResolvers<void>();
    let pending = false;
    await mockHistory(page, async (timeframe) => {
      if (timeframe !== initial) return;
      pending = true;
      await gate.promise;
    }, main ? 'sh600519' : detailTicker);
    const switchWhileLoading = async (root: Locator) => {
      const { button, click, tf } = controls(root);
      await expect(button('intraday')).toBeVisible({ timeout: 60_000 });
      await expect.poll(() => pending, { timeout: 5000 }).toBe(true);
      const status = main ? 'data-chart-state' : 'data-status';
      await expect(root).toHaveAttribute(status, 'loading', { timeout: 3000 });
      await click('intraday');
      await click('intraday5d');
      await expect(root.locator('canvas[data-intraday-days="5"]').first()).toBeVisible({ timeout: 8000 });
      gate.resolve();
      await expect(root).toHaveAttribute(status, 'ready');
      await expect(tf).toHaveText('5m');
      await click('kline');
      await expect(tf).toHaveText(main ? '1h' : '1D');
      await expect(root).toHaveAttribute(status, 'ready');
      await expect(root.locator('[data-dsh-intraday]')).toHaveCount(0);
    };
    try {
      if (main) {
        // 先处理宿主启动弹窗并完成导航，历史请求仍由 gate 挂起。
        await seed('kline', slug);
        await selectChartSlug(page, slug);
        await switchWhileLoading(mainRoot(page));
      } else {
        await switchWhileLoading(await openDetail(page));
      }
    } finally {
      gate.resolve();
    }
  });
}
