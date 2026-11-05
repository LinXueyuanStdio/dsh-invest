/**
 * US-13：Binance 加密盘口。
 *
 * 图表默认标的就是 `BINANCE:BTCUSDT`；这里仍显式对齐一次，避免整目录 e2e 跑到
 * 这条时前一条故事把图切到了别的票。detail 路由用固定信封注入，不上公网；
 * 「简况」保持空态 —— 加密没有公司 F10，provider 不实现 profile。
 */
import { expect, test, type Page } from '@playwright/test';
import { dismissStartupGates, openChartTabs } from '../charts/helpers.ts';
import { clickTab, envelope, mockDetail, openDetail, shot } from './helpers.ts';

const AS_OF = Date.UTC(2026, 10, 6, 0, 0, 0);

/** 把当前图切到 BINANCE:BTCUSDT（chart API 优先，失败就明确失败，不静默跳过）。 */
async function seedBinanceSymbol(page: Page): Promise<void> {
  await openChartTabs(page);
  await page.waitForTimeout(3_000);
  const current = await page.locator('.vela-widget-symbol').first().textContent().catch(() => '');
  if (current !== null && current.includes('BTCUSDT')) return;

  const seeded = await page.evaluate(async (target: string) => {
    try {
      const list = await (await fetch('/dsh-invest/charts')).json() as {
        active?: string | null;
        charts?: Array<{ slug: string }>;
      };
      const slug = list.active ?? list.charts?.[0]?.slug;
      if (slug === undefined || slug === null) return false;
      const doc = await (await fetch(`/dsh-invest/charts/${encodeURIComponent(slug)}`)).json() as {
        revision?: number;
      };
      if (typeof doc.revision !== 'number') return false;
      const response = await fetch(`/dsh-invest/charts/${encodeURIComponent(slug)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ patch: { symbol: target }, baseRevision: doc.revision }),
      });
      return response.ok;
    } catch {
      return false;
    }
  }, 'BINANCE:BTCUSDT');

  if (!seeded) throw new Error('无法把图表标的切到 BINANCE:BTCUSDT');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await dismissStartupGates(page);
  await openChartTabs(page);
  await expect(page.locator('.vela-widget-symbol')).toContainText('BTCUSDT', { timeout: 20_000 });
}

/** 固定盘口信封：五档 + 24h 快照，时间用 UTC。 */
function depthEnvelope() {
  return envelope('depth', {
    last: 104_000,
    prevClose: 103_500,
    open: 103_500,
    high: 104_500,
    low: 103_000,
    change: 500,
    changePct: 0.483,
    volume: 1234.56,
    turnover: 128_000_000,
    currency: 'USDT',
    timezone: 'UTC',
    bids: [
      { price: 104_000, volume: 0.5 },
      { price: 103_999, volume: 1.2 },
      { price: 103_998, volume: 2 },
      { price: 103_997, volume: 0.1 },
      { price: 103_996, volume: 3.5 },
    ],
    asks: [
      { price: 104_001, volume: 0.4 },
      { price: 104_002, volume: 0.9 },
      { price: 104_003, volume: 1.5 },
      { price: 104_004, volume: 2.2 },
      { price: 104_005, volume: 4 },
    ],
  }, {
    source: { id: 'binance:depth', label: { zh: 'Binance 盘口', en: 'Binance order book' } },
    asOf: AS_OF,
  });
}

test.describe('US 标的详情 · Binance 加密盘口', () => {
  test('BTCUSDT 盘口 ready；简况是空态（不伪造公司资料）', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await mockDetail(page, 'news', envelope('news', { items: [] }), 200, 'BTCUSDT');
    await mockDetail(page, 'profile', {
      ok: false,
      code: 'not-covered',
      message: '加密没有公司简况。',
      retryable: false,
    }, 404, 'BTCUSDT');
    await mockDetail(page, 'depth', depthEnvelope(), 200, 'BTCUSDT');

    await seedBinanceSymbol(page);
    const panel = await openDetail(page);
    await expect(panel).toHaveAttribute('data-venue', 'binance');
    await expect(panel).toHaveAttribute('data-ticker', 'BTCUSDT');

    await clickTab(page, 'depth');
    await expect(page.locator('[data-testid="stock-detail-depth"]')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('[data-testid="stock-detail-ask-1"]')).toContainText('104001.00');
    await expect(page.locator('[data-testid="stock-detail-bid-1"]')).toContainText('104000.00');
    await expect(page.locator('[data-testid="stock-detail-last"]')).toHaveText('104000.00');
    // 时区是 UTC：面板按 provider 给的 timezone 格式化数据点时间。
    await expect(page.locator('[data-testid="stock-detail-depth-time"]')).toContainText('2026');
    await shot(page, testInfo, 's13-binance-depth');

    // 加密没有公司 F10；空态就是正确答案，e2e 不为了好看补一个假简况。
    await clickTab(page, 'profile');
    await expect(page.locator('[data-testid="stock-detail-empty"]')).toBeVisible({ timeout: 20_000 });
    await shot(page, testInfo, 's13-binance-profile-empty');
  });
});
