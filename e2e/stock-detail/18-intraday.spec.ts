/**
 * US-18：详情页「分时」tab —— 价格线 / 均价线 / 昨收虚线，数字与替身一一对应。
 *
 * 东财 `push2his` 按 IP 封，所以分时走 `e2e/fixtures/mock-eastmoney.mjs` 的替身：
 * 它只伪造 `secid=1.600519` 的 `trends2`，其余请求原样转发真实上游。于是标的本身
 * 仍是腾讯的真实 K 线，页面的其它部分不是假的。
 *
 * 替身的数据是线性的：价格每分钟 +0.30、均价 +0.15、昨收 1475.6。240 根之后
 * 最新 1547.70、均价 1511.85、涨跌 +72.10（+4.89%）—— 断言能落到具体数字上。
 */
import { expect, test } from '@playwright/test';
import { openDetail, seedTencentSymbol, shot } from './helpers.ts';

/** 分时 tab 的 id；testid 是核心按 id 拼的。 */
const INTRADAY_TAB = 'eastmoney:intraday';

test.describe('US-18 标的详情 · 分时', () => {
  test('点「分时」→ 三条线都在、240 个点一个不少、涨跌与均价是替身里的数', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await seedTencentSymbol(page, '600519');
    const panel = await openDetail(page);
    await expect(panel).toBeVisible();

    const tab = page.locator(`[data-testid="instrument-detail-tab-${INTRADAY_TAB}"]`);
    await expect(tab).toBeVisible({ timeout: 20_000 });
    await expect(tab).toContainText(/分时|Intraday/);
    await tab.click();
    await expect(panel).toHaveAttribute('data-tab', INTRADAY_TAB);

    const body = page.locator('.dsh-invest-eastmoney-trend-panel');
    await expect(body).toBeVisible({ timeout: 20_000 });
    await expect(body).toContainText('1547.70');
    await expect(body).toContainText('1511.85');
    await expect(body).toContainText('1475.60');
    await expect(body).toContainText('+72.10 4.89%');

    // 价格线 / 均价线 / 昨收虚线各一条；价格线的点数等于替身给的分钟数。
    await expect(body.locator('.dsh-invest-eastmoney-trend-price')).toHaveCount(1);
    await expect(body.locator('.dsh-invest-eastmoney-trend-average')).toHaveCount(1);
    await expect(body.locator('.dsh-invest-eastmoney-trend-baseline')).toHaveCount(1);
    const points = await body.locator('.dsh-invest-eastmoney-trend-price').getAttribute('points');
    expect(points?.trim().split(/\s+/)).toHaveLength(240);

    /*
     * Vela 的「实时不可用」提示（腾讯没有私有推送）会浮在图的下沿上，先按它自己的
     * 关闭键关掉——这是用户会做的动作，而不是把节点从 DOM 里删掉再截图。
     */
    for (let i = 0; i < 3; i += 1) {
      const close = page.locator('[data-slot="toast-close"]').first();
      if (!(await close.isVisible().catch(() => false))) break;
      await close.click({ timeout: 3_000 }).catch(() => undefined);
    }
    await expect(page.locator('[data-slot="toast-item"]')).toHaveCount(0, { timeout: 10_000 }).catch(() => undefined);

    // 图按正文区伸缩：dock 里不该出现「要滚动才能看到基线」的纵向溢出。
    const overflow = await body.evaluate((el) => el.scrollHeight - el.clientHeight);
    expect(overflow).toBeLessThanOrEqual(1);

    await shot(page, testInfo, 'us18-intraday');
    // 面板本体的 1:1 图：验「chart 有没有被底边裁掉 / 事实行有没有换行」。
    await expect(body).toBeInViewport();
    const png = await body.screenshot({ path: testInfo.outputPath('us18-intraday-panel.png') });
    await testInfo.attach('us18-intraday-panel', { body: png, contentType: 'image/png' });
  });
});
