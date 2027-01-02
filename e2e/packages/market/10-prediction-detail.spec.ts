import { expect, test } from '@playwright/test';
import { openMarket, openMarketTab, skipUnavailableBoards } from '../../support/market.ts';
import { checkSiblingOverlay } from '../../support/prediction.ts';

for (const venue of ['polymarket', 'kalshi', 'fortytwo']) {
  test(`预测市场 · ${venue} 点开事件结果即显示简况与行情`, async ({ page }, testInfo) => {
    await openMarket(page);
    const panel = await openMarketTab(page, 'prediction');
    const board = panel.locator(`[data-section="prediction-${venue}"]`);
    const outcome = board.locator('.dsh-invest-market-outcome').first();
    await expect(outcome.or(board.locator('[role="alert"]')).first()).toBeVisible({ timeout: 45_000 });
    if (!await outcome.count()) {
      await skipUnavailableBoards(board, venue);
      return;
    }

    const question = await outcome.locator('span').first().textContent();
    // 榜单会实时刷新并重排；按刚读到的那条问题去点，别让 first() 在刷新后落到另一条。
    const picked = board.locator('.dsh-invest-market-outcome').filter({ hasText: question! }).first();
    const [history] = await Promise.all([
      page.waitForResponse((response) => {
        const request = new URL(response.url());
        return request.pathname === '/dsh-invest/router/history' && request.searchParams.get('venue') === venue;
      }),
      picked.click({ timeout: 15_000 }),
    ]);
    const detail = page.locator('[data-testid="instrument-detail-page"][data-variant="page"]').last();
    await expect(detail).toHaveAttribute('data-tab', 'core:profile');
    const scroll = detail.locator(':scope > [data-testid="instrument-detail-scroll"]');
    const tabs = scroll.locator(':scope > [data-testid="instrument-detail-tabs"]');
    await expect(tabs.getByTestId('instrument-detail-tab-core:news')).toHaveCount(0);
    await expect(tabs.getByTestId('instrument-detail-tab-core:depth')).toHaveCount(venue === 'fortytwo' ? 0 : 1);
    const body = scroll.locator(':scope > [data-testid="instrument-detail-body"]');
    const facts = body.getByTestId('stock-detail-section-facts');
    await expect(detail.locator(':scope > header').getByTestId('instrument-detail-identity')).toContainText(question!);
    await expect(scroll.locator(':scope > .dsh-invest-instrument-quote strong').first()).toContainText(/\d/);

    const params = new URL(history.url()).searchParams;
    expect(params.get('market')).toBe('prediction');
    expect(params.get('timeframe')).toBe(venue === 'fortytwo' ? '2h' : '1h');
    expect(history.ok()).toBe(true);
    const result = await history.json();
    expect(result.ok).toBe(true);
    expect(Array.isArray(result.data.bars)).toBe(true);
    // Kalshi 新挂的合约可能只有买卖报价。仅当历史接口成功且确实没有成交时才接受空态。
    const empty = venue === 'kalshi' && result.data.bars.length === 0;
    // 无成交的新合约 facts 只有买卖报价（$）；有成交时仍要求出现百分比。
    await expect(facts).toContainText(venue === 'fortytwo' ? /USDT/ : empty ? /\d%|\$\d/ : /\d%/);
    const chart = detail.getByTestId('instrument-detail-chart').first();
    await expect(chart).toHaveAttribute('data-status', empty ? 'empty' : 'ready');
    const prediction = body.getByTestId('prediction-panel');
    await expect(prediction.getByTestId('prediction-question')).toBeVisible({ timeout: 12_000 });
    await expect(prediction.getByTestId('prediction-resolution')).not.toBeEmpty();
    await expect(prediction.getByTestId('prediction-price')).toContainText(/\d/);
    const selected = prediction.locator('[aria-current="true"]');
    await expect(selected).toHaveAttribute('data-ticker', params.get('ticker')!);
    const legend = scroll.locator(':scope > .dsh-invest-instrument-chart-block').getByTestId('prediction-legend');
    await expect(legend).toBeVisible({ timeout: 10_000 });
    if (venue === 'polymarket') {
      await expect(legend).toHaveAttribute('data-series', /^[2-8]$/, { timeout: 30_000 });
      const ticker = await checkSiblingOverlay(chart, legend, prediction);
      await detail.screenshot({ path: testInfo.outputPath('polymarket-overlay.png') });
      await prediction.locator(`[data-testid="prediction-outcome"][data-ticker="${ticker}"]`).click();
      await expect(selected).toHaveAttribute('data-ticker', ticker);
      await expect(legend.locator('[aria-current="true"]')).toHaveAttribute('data-ticker', ticker);
      await expect(chart).toHaveAttribute('data-status', 'ready');
      await expect(facts).toContainText(/\d%/);
      // 旧版详情首屏请求 240 天会撞上超时，切回日线也必须拿到真实数据。
      const [daily] = await Promise.all([
        page.waitForResponse(response => {
          const url = new URL(response.url());
          return url.pathname === '/dsh-invest/router/history' && url.searchParams.get('ticker') === ticker
            && url.searchParams.get('timeframe') === '1d';
        }, { timeout: 30_000 }),
        chart.getByText('1D', { exact: true }).first().click(),
      ]);
      expect((await daily.json()).data.bars.length).toBeGreaterThan(0);
      await expect(chart).toHaveAttribute('data-period', 'D');
      await expect(chart).not.toHaveAttribute('data-switching', 'true');
      await expect(chart).toHaveAttribute('data-status', 'ready');
    }
    await detail.screenshot({ path: testInfo.outputPath(`${venue}-detail.png`) });
  });
}
