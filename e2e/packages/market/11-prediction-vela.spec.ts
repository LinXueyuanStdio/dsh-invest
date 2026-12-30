/** 和图表页相同的多市场事件，卡片仅知道第一份合约，目录提供整场候选。 */
import { expect, test } from '@playwright/test';
import { checkSiblingOverlay, siblingCurves } from '../../support/prediction.ts';
import { routeDataset } from '../../support/dataset-fixture.ts';
import { openMarket, openMarketTab } from '../../support/market.ts';

test('预测详情 · 事件标题、面板、周期与图例跟随目录候选', async ({ page }, testInfo) => {
  const eventTitle = 'Who wins the winter cup?';
  // 宿主会按标的持久化周期。重试也要从未配置的 1h 标的开始。
  const prefix = `91100${testInfo.retry}`;
  const north = `${prefix}1`;
  const south = `${prefix}2`;
  const rows = ['North', 'South', 'West'].map((name, index) => ({
    ticker: `${prefix}${index + 1}`, description: `Will ${name} win the winter cup? · Yes`,
    price: [0.48, 0.35, 0.17][index], type: 'prediction', eventId: 'winter-cup', eventTitle, outcomeIndex: 0,
  }));
  const now = Date.now();
  const endDate = now + 5 * 86_400_000;
  const sample = { rows: [{
    id: 'winter-north', question: 'Will North win the winter cup?', endsAt: endDate,
    outcomes: [{ ticker: north, label: 'Yes', price: 0.48 }, { ticker: `${north}.1`, label: 'No', price: 0.52 }],
  }] };
  await routeDataset(page, id => id === 'market:prediction-polymarket' || id === 'polymarket:predictions' ? sample : undefined);
  // 宿主还可能在后台恢复上一个故事的图表。只接管本事件的请求。
  const belongsToEvent = (params: URLSearchParams) =>
    params.get('venue') === 'polymarket' && rows.some(row => row.ticker === params.get('ticker'));
  await page.route('**/dsh-invest/catalog/event*', route => belongsToEvent(new URL(route.request().url()).searchParams)
    ? route.fulfill({ json: { ok: true, rows } })
    : route.continue());
  await page.route(`**/dsh-invest/detail/polymarket/${prefix}*/profile*`, route => route.fulfill({ json: {
    ok: true, section: 'profile', asOf: now, fetchedAt: now,
    source: { id: 'polymarket:profile', label: { zh: 'Polymarket', en: 'Polymarket' } },
    data: { title: eventTitle, sections: [], prediction: { endDate, closed: false } },
  } }));
  const primary: URLSearchParams[] = [];
  let releaseHistory!: () => void;
  const historyGate = new Promise<void>(resolve => { releaseHistory = resolve; });
  // 故意让排在首位的同事件结果 South 晚于 West 到达。
  let releaseSouth!: () => void;
  const southGate = new Promise<void>(resolve => { releaseSouth = resolve; });
  await page.route('**/dsh-invest/router/history*', async route => {
    const params = new URL(route.request().url()).searchParams;
    if (!belongsToEvent(params)) return route.continue();
    if (params.get('ticker') === north) primary.push(params);
    await historyGate;
    if (params.get('ticker') === south) await southGate;
    const price = rows.find(row => row.ticker === params.get('ticker'))?.price ?? 0.1;
    const span = (params.get('timeframe') === '4h' ? 4 : 1) * 3_600_000;
    const bars = Array.from({ length: 96 }, (_, i) => {
      const value = price - (95 - i) * 0.001;
      return { time: (Math.floor(now / span) - 95 + i) * span, open: value, high: value, low: value, close: value };
    });
    await route.fulfill({ json: { ok: true, asOf: now, data: { bars, venue: 'polymarket' } } });
  });

  await openMarket(page);
  const market = await openMarketTab(page, 'prediction');
  await market.locator('[data-section="prediction-polymarket"] .dsh-invest-market-outcome').first().click();
  const detail = page.locator('[data-testid="instrument-detail-page"][data-variant="page"]').last();
  const header = detail.locator(':scope > header');
  const symbol = header.locator('.dsh-invest-prediction-symbol');
  const scroll = detail.locator(':scope > [data-testid="instrument-detail-scroll"]');
  const chart = scroll.getByTestId('instrument-detail-chart').first();
  const legend = scroll.locator(':scope > .dsh-invest-instrument-chart-block').getByTestId('prediction-legend');
  const body = scroll.locator(':scope > [data-testid="instrument-detail-body"]');
  const panel = body.getByTestId('prediction-panel');
  const toggle = body.getByTestId('prediction-panel-toggle');
  try {
    await expect.poll(() => primary.length).toBeGreaterThan(0);
    await expect(symbol).toHaveAttribute('data-question', eventTitle, { timeout: 10_000 });
    await expect(symbol).toHaveAttribute('data-outcome', 'North');
    await expect(legend.locator('[data-ticker]')).toHaveCount(3);
    await expect(panel.getByTestId('prediction-outcome')).toHaveCount(3);
    await expect(chart).toHaveAttribute('data-status', 'loading');
    expect(primary).toHaveLength(1);
    expect(primary[0]?.get('timeframe')).toBe('1h');
    expect(primary[0]?.get('limit')).toBe('720');
    releaseHistory();
    await expect(chart).toHaveAttribute('data-status', 'ready');
    await expect(legend).toHaveAttribute('data-series', '2');
    expect(await checkSiblingOverlay(chart, legend, panel)).toBe(`${prefix}3`);
  } finally {
    releaseHistory();
    releaseSouth();
  }
  await expect(legend).toHaveAttribute('data-series', '3');
  await toggle.click();
  await expect(panel).toBeHidden();
  await chart.getByText('4h', { exact: true }).first().click();
  await expect(chart).toHaveAttribute('data-period', '240');
  await expect(panel).toBeHidden();
  await toggle.click();
  await expect(panel).toBeVisible();
  await scroll.locator(':scope > [data-testid="instrument-detail-tabs"]').getByTestId('instrument-detail-tab-core:depth').click();
  await expect(panel).toBeVisible();
  const overlay = panel.getByTestId('prediction-overlay-toggle');
  await legend.getByTestId('prediction-legend-overlay').click();
  await expect(overlay).not.toBeChecked();
  await panel.locator(`[data-ticker="${south}"]`).click();
  await expect(symbol).toHaveAttribute('data-outcome', 'South');
  await expect(detail).toHaveAttribute('data-tab', 'core:depth');
  await expect(chart).toHaveAttribute('data-period', '240');
  await expect(chart).toHaveAttribute('data-status', 'ready');
  await expect(scroll.locator(':scope > .dsh-invest-instrument-quote strong').first()).toHaveText('0.35');
  await expect(legend.locator('[aria-current="true"]')).toHaveAttribute('data-ticker', south);
  await expect(overlay).not.toBeChecked();
  await overlay.check();
  await expect(legend.getByTestId('prediction-legend-overlay')).toHaveAttribute('aria-pressed', 'true');
  await expect(legend).toHaveAttribute('data-series', '3');
  await expect.poll(() => siblingCurves(chart, legend), { timeout: 10_000 }).toContain(north);
  await chart.scrollIntoViewIfNeeded();
  await detail.screenshot({ path: testInfo.outputPath('prediction-vela.png') });
  // North 保存了 4h，切回它时应沿用在 South 刚选的 1h。
  await chart.getByText('1h', { exact: true }).first().click();
  await expect(chart).toHaveAttribute('data-period', '60');
  await panel.locator(`[data-ticker="${north}"]`).click();
  await expect(symbol).toHaveAttribute('data-outcome', 'North');
  await expect(chart).toHaveAttribute('data-period', '60');
  await expect(chart).toHaveAttribute('data-status', 'ready');
  await expect(legend.locator('[aria-current="true"]')).toHaveAttribute('data-ticker', north);
  await expect.poll(() => siblingCurves(chart, legend), { timeout: 10_000 }).toContain(south);
});
